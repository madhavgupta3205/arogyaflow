"""SimPy model of one department's OPD session (PRD §25.1), mirroring the §7 calling rules.

- Patients arrive as a Poisson stream during the registration window (Settings opdOpenTime →
  registrationCloseTime = 240 min). Each arrival is a returning review patient with probability
  `review_share`, otherwise a NEW patient with the band mix 15/35/50.
- Consult time is lognormal with mean Settings defaultConsultMinutes (NEW 5, REVIEW 2) and a fixed CV.
- c doctors share one queue. Whenever a doctor is free and someone is waiting, the doctor calls the
  next patient (the doctor idle longest goes first). Doctors keep calling until the queue is empty,
  so every patient is seen; calls after opdCloseTime are counted.
- AROGYAflow policy = ordering.py (§7.2 order, §7.3 review reservation for the preferred doctor,
  §7.5 interleave with each doctor's own newSinceReview). FIFO = one arrival-order queue for
  everybody (the paper-token status quo).
- A given seed gives both policies the same patients (arrival times, kinds, bands and consult
  times), so FIFO vs AROGYAflow is a paired comparison.
"""

from __future__ import annotations

import json
import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import numpy as np
import simpy
from scipy import stats as sps

from ordering import MS_PER_MINUTE, QueueSettings, Visit, callable_reviews, choose_next, new_lane_order

HERE = Path(__file__).resolve().parent
BANDS = ("URGENT", "PRIORITY", "ROUTINE")
NEW, REVIEW = "NEW", "REVIEW"

# Scenario assumptions (PRD §25.1 and the approved plan), not Settings values.
BAND_MIX = {"URGENT": 0.15, "PRIORITY": 0.35, "ROUTINE": 0.50}
REVIEW_SHARE = 0.15
CONSULT_CV = 0.5


def hhmm_to_minutes(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


@dataclass(frozen=True)
class SimConfig:
    queue: QueueSettings
    review_interleave: int
    reservation_minutes: float
    consult_mean: dict[str, float]
    arrival_window_min: float  # registrationCloseTime − opdOpenTime
    opd_close_min: float  # opdCloseTime − opdOpenTime
    band_mix: dict[str, float] = field(default_factory=lambda: dict(BAND_MIX))
    review_share: float = REVIEW_SHARE
    consult_cv: float = CONSULT_CV

    @classmethod
    def from_settings(cls, d: dict) -> "SimConfig":
        open_ = hhmm_to_minutes(d["opdOpenTime"])
        return cls(
            queue=QueueSettings.from_json(d),
            review_interleave=d["reviewInterleave"],
            reservation_minutes=d["reviewReservationMinutes"],
            consult_mean={NEW: d["defaultConsultMinutes"]["NEW"], REVIEW: d["defaultConsultMinutes"]["REVIEW"]},
            arrival_window_min=hhmm_to_minutes(d["registrationCloseTime"]) - open_,
            opd_close_min=hhmm_to_minutes(d["opdCloseTime"]) - open_,
        )

    @classmethod
    def load(cls, path: Path = HERE / "settings.json") -> "SimConfig":
        return cls.from_settings(json.loads(path.read_text()))

    @property
    def mean_service_min(self) -> float:
        return (1 - self.review_share) * self.consult_mean[NEW] + self.review_share * self.consult_mean[REVIEW]


def arrivals_per_hour_for(rho: float, doctors: int, cfg: SimConfig) -> float:
    """Offered load rho = lambda * E[S] / c  ->  lambda (per hour)."""
    return rho * doctors * 60 / cfg.mean_service_min


def offered_load(arrivals_per_hour: float, doctors: int, cfg: SimConfig) -> float:
    return arrivals_per_hour * cfg.mean_service_min / (60 * doctors)


def lognormal_params(mean: float, cv: float) -> tuple[float, float]:
    """(mu, sigma) of the underlying normal for a lognormal with this mean and coefficient of variation."""
    sigma2 = math.log(1 + cv * cv)
    return math.log(mean) - sigma2 / 2, math.sqrt(sigma2)


@dataclass
class Patient:
    id: int
    lane: str
    band: str
    arrival: float  # minutes after opdOpenTime
    consult: float  # minutes
    preferred: str | None  # doctor id (reviews only)
    visit: Visit  # the same patient as the ordering functions see it (times in ms)


def generate_patients(cfg: SimConfig, arrivals_per_hour: float, doctors: int, seed: int | Sequence[int]) -> list[Patient]:
    rng = np.random.default_rng(seed)
    cum = np.cumsum([cfg.band_mix[b] for b in BANDS])
    params = {lane: lognormal_params(cfg.consult_mean[lane], cfg.consult_cv) for lane in (NEW, REVIEW)}
    out: list[Patient] = []
    t, n_new, n_rev = 0.0, 0, 0
    while True:
        t += rng.exponential(60.0 / arrivals_per_hour)
        if t >= cfg.arrival_window_min:
            return out
        # Always the same draws per patient, so the stream doesn't shift with the outcomes.
        u_kind, u_band, u_doc = rng.random(3)
        z = rng.standard_normal()
        lane = REVIEW if u_kind < cfg.review_share else NEW
        band = BANDS[min(int(np.searchsorted(cum, u_band, side="right")), len(BANDS) - 1)]
        mu, sigma = params[lane]
        consult = float(math.exp(mu + sigma * z))
        arrival_ms = t * MS_PER_MINUTE
        if lane == NEW:
            n_new += 1
            preferred = None
            visit = Visit(id=str(len(out)), band=band, arrival_ms=arrival_ms, token=f"M-{n_new:03d}")
        else:
            n_rev += 1
            preferred = f"d{int(u_doc * doctors) + 1}"
            visit = Visit(
                id=str(len(out)), band=band, arrival_ms=arrival_ms, token=None, review_token=f"MR-{n_rev:03d}",
                preferred_doctor_id=preferred,
                reserved_until_ms=(t + cfg.reservation_minutes) * MS_PER_MINUTE,
            )
        out.append(Patient(len(out), lane, band, t, consult, preferred, visit))


@dataclass
class Doctor:
    id: str
    index: int
    busy: bool = False
    idle_since: float = 0.0
    new_since_review: int = 0


class Policy(Protocol):
    name: str
    uses_reservation: bool

    def choose(self, doctor: Doctor, waiting: list[Patient], now: float, doctors: list[Doctor]) -> Patient | None: ...


class ArogyaPolicy:
    """§7.5 call next for this doctor: callable reviews (§7.3) vs the §7.2 New lane, 3:1 interleave."""

    name = "AROGYAflow"
    uses_reservation = True

    def __init__(self, cfg: SimConfig):
        self.cfg = cfg

    def choose(self, doctor: Doctor, waiting: list[Patient], now: float, doctors: list[Doctor]) -> Patient | None:
        now_ms = now * MS_PER_MINUTE
        by_id = {p.visit.id: p for p in waiting}
        news = [r.visit for r in new_lane_order([p.visit for p in waiting if p.lane == NEW], now_ms, self.cfg.queue)]
        # Every doctor is on duty all session (AVAILABLE or BUSY), so reservations hold until they expire.
        roster = {d.id: ("BUSY" if d.busy else "AVAILABLE") for d in doctors}
        reviews = callable_reviews([p.visit for p in waiting if p.lane == REVIEW], doctor.id, now_ms, roster)
        c = choose_next(reviews, news, doctor.new_since_review, self.cfg.review_interleave)
        if c is None:
            return None
        doctor.new_since_review = c.new_since_review
        return by_id[c.pick.id]


class FifoPolicy:
    """Status quo: everyone (new and review) in one queue, first come first served."""

    name = "FIFO"
    uses_reservation = False

    def choose(self, doctor: Doctor, waiting: list[Patient], now: float, doctors: list[Doctor]) -> Patient | None:
        return min(waiting, key=lambda p: (p.arrival, p.id)) if waiting else None


@dataclass
class Record:
    id: int
    lane: str
    band: str
    arrival: float
    call: float
    wait: float
    doctor: str


def simulate(patients: Sequence[Patient], doctors_n: int, policy: Policy) -> list[Record]:
    env = simpy.Environment()
    waiting: list[Patient] = []
    doctors = [Doctor(f"d{i + 1}", i) for i in range(doctors_n)]
    records: list[Record] = []

    def dispatch() -> None:
        while waiting:
            for d in sorted((d for d in doctors if not d.busy), key=lambda d: (d.idle_since, d.index)):
                p = policy.choose(d, waiting, env.now, doctors)
                if p is not None:
                    waiting.remove(p)
                    d.busy = True
                    records.append(Record(p.id, p.lane, p.band, p.arrival, env.now, env.now - p.arrival, d.id))
                    env.process(consult(d, p))
                    break  # re-sort the idle doctors after every call
            else:
                return  # no idle doctor could call anyone

    def consult(d: Doctor, p: Patient):
        yield env.timeout(p.consult)
        d.busy = False
        d.idle_since = env.now
        dispatch()

    def wake_at(t: float):
        # A reserved review becomes open to every doctor when its reservation ends (§7.3). The tiny
        # margin makes sure the clock is past the end after the ms <-> minutes float conversions.
        yield env.timeout(max(0.0, t - env.now) + 1e-6)
        dispatch()

    def arrivals():
        for p in patients:
            yield env.timeout(max(0.0, p.arrival - env.now))
            waiting.append(p)
            if policy.uses_reservation and p.visit.reserved_until_ms is not None:
                env.process(wake_at(p.visit.reserved_until_ms / MS_PER_MINUTE))
            dispatch()

    env.process(arrivals())
    env.run()
    if len(records) != len(patients):
        raise RuntimeError(f"{len(patients) - len(records)} patients never called")
    return records


def _pct(values: Sequence[float], q: float) -> float:
    return float(np.percentile(values, q)) if len(values) else math.nan


def run_metrics(records: Sequence[Record], cfg: SimConfig) -> dict[str, float]:
    """Per-run (per-seed) statistics, waits in minutes."""
    cap = cfg.queue.max_wait_minutes
    out: dict[str, float] = {"patients": len(records)}
    for band in BANDS:
        w = [r.wait for r in records if r.lane == NEW and r.band == band]
        key = band.lower()
        out[f"{key}_n"] = len(w)
        out[f"{key}_median"] = _pct(w, 50)
        out[f"{key}_p90"] = _pct(w, 90)
        out[f"{key}_max"] = max(w) if w else math.nan
        out[f"{key}_pct_over_cap"] = 100 * float(np.mean([x > cap for x in w])) if w else math.nan
    rw = [r.wait for r in records if r.lane == REVIEW]
    out["review_n"] = len(rw)
    out["review_median"] = _pct(rw, 50)
    out["review_p90"] = _pct(rw, 90)
    out["review_pct_over_cap"] = 100 * float(np.mean([x > cap for x in rw])) if rw else math.nan
    all_w = [r.wait for r in records]
    out["all_median"] = _pct(all_w, 50)
    out["pct_over_cap"] = 100 * float(np.mean([x > cap for x in all_w])) if all_w else math.nan
    out["pct_called_after_close"] = 100 * float(np.mean([r.call > cfg.opd_close_min for r in records])) if records else math.nan
    out["last_call_min"] = max((r.call for r in records), default=math.nan)
    return out


def ci95(values: Sequence[float]) -> tuple[float, float, float]:
    """Mean and t-based 95% confidence interval across seeds (NaNs dropped)."""
    a = np.asarray([v for v in values if not math.isnan(v)], dtype=np.float64)
    if a.size == 0:
        return math.nan, math.nan, math.nan
    m = float(a.mean())
    if a.size < 2:
        return m, math.nan, math.nan
    half = float(sps.t.ppf(0.975, a.size - 1) * a.std(ddof=1) / math.sqrt(a.size))
    return m, m - half, m + half

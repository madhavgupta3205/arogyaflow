"""Python port of the server's pure queue rules (PRD §7.2, §7.3, §7.5) for the simulator.

One function per server function, same names in snake_case, same arithmetic and the same
comparator (functools.cmp_to_key), so tests/test_golden.py can demand identical results on
fixtures produced by the real TypeScript code (make_golden.ts):

    rank_visit            <- server/src/services/queue/newLane.ts  rankVisit
    compare_ranked        <- newLane.ts       compareRanked
    new_lane_order        <- newLane.ts       computeNewLaneOrder (no rejoined visits: the
                                              simulation has no missed calls, §7.4)
    compare_review        <- reviewLane.ts    compareReview
    review_lane_order     <- reviewLane.ts    computeReviewLaneOrder (same, no rejoins)
    is_review_callable_by <- reviewLane.ts    isReviewCallableBy
    callable_reviews      <- reviewLane.ts    callableReviews
    choose_next           <- chooseNext.ts    chooseNext
    token_number          <- types.ts         tokenNumber

Times are in milliseconds, like the server's Date arithmetic.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import cmp_to_key
from typing import Any

MS_PER_MINUTE = 60_000
MAX_SAFE_INTEGER = 2**53 - 1  # JS Number.MAX_SAFE_INTEGER
_TOKEN_RE = re.compile(r"-(\d+)\Z")  # JS /-(\d+)$/ (no multiline flag: end of string only)


@dataclass(frozen=True)
class QueueSettings:
    band_points: Mapping[str, float]
    aging_rate: float
    max_wait_minutes: float

    @classmethod
    def from_json(cls, d: Mapping[str, Any]) -> "QueueSettings":
        return cls(band_points=dict(d["bandPoints"]), aging_rate=d["agingRate"], max_wait_minutes=d["maxWaitMinutes"])


@dataclass
class Visit:
    id: str
    band: str | None
    arrival_ms: float
    token: str | None = None
    review_token: str | None = None
    preferred_doctor_id: str | None = None
    reserved_until_ms: float | None = None

    @classmethod
    def from_json(cls, d: Mapping[str, Any]) -> "Visit":
        return cls(
            id=d["id"], band=d["band"], arrival_ms=d["arrivalMs"], token=d.get("token"),
            review_token=d.get("reviewToken"), preferred_doctor_id=d.get("preferredDoctorId"),
            reserved_until_ms=d.get("reviewReservedUntilMs"),
        )


@dataclass
class Ranked:
    visit: Visit
    wait_minutes: float
    score: float
    capped: bool


@dataclass
class Choice:
    pick: Any
    lane: str  # 'NEW' | 'REVIEW'
    new_since_review: int


def token_number(token: str | None) -> int:
    m = _TOKEN_RE.search(token) if token else None
    return int(m.group(1)) if m else MAX_SAFE_INTEGER


def _sign(x: float) -> int:
    return (x > 0) - (x < 0)


def rank_visit(visit: Visit, now_ms: float, s: QueueSettings) -> Ranked:
    """§7.2: score = bandPoints[band] + waitMinutes × agingRate; capped = waitMinutes ≥ maxWaitMinutes."""
    wait = (now_ms - visit.arrival_ms) / MS_PER_MINUTE
    return Ranked(visit, wait, s.band_points[visit.band] + wait * s.aging_rate, wait >= s.max_wait_minutes)


def compare_ranked(a: Ranked, b: Ranked) -> int:
    """§7.2 steps 2–4: capped first (oldest first), then score desc, then earlier arrival, then lower token."""
    if a.capped != b.capped:
        return -1 if a.capped else 1
    if not a.capped and a.score != b.score:
        return _sign(b.score - a.score)
    return _sign(a.visit.arrival_ms - b.visit.arrival_ms) or _sign(
        token_number(a.visit.token) - token_number(b.visit.token)
    )


def new_lane_order(visits: Sequence[Visit], now_ms: float, s: QueueSettings) -> list[Ranked]:
    return sorted((rank_visit(v, now_ms, s) for v in visits), key=cmp_to_key(compare_ranked))


def compare_review(a: Visit, b: Visit) -> int:
    """§7.3: oldest check-in first; tie → lower review token."""
    return _sign(a.arrival_ms - b.arrival_ms) or _sign(token_number(a.review_token) - token_number(b.review_token))


def review_lane_order(visits: Sequence[Visit]) -> list[Visit]:
    return sorted(visits, key=cmp_to_key(compare_review))


def is_review_callable_by(visit: Visit, doctor_id: str, now_ms: float, preferred_status: str | None) -> bool:
    """§7.3: open when there is no reservation, it has ended, or the preferred doctor is not rostered
    (None) or OFF_DUTY. BREAK keeps the reservation."""
    preferred = visit.preferred_doctor_id
    if not preferred or preferred == doctor_id:
        return True
    if visit.reserved_until_ms is None or visit.reserved_until_ms <= now_ms:
        return True
    return preferred_status is None or preferred_status == "OFF_DUTY"


def callable_reviews(
    visits: Sequence[Visit], doctor_id: str, now_ms: float, roster_status: Mapping[str, str]
) -> list[Visit]:
    return [
        v for v in review_lane_order(visits)
        if is_review_callable_by(
            v, doctor_id, now_ms, roster_status.get(v.preferred_doctor_id) if v.preferred_doctor_id else None
        )
    ]


def choose_next(reviews: Sequence[Any], news: Sequence[Any], new_since_review: int, review_interleave: int) -> Choice | None:
    """§7.5: a review after every `review_interleave` new patients, or straight away when the New lane
    is empty (E5). None = nobody waiting (E6). Both lists must already be in call order."""
    if reviews and (new_since_review >= review_interleave or not news):
        return Choice(reviews[0], "REVIEW", 0)
    if news:
        return Choice(news[0], "NEW", new_since_review + 1)
    return None

import math

import numpy as np
import pytest

from sim import (
    BANDS, NEW, REVIEW, ArogyaPolicy, FifoPolicy, Record, SimConfig, arrivals_per_hour_for, ci95,
    generate_patients, lognormal_params, offered_load, run_metrics, simulate,
)

CFG = SimConfig.load()


def test_config_comes_from_settings():
    assert CFG.arrival_window_min == 240  # 09:00 -> 13:00 registration
    assert CFG.opd_close_min == 420  # 09:00 -> 16:00
    assert CFG.consult_mean == {NEW: 5, REVIEW: 2}
    assert CFG.review_interleave == 3 and CFG.reservation_minutes == 30
    assert CFG.mean_service_min == pytest.approx(0.85 * 5 + 0.15 * 2)


def test_arrival_rate_for_utilisation():
    lam = arrivals_per_hour_for(0.85, 2, CFG)
    assert lam == pytest.approx(0.85 * 2 * 60 / 4.55)
    assert offered_load(lam, 2, CFG) == pytest.approx(0.85)


def test_lognormal_parameters_give_the_mean_and_cv():
    mu, sigma = lognormal_params(5, 0.5)
    assert math.exp(mu + sigma**2 / 2) == pytest.approx(5)
    assert math.sqrt(math.exp(sigma**2) - 1) == pytest.approx(0.5)


def test_generated_patients_match_the_scenario():
    ps = [p for s in range(30) for p in generate_patients(CFG, 40, 2, s)]
    assert all(0 < p.arrival < 240 for p in ps)
    assert len(ps) / 30 == pytest.approx(160, rel=0.05)  # 40/h for 4 h
    new = [p for p in ps if p.lane == NEW]
    assert len(ps) - len(new) == pytest.approx(0.15 * len(ps), rel=0.15)
    for band, share in (("URGENT", 0.15), ("PRIORITY", 0.35), ("ROUTINE", 0.5)):
        assert sum(p.band == band for p in new) / len(new) == pytest.approx(share, abs=0.03)
    assert np.mean([p.consult for p in new]) == pytest.approx(5, rel=0.05)
    assert np.mean([p.consult for p in ps if p.lane == REVIEW]) == pytest.approx(2, rel=0.08)
    reviews = [p for p in ps if p.lane == REVIEW]
    assert {p.preferred for p in reviews} == {"d1", "d2"}
    assert all(p.visit.reserved_until_ms == pytest.approx((p.arrival + 30) * 60_000) for p in reviews)


def test_same_seed_same_patients_and_results():
    a, b = generate_patients(CFG, 25, 2, (2, 1, 7)), generate_patients(CFG, 25, 2, (2, 1, 7))
    assert [(p.arrival, p.consult, p.band, p.lane) for p in a] == [(p.arrival, p.consult, p.band, p.lane) for p in b]
    ra = simulate(a, 2, ArogyaPolicy(CFG))
    rb = simulate(b, 2, ArogyaPolicy(CFG))
    assert [(r.id, r.call) for r in ra] == [(r.id, r.call) for r in rb]


@pytest.mark.parametrize("policy", [FifoPolicy(), ArogyaPolicy(CFG)], ids=["fifo", "arogya"])
def test_every_patient_is_called_once_and_never_early(policy):
    ps = generate_patients(CFG, 55, 3, 11)
    recs = simulate(ps, 3, policy)
    assert sorted(r.id for r in recs) == [p.id for p in ps]
    assert all(r.wait >= 0 for r in recs)


def test_fifo_calls_in_arrival_order():
    ps = generate_patients(CFG, 30, 2, 3)
    recs = sorted(simulate(ps, 2, FifoPolicy()), key=lambda r: r.call)
    assert [r.id for r in recs] == [p.id for p in ps]


def test_doctors_never_overlap_and_share_the_queue():
    ps = generate_patients(CFG, 40, 3, 5)
    recs = simulate(ps, 3, ArogyaPolicy(CFG))
    consult = {p.id: p.consult for p in ps}
    for d in ("d1", "d2", "d3"):
        mine = sorted((r for r in recs if r.doctor == d), key=lambda r: r.call)
        assert len(mine) > 10
        for a, b in zip(mine, mine[1:]):
            assert b.call >= a.call + consult[a.id] - 1e-9


def test_reserved_review_waits_for_its_doctor_or_the_reservation_end():
    ps = generate_patients(CFG, 45, 2, 9)
    recs = {r.id: r for r in simulate(ps, 2, ArogyaPolicy(CFG))}
    for p in ps:
        r = recs[p.id]
        if p.lane == REVIEW and r.doctor != p.preferred:
            assert r.call >= p.arrival + 30 - 1e-6


def test_arogya_interleaves_reviews_per_doctor():
    """A doctor calls a 4th new patient in a row only when no review was callable by them then."""
    ps = generate_patients(CFG, 70, 2, 4)  # overload: both lanes stay full
    by_id = {p.id: p for p in ps}
    recs = sorted(simulate(ps, 2, ArogyaPolicy(CFG)), key=lambda r: r.call)
    called_at = {r.id: r.call for r in recs}
    for d in ("d1", "d2"):
        run = 0
        for r in (r for r in recs if r.doctor == d):
            if r.lane == REVIEW:
                run = 0
                continue
            if run >= 3:
                t = r.call
                callable_waiting = [
                    p for p in ps
                    if p.lane == REVIEW and p.arrival <= t < called_at[p.id]
                    and (p.preferred == d or t >= p.arrival + CFG.reservation_minutes)
                ]
                assert not callable_waiting, (d, r.id, [p.id for p in callable_waiting])
            run += 1
        assert sum(1 for r in recs if r.doctor == d and r.lane == REVIEW) > 0
    assert sum(by_id[r.id].lane == REVIEW for r in recs) > 10


def test_run_metrics_and_cap_share():
    recs = [
        Record(0, NEW, "URGENT", 0, 2, 2, "d1"),
        Record(1, NEW, "ROUTINE", 0, 100, 100, "d1"),
        Record(2, NEW, "ROUTINE", 0, 430, 30, "d2"),
        Record(3, REVIEW, "ROUTINE", 0, 10, 10, "d2"),
    ]
    m = run_metrics(recs, CFG)
    assert m["urgent_median"] == 2 and m["routine_max"] == 100
    assert m["routine_median"] == 65
    assert m["pct_over_cap"] == 25 and m["routine_pct_over_cap"] == 50
    assert m["review_median"] == 10 and m["pct_called_after_close"] == 25
    assert math.isnan(m["priority_median"]) and m["priority_n"] == 0
    assert set(BANDS) == {"URGENT", "PRIORITY", "ROUTINE"}


def test_ci95():
    m, lo, hi = ci95([1.0, 2.0, 3.0, 4.0, 5.0])
    assert m == 3 and hi - m == pytest.approx(2.776445 * math.sqrt(2.5) / math.sqrt(5), rel=1e-5)
    assert lo == pytest.approx(2 * m - hi)
    assert ci95([float("nan"), 2.0, 4.0])[0] == 3
    assert math.isnan(ci95([7.0])[1])

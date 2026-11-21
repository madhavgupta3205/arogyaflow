"""Unit tests for the §7 rules in ordering.py (the golden test checks them against the server)."""

import json

from conftest import HERE
from ordering import (
    MS_PER_MINUTE, QueueSettings, Visit, callable_reviews, choose_next, is_review_callable_by, new_lane_order,
    token_number,
)

S = QueueSettings.from_json(json.loads((HERE / "settings.json").read_text()))
T11 = 11 * 60 * MS_PER_MINUTE  # 11:00 as minutes since midnight, in ms


def at(hh: int, mm: int) -> int:
    return (hh * 60 + mm) * MS_PER_MINUTE


def ids(ranked):
    return [r.visit.id for r in ranked]


def test_settings_come_from_the_server_defaults():
    assert dict(S.band_points) == {"URGENT": 60, "PRIORITY": 30, "ROUTINE": 0}
    assert (S.aging_rate, S.max_wait_minutes) == (1, 90)


def test_prd_worked_example():
    # §7.2 at 11:00: A Routine since 10:00 -> 60; B Urgent since 10:50 -> 70; C Priority since 10:40 -> 50.
    a = Visit("A", "ROUTINE", at(10, 0), "M-001")
    b = Visit("B", "URGENT", at(10, 50), "M-002")
    c = Visit("C", "PRIORITY", at(10, 40), "M-003")
    got = new_lane_order([a, b, c], T11, S)
    assert ids(got) == ["B", "A", "C"]
    assert [r.score for r in got] == [70, 60, 50]


def test_capped_patients_go_first_oldest_first():
    old_routine = Visit("R", "ROUTINE", at(9, 25), "M-001")  # 95 min
    older_routine = Visit("Q", "ROUTINE", at(9, 20), "M-002")  # 100 min
    fresh_urgent = Visit("U", "URGENT", at(10, 59), "M-003")  # score 61, not capped
    assert ids(new_lane_order([fresh_urgent, old_routine, older_routine], T11, S)) == ["Q", "R", "U"]


def test_cap_starts_at_exactly_max_wait():
    r = new_lane_order([Visit("X", "ROUTINE", at(9, 30), "M-001")], T11, S)[0]
    assert r.capped and r.wait_minutes == 90


def test_score_tie_goes_to_earlier_arrival_then_lower_token():
    # Routine waiting 60 min and Urgent just arrived both score 60: the earlier arrival wins.
    assert ids(new_lane_order([Visit("U", "URGENT", T11, "M-009"), Visit("R", "ROUTINE", at(10, 0), "M-010")], T11, S)) == ["R", "U"]
    same = [Visit("b", "PRIORITY", at(10, 30), "M-012"), Visit("a", "PRIORITY", at(10, 30), "M-007")]
    assert ids(new_lane_order(same, T11, S)) == ["a", "b"]


def test_token_number():
    assert token_number("M-043") == 43 and token_number("NR-002") == 2
    assert token_number(None) == 2**53 - 1 and token_number("odd") == 2**53 - 1
    assert token_number("M-043\n") == 2**53 - 1  # like JS /-(\d+)$/ without the m flag


def test_interleave_three_new_then_one_review():
    picks, nsr = [], 0
    news, reviews = ["n1", "n2", "n3", "n4", "n5"], ["r1", "r2"]
    for _ in range(6):
        c = choose_next(reviews, news, nsr, 3)
        nsr = c.new_since_review
        (news if c.lane == "NEW" else reviews).remove(c.pick)
        picks.append(c.pick)
    assert picks == ["n1", "n2", "n3", "r1", "n4", "n5"]


def test_review_straight_away_when_no_new_patients_and_none_when_empty():
    assert choose_next(["r1"], [], 0, 3).pick == "r1"  # E5
    assert choose_next([], [], 5, 3) is None  # E6
    assert choose_next([], ["n1"], 7, 3).lane == "NEW"


def test_reservation_rules():
    v = Visit("r", "ROUTINE", at(10, 50), review_token="MR-001", preferred_doctor_id="d1", reserved_until_ms=at(11, 20))
    assert is_review_callable_by(v, "d1", T11, "BUSY")  # preferred doctor
    assert not is_review_callable_by(v, "d2", T11, "BUSY")  # reserved
    assert not is_review_callable_by(v, "d2", T11, "BREAK")  # BREAK keeps it
    assert is_review_callable_by(v, "d2", T11, "OFF_DUTY")
    assert is_review_callable_by(v, "d2", T11, None)  # not rostered
    assert is_review_callable_by(v, "d2", at(11, 20), "BUSY")  # ended


def test_callable_reviews_oldest_first():
    a = Visit("a", "ROUTINE", at(10, 40), review_token="MR-002")
    b = Visit("b", "ROUTINE", at(10, 30), review_token="MR-003", preferred_doctor_id="d2", reserved_until_ms=at(11, 0) + 1)
    c = Visit("c", "ROUTINE", at(10, 30), review_token="MR-001")
    got = callable_reviews([a, b, c], "d1", T11, {"d1": "AVAILABLE", "d2": "BUSY"})
    assert [v.id for v in got] == ["c", "a"]

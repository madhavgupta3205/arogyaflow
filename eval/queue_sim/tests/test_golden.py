"""Golden cross-check: ordering.py must reproduce the real server queue functions exactly.

golden.ndjson is written by make_golden.ts from server/src/services/queue (npm run test:eval and
npm run eval:queue regenerate it first, so it always reflects the current server code).
"""

import json

import pytest

from conftest import HERE
from ordering import (
    QueueSettings, Visit, callable_reviews, choose_next, new_lane_order, review_lane_order,
)

def _load_golden() -> dict:
    out: dict = {"newLane": [], "reviewLane": [], "choose": [], "sequences": []}
    for line in (HERE / "golden.ndjson").read_text().splitlines():
        case = json.loads(line)
        kind = case.pop("kind")
        if kind == "meta":
            out["defaults"] = case["defaults"]
        else:
            out[kind].append(case)
    return out


GOLDEN = _load_golden()
SETTINGS = json.loads((HERE / "settings.json").read_text())


def test_golden_defaults_match_the_exported_settings():
    # Both files come from server/src/config/settingsDefaults.ts; the simulator reads settings.json.
    for key, value in GOLDEN["defaults"].items():
        assert SETTINGS[key] == value, key


def test_fixtures_cover_the_edge_cases():
    """The cross-check only means something if the fixtures hit ties, the cap and missing tokens."""
    score_ties = cap_mixed = null_tokens = arrival_ties = 0
    for case in GOLDEN["newLane"]:
        exp = case["expected"]
        scores = [e["score"] for e in exp if not e["capped"]]
        score_ties += len(scores) - len(set(scores))
        cap_mixed += any(e["capped"] for e in exp) and not all(e["capped"] for e in exp)
        null_tokens += any(v["token"] is None for v in case["visits"])
        arrivals = [v["arrivalMs"] for v in case["visits"]]
        arrival_ties += len(arrivals) - len(set(arrivals))
    assert score_ties > 100
    assert cap_mixed > 50
    assert null_tokens > 5
    assert arrival_ties > 50
    assert sum(len(c["expectedCallable"]) < len(c["expectedOrder"]) for c in GOLDEN["reviewLane"]) > 20
    assert sum(c["expected"] is None for c in GOLDEN["choose"]) > 5
    assert sum(any(p["id"] is None for p in s["expected"]) for s in GOLDEN["sequences"]) > 5


@pytest.mark.parametrize("i", range(len(GOLDEN["newLane"])))
def test_new_lane_order(i):
    case = GOLDEN["newLane"][i]
    s = QueueSettings.from_json(case["settings"])
    got = new_lane_order([Visit.from_json(v) for v in case["visits"]], case["nowMs"], s)
    assert [r.visit.id for r in got] == [e["id"] for e in case["expected"]]
    # Bit-identical numbers, not just the same order.
    assert [(r.score, r.capped, r.wait_minutes) for r in got] == [
        (e["score"], e["capped"], e["waitMinutes"]) for e in case["expected"]
    ]


@pytest.mark.parametrize("i", range(len(GOLDEN["reviewLane"])))
def test_review_lane(i):
    case = GOLDEN["reviewLane"][i]
    visits = [Visit.from_json(v) for v in case["visits"]]
    assert [v.id for v in review_lane_order(visits)] == case["expectedOrder"]
    got = callable_reviews(visits, case["doctorId"], case["nowMs"], case["roster"])
    assert [v.id for v in got] == case["expectedCallable"]


@pytest.mark.parametrize("i", range(len(GOLDEN["choose"])))
def test_choose_next(i):
    case = GOLDEN["choose"][i]
    c = choose_next(case["reviews"], case["news"], case["newSinceReview"], case["reviewInterleave"])
    exp = case["expected"]
    if exp is None:
        assert c is None
    else:
        assert (c.pick, c.lane, c.new_since_review) == (exp["pick"], exp["lane"], exp["newSinceReview"])


@pytest.mark.parametrize("i", range(len(GOLDEN["sequences"])))
def test_call_sequence(i):
    """Doctors take turns on one shared queue while the clock moves; same picks as the server."""
    case = GOLDEN["sequences"][i]
    s = QueueSettings.from_json(case["settings"])
    interleave = case["settings"]["reviewInterleave"]
    counters = dict(case["startCounters"])
    news = [Visit.from_json(v) for v in case["news"]]
    reviews = [Visit.from_json(v) for v in case["reviews"]]
    doctors = case["doctors"]
    got = []
    for k in range(len(case["expected"])):
        now = case["startMs"] + k * case["stepMs"]
        doctor = doctors[k % len(doctors)]
        ordered = [r.visit for r in new_lane_order(news, now, s)]
        c = choose_next(callable_reviews(reviews, doctor, now, case["roster"]), ordered, counters[doctor], interleave)
        if c is None:
            got.append({"doctorId": doctor, "id": None})
            continue
        counters[doctor] = c.new_since_review
        got.append({"doctorId": doctor, "id": c.pick.id, "lane": c.lane})
        news = [v for v in news if v.id != c.pick.id]
        reviews = [v for v in reviews if v.id != c.pick.id]
    assert got == case["expected"]

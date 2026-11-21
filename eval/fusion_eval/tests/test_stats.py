import math

import pytest
from scipy.stats import wilcoxon

from stats import METRICS, better_by_mean, criterion_met, mean_std, win_counts, wilcoxon_p


def test_mean_std_uses_sample_std():
    m, s = mean_std([1.0, 2.0, 3.0, 4.0])
    assert m == pytest.approx(2.5)
    assert s == pytest.approx(math.sqrt(5 / 3))  # ddof = 1
    assert mean_std([7.0]) == (7.0, 0.0)
    with pytest.raises(ValueError):
        mean_std([])


def test_win_counts_wins_ties_losses():
    assert win_counts([3, 2, 1, 5], [1, 2, 4, 5]) == {"wins": 1, "ties": 2, "losses": 1, "n": 4}
    with pytest.raises(ValueError):
        win_counts([1, 2], [1])


def test_wilcoxon_matches_scipy():
    a = [0.84, 0.81, 0.79, 0.88, 0.90, 0.77, 0.83, 0.86, 0.80, 0.85]
    b = [0.47, 0.52, 0.49, 0.50, 0.46, 0.51, 0.53, 0.48, 0.45, 0.44]
    assert wilcoxon_p(a, b) == pytest.approx(wilcoxon(a, b, alternative="two-sided").pvalue)
    # 10 of 10 positive differences, exact two-sided p = 2 / 2**10.
    assert wilcoxon_p(a, b) == pytest.approx(2 / 1024)


def test_wilcoxon_all_equal_is_no_evidence():
    assert wilcoxon_p([1.0, 2.0, 3.0], [1.0, 2.0, 3.0]) == 1.0


def test_wilcoxon_is_symmetric():
    a, b = [1.0, 2.5, 3.1, 4.7, 5.2], [1.4, 2.0, 3.9, 4.0, 6.0]
    assert wilcoxon_p(a, b) == pytest.approx(wilcoxon_p(b, a))


def test_better_by_mean_is_strict():
    assert better_by_mean([2, 2], [1, 1])
    assert not better_by_mean([1, 1], [1, 1])
    assert not better_by_mean([0, 3], [2, 2])  # mean 1.5 < 2 even with one win


def test_criterion_three_of_four():
    base = {m: False for m in METRICS}
    assert not criterion_met(base)
    assert not criterion_met({**base, "entropy": True, "qabf": True})
    assert criterion_met({**base, "entropy": True, "qabf": True, "ssim": True})
    assert criterion_met({m: True for m in METRICS})
    with pytest.raises(ValueError):
        criterion_met({"entropy": True})

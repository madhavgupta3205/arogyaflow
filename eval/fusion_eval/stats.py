"""Pure statistics for the fusion evaluation (eval/.venv: numpy + scipy)."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

import numpy as np
from scipy.stats import wilcoxon

# PRD §10.5: every metric is "higher is better".
METRICS = ("entropy", "ssim", "mutualInformation", "qabf")
METRIC_LABELS = {"entropy": "EN", "ssim": "SSIM", "mutualInformation": "MI", "qabf": "Qabf"}
# PRD §2.3: "better on at least 3 of 4 reported metrics".
CRITERION_NEED = 3


def mean_std(values: Sequence[float]) -> tuple[float, float]:
    """Mean and sample standard deviation (ddof = 1; 0 for a single value)."""
    a = np.asarray(values, dtype=np.float64)
    if a.size == 0:
        raise ValueError("mean_std needs at least one value")
    return float(a.mean()), float(a.std(ddof=1)) if a.size > 1 else 0.0


def _paired(model: Sequence[float], baseline: Sequence[float]) -> np.ndarray:
    m = np.asarray(model, dtype=np.float64)
    b = np.asarray(baseline, dtype=np.float64)
    if m.shape != b.shape or m.ndim != 1:
        raise ValueError("model and baseline must be paired 1-D sequences of the same length")
    return m - b


def win_counts(model: Sequence[float], baseline: Sequence[float]) -> dict[str, int]:
    """Pairs where the model is higher (win), equal (tie) or lower (loss) than the baseline."""
    d = _paired(model, baseline)
    return {
        "wins": int((d > 0).sum()),
        "ties": int((d == 0).sum()),
        "losses": int((d < 0).sum()),
        "n": int(d.size),
    }


def wilcoxon_p(model: Sequence[float], baseline: Sequence[float]) -> float:
    """Paired two-sided Wilcoxon signed-rank p-value (scipy defaults: zero differences dropped,
    exact distribution for n <= 50 without ties). All differences zero -> 1.0 (no evidence)."""
    d = _paired(model, baseline)
    if np.all(d == 0):
        return 1.0
    return float(wilcoxon(np.asarray(model, float), np.asarray(baseline, float), alternative="two-sided").pvalue)


def better_by_mean(model: Sequence[float], baseline: Sequence[float]) -> bool:
    """The model's mean over all pairs is strictly higher than the baseline's."""
    return float(_paired(model, baseline).mean()) > 0


def criterion_met(better: Mapping[str, bool], need: int = CRITERION_NEED) -> bool:
    """§2.3: True when the model is better on at least `need` of the reported metrics."""
    missing = [m for m in METRICS if m not in better]
    if missing:
        raise ValueError(f"missing metrics: {missing}")
    return sum(bool(better[m]) for m in METRICS) >= need

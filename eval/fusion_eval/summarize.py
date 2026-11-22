"""Fusion evaluation, step 2 of 2 (eval/.venv). Reads results/per_pair.csv + run_info.json from
fusion_eval.py and writes results/summary.csv, results/tables.md and results/grid.png."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.image as mpimg  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[1] / "fusion-service"))  # app.masking is numpy only
from app.masking import DEFAULT_THRESHOLD, SENSITIVITY_THRESHOLDS  # noqa: E402
from stats import (  # noqa: E402
    CRITERION_NEED, METRIC_LABELS, METRICS, better_by_mean, criterion_met, mean_std, win_counts, wilcoxon_p,
)

RESULTS = HERE / "results"
EXAMPLES = RESULTS / "examples"
MODEL = "swinfusion"
BASELINES = ("average", "max")
METHOD_LABELS = {"swinfusion": "SwinFusion", "average": "Averaging", "max": "Max selection"}
ALPHA = 0.05


def variant_frame(df: pd.DataFrame, variant: str, threshold: int | None) -> pd.DataFrame:
    if variant == "raw":
        return df[df.variant == "raw"]
    return df[(df.variant == "masked") & (df.threshold == threshold)]


def paired(sub: pd.DataFrame, method: str, metric: str) -> list[float]:
    return sub[sub.method == method].sort_values("pair")[metric].tolist()


def fmt(mean: float, std: float, digits: int) -> str:
    return f"{mean:.{digits}f} ± {std:.{digits}f}"


DIGITS = {"entropy": 2, "ssim": 3, "mutualInformation": 2, "qabf": 3}


def summary_rows(df: pd.DataFrame) -> list[dict]:
    rows = []
    variants = [("raw", None)] + [("masked", t) for t in SENSITIVITY_THRESHOLDS]
    for variant, t in variants:
        sub = variant_frame(df, variant, t)
        for method in (MODEL, *BASELINES):
            for metric in METRICS:
                m, s = mean_std(paired(sub, method, metric))
                rows.append({"variant": variant, "threshold": "" if t is None else t, "method": method,
                             "metric": metric, "mean": round(m, 4), "std": round(s, 4),
                             "n": len(paired(sub, method, metric))})
    return rows


def summary_table(sub: pd.DataFrame) -> list[str]:
    head = "| Method | " + " | ".join(METRIC_LABELS[m] for m in METRICS) + " |"
    out = [head, "|---|" + "---|" * len(METRICS)]
    for method in (MODEL, *BASELINES):
        cells = []
        for metric in METRICS:
            means = {mm: mean_std(paired(sub, mm, metric))[0] for mm in (MODEL, *BASELINES)}
            m, s = mean_std(paired(sub, method, metric))
            cell = fmt(m, s, DIGITS[metric])
            cells.append(f"**{cell}**" if means[method] == max(means.values()) else cell)
        out.append(f"| {METHOD_LABELS[method]} | " + " | ".join(cells) + " |")
    return out


def wins_table(sub: pd.DataFrame) -> list[str]:
    out = ["| SwinFusion vs | Metric | Wins / ties / losses | Mean difference | Wilcoxon p |", "|---|---|---|---|---|"]
    for base in BASELINES:
        for metric in METRICS:
            a, b = paired(sub, MODEL, metric), paired(sub, base, metric)
            w = win_counts(a, b)
            diff = mean_std(a)[0] - mean_std(b)[0]
            p = wilcoxon_p(a, b)
            out.append(f"| {METHOD_LABELS[base]} | {METRIC_LABELS[metric]} | {w['wins']} / {w['ties']} / {w['losses']} "
                       f"(of {w['n']}) | {diff:+.{DIGITS[metric]}f} | {p:.2g} |")
    return out


def criterion(sub: pd.DataFrame, base: str) -> tuple[dict[str, bool], dict[str, bool]]:
    by_mean, significant = {}, {}
    for metric in METRICS:
        a, b = paired(sub, MODEL, metric), paired(sub, base, metric)
        by_mean[metric] = better_by_mean(a, b)
        significant[metric] = by_mean[metric] and wilcoxon_p(a, b) < ALPHA
    return by_mean, significant


def names(flags: dict[str, bool]) -> str:
    chosen = [METRIC_LABELS[m] for m in METRICS if flags[m]]
    return ", ".join(chosen) if chosen else "none"


def criterion_table(df: pd.DataFrame) -> list[str]:
    out = ["| Scoring | Baseline | Better by mean | §2.3 met (≥ 3 of 4) | Better and p < 0.05 | Met at p < 0.05 |",
           "|---|---|---|---|---|---|"]
    for label, variant, t in (("Raw", "raw", None), (f"Masked (≤ {DEFAULT_THRESHOLD})", "masked", DEFAULT_THRESHOLD)):
        sub = variant_frame(df, variant, t)
        for base in BASELINES:
            bm, sig = criterion(sub, base)
            out.append(f"| {label} | {METHOD_LABELS[base]} | {names(bm)} ({sum(bm.values())}/4) | "
                       f"{'**yes**' if criterion_met(bm) else '**no**'} | {names(sig)} ({sum(sig.values())}/4) | "
                       f"{'yes' if criterion_met(sig) else 'no'} |")
    return out


def sensitivity_table(df: pd.DataFrame) -> list[str]:
    out = ["| Mask threshold | Background share (mean) | " + " | ".join(
        f"{METRIC_LABELS[m]} SwinFusion − Averaging (wins)" for m in METRICS) + " | §2.3 vs Averaging |",
        "|---|---|" + "---|" * len(METRICS) + "---|"]
    for t in SENSITIVITY_THRESHOLDS:
        sub = variant_frame(df, "masked", t)
        share = sub[sub.method == MODEL].mask_fraction.mean()
        cells = []
        for metric in METRICS:
            a, b = paired(sub, MODEL, metric), paired(sub, "average", metric)
            cells.append(f"{mean_std(a)[0] - mean_std(b)[0]:+.{DIGITS[metric]}f} ({win_counts(a, b)['wins']}/{len(a)})")
        bm, _ = criterion(sub, "average")
        out.append(f"| ≤ {t} | {share:.0%} | " + " | ".join(cells) + f" | {'met' if criterion_met(bm) else 'not met'} "
                   f"({sum(bm.values())}/4) |")
    return out


def timing_table(df: pd.DataFrame, info: dict) -> list[str]:
    raw = df[df.variant == "raw"]
    out = ["| Method | Mean ± std (ms) | Median (ms) | Min – max (ms) |", "|---|---|---|---|"]
    for method in (MODEL, *BASELINES):
        ms = raw[raw.method == method].ms
        m, s = mean_std(ms.tolist())
        out.append(f"| {METHOD_LABELS[method]} | {m:.1f} ± {s:.1f} | {ms.median():.1f} | {ms.min():.1f} – {ms.max():.1f} |")
    out.append("")
    out.append(f"Per pair = preprocessing + fusion + recombination + PNG encoding (the service's `ms`). "
               f"{info['chip']}, {info['ram_gb']:.0f} GB, device `{info['device']}`, torch {info['torch']}. "
               f"Model load + warm-up once: {info['model_load_and_warmup_s']:.1f} s. "
               f"1-min load average {info['load_average_1min']['start']} → {info['load_average_1min']['end']}.")
    return out


def grid(info: dict) -> Path:
    cols = [("mri", "MRI"), ("pet", "PET"), ("average", "Averaging"), ("max", "Max selection"), ("swinfusion", "SwinFusion")]
    pairs = info["example_pairs"]
    fig, axes = plt.subplots(len(pairs), len(cols), figsize=(2.4 * len(cols), 2.5 * len(pairs)), dpi=150)
    fig.patch.set_facecolor("#fcfcfb")
    for r, pid in enumerate(pairs):
        for c, (key, title) in enumerate(cols):
            ax = axes[r][c]
            img = mpimg.imread(EXAMPLES / f"{pid}_{key}.png")
            ax.imshow(img, cmap="gray" if img.ndim == 2 else None, vmin=0, vmax=1)
            ax.set_xticks([])
            ax.set_yticks([])
            for s in ax.spines.values():
                s.set_visible(False)
            if r == 0:
                ax.set_title(title, fontsize=11, color="#0b0b0b", pad=6)
            if c == 0:
                ax.set_ylabel(f"Pair {pid}", fontsize=10, color="#52514e")
    fig.suptitle("MRI + PET fusion, 4 AANLIB pairs (raw outputs, no mask)", fontsize=12, color="#0b0b0b", y=0.995)
    fig.tight_layout()
    path = RESULTS / "grid.png"
    fig.savefig(path, facecolor=fig.get_facecolor())
    plt.close(fig)
    return path


def main() -> None:
    df = pd.read_csv(RESULTS / "per_pair.csv", dtype={"pair": str})
    info = json.loads((RESULTS / "run_info.json").read_text())
    pd.DataFrame(summary_rows(df)).to_csv(RESULTS / "summary.csv", index=False)

    n = df[df.variant == "raw"].pair.nunique()
    raw, masked = variant_frame(df, "raw", None), variant_frame(df, "masked", DEFAULT_THRESHOLD)
    lines = [
        "# Fusion evaluation tables (generated by summarize.py; do not edit)",
        "",
        f"{info['date']} · {n} AANLIB MRI–PET pairs · metrics on 8-bit luminance (fused Y vs MRI and PET Y), "
        "mean ± sample std. Bold = best mean in the column.",
        "",
        "## Summary, raw",
        *summary_table(raw),
        "",
        f"## Summary, background mask (fused pixel set to 0 where MRI ≤ {DEFAULT_THRESHOLD} and PET Y ≤ {DEFAULT_THRESHOLD}, every method)",
        *summary_table(masked),
        "",
        "## SwinFusion vs each baseline, raw",
        *wins_table(raw),
        "",
        f"## SwinFusion vs each baseline, masked (≤ {DEFAULT_THRESHOLD})",
        *wins_table(masked),
        "",
        f"Wilcoxon: paired, two-sided, exact (scipy); {2 * len(BASELINES) * len(METRICS)} tests, no multiple-comparison "
        "correction.",
        "",
        "## PRD §2.3 check (model better on at least 3 of 4 metrics)",
        *criterion_table(df),
        "",
        "## Mask sensitivity (SwinFusion − Averaging, mean difference and wins)",
        *sensitivity_table(df),
        "",
        "## Inference time per pair",
        *timing_table(df, info),
        "",
    ]
    (RESULTS / "tables.md").write_text("\n".join(lines))
    g = grid(info)
    print("\n".join(lines))
    print(f"Wrote summary.csv, tables.md and {g.name} in {RESULTS}")


if __name__ == "__main__":
    main()

"""Queue simulation scenarios (PRD §25.1): FIFO vs AROGYAflow, 2 and 3 doctors, 20 seeds each.

Offered loads 0.70 / 0.85 / 0.95 / 1.05 per doctor count, plus the PRD's literal 40 / 55 / 70
arrivals per hour as an overload stress case. Writes results/per_seed.csv, results/summary.csv,
results/tables.md and the charts. Run: npm run eval:queue (regenerates settings.json and the
golden fixtures first).
"""

from __future__ import annotations

import math
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sim import (  # noqa: E402
    BANDS, CONSULT_CV, NEW, REVIEW, REVIEW_SHARE, BAND_MIX, ArogyaPolicy, FifoPolicy, SimConfig,
    arrivals_per_hour_for, ci95, generate_patients, offered_load, run_metrics, simulate,
)

RESULTS = HERE / "results"
DOCTORS = (2, 3)
LOADS = (0.70, 0.85, 0.95, 1.05)
OVERLOAD_PER_HOUR = (40, 55, 70)
SEEDS = 20
CHART_LOADS = (0.85, 0.95)
NORMAL_LOAD_MAX = 0.85  # §2.3 "within the 90-minute cap at normal load"
URGENT_TARGET = 0.40  # §2.3 "at least 40% lower"
POLICIES = ("FIFO", "AROGYAflow")

# Chart style (dataviz reference palette, validated: categorical slots 1-2 on the light surface).
SURFACE, INK, INK2, GRID = "#fcfcfb", "#0b0b0b", "#52514e", "#e4e3df"
COLORS = {"AROGYAflow": "#2a78d6", "FIFO": "#eb6834"}
GROUPS = (("urgent", "Urgent"), ("priority", "Priority"), ("routine", "Routine"), ("review", "Review"))


@dataclass(frozen=True)
class Scenario:
    index: int
    doctors: int
    label: str
    per_hour: float
    rho: float
    overload: bool


def scenarios(cfg: SimConfig) -> list[Scenario]:
    out: list[Scenario] = []
    for c in DOCTORS:
        for rho in LOADS:
            out.append(Scenario(len(out), c, f"ρ {rho:.2f}", arrivals_per_hour_for(rho, c, cfg), rho, False))
        for lam in OVERLOAD_PER_HOUR:
            out.append(Scenario(len(out), c, f"{lam}/h", float(lam), offered_load(lam, c, cfg), True))
    return out


def run_all(cfg: SimConfig):
    rows, pooled = [], {}
    for sc in scenarios(cfg):
        t0 = time.perf_counter()
        for seed in range(SEEDS):
            patients = generate_patients(cfg, sc.per_hour, sc.doctors, (sc.doctors, sc.index, seed))
            for policy in (FifoPolicy(), ArogyaPolicy(cfg)):
                recs = simulate(patients, sc.doctors, policy)
                rows.append({"doctors": sc.doctors, "scenario": sc.label, "per_hour": round(sc.per_hour, 2),
                             "rho": round(sc.rho, 3), "overload": sc.overload, "policy": policy.name, "seed": seed,
                             **run_metrics(recs, cfg)})
                if not sc.overload and round(sc.rho, 2) in CHART_LOADS:
                    for r in recs:
                        key = "review" if r.lane == REVIEW else r.band.lower()
                        pooled.setdefault((sc.doctors, round(sc.rho, 2), policy.name, key), []).append(r.wait)
        print(f"  {sc.doctors} doctors, {sc.label:>8} ({sc.per_hour:.1f}/h): {time.perf_counter() - t0:.1f} s")
    return pd.DataFrame(rows), pooled


# --- aggregation -------------------------------------------------------------------------------

METRIC_COLS = [
    *(f"{b.lower()}_{s}" for b in BANDS for s in ("median", "p90", "max", "pct_over_cap")),
    "review_median", "review_p90", "pct_over_cap", "pct_called_after_close", "last_call_min", "patients",
    "all_median",
]


def summarize(df: pd.DataFrame, cap: float) -> pd.DataFrame:
    out = []
    for (c, label, policy), g in df.groupby(["doctors", "scenario", "policy"], sort=False):
        row = {"doctors": c, "scenario": label, "per_hour": g.per_hour.iloc[0], "rho": g.rho.iloc[0],
               "overload": g.overload.iloc[0], "policy": policy, "seeds": len(g)}
        for m in METRIC_COLS:
            mean, lo, hi = ci95(g[m].tolist())
            row[f"{m}_mean"], row[f"{m}_lo"], row[f"{m}_hi"] = round(mean, 3), round(lo, 3), round(hi, 3)
        row["routine_max_worst"] = round(float(g.routine_max.max()), 2)
        row["routine_max_seeds_within_cap"] = int((g.routine_max <= cap).sum())
        out.append(row)
    return pd.DataFrame(out)


def paired(df: pd.DataFrame, c: int, label: str, metric: str) -> tuple[np.ndarray, np.ndarray]:
    g = df[(df.doctors == c) & (df.scenario == label)]
    f = g[g.policy == "FIFO"].sort_values("seed")[metric].to_numpy()
    a = g[g.policy == "AROGYAflow"].sort_values("seed")[metric].to_numpy()
    return f, a


# --- tables ------------------------------------------------------------------------------------

def ci_cell(mean: float, lo: float, hi: float, digits: int = 1) -> str:
    if math.isnan(mean):
        return "–"
    if math.isnan(lo):
        return f"{mean:.{digits}f}"
    return f"{mean:.{digits}f} [{lo:.{digits}f}–{hi:.{digits}f}]"


def cell(row: pd.Series, m: str, digits: int = 1) -> str:
    # Waits, shares and times are never negative: the t-interval's lower end is clipped at 0.
    return ci_cell(row[f"{m}_mean"], max(row[f"{m}_lo"], 0.0), row[f"{m}_hi"], digits)


def scenario_table(summary: pd.DataFrame) -> list[str]:
    out = ["| Doctors | Scenario | Arrivals / h | Offered load ρ | Patients per session (mean) |", "|---|---|---|---|---|"]
    for _, r in summary[summary.policy == "FIFO"].iterrows():
        kind = " (overload)" if r.overload else ""
        out.append(f"| {r.doctors} | {r.scenario}{kind} | {r.per_hour:.1f} | {r.rho:.2f} | {r.patients_mean:.0f} |")
    return out


def wait_table(summary: pd.DataFrame, c: int) -> list[str]:
    out = ["| Scenario | Policy | Urgent median | Urgent p90 | Priority median | Priority p90 | Routine median | "
           "Routine p90 | Review median | Review p90 |", "|---|---|---|---|---|---|---|---|---|---|"]
    for _, r in summary[summary.doctors == c].iterrows():
        out.append(f"| {r.scenario} | {r.policy} | " + " | ".join(
            cell(r, m) for m in ("urgent_median", "urgent_p90", "priority_median", "priority_p90", "routine_median",
                                 "routine_p90", "review_median", "review_p90")) + " |")
    return out


def cap_table(summary: pd.DataFrame, c: int, cap: float) -> list[str]:
    out = [f"| Scenario | Policy | Max routine wait (mean of seeds) | Worst seed | Seeds with routine max ≤ {cap:g} | "
           f"% of all patients > {cap:g} min | % called after OPD close | Last call (min after open) |",
           "|---|---|---|---|---|---|---|---|"]
    for _, r in summary[summary.doctors == c].iterrows():
        out.append(f"| {r.scenario} | {r.policy} | {cell(r, 'routine_max')} | {r.routine_max_worst:.1f} | "
                   f"{r.routine_max_seeds_within_cap}/{r.seeds} | {cell(r, 'pct_over_cap')} | "
                   f"{cell(r, 'pct_called_after_close')} | {cell(r, 'last_call_min', 0)} |")
    return out


def tradeoff_rows(df: pd.DataFrame, summary: pd.DataFrame) -> list[dict]:
    rows = []
    for _, r in summary[summary.policy == "FIFO"].iterrows():
        res = {"doctors": r.doctors, "scenario": r.scenario, "rho": r.rho, "overload": r.overload}
        for m in ("urgent_median", "urgent_p90", "routine_median", "routine_p90", "review_median"):
            f, a = paired(df, r.doctors, r.scenario, m)
            d_mean, d_lo, d_hi = ci95((a - f).tolist())
            res[f"{m}_fifo"], res[f"{m}_arogya"] = float(np.nanmean(f)), float(np.nanmean(a))
            res[f"{m}_diff"], res[f"{m}_diff_lo"], res[f"{m}_diff_hi"] = d_mean, d_lo, d_hi
        res["urgent_reduction"] = (1 - res["urgent_median_arogya"] / res["urgent_median_fifo"]
                                   if res["urgent_median_fifo"] > 0 else math.nan)
        rows.append(res)
    return rows


def pct_change(fifo: float, arogya: float) -> str:
    return "–" if fifo <= 0 else f"{(arogya / fifo - 1) * 100:+.0f}%"


def tradeoff_table(rows: list[dict]) -> list[str]:
    out = ["| Doctors | Scenario | Urgent median: FIFO → AROGYAflow (change) | Routine median: FIFO → AROGYAflow "
           "(Δ min [95% CI], change) | Routine p90: FIFO → AROGYAflow (Δ min [95% CI], change) | Review median: "
           "FIFO → AROGYAflow |", "|---|---|---|---|---|---|"]
    for r in rows:
        def arrow(m: str, with_diff: bool) -> str:
            f, a = r[f"{m}_fifo"], r[f"{m}_arogya"]
            base = f"{f:.1f} → {a:.1f}"
            if with_diff:
                base += f" ({ci_cell(r[f'{m}_diff'], r[f'{m}_diff_lo'], r[f'{m}_diff_hi'])}, {pct_change(f, a)})"
            else:
                base += f" ({pct_change(f, a)})"
            return base
        out.append(f"| {r['doctors']} | {r['scenario']} | {arrow('urgent_median', False)} | "
                   f"{arrow('routine_median', True)} | {arrow('routine_p90', True)} | {arrow('review_median', False)} |")
    return out


def criteria_table(rows: list[dict], summary: pd.DataFrame, cap: float) -> list[str]:
    out = ["| Doctors | Scenario | Urgent median reduction vs FIFO | ≥ 40% lower | Routine max (AROGYAflow, worst seed) | "
           "Within cap at normal load (ρ ≤ 0.85) |", "|---|---|---|---|---|---|"]
    for r in rows:
        s = summary[(summary.doctors == r["doctors"]) & (summary.scenario == r["scenario"]) &
                    (summary.policy == "AROGYAflow")].iloc[0]
        red = r["urgent_reduction"]
        normal = (not r["overload"]) and r["rho"] <= NORMAL_LOAD_MAX + 1e-9
        within = s.routine_max_worst <= cap
        cap_cell = (("**pass**" if within else "**fail**") + f" ({s.routine_max_seeds_within_cap}/{s.seeds} seeds)"
                    if normal else ("within" if within else "over") + " (not a normal load)")
        out.append(f"| {r['doctors']} | {r['scenario']} | {red * 100:.0f}% | "
                   f"{'**pass**' if red >= URGENT_TARGET else '**fail**'} | {s.routine_max_worst:.1f} min | {cap_cell} |")
    return out


# --- charts ------------------------------------------------------------------------------------

def _style(ax) -> None:
    ax.set_facecolor(SURFACE)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.tick_params(colors=INK2, labelsize=9)
    ax.yaxis.grid(True, color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)


def bar_chart(summary: pd.DataFrame, rho: float, path: Path) -> None:
    fig, axes = plt.subplots(1, len(DOCTORS), figsize=(10, 4.2), dpi=150, sharey=True)
    fig.patch.set_facecolor(SURFACE)
    x = np.arange(len(GROUPS))
    width = 0.38
    for ax, c in zip(axes, DOCTORS):
        _style(ax)
        sub = summary[(summary.doctors == c) & (~summary.overload) & (summary.rho.round(2) == rho)]
        for k, policy in enumerate(POLICIES):
            r = sub[sub.policy == policy].iloc[0]
            means = [r[f"{g}_median_mean"] for g, _ in GROUPS]
            err = np.array([[r[f"{g}_median_mean"] - r[f"{g}_median_lo"] for g, _ in GROUPS],
                            [r[f"{g}_median_hi"] - r[f"{g}_median_mean"] for g, _ in GROUPS]])
            offset = (k - 0.5) * (width + 0.02)  # small surface gap between the paired bars
            ax.bar(x + offset, means, width, color=COLORS[policy], label=policy, zorder=2)
            ax.errorbar(x + offset, means, yerr=err, fmt="none", ecolor=INK2, elinewidth=1, capsize=3, zorder=3)
        ax.set_xticks(x, [label for _, label in GROUPS], color=INK)
        ax.set_title(f"{c} doctors", fontsize=11, color=INK, loc="left")
    axes[0].set_ylabel("Median wait (min), mean of 20 seeds", color=INK2, fontsize=9)
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="upper right", ncol=2, frameon=False, fontsize=9, labelcolor=INK)
    fig.suptitle(f"Median wait by band, offered load ρ = {rho:.2f} (bars: 95% CI across seeds)",
                 fontsize=12, color=INK, x=0.01, ha="left")
    fig.tight_layout(rect=(0, 0, 1, 0.93))
    fig.savefig(path, facecolor=SURFACE)
    plt.close(fig)


def ecdf_chart(pooled: dict, cap: float, path: Path) -> None:
    rows = [(c, rho) for c in DOCTORS for rho in CHART_LOADS]
    fig, axes = plt.subplots(len(rows), len(GROUPS), figsize=(12, 2.4 * len(rows) + 0.6), dpi=150, sharex=True,
                             sharey=True)
    fig.patch.set_facecolor(SURFACE)
    # Always show the cap line: at these loads every wait ends well before it, which is the point.
    xmax = max(max(np.percentile(v, 99.5) for v in pooled.values() if v), cap * 1.15)
    for i, (c, rho) in enumerate(rows):
        for j, (key, label) in enumerate(GROUPS):
            ax = axes[i][j]
            _style(ax)
            ax.xaxis.grid(True, color=GRID, linewidth=0.8)
            for policy in POLICIES:
                w = np.sort(pooled.get((c, rho, policy, key), []))
                if w.size:
                    ax.step(np.r_[0, w], np.r_[0, np.arange(1, w.size + 1) / w.size], where="post",
                            color=COLORS[policy], linewidth=2, label=policy)
            ax.axvline(cap, color=INK2, linewidth=1, linestyle=(0, (4, 3)))
            ax.set_xlim(0, xmax)
            ax.set_ylim(0, 1.02)
            if i == 0:
                ax.set_title(label, fontsize=11, color=INK)
            if j == 0:
                ax.set_ylabel(f"{c} doctors, ρ {rho:.2f}\nshare waited ≤ x", fontsize=9, color=INK2)
            if i == len(rows) - 1:
                ax.set_xlabel("Wait (min)", fontsize=9, color=INK2)
    axes[0][0].text(cap - 2, 0.08, f"{cap:g}-min cap", fontsize=8, color=INK2, ha="right")
    handles, labels = axes[0][0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="upper right", ncol=2, frameon=False, fontsize=9, labelcolor=INK)
    fig.suptitle("Wait distribution (ECDF, all 20 seeds pooled)", fontsize=12, color=INK, x=0.01, ha="left")
    fig.tight_layout(rect=(0, 0, 1, 0.96))
    fig.savefig(path, facecolor=SURFACE)
    plt.close(fig)


# --- main --------------------------------------------------------------------------------------

def main() -> None:
    cfg = SimConfig.load()
    cap = cfg.queue.max_wait_minutes
    RESULTS.mkdir(exist_ok=True)
    print(f"Settings: bandPoints {dict(cfg.queue.band_points)}, agingRate {cfg.queue.aging_rate}, maxWait {cap}, "
          f"interleave {cfg.review_interleave}, reservation {cfg.reservation_minutes} min, consult {cfg.consult_mean}")
    t0 = time.perf_counter()
    df, pooled = run_all(cfg)
    df.to_csv(RESULTS / "per_seed.csv", index=False, float_format="%.4f")
    summary = summarize(df, cap)
    summary.to_csv(RESULTS / "summary.csv", index=False)
    rows = tradeoff_rows(df, summary)
    pd.DataFrame(rows).round(3).to_csv(RESULTS / "tradeoff.csv", index=False)

    lines = [
        "# Queue simulation tables (generated by run_sim.py; do not edit)",
        "",
        f"One department, arrivals for {cfg.arrival_window_min:g} min (registration window), doctors call until the "
        f"queue is empty. {SEEDS} seeds per scenario; both policies see the same patients per seed. Band mix "
        f"{'/'.join(f'{BAND_MIX[b] * 100:.0f}' for b in BANDS)}, {REVIEW_SHARE * 100:.0f}% returning review patients, "
        f"consult lognormal mean {cfg.consult_mean[NEW]:g} min new / {cfg.consult_mean[REVIEW]:g} min review, CV "
        f"{CONSULT_CV}. Settings from the server defaults: bandPoints {dict(cfg.queue.band_points)}, agingRate "
        f"{cfg.queue.aging_rate:g}/min, maxWaitMinutes {cap:g}, reviewInterleave {cfg.review_interleave}, "
        f"reviewReservationMinutes {cfg.reservation_minutes:g}.",
        "",
        "Waits in minutes from arrival (or review check-in) to the call. Cells: mean of the per-seed values "
        "[t-based 95% CI across seeds]. Offered load ρ = arrivals/h × mean consult / (60 × doctors).",
        "",
        "## Scenarios",
        *scenario_table(summary),
        "",
        "## Urgent-patient gain vs routine-patient cost (AROGYAflow − FIFO, paired by seed)",
        *tradeoff_table(rows),
        "",
        "## PRD §2.3 checks",
        *criteria_table(rows, summary, cap),
        "",
    ]
    for c in DOCTORS:
        lines += [f"## Wait by band, {c} doctors", *wait_table(summary, c), "",
                  f"## Routine maximum, cap and day end, {c} doctors", *cap_table(summary, c, cap), ""]
    (RESULTS / "tables.md").write_text("\n".join(lines))

    for rho in CHART_LOADS:
        bar_chart(summary, rho, RESULTS / f"wait_by_band_rho{int(round(rho * 100)):03d}.png")
    ecdf_chart(pooled, cap, RESULTS / "wait_distribution.png")
    print("\n".join(lines))
    print(f"Done in {time.perf_counter() - t0:.0f} s. Wrote per_seed.csv, summary.csv, tradeoff.csv, tables.md and charts "
          f"in {RESULTS}")


if __name__ == "__main__":
    main()

# Queue simulation (Prompt 14, PRD §25.1)

2026-11-21 · `npm run eval:queue` (about 2 s) · SimPy, 20 seeds per scenario

Generated tables: [`results/tables.md`](results/tables.md), with every scenario and every 95% CI. Per seed:
[`results/per_seed.csv`](results/per_seed.csv). Aggregates: [`results/summary.csv`](results/summary.csv) and
[`results/tradeoff.csv`](results/tradeoff.csv). Charts: [`wait_by_band_rho085.png`](results/wait_by_band_rho085.png),
[`wait_by_band_rho095.png`](results/wait_by_band_rho095.png) and [`wait_distribution.png`](results/wait_distribution.png).

## Headline
- **Urgent patients:** at every load up to ρ = 1.05, AROGYAflow cuts the urgent median wait by **52–92%**
  compared with FIFO, with 2 or 3 doctors. The §2.3 target is "at least 40% lower": **pass**.
- **Routine patients pay for it.** Their median wait goes up by about 2 min at ρ 0.85 and 5 min at ρ 0.95.
  Their p90 goes up by 7–8 min and 11–12 min. In relative terms, at ρ 0.85–1.05 that is **+55–82% on the median and +51–70% on
  the p90**.
- **Routine maximum:** under AROGYAflow it stays **within the 90-minute cap at normal load** in all 20 of 20
  seeds (worst 42 min at ρ 0.85). §2.3: **pass**. It also stays within the cap up to ρ 1.05 (worst 75 min).
- **Deep overload** is the PRD's literal 40–70 arrivals per hour, which is 1.5–2.7× what 2 doctors can see.
  Queue order can't create capacity there: 14–33% of patients would be called after 16:00. Worse, **the
  cap stops protecting urgent patients**. With 2 doctors at 55 or 70/h, the urgent median is the same as
  FIFO (−2% / +5%), so §2.3 **fails** in those scenarios (see "What this means").
- **Simulator = system:** `ordering.py` reproduced the real server functions on all 730 golden fixtures,
  exactly (same order and the same float scores). A port with an off-by-one in the cap, the interleave,
  the reservation or the token tie-break fails them.

## Method
- **One department, one session.** Patients arrive as a Poisson stream for 240 min. That window is
  Settings `opdOpenTime` 09:00 to `registrationCloseTime` 13:00, matching the PRD's 4-hour session. Doctors
  keep calling until the queue is empty, and calls after `opdCloseTime` (16:00) are counted.
- **Patients:**
  - 15% are returning review patients (reports-review check-in).
  - The rest are new, with bands Urgent / Priority / Routine = 15 / 35 / 50%.
  - Consult time is lognormal with mean Settings `defaultConsultMinutes` (5 min new, 2 min review) and a
    coefficient of variation of 0.5 (an assumption).
- **Doctors:**
  - 2 or 3 doctors share one queue, all on duty the whole session (no breaks).
  - Whenever a doctor is free and someone is waiting, the doctor calls. If several doctors are free, the
    one idle longest calls first.
  - Each doctor keeps their own "new since last review" counter, as on the server's roster.
- **AROGYAflow** = the §7 rules, with values read from Settings:
  - **§7.2 New lane:** score = band points (60 / 30 / 0) + 1 point per minute waited. Patients waiting
    ≥ 90 min go first, oldest first. Ties go to the earlier arrival, then the lower token.
  - **§7.3 Review lane:** oldest check-in first. Each review is reserved for its ordering doctor for
    30 min; that doctor is chosen at random among the c doctors.
  - **§7.5 Call next:** one review after every 3 new patients, or a review straight away when no new
    patient is waiting.
- **FIFO** = today's paper token: one queue, new and review together, called in arrival order.
- **Same values as the server:** `export_settings.ts` writes `settings.json` from
  `server/src/config/settingsDefaults.ts`, and the simulator reads only that file.
- **Golden cross-check:** `make_golden.ts` runs the real `computeNewLaneOrder`,
  `computeReviewLaneOrder`, `callableReviews` and `chooseNext` on the following fixtures:
  - 300 random New-lane sets (score ties, the cap boundary, equal arrivals, missing tokens, and two
    non-default Settings)
  - 150 review sets with reservations and mixed roster states
  - 200 chooseNext cases
  - 80 call sequences, with doctors taking turns while the clock moves on

  `tests/test_golden.py` demands identical output from `ordering.py`. `npm run test:eval` regenerates the
  fixtures from the current server code first.
- **Loads:** offered load ρ = arrivals/h × mean consult (4.55 min) / (60 × doctors).
  - ρ 0.70, 0.85, 0.95 and 1.05 → 18.5 / 22.4 / 25.1 / 27.7 arrivals/h with 2 doctors, and
    27.7 / 33.6 / 37.6 / 41.5 with 3 doctors.
  - Overload: 40, 55 and 70/h for both doctor counts.
- **Seeds and statistics:**
  - 20 seeds per scenario. For each seed, both policies get **the same patients** (arrivals, bands and
    consult times), so the comparison is paired.
  - Each figure is the mean over seeds of the per-seed statistic (median, p90, maximum or %), with a
    t-based 95% CI across seeds.
  - "% over 90 min" counts all patients, new and review.

## Results

### Urgent gain vs routine cost (minutes; mean of 20 seeds; Δ = AROGYAflow − FIFO, paired, [95% CI])
| Doctors | Load | Urgent median FIFO → AROGYAflow | Routine median FIFO → AROGYAflow | Routine p90 FIFO → AROGYAflow |
|---|---|---|---|---|
| 2 | ρ 0.70 | 1.8 → 0.9 (−52%) | 0.8 → 1.0 (Δ +0.1 [−0.1, 0.4], +18%) | 7.0 → 10.6 (Δ +3.6 [1.5, 5.7], +51%) |
| 2 | ρ 0.85 | 4.7 → 1.3 (−73%) | 3.8 → 5.8 (Δ +2.1 [0.7, 3.4], +55%) | 11.8 → 20.1 (Δ +8.3 [5.3, 11.3], +70%) |
| 2 | ρ 0.95 | 6.6 → 1.2 (−82%) | 7.0 → 11.7 (Δ +4.7 [2.1, 7.4], +67%) | 18.5 → 30.3 (Δ +11.7 [8.9, 14.6], +63%) |
| 2 | ρ 1.05 | 13.4 → 1.6 (−88%) | 13.7 → 24.6 (Δ +10.9 [6.8, 15.1], +80%) | 26.2 → 39.5 (Δ +13.3 [10.3, 16.3], +51%) |
| 3 | ρ 0.70 | 0.5 → 0.1 (−70%) | 0.6 → 0.6 (Δ +0.0 [−0.1, 0.1], +1%) | 4.4 → 6.2 (Δ +1.8 [0.6, 3.0], +41%) |
| 3 | ρ 0.85 | 2.9 → 0.6 (−78%) | 2.7 → 4.5 (Δ +1.7 [0.1, 3.3], +63%) | 11.3 → 18.5 (Δ +7.2 [4.6, 9.9], +64%) |
| 3 | ρ 0.95 | 6.4 → 0.8 (−88%) | 6.8 → 12.3 (Δ +5.5 [2.6, 8.5], +82%) | 17.1 → 27.9 (Δ +10.8 [7.5, 14.1], +64%) |
| 3 | ρ 1.05 | 13.3 → 1.1 (−92%) | 13.4 → 23.4 (Δ +10.1 [7.1, 13.1], +75%) | 23.7 → 39.5 (Δ +15.8 [13.3, 18.3], +67%) |
| 2 | 40/h | 60.8 → 11.4 (−81%) | 64.8 → 87.5 (Δ +22.7 [18.5, 26.9], +35%) | 111.4 → 117.9 (Δ +6.5 [3.4, 9.7], +6%) |
| 2 | 55/h | 128.5 → 126.3 (−2%) | 130.4 → 141.9 (Δ +11.5 [9.7, 13.3], +9%) | 236.0 → 240.8 (Δ +4.8 [3.6, 5.9], +2%) |
| 2 | 70/h | 185.4 → 194.6 (+5%) | 197.4 → 212.8 (Δ +15.4 [14.0, 16.7], +8%) | 346.8 → 350.7 (Δ +4.0 [3.2, 4.7], +1%) |
| 3 | 40/h | 9.4 → 1.0 (−89%) | 9.0 → 15.8 (Δ +6.8 [3.1, 10.5], +76%) | 17.4 → 28.3 (Δ +10.9 [8.2, 13.6], +63%) |
| 3 | 55/h | 47.8 → 4.8 (−90%) | 45.0 → 74.5 (Δ +29.5 [25.9, 33.1], +66%) | 89.9 → 100.3 (Δ +10.4 [7.5, 13.4], +12%) |
| 3 | 70/h | 90.6 → 57.9 (−36%) | 87.5 → 106.8 (Δ +19.4 [14.0, 24.7], +22%) | 162.0 → 165.3 (Δ +3.3 [2.5, 4.2], +2%) |

At ρ 0.70 the routine median barely moves: its CI includes 0. Every other routine change in the table is
an increase whose CI excludes 0.

### Cap, reviews and day end (AROGYAflow; FIFO in brackets)
| Doctors | Load | Routine max, mean of seeds (worst seed) | % of patients > 90 min | Review median | % called after 16:00 |
|---|---|---|---|---|---|
| 2 | ρ 0.85 | 26.4 (41.6) [FIFO 15.1 (23.2)] | 0 [0] | 2.4 [3.7] | 0 [0] |
| 2 | ρ 0.95 | 38.5 (59.2) [23.8 (49.1)] | 0 [0] | 5.8 [6.7] | 0 [0] |
| 2 | ρ 1.05 | 45.4 (75.2) [32.0 (60.4)] | 0 [0] | 9.6 [12.4] | 0 [0] |
| 2 | 40/h | 129.5 (179.3) [126.0 (179.3)] | 33.4 [26.5] | 21.4 [61.9] | 0 [0] |
| 2 | 70/h | 385.0 (453.8) [384.5 (452.4)] | 74.7 [76.5] | 66.8 [189.0] | 29.8 [32.7] |
| 3 | ρ 0.85 | 24.8 (40.2) [15.2 (24.5)] | 0 [0] | 3.6 [3.2] | 0 [0] |
| 3 | ρ 0.95 | 33.1 (58.3) [22.0 (41.9)] | 0 [0] | 4.7 [5.7] | 0 [0] |
| 3 | 55/h | 106.8 (174.7) [100.9 (176.8)] | 20.1 [11.2] | 16.2 [47.3] | 0 [0] |

The per-band medians and p90s for every scenario are in `results/tables.md`.

### PRD §2.3
| Criterion | Result |
|---|---|
| Urgent-band median wait vs FIFO at least 40% lower | **Pass** at every load up to ρ 1.05 (52–92%) and at 40/h (81%, 89%), with 2 and 3 doctors. **Fail** in deep overload: 2 doctors at 55/h (2%) and 70/h (−5%); 3 doctors at 70/h (36%). |
| Routine-band maximum wait within the 90-minute cap at normal load (ρ ≤ 0.85) | **Pass**: 20 of 20 seeds, worst 41.6 min (2 doctors) and 40.2 min (3 doctors). |

## What this means (plain words)
- **For urgent patients, the system works as designed.** At realistic loads an urgent patient is called
  in about a minute (median), where FIFO makes them wait 3–13 min (ρ 0.85–1.05). The p90 falls from
  10–25 min to 2.5–4 min.
- **Routine patients pay for that, and the price is real but bounded.** At a busy but sustainable load
  (ρ 0.85), the typical routine patient waits about 2 min longer, and the slowest tenth about 7–8 min
  longer. At ρ 0.95 it is about 5 min and 11–12 min longer. In percentages that is +55–82% on the median,
  because the FIFO waits are short. The cap holds: no routine patient waited longer than 75.2 min at any load
  up to ρ 1.05. The panel should see both sides; the trade-off table above has them side by side.
- **Review patients mostly gain.** Under FIFO they queue behind everybody. With the 3:1 interleave they get
  1 call in 4 while they are only 15% of arrivals. At light loads, the 30-minute reservation for their own
  doctor costs them about a minute (0.4–1.1 → 1.4–1.9 min median).
- **The cap is a promise to routine patients, and in deep overload it overrides the bands.** §7.2 puts
  every patient who has waited ≥ 90 min ahead of everyone, Urgent included. Once the backlog is full of
  such patients (2 doctors at 55–70/h), a new urgent patient effectively waits until they are capped too,
  so the order becomes FIFO for everyone. No ordering rule can fix 2–3× more patients than doctors can see.
  In such a session 14–33% of patients are still waiting at 16:00. The real fix is capacity: more doctors,
  or capping registrations.
- **A possible PRD change (a question, not done here):** let URGENT patients stay ahead of capped
  Priority/Routine patients, for example "capped first, except Urgent". That would keep the urgent gain in
  overload at the cost of the cap promise. It is a policy choice for the PRD; the simulator could test it
  by changing one comparator.

## Assumptions and limits
- **Single department.** No referrals between departments (§7.6), and no shared doctors.
- **No no-shows, missed calls or rejoins** (§7.4). No doctor breaks or off-duty changes (§7.8), and no
  "call specific patient". Every doctor is on duty the whole session.
- **Synthetic arrivals.** Poisson at a constant rate. Real OPDs have a morning peak, which would push the
  middle of the session above the average load. Band mix, review share and consult CV are assumptions,
  not hospital data.
- **Consult time only.** There is no walking time between the call and the room, and no time for staff to
  register or triage.
- **Patients keep waiting.** Nobody leaves the queue. In the overload rows, patients called after 16:00
  would in reality be closed as "not seen" at day end (§6 T16), so their true outcome is worse than a long
  wait.
- **Reservations follow the rules, not people.** The preferred doctor is random among the doctors, and
  the reservation always runs for the full 30 min. Nobody calls a review out of turn.
- **20 seeds.** Urgent patients are 15% of new arrivals, so some 2-doctor, low-load seeds have about 10
  urgent patients and their medians are noisy (see the CIs). The percentage reductions at ρ 0.70 rest on
  waits of 1–2 min.

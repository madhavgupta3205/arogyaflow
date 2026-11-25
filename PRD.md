# AROGYAflow — Product Requirements Document (Tentative v0.1)

**Status:** Draft for review · **Date:** 1 Nov 2026 · **Final evaluation:** 29 Nov 2026
**Official project title (fixed):** *An Advanced Hybrid CNN Transformer Based Framework for Multi Modal Medical Image Fusion and Integrated AI Assisted Clinical Triage*
**Institute:** CSE Department, Thapar Institute of Engineering & Technology, Patiala · CPG No. 107
**Build team:** 1 developer + Claude (Claude Code for implementation)

> The one open decision left is in §28 (Q5). Everything else is decided for v0.1 and can be changed on review.

---

## Table of contents

1. Overview
2. Goals, non-goals and success criteria
3. Assumptions and constraints
4. Users, roles and permissions
5. The demo hospital (departments, rooms, doctors, roster)
6. Visit lifecycle (statuses and transitions)
7. Queues and calling rules
8. AI Component 1 — Symptom triage
8A. AI Component 1b — LLM case history summary (doctor)
9. Tests and diagnostics
10. AI Component 2 — Medical image fusion
11. Screens (all five, in detail)
12. Token, slip and patient link
13. Transparency and fairness design ("no black box")
14. Languages and voice announcements
15. Real-time updates
16. Data model
17. API specification
18. Configuration (all tunable values)
19. Demo mode (live simulator)
20. Audit log and fairness statistics
21. Edge cases and how each is handled
22. Non-functional requirements
23. Tech stack and repository structure
24. Seed data
25. Evaluation and evidence for the panel
26. Build plan and milestones
27. Out of scope / future work
28. Open questions
29. Risks and mitigations
30. Acceptance criteria (master checklist)
31. Glossary

---

## 1. Overview

### 1.1 Problem
Large Indian government hospital OPDs (Outpatient Departments) handle thousands of patients a day. AIIMS Delhi alone averages 14,000–15,000 OPD patients per day. Three problems hurt most:

1. **Strict first-come-first-served waiting.** A patient with a serious complaint waits behind routine cases because tokens are called only in arrival order.
2. **The return trip.** Patients sent for tests come back (same day or days later) and queue again alongside brand-new patients.
3. **Uncertainty and confusion.** Patients don't know how long they'll wait, where to go next, or why someone was called before them.

Registration queues are already being solved nationally by ABDM's ABHA "Scan & Share" (QR-based instant OPD tokens). **AROGYAflow focuses on what happens after the token.**

### 1.2 Product summary
AROGYAflow is a web-based OPD workflow system for a single hospital that:
- Assesses urgency at registration using AI-assisted triage (keywords + local LLM + transparent rules), always confirmed by staff.
- Maintains a fair, explainable priority queue per department (urgency + waiting time + maximum-wait guarantee).
- Lets any free doctor in a department call the next patient, with rooms assigned at call time.
- Runs a closed test loop: doctor orders tests → technician uploads results → patient returns into a dedicated Review lane.
- Shows doctors an AI-fused MRI + PET image (with the originals) for neurology review cases.
- Keeps patients informed through a printed slip, a phone page (QR, no login) and a waiting-hall TV board with voice announcements in English and Hindi.

### 1.3 Pitch line
*"ABDM got patients a token in minutes. AROGYAflow handles what happens after the token: who gets seen first, and how patients returning with reports don't wait all over again."*

### 1.4 Framing for the final panel
- The mid-sem panel advised reducing scope. The full architecture from earlier evaluations remains the **vision**; v0.1 builds the **core loop end-to-end**, with the remaining modules shown as Phase 2.
- AI is decision support only. Staff confirm urgency; doctors make all clinical decisions.

---

## 2. Goals, non-goals and success criteria

### 2.1 Goals
| # | Goal |
|---|---|
| G1 | Urgent patients are seen sooner than under first-come-first-served, without anyone waiting unfairly long. |
| G2 | Returning patients with reports do not re-enter the general queue. |
| G3 | Every priority decision is explainable (reasons shown) and confirmable by a human. |
| G4 | Patients always know their status, estimated wait and next destination. |
| G5 | Demonstrate both AI components from the project title: clinical triage and multimodal image fusion. |
| G6 | Produce real, reproducible evidence (simulation, triage validation, fusion metrics). |

### 2.2 Non-goals (v0.1)
Appointments/online booking, billing, pharmacy, SMS/email, admin panel, privacy/consent features, emergency department module, multi-hospital support, DICOM handling, real hospital integration, regulatory compliance.

### 2.3 Success criteria (measurable)
| Metric | Target |
|---|---|
| Urgent-band median wait vs. FIFO (simulation) | At least 40% lower |
| Routine-band maximum wait (simulation) | Within the 90-minute cap at normal load |
| Red-flag detection on the 30-case test set | 100% of doctor-labelled red flags caught |
| Triage band agreement with doctor labels | ≥ 75% |
| Same band across English / Hinglish / Hindi phrasings | ≥ 80% of cases |
| Triage response time | ≤ 3 s typical; hard fallback at 6 s |
| Call next → TV/patient page update | ≤ 1 s |
| Fusion model vs. averaging baseline | Better on at least 3 of 4 reported metrics (met with the §10.4 background mask, which was chosen after the raw scores; raw: 2 of 4 — both reported) |
| End-to-end demo | All flows in §6 run live without manual DB edits |

---

## 3. Assumptions and constraints

- Academic prototype; one fictional hospital ("AROGYA District Hospital"); all data is fake/seeded or from public datasets.
- Runs on the developer's **Mac (Apple Silicon)**. Phones/TV access it over the same Wi-Fi via the Mac's local IP.
- **No paid services.** LLM runs locally via **Ollama**. Fusion runs locally (Apple MPS/CPU); Google Colab is a fallback for heavy runs.
- Privacy/consent features are intentionally skipped for v0.1 (academic project). Basic login with roles exists for realism.
- Single OPD session per day (configurable hours). Time zone: Asia/Kolkata (IST).
- Browser: latest Chrome (desktop + Android). Safari support best-effort.
- Clinical rules in this document are placeholders to be reviewed by a doctor during evaluation (§25.2).

---

## 4. Users, roles and permissions

### 4.1 Players
| Player | Uses | Logs in? |
|---|---|---|
| Registration staff | Staff Desk | Yes (role `STAFF`) |
| Doctor | Doctor View | Yes (role `DOCTOR`) |
| Diagnostics technician (lab + radiology) | Diagnostics Desk | Yes (role `TECHNICIAN`) |
| Patient / attendant | Patient Page (via QR) | No (unguessable link) |
| Waiting hall (public) | TV Board | No (public display) |

### 4.2 Permission matrix
| Action | STAFF | DOCTOR | TECHNICIAN | Public |
|---|---|---|---|---|
| Register patient, run triage, confirm band | ✅ | – | – | – |
| Redirect to Emergency / keep in OPD | ✅ | – | – | – |
| Change band (with reason) | ✅ | ✅ | – | – |
| Check in returning patient for review | ✅ | – | – | – |
| Rejoin missed patient | ✅ | – | – | – |
| Edit roster (room, status) | ✅ | own status only | – | – |
| Call next / call specific patient (with reason) | – | ✅ | – | – |
| Start consult, complete, order tests, refer, mark not here | – | ✅ | – | – |
| View patient history | – | ✅ | – | – |
| View test worklists, upload results | – | – | ✅ | – |
| View fairness stats, audit log | ✅ | read-only (own dept) | – | – |
| Demo mode controls | ✅ | – | – | – |
| View own visit status | – | – | – | ✅ (own link) |
| View TV board | – | – | – | ✅ |

---

## 5. The demo hospital

### 5.1 Departments
| Code | Department | Notes |
|---|---|---|
| `M` | General Medicine | Highest volume |
| `O` | Orthopaedics | Injuries, joints, back |
| `N` | Neurology | Headache, seizures, stroke follow-ups; **fusion cases** |

### 5.2 Rooms and places
| Room ID | Name | Type | Department | Floor |
|---|---|---|---|---|
| G-REG | Registration Desk | REGISTRATION | – | Ground |
| G-WAIT | Waiting Hall (TV) | WAITING | – | Ground |
| E-1 | Emergency | EMERGENCY | – | Ground |
| 101 | Room 101 | CONSULT | M | Ground |
| 102 | Room 102 | CONSULT | M | Ground |
| 103 | Room 103 | CONSULT | M | Ground |
| 201 | Room 201 | CONSULT | O | First |
| 202 | Room 202 | CONSULT | O | First |
| 301 | Room 301 | CONSULT | N | First |
| L-1 | Sample Collection Lab | LAB | – | Ground |
| R-1 | Radiology – X-ray | RADIOLOGY | – | Ground |
| R-2 | Radiology – CT/MRI | RADIOLOGY | – | Ground |
| R-3 | Radiology – PET | RADIOLOGY | – | First |

A room with several doctor tables is modelled as separate rooms (e.g. `102-A`, `102-B`).

### 5.3 Doctors
| Doctor | Department |
|---|---|
| Dr. Anil Sharma | M |
| Dr. Harpreet Kaur | M |
| Dr. Rajeev Singh | M |
| Dr. Simran Gill | O |
| Dr. Vikram Verma | O |
| Dr. Neha Mehta | N |

### 5.4 Daily roster
- A roster entry maps **doctor → room → date** with a status.
- Doctor status values: `AVAILABLE`, `BUSY` (has an active patient; set automatically), `BREAK`, `OFF_DUTY`.
- The seed script creates today's roster on server start if none exists (default mapping: Sharma→101, Kaur→102, Singh→103, Gill→201, Verma→202, Mehta→301; all `AVAILABLE`).
- Staff can change a doctor's room and status. Doctors can toggle their own `AVAILABLE` / `BREAK` / `OFF_DUTY`.
- A doctor not on today's roster, or `OFF_DUTY`, cannot call patients.
- When a doctor goes `OFF_DUTY`, their personal review entries move to the department review pool (§7.3).

### 5.5 Real-world behaviour modelled vs. simplified
| Real OPD behaviour | v0.1 handling |
|---|---|
| Departments run as "units" on fixed days | Simplified to "who is on duty today" (roster) |
| Junior residents screen, consultants see complex cases | Out of scope (future "Escalate to consultant") |
| Separate counters (women, seniors, divyang, old patients) | Inspires visible lanes; age ≥ 65 gets minimum Priority band |
| Short consults; tests written on slip | Doctor orders tests in system |
| Blood reports same day/next day; MRI may take days–weeks | Review valid for 7 days (configurable) |
| Returning patients re-queue with new ones | Dedicated Review lane |
| Referrals to other departments | One-click referral keeping original arrival time |
| Token displays + loud calling | TV board + voice announcements |
| Most patients come with an attendant | Patient link works on any phone, no login |

---

## 6. Visit lifecycle

### 6.1 Concepts
- A **Patient** is a person (identified by phone number + name).
- A **Visit** is one episode in one department, from registration to outcome. It carries the status, lane, band, token and all clinical notes. A referral creates a **new visit** in the target department.
- A **lane** is either `NEW` or `REVIEW`.

### 6.2 Statuses
| Status | Meaning | Lane |
|---|---|---|
| `WAITING` | In the queue, not yet called | NEW or REVIEW |
| `CALLED` | Called to a room, not yet in consult | NEW or REVIEW |
| `IN_CONSULT` | With the doctor | NEW or REVIEW |
| `MISSED` | Called but didn't arrive; in Missed list | NEW or REVIEW |
| `TESTS_PENDING` | Doctor ordered tests; at least one not done | – |
| `REPORTS_READY` | All ordered tests done; patient must check in | – |
| `COMPLETED` | Visit finished (see outcome) | – |

**Outcome** (set when `COMPLETED`): `TREATED`, `REFERRED`, `EMERGENCY`, `NO_SHOW`, `EXPIRED`, `NOT_SEEN_DAY_END`.

> "Review waiting" is `WAITING` with `lane = REVIEW`. This keeps one status machine for both lanes.

### 6.3 Transitions
| # | From | To | Trigger (who) | Side effects |
|---|---|---|---|---|
| T1 | (none) | `WAITING` (NEW) | Staff confirms triage band (STAFF) | Token generated; slip printable; `arrivalAt = now` |
| T2 | (none) | `COMPLETED` / `EMERGENCY` | Staff confirms red-flag redirect (STAFF) | No OPD token; record kept; staff sees "Send to E-1" |
| T3 | `WAITING` | `CALLED` | Call next / call specific (DOCTOR) | Room assigned; TV + voice; patient page alert; doctor → `BUSY` |
| T4 | `CALLED` | `IN_CONSULT` | Start consult (DOCTOR) | `consultStartAt = now` |
| T5 | `CALLED` | `MISSED` | Not here (DOCTOR) | `missedAt = now`; doctor freed |
| T6 | `MISSED` | `WAITING` | Rejoin within 30 min (STAFF) | Placed after next 2 patients (§7.4); `rejoinCount += 1` |
| T7 | `MISSED` | `COMPLETED` / `NO_SHOW` | 30 min elapsed, or second miss (system) | – |
| T8 | `IN_CONSULT` | `COMPLETED` / `TREATED` | Complete (DOCTOR) | Consult duration recorded; doctor freed |
| T9 | `IN_CONSULT` | `TESTS_PENDING` | Order tests (DOCTOR) | TestOrders created; patient page shows destinations; `reviewValidUntil = now + 7 days`; `preferredDoctorId = this doctor` |
| T10 | `IN_CONSULT` | `COMPLETED` / `REFERRED` | Refer (DOCTOR) | New visit in target dept (§7.6) |
| T11 | `TESTS_PENDING` | `REPORTS_READY` | Last test result uploaded (system, after TECHNICIAN upload) | Patient page: "Reports ready, check in at desk" |
| T12 | `REPORTS_READY` | `WAITING` (REVIEW) | Check in (STAFF) | Review token generated; `arrivalAt = now`; preferred-doctor window starts (§7.3) |
| T13 | `REPORTS_READY` / `TESTS_PENDING` | `COMPLETED` / `EXPIRED` | `reviewValidUntil` passed (system) | Patient must register fresh (Follow-up tag suggested) |
| T14 | `WAITING` (REVIEW) | `CALLED` → `IN_CONSULT` | As T3/T4 (DOCTOR) | – |
| T15 | `IN_CONSULT` (REVIEW) | `COMPLETED` / `TREATED`, or `TESTS_PENDING`, or `REFERRED` | Doctor action | Ordering more tests repeats the loop |
| T16 | `WAITING` / `CALLED` (NEW lane) | `COMPLETED` / `NOT_SEEN_DAY_END` | OPD close time (system) | Counted in stats |

`REPORTS_READY` and `TESTS_PENDING` visits **do not** expire at day end; only after `reviewValidUntil`.

### 6.4 End-to-end demo story (reference flow)
1. **Ramesh, 58** — staff tap *Chest pain*, type "pasina aa raha hai". Red flag → banner → staff click *Sent to Emergency* (T2).
2. **Sunita, 34** — fever 3 days → Routine → token `M-043`; she scans the QR and sees ~25–40 min.
3. **Dr. Kaur (102)** clicks *Call next* → TV shows and announces "M-043 → Room 102" → Sunita's phone alerts (T3). Consult → *Complete* (T8).
4. **Gurpreet, 45, Neurology** — seizures → Priority → called by Dr. Mehta → *Order tests: MRI + PET* (T9). Patient page: "Go to R-2 (MRI), then R-3 (PET)".
5. **Technician** uploads MRI and PET images → fusion runs automatically → all tests done → `REPORTS_READY` (T11).
6. **Next morning** Gurpreet checks in at the desk → review token `NR-002` → Review lane (T12). Dr. Mehta's next *Call next* (after 3 new patients, or immediately if the New lane is empty) picks the review. Review screen shows MRI | PET | Fused with blend slider → *Complete* (T15).
7. **Referral example:** a Medicine patient with numbness is referred to Neurology → new visit `N-0xx` keeps the original arrival time.
8. **Missed example:** a patient doesn't come within ~3 min → *Not here* → Missed list → staff *Rejoin* 10 min later → placed after the next 2 patients.

---

## 7. Queues and calling rules

### 7.1 Queues at a glance
| Queue | Contains | Order rule | Who pulls | Shown on |
|---|---|---|---|---|
| New lane (per dept) | `WAITING`, lane NEW | §7.2 | Any on-duty doctor of the dept | TV, Staff, Doctor |
| Review lane (per dept, with personal reservation) | `WAITING`, lane REVIEW | Check-in time (oldest first) | Preferred doctor first (§7.3) | TV, Staff, Doctor |
| Missed list (per dept) | `MISSED` | Missed time | Staff rejoin | Staff |
| Lab worklist | TestOrders `ORDERED`, location L-1 | §9.4 | Technician | Diagnostics |
| Radiology worklist | TestOrders `ORDERED`, location R-* | §9.4 | Technician | Diagnostics |
| Emergency handoff | Visits with outcome `EMERGENCY` (today) | Time | – (record) | Staff |

All "queues" are **queries on the Visit/TestOrder collections**, not separate data structures.

### 7.2 New lane priority
```
bandPoints   = { URGENT: 60, PRIORITY: 30, ROUTINE: 0 }       (configurable)
waitMinutes  = (now − arrivalAt) in minutes
score        = bandPoints[band] + waitMinutes × agingRate     (agingRate = 1.0, configurable)
capped       = waitMinutes ≥ maxWaitMinutes                   (maxWaitMinutes = 90, configurable)

Sort order:
  1. Rejoined patients are inserted per §7.4 (applied after sorting)
  2. capped = true first, oldest arrivalAt first
  3. then score, highest first
  4. tie → earlier arrivalAt → lower token number
```
- Scores are **computed at query time**, never stored. No background job is needed for aging.
- Because all patients age at the same rate, sorting by `bandPoints − arrivalMinute` gives the same order. Mention to the panel: a heap keyed on this value scales to thousands of patients; v0.1 sorts per request (queues are < 200).
- **Worked example (11:00 AM):** A Routine since 10:00 → 60; B Urgent since 10:50 → 70; C Priority since 10:40 → 50. Order: B, A, C.

### 7.3 Review lane and preferred doctor
- On check-in (T12), if the ordering doctor (`preferredDoctorId`) is on today's roster and not `OFF_DUTY`, the review is **reserved for that doctor for 30 minutes** (`reviewReservedUntil`, configurable).
- During the reservation only the preferred doctor can call it. After it ends, or if the preferred doctor is absent/off duty, **any doctor of the department** can call it.
- If the preferred doctor goes `OFF_DUTY`, their reservations end immediately.
- Order within the Review lane: oldest `arrivalAt` (check-in time) first.

### 7.4 Missed list and rejoin
- Doctor taps *Not here* on a `CALLED` patient. The UI shows a timer since call; no forced minimum.
- Visit → `MISSED`, appears in the Missed list with time remaining (30 min, configurable).
- Staff *Rejoin* within the window → `WAITING`, same lane, same token, `rejoinPosition = 2`: the patient is inserted after the first 2 patients of the computed order (or at the end if fewer).
- Maximum 1 rejoin per visit (configurable). A second miss, or window expiry → `COMPLETED` / `NO_SHOW`.

### 7.5 Call next algorithm (per doctor)
```
callNext(doctor):
  require doctor on roster today, status AVAILABLE, no active (CALLED/IN_CONSULT) visit
  reviews = callable reviews for doctor (reserved to them, or unreserved in dept), oldest first
  news    = New lane of doctor's dept, sorted per §7.2

  if reviews not empty and (doctor.newSinceReview ≥ reviewInterleave OR news empty):
        pick = reviews[0];  doctor.newSinceReview = 0
  else if news not empty:
        pick = news[0];     doctor.newSinceReview += 1
  else:
        return "No patients waiting"

  atomically: update visit where _id = pick and status = WAITING
              set status = CALLED, doctorId, roomId, calledAt = now
  if update matched 0 docs (claimed by another doctor): retry with next candidate
  set doctor status BUSY; emit events; write audit entry
```
- `reviewInterleave = 3` (configurable): 1 review after every 3 new patients.
- **Call specific patient:** a doctor may pick any `WAITING` patient in their dept from the list; requires a reason (free text, min 5 chars); audited; does not change `newSinceReview`.

### 7.6 Referral
- During consult, doctor chooses *Refer* → target department (≠ current) + note.
- Current visit → `COMPLETED` / `REFERRED`.
- New visit created in target dept: `lane = NEW`, `status = WAITING`, **`arrivalAt` = original visit's `arrivalAt`** (keeps waiting credit), band = doctor-selected (defaults to the original band), `tags` include `REFERRAL`, `referredFromVisitId` set, new token from the target dept's daily sequence.
- Patient page switches to the new visit automatically (same public link follows the chain).
- If the target dept has no doctor on duty, the referral is still created and staff see a warning.

### 7.7 Estimated wait
```
ahead          = number of patients before this one in the computed order (same lane)
activeDoctors  = dept doctors with status AVAILABLE or BUSY (min 1)
avgConsult     = mean of last 10 consult durations in this dept & lane
                 (default 5 min NEW, 2 min REVIEW; clamp 2–15 min)
estimate       = ceil(ahead × avgConsult / activeDoctors)
displayRange   = [round5(estimate × 0.8), round5(estimate × 1.3)]  → "20–35 min"
ahead = 0      → "You are next"
```
Consult duration = `consultStartAt` → time of complete/order tests/refer.

### 7.8 Doctor break / all doctors unavailable
- Doctors on `BREAK` cannot call; their queue stays intact.
- If every doctor in a dept is on break/off duty, the TV shows "Doctors on break — your place is safe" for that dept and estimates show "Paused".

---

## 8. AI Component 1 — Symptom triage

### 8.1 Purpose
Suggest an urgency band with plain-language reasons at registration. **The AI never assigns a band without staff confirmation, and never makes clinical decisions.**

### 8.2 Inputs (Staff Desk form)
| Field | Type | Required |
|---|---|---|
| Name | text | ✅ |
| Age | integer 0–120 | ✅ |
| Gender | Male / Female / Other | ✅ |
| Phone | 10-digit | ✅ (used to find returning patients) |
| Department | M / O / N | ✅ (staff choose; system may suggest) |
| Symptom chips | multi-select (§8.3) | at least 1 chip **or** free text |
| Free text | any language, ≤ 500 chars | optional |
| Duration | `<1 day`, `1–3 days`, `4–7 days`, `>1 week` | ✅ |
| Self-reported severity | Mild / Moderate / Severe | ✅ |
| Follow-up | checkbox (auto-ticked if a completed visit exists in the same dept within 60 days) | optional |

### 8.3 Symptom chips (canonical list)
Fever · Cough · Cold/Sore throat · Chest pain · Breathlessness · Headache · Dizziness · Fainting · Seizure/Fits · Weakness one side · Slurred speech/Face droop · Numbness/Tingling · Stomach pain · Vomiting · Diarrhoea · Injury/Fall · Head injury · Joint pain · Back pain · Swelling · Suspected fracture · Bleeding · Burn · Skin rash · Urinary problem · Pregnancy-related · Poisoning · Animal/Snake bite · Self-harm thoughts · Other

Each chip has an English label, a Hindi label and a canonical key (e.g. `CHEST_PAIN`).

### 8.4 Pipeline
```
1. keywordCheck(chips, freeText)       → keywordSymptoms[], keywordRedFlags[]   (always runs, pure JS)
2. llmExtract(freeText)  [only if free text present]
       Ollama, temperature 0, JSON-schema output, timeout 6 s
       → { symptoms[], duration_days, severity, red_flags[], language, summary_en }
3. validate LLM JSON with schema; on invalid/timeout/error → llmStatus = FAILED (ignore LLM)
4. merge:
       symptoms  = chips ∪ keywordSymptoms ∪ llm.symptoms
       redFlags  = keywordRedFlags ∪ llm.red_flags        (either source can raise a red flag)
5. rules(symptoms, redFlags, age, duration, severity) → band + reasons[]
6. confidence (§8.8)
7. return suggestion to Staff Desk → staff confirm or change
```
**The LLM never outputs a band.** It only extracts structured symptoms; deterministic rules decide the band. This keeps decisions explainable and reproducible.

### 8.5 Red-flag keywords (initial set; English, Hinglish, Hindi)
| Red flag key | Trigger (chip and/or keywords) |
|---|---|
| `CARDIAC` | Chest pain + (sweating / pasina / पसीना / breathlessness / left arm pain / jaw pain) |
| `RESPIRATORY` | Breathlessness + Severe, or "saans nahi aa rahi", "can't breathe", "साँस नहीं" |
| `STROKE` | Weakness one side, Slurred speech/Face droop, "lakwa", "लकवा", "muh tedha" |
| `UNCONSCIOUS` | "unconscious", "behosh", "बेहोश", "not responding" |
| `ACTIVE_SEIZURE` | Seizure + ("abhi", "ongoing", "still", "रुक नहीं रहा") |
| `SEVERE_BLEEDING` | Bleeding + Severe, "khoon band nahi", "heavy bleeding" |
| `SEVERE_BURN` | Burn + Severe |
| `PREGNANCY_DANGER` | Pregnancy-related + (bleeding / severe pain / fits) |
| `POISONING` | Poisoning chip, "zeher", "ज़हर", "poison" |
| `BITE` | Animal/Snake bite chip, "saanp", "साँप" |
| `HEAD_INJURY_SEVERE` | Head injury + (vomiting / unconscious / fainting) |
| `SELF_HARM` | Self-harm thoughts chip or equivalent keywords |

Keyword matching is case-insensitive, handles Devanagari and common romanised spellings, and is maintained in a single config file (`triage/keywords.ts`).

### 8.6 Band rules (applied if no red flag)
Evaluated top-down; first match sets the band; age modifier applied last.

| Band | Rule | Reason text example |
|---|---|---|
| URGENT | Chest pain (any) and age ≥ 40 | "Chest pain, age ≥ 40" |
| URGENT | Breathlessness (Moderate) | "Breathlessness" |
| URGENT | Fainting today, or Seizure (not ongoing) | "Fainting / seizure reported" |
| URGENT | Head injury (without severe signs) | "Head injury" |
| URGENT | Fever and age < 5 | "Fever in young child" |
| URGENT | Fever > 5 days and age ≥ 65 | "Prolonged fever, age ≥ 65" |
| URGENT | Severity = Severe (any symptom) | "Severe symptoms reported" |
| URGENT | Vomiting or Diarrhoea with Severe or with Weakness | "Possible dehydration" |
| PRIORITY | Fever 1–7 days | "Fever" |
| PRIORITY | Suspected fracture, Swelling after injury, Injury/Fall | "Injury" |
| PRIORITY | Dizziness, Numbness/Tingling | "Neurological symptom" |
| PRIORITY | Severity = Moderate | "Moderate symptoms" |
| PRIORITY | Pregnancy-related (no danger signs) | "Pregnancy-related" |
| ROUTINE | Everything else (cold, cough < 1 week, chronic joint/back pain, rash, refills, follow-ups) | "No urgency signs" |
| Modifier | Age ≥ 65 → band at least PRIORITY | "Age ≥ 65" |

Rules live in `triage/rules.ts` as data (array of rule objects) so they can be reviewed and edited without touching logic.

### 8.7 LLM contract (Ollama)
- Endpoint: `POST http://localhost:11434/api/chat`
- Model: **`llama3.2:3b`** with the `vocab` prompt (chosen by the Week 1 benchmark, `npm run bench:triage`, `eval/triage_eval/results/REPORT.md`; candidates were `llama3.2:3b`, `qwen2.5:3b`, `phi3:mini` — `qwen2.5:7b` does not fit the 8 GB Mac). Rule: within the latency limits, the LLM's own red-flag recall first, then pipeline symptom accuracy.
- Options: `temperature: 0`, `format: <JSON schema>`, `keep_alive: 30m`; warm-up call on server start.
- System prompt includes: role ("extract symptoms, do not diagnose"), the canonical symptom keys and red-flag keys, and 6 few-shot examples (2 English, 2 Hinglish, 2 Hindi).
- Output schema:
```json
{
  "symptoms":      ["CHEST_PAIN", "SWEATING"],
  "duration_days": 0.1,
  "severity":      "mild | moderate | severe | unknown",
  "red_flags":     ["CARDIAC"],
  "language":      "en | hi | hinglish | pa | other",
  "summary_en":    "Chest pain with sweating for 2 hours"
}
```
- Unknown keys are dropped; values outside the enums are discarded; validation via `zod`.
- `summary_en` (≤ 20 words) prefills the doctor's chief complaint.

### 8.8 Confidence
| Level | Condition | Staff Desk behaviour |
|---|---|---|
| HIGH | LLM succeeded and its symptoms overlap chips/keywords, **or** no free text and ≥ 1 chip | Suggested band preselected |
| MEDIUM | LLM succeeded but found symptoms not covered by chips/keywords (or vice versa) | Preselected, amber hint "Check symptoms" |
| LOW | Free text present but LLM failed and no keyword hit, **or** no recognised symptom | **No preselection**; "Nurse please check" flag; staff must choose |

### 8.9 Staff confirmation
- Red flag: full-width red banner listing the red flags and reasons. Buttons: **Sent to Emergency (E-1)** → T2; or **Not an emergency — keep in OPD** → requires reason; band defaults to URGENT.
- Otherwise: band selector (3 buttons) with reasons; changing the suggested band requires a reason (dropdown: "Observed condition", "Patient clarified", "Clinical judgement", "Other" + text).
- Confirm → token generated.
- Stored on the visit: suggested band, final band, reasons, confidence, red flags, `llmStatus` (`OK` / `FAILED` / `SKIPPED`), raw LLM JSON, `changedByStaff` flag.

### 8.10 Performance
Keyword + rules < 50 ms. LLM typical ≤ 3 s; hard timeout 6 s, then fallback. A token is never blocked by the LLM.

---

## 8A. AI Component 1b — LLM case history summary (doctor)

> Moved **into scope** from §27 (it was "LLM patient case summary" in future work). It restores the *Patient Case Summarization* feature pitched in the mid-sem report. This section is self-contained: every addition it needs in other sections (data model, API, config, edge cases, acceptance criteria) is listed here in §8A.12 rather than edited into those sections.

> **v0.1 scope (approved 2026-11-23):** v0.1 ships only the **structured, code-built case history** ("Case history (from records)": counts, open items, visit timeline, tests history, "not recorded", each line with a visit chip). **The AI summary is Phase 2** (§27): everything below marked *(Phase 2)* is not built in v0.1. In v0.1 the card makes no LLM call, is rebuilt from the records on every request, and is not labelled AI.

### 8A.1 Purpose
When a returning patient sits down, the doctor has 3–5 minutes and a list of past visits to click through. On request, AROGYAflow produces a **short, sourced summary of the patient's previous visits** so the doctor can catch up in seconds. It is a reading aid, **not a diagnosis, and not part of the clinical record** unless the doctor chooses to copy it in.

### 8A.2 Who and where
- Role: **DOCTOR only** (Doctor View). Staff, technicians and the patient page never see it.
- Shown on the **Consult screen** (NEW lane) and the **Review screen** (REVIEW lane), as a collapsible **"Case history summary"** card (v0.1 title: **"Case history (from records)"**) directly above the existing History list (§11.3). The History list stays unchanged and remains the source of truth.

### 8A.3 When it runs
| Situation | Behaviour |
|---|---|
| Patient has **no previous visits** (first visit) | No LLM call. Card shows "First visit — no previous records." |
| Patient has previous visits (**v0.1**) | The code-built card (§8A.5 code rows) is built on every request, so it is never out of date; it refetches on `visit:changed` / `tests:changed`. |
| *(Phase 2)* Patient has previous visits, doctor clicks **Summarise history** | Generate (≤ 25 s), then display. |
| *(Phase 2)* Summary already exists for this visit and inputs unchanged | Shown instantly from cache. |
| *(Phase 2)* Inputs changed since generation (e.g. a new test result note, a referral visit completed) | Shown with amber badge "Out of date" + **Regenerate** button. |
| *(Phase 2)* **Prefetch** (config `summaryPrefetchOnCall`, default **on**) | When a patient with history is CALLED, the server generates the summary in the background so it's usually ready by *Start consult*. |

### 8A.4 Input (what the LLM is given)
Built by code from MongoDB, never from free browsing:
- **Patient:** age, gender (no name or phone sent to the LLM).
- **Previous visits** of this patient, all departments, newest first: last **10 visits** within **365 days** (config), excluding the current visit and excluding NEW-lane visits where nothing clinical happened: outcome `NO_SHOW` / `NOT_SEEN_DAY_END`, or not seen yet (`WAITING` / `CALLED` / `IN_CONSULT` / `MISSED`). **Included:** `EXPIRED` visits (a real consult with tests; "review expired" is an open item) and **every REVIEW-lane visit**, whatever its status, including a review `NO_SHOW` (it keeps its first consult's notes, tests and fusion). Visits past the lookback or the 10-visit limit are counted as "N older visits not included" (E35); "First visit" means no includable previous visit of any age (E30). For each visit:
  `visitRef` (short ID like `V1`, `V2`…), date, department, doctor display name, lane, final band, triage symptoms + `summaryEn`, chief complaint, clinical notes, advice, review notes/advice, tests ordered (test name, status, technician `resultNote`, file **names** only), fusion status, referral from/to, outcome.
- **Current visit:** today's triage symptoms, band and `summaryEn` (so the summary can say "similar complaint seen before").
- **Not included:** contents of uploaded PDFs/images. The LLM cannot read lab reports (results are file uploads, §9.5); it only sees what doctors and technicians **typed**. The card states this (see §8A.7).
- Long text fields truncated to 600 characters each; *(Phase 2)* total prompt capped (~6,000 tokens). If the cap is hit, oldest visits are dropped first and the card says "Older visits not included."

### 8A.5 Hybrid design: code builds the facts, the LLM only writes prose
To keep hallucination low, everything countable is computed **deterministically in code** and never by the LLM:

| Part of the card | Produced by |
|---|---|
| Visit timeline (date · dept · doctor · outcome) | Code |
| Tests history table (test · date · status · result note) | Code |
| **Open items**: tests still pending, review expired without being seen, referral not yet completed, previous red-flag/emergency redirects | Code |
| Counts (e.g. "4 visits in 6 months, 2 in Neurology") | Code |
| "Not recorded" (empty chief complaint / notes / advice of a consulted visit, completed test without a result note) | Code (v0.1) |
| *(Phase 2)* **Overview** (≤ 60 words) | LLM |
| *(Phase 2)* **Key points** (≤ 6 bullets), each citing source visits | LLM |
| *(Phase 2)* **Recurring issues** (symptoms/complaints seen in ≥ 2 visits) | LLM, checked by code (§8A.6) |
| *(Phase 2)* **Advice previously given** (medicines/instructions as written by doctors) | LLM, quoting the records |

### 8A.6 LLM contract and guardrails *(Phase 2)*
Not built in v0.1: the prompt, output schema, validation and citation check, timeout and queue below are Phase 2.
- Same Ollama endpoint and **same model as triage** (`llmModel`), so only one model is loaded in the Mac's memory. Options: `temperature: 0`, JSON-schema `format`, `keep_alive: 30m`.
- System prompt rules: "Summarise only what is written in the records. Do not diagnose, do not suggest treatment, do not infer causes. If information is missing, say it is not recorded. Cite the `visitRef` for every statement. Keep medicine names and doses exactly as written. Write in English; if a note is in Hindi, translate faithfully."
- Output schema:
```json
{
  "overview":        "58-year-old with recurrent headaches since March; MRI and PET done in Oct; advised follow-up in Neurology.",
  "keyPoints":       [{ "text": "Seizure episode reported; MRI + PET ordered", "refs": ["V2"] }],
  "recurringIssues": [{ "issue": "Headache", "refs": ["V1", "V3"] }],
  "advice":          [{ "text": "Tab. Levetiracetam 500 mg twice daily", "refs": ["V2"] }],
  "notRecorded":     ["Blood pressure readings"]
}
```
- **Validation (zod) + citation check, in code:**
  - Any item whose `refs` is empty or cites a `visitRef` that wasn't in the input → **dropped**.
  - A `recurringIssues` item must cite ≥ 2 different visits, else dropped.
  - An `advice` item is kept only if a medicine-like token in it (word followed by a dose such as `500 mg`) appears in the cited visit's advice/notes text; otherwise dropped.
  - If more than half the items are dropped, the whole LLM output is discarded → fallback (§8A.8).
  - Number of dropped items is stored (`droppedItems`) and counted in evaluation.
- Timeout **25 s** (`summaryTimeoutMs`). Concurrency: at most **1 summary** generating at a time server-wide; set `OLLAMA_NUM_PARALLEL=2` so **triage always has a free slot and is never slowed by summaries**. Additional summary requests wait in a small in-memory queue (max 5; beyond that → fallback immediately).

### 8A.7 What the doctor sees
```
┌ Case history summary ───────────────── AI · verify against records ┐
│ 4 previous visits (Mar–Oct 2026) · Medicine ×2 · Neurology ×2        │
│ Overview: …(≤60 words)…                                              │
│ Key points                                                           │
│  • Seizure episode reported; MRI + PET ordered            [V2 ↗]     │
│  • Headache recurring                                [V1 ↗][V3 ↗]    │
│ Advice previously given                                              │
│  • Tab. Levetiracetam 500 mg twice daily                  [V2 ↗]     │
│ Open items ⚠  CBC ordered 12 Oct — never completed                   │
│ Tests history  (table)                                               │
│ Not recorded: blood pressure readings                                │
│ Lab report files are not read by AI — open them in History.          │
│ [Regenerate] [Copy to notes] [👍 Helpful] [👎 Not helpful]           │
└──────────────────────────────────────────────────────────────────────┘
```
- **v0.1** shows only the code-built parts: counts, "N older visits not included", open items, the Visits timeline, Tests history, "Not recorded" and the source note, with no AI tag. Overview, key points, advice, Regenerate, Copy to notes and feedback are Phase 2.
- Every `[V2 ↗]` chip scrolls to and expands that visit in the History list, so any statement can be verified in one click.
- *(Phase 2)* **Copy to notes** appends the overview + key points (with dates instead of `V` refs) to *Clinical notes*; this is the only way summary text enters the record, and it's the doctor's choice.
- *(Phase 2)* **Helpful / Not helpful** (optional reason text) is stored for evaluation (§8A.11).
- States (v0.1): *Loading*, *Ready*, *First visit*, *Error* (with Retry; History below still works). *(Phase 2)* *Generating…* (spinner, with "Basic history shown below meanwhile"), *Out of date*, *AI unavailable* (fallback).

### 8A.8 Fallback (AI unavailable)
In v0.1 the structured card is the only mode, so this fallback is what always shows (without the "AI summary unavailable" note).
If Ollama is down, times out, returns invalid JSON or fails the citation check: the card shows only the **code-built parts** (counts, timeline, tests history, open items) with the note "AI summary unavailable — showing structured history." The doctor's workflow is never blocked.

### 8A.9 Storage and caching *(Phase 2)*
v0.1 stores nothing: the card is computed on every request. The `CaseSummary` model exists but is unused until Phase 2.
- One `CaseSummary` per (current visit), regenerated in place.
- `inputHash` = SHA-256 of the exact input JSON (§8A.4). On read, the server recomputes the hash; if different → `stale: true` ("Out of date").
- Kept after the visit completes (for evaluation), never shown to non-doctors, deleted with `isSimulated` data on demo reset.

### 8A.10 Demo data
- Seed **3 "story" patients** with 4–6 rich past visits each (typed notes, advice with medicine names, tests with technician result notes, one referral, one expired review, one pending test) so the summary has something meaningful to say. One story patient is the Neurology MRI + PET patient from §6.4, connecting both AI components in the demo.
- Demo-mode bot doctors (§19) write short templated notes/advice when completing simulated consults, so simulated returning patients also have history.

### 8A.11 Evaluation (adds to §25) *(Phase 2)*
- **10 seeded/written patient histories.** For each generated summary, a reviewer (the developer, and the validating doctor if available) checks every statement against the records and counts:
  - **Faithfulness** = statements fully supported by the cited visit ÷ total statements (target **≥ 95%**)
  - **Unsupported statements** (hallucinations) that passed validation (target **0** for medicine/dose statements)
  - **Omissions** of important items (open items, advice, recurring issues) — target ≤ 1 per summary
- Also report: % of items auto-dropped by the citation check, median generation time on the Mac, fallback rate, and doctor *Helpful* rate in demo use.
- **Time-to-understand mini test:** reviewer answers 5 questions about a patient's history (e.g. "Which tests are pending?") using only History vs. History + summary; record time and correctness.

### 8A.12 Additions to other sections (delta, kept here)
| Section | Addition |
|---|---|
| §11.3 Doctor View | "Case history summary" card above History on Consult and Review screens, per §8A.7 |
| §15 Real-time | *(Phase 2)* Event `summary:changed` → room `doctor:{doctorId}`, payload `{ visitId, status }`; client refetches the card |
| §16 Data model | *(Phase 2; model exists, unused in v0.1)* `CaseSummary { _id, visitId, patientId, doctorId, status: 'GENERATING'\|'READY'\|'FAILED', inputHash, includedVisitIds[], refMap: { V1: visitId, … }, facts: { counts, timeline[], tests[], openItems[] }, llm?: { overview, keyPoints[], recurringIssues[], advice[], notRecorded[] }, droppedItems: number, model, ms, feedback?: { helpful: boolean, reason?, at }, isSimulated, createdAt, updatedAt }` — index `(visitId)` unique |
| §16 AuditLog | *(Phase 2; values exist, unused in v0.1)* New action values `SUMMARY_GENERATED`, `SUMMARY_COPIED_TO_NOTES` |
| §17 API | `GET /visits/:id/summary` (DOCTOR) → `{ firstVisit, facts \| null, summary \| null, stale }`. **v0.1 differences:** (1) the response adds **`facts`** (the §8A.5 code-built parts: `counts` incl. `omitted`, `timeline[]`, `tests[]`, `openItems[]`, `notRecorded[]`; null on a first visit), and `summary` is always `null`, `stale` always `false`; (2) new §4.2 permission key **`caseSummary`** `{ DOCTOR: 'all' }` (any doctor, like History; STAFF/TECHNICIAN 403). *(Phase 2)* `POST /visits/:id/summary` (DOCTOR) → start/regenerate; returns `{ status }` · `POST /visits/:id/summary/feedback` (DOCTOR) → `{ helpful, reason? }` |
| §18 Config | Used in v0.1: `summaryMaxVisits: 10` · `summaryLookbackDays: 365` · `summaryFieldCharLimit: 600`. *(Phase 2; in Settings, unused)* `summaryEnabled: true` · `summaryPrefetchOnCall: true` · `summaryTimeoutMs: 25000` · `summaryMaxConcurrent: 1` |
| §21 Edge cases | **E30** first visit (no includable previous visit of any age) → "First visit", no LLM call · **E33** history in Hindi → shown as written (v0.1); *(Phase 2)* translated faithfully, medicine names kept as written · **E34** referral chain → linked visits shown as one timeline · **E35** very long or old history → visits past `summaryMaxVisits` or `summaryLookbackDays` dropped, "N older visits not included" · *(Phase 2)* **E31** LLM down/invalid/failed citation check → structured fallback · **E32** new data after generation → "Out of date" · **E36** summary requested while queue of 5 is full → immediate structured fallback |
| §22 Non-functional | *(Phase 2)* Summary generation ≤ 15 s typical, 25 s cap; never delays triage (separate Ollama slot) |
| §23 Repo | `server/src/services/summary/` → `buildInput.ts`, `seen.ts`, `facts.ts`, `summary.service.ts` (+ unit tests for input and facts); *(Phase 2)* `prompt.ts`, `validate.ts` (+ citation validation tests) |
| §25 Evaluation | *(Phase 2)* §8A.11 |
| §26 Build plan | Week 3–4: facts builder + structured card (v0.1). *(Phase 2)* LLM + validation, evaluation with the 10 histories |
| §29 Risks | *(Phase 2)* *Hallucinated medicine/dose* → code citation + dose check, "verify" label, refs on every line · *Small model writes poor summaries* → code builds facts, LLM writes only short prose; fallback · *Mac slowed by summaries during demo* → prefetch on call, concurrency 1, separate slot for triage |
| §30 Acceptance (v0.1) | **AC28** a first-visit patient (no includable previous visit of any age) shows "First visit — no previous records." · **AC29** every line on the card (open items, timeline, tests, not recorded) has ≥ 1 visit chip, and each chip expands, scrolls to and focuses that visit in History · **AC30** visits past `summaryMaxVisits` or `summaryLookbackDays` are left out and shown as "N older visits not included"; a patient whose only visits are older does not see "First visit" (unit test) · **AC31** the card never blocks the consult: while it loads or if it fails (error + Retry), History and every consult action keep working · **AC32** NEW-lane `NO_SHOW` / `NOT_SEEN_DAY_END` / not-yet-seen visits are left out; `EXPIRED` and all REVIEW-lane visits (incl. a review `NO_SHOW` or one still waiting) are included; a referral counts as done once its target was seen (unit tests) · **AC33** the card is rebuilt from the records on every request and refetches on `visit:changed` / `tests:changed`, so a new result note shows without a reload · **AC34** DOCTOR only (STAFF/TECHNICIAN 403); no patient name or phone in the input; nothing from the card is written into clinical notes. *(Phase 2 ACs: every AI statement has a source link; items citing unknown visits dropped; Ollama stopped → structured fallback; "Out of date"; triage unaffected while generating; Copy to notes is the only path into notes.)* |

### 8A.13 Out of scope for this feature
Reading text from uploaded PDFs/images (OCR) · summarising across hospitals or from ABHA records · patient-facing summaries · AI-suggested diagnoses or treatments · automatic writing into the clinical record.

---

## 9. Tests and diagnostics

### 9.1 Test catalogue
| Key | Name | Category | Location | Result type |
|---|---|---|---|---|
| `CBC` | Complete Blood Count | LAB | L-1 | File (PDF/JPG/PNG) |
| `SUGAR` | Blood Sugar | LAB | L-1 | File |
| `KFT` | Kidney Function Test | LAB | L-1 | File |
| `LFT` | Liver Function Test | LAB | L-1 | File |
| `URINE` | Urine Routine | LAB | L-1 | File |
| `XRAY` | X-ray | RADIOLOGY | R-1 | Image (JPG/PNG) |
| `CT` | CT Scan | RADIOLOGY | R-2 | Image |
| `MRI` | MRI (brain) | RADIOLOGY | R-2 | Image |
| `PET` | PET (brain) | RADIOLOGY | R-3 | Image |

### 9.2 Ordering (Doctor View)
- Doctor ticks one or more tests, optional note per order, clicks **Order tests** → T9.
- One `TestOrder` per test with status `ORDERED`.
- Patient page lists each test with location name and floor, e.g. "MRI → Radiology R-2, Ground floor".

### 9.3 Test order statuses
`ORDERED` → `COMPLETED` (result uploaded). A technician may also mark `CANCELLED` (with reason), e.g. patient never came; a visit whose remaining orders are all cancelled or completed moves on per §9.5.

### 9.4 Worklists (Diagnostics Desk)
- Tabs: **Lab** and **Radiology**; filter by test type.
- Order: visit band (URGENT → PRIORITY → ROUTINE), then `orderedAt` oldest first.
- Columns: token, patient name, age, test, ordering doctor, ordered time, waiting time.

### 9.5 Uploading results
- Technician opens an order → uploads 1–5 files (PDF/JPG/PNG, ≤ 10 MB each) → optional note → **Mark completed**.
- Files stored on local disk (`/uploads/{visitId}/{orderId}/`), served via authenticated static route.
- When every non-cancelled order of a visit is `COMPLETED` → visit → `REPORTS_READY` (T11). If all were cancelled → visit returns to `REPORTS_READY` anyway so the doctor can decide on review (with a "tests cancelled" note).
- **Fusion trigger:** when both `MRI` and `PET` orders of the same visit are completed with image files, the server calls the fusion service (§10). The first image of each is used.

---

## 10. AI Component 2 — Medical image fusion

### 10.1 What it does (plain words)
MRI shows brain **structure**; PET shows brain **activity**. Fusion combines an aligned MRI slice and PET slice into one image so the doctor sees both together. It is a **visual aid, not a diagnosis**.

### 10.2 Model
- Use an **existing open-source hybrid CNN-Transformer fusion model** with medical (MRI-PET/SPECT) support. Primary candidate: **SwinFusion** (verify repo, licence, pretrained weights and Mac compatibility in the Week 1 spike). Fallback: another published CNN-Transformer medical fusion model with available weights. **Decided (spike, 2026-11-16): SwinFusion with its pretrained PET-MRI weights** (`fusion-service/download_weights.sh`; runs on MPS, ≈ 1.7 s per pair).
- If pretrained medical weights are unavailable: fine-tune on the dataset below using Colab.
- **Baseline:** pixel-wise averaging (and optionally maximum selection) of the two inputs.

### 10.3 Data
- Public aligned MRI–PET brain image pairs (primary candidate: Harvard Whole Brain Atlas; verify availability and terms).
- Preprocessing: resize to 256×256, MRI as grayscale; PET (pseudo-colour) converted RGB → YCbCr; MRI fused with PET's Y channel; result recombined with PET's Cb/Cr → colour fused image.
- Demo "uploads" use pairs from this dataset (no real patient data).

### 10.4 Fusion service (Python, FastAPI)
| Endpoint | Request | Response |
|---|---|---|
| `GET /health` | – | `{ ok, model, device }` |
| `POST /fuse` | multipart: `mri` (image), `pet` (image), `method` = `model` \| `average` (default `model`) | `{ fusedImageBase64, metrics: { entropy, ssim, mutualInformation, qabf }, method, model, ms }` |

- Device: Apple MPS if available, else CPU.
- **Background mask** (`fusion-service/app/masking.py`): after fusion, the fused luminance is set to 0 wherever both the MRI and the PET Y channel are ≤ 10 (near black), the same for every method; returned metrics are computed on the masked image. **The mask was adopted after seeing the raw scores** (SwinFusion leaves a dark-grey background that costs it SSIM): raw, SwinFusion beats averaging on 2 of 4 metrics; masked, on 3 of 4. `eval/fusion_eval/REPORT.md` reports **both** the raw and the masked results.
- Node calls `/fuse` with a 60 s timeout; on success saves the fused PNG next to the orders and stores metrics; on failure sets `fusionStatus = FAILED` and the doctor sees only the originals plus "Fusion unavailable".
- `fusionStatus`: `NOT_APPLICABLE` → `PENDING` → `READY` / `FAILED`.

### 10.5 Metrics (plain words)
| Metric | Meaning | Better |
|---|---|---|
| Entropy (EN) | How much detail the fused image carries | Higher |
| SSIM | Structural similarity to the sources (average of SSIM with MRI and with PET) | Higher (0–1) |
| Mutual Information (MI) | How much information from both sources survived | Higher |
| Qabf | How well edges from both sources are kept | Higher (0–1) |

The evaluation (`npm run eval:fusion`) scores every method both raw and with the §10.4 background mask; both scorings are reported (see §10.4 for why the mask was added).

### 10.6 Doctor's fusion viewer
- Three panels: **MRI | PET | Fused**, same size, synced zoom.
- **Blend slider** (0 = MRI only, 100 = PET only) rendering a live alpha blend of the two originals, beside the AI-fused image.
- Label: "AI-fused image — visual aid only, not a diagnosis."
- Metrics shown in a collapsible "Technical details" panel.

### 10.7 Offline evaluation script
`eval/fusion_eval.py` runs model and baseline(s) on all test pairs and outputs a metrics table (mean ± std), sample image grids and a CSV — **these replace any results from earlier reports**.

---

## 11. Screens

All screens are routes in one React app. Desktop screens target ≥ 1366×768; the patient page is mobile-first; the TV board targets 1920×1080.

### 11.1 Login (`/login`)
Email + password → JWT (8 h) → redirect by role: STAFF → `/staff`, DOCTOR → `/doctor`, TECHNICIAN → `/diagnostics`. Error: "Invalid email or password."

### 11.2 Staff Desk (`/staff`, role STAFF)
Left navigation: **Register · Queues · Check-in · Missed · Roster · Stats · Audit · Demo**.

**a) Register (`/staff/register`)**
- Phone field first → on 10 digits, lookup: if the patient exists, autofill name/age/gender and show last visits; if they have an **active visit today in the selected dept**, block with "Already in queue: token M-031" and a link to it.
- Form fields per §8.2. Keyboard: Tab order follows the form; **Enter on the last field = Run triage**.
- **Run triage** → spinner (≤ 6 s) → result card: band suggestion, reasons, confidence badge, red-flag banner if any, LLM summary, "AI fallback used" note if `llmStatus = FAILED`.
- **Confirm** → token created → slip preview with **Print** button and QR → form resets for the next patient.
- Target: < 60 s per registration.

**b) Queues (`/staff/queues`)**
- Tabs per department. Two columns: **New lane** (computed order) and **Review lane**.
- Each row: position, token, name, age, band chip, tags (Follow-up / Referral / Rejoined / Capped / Nurse check), waited time, status (`WAITING` / `CALLED` → room).
- Row actions: **Change band** (reason required), **View details**.
- Header counters: waiting, called, in consult, doctors available.

**c) Check-in (`/staff/checkin`)**
- Search by phone or token → shows visits in `REPORTS_READY` (and `TESTS_PENDING` with pending tests listed, check-in disabled).
- **Check in for review** → review token, prints slip, shows preferred doctor and reservation time.
- Expired visits show "Review expired on {date} — register as follow-up."

**d) Missed (`/staff/missed`)**
- List with token, name, dept, lane, missed at, time left (countdown). Action: **Rejoin** (disabled after the window or if already rejoined once).

**e) Roster (`/staff/roster`)**
- Table: doctor, dept, room (dropdown), status (Available / Break / Off duty; Busy shown read-only), current patient token.

**f) Stats (`/staff/stats`)** — §20.2.

**g) Audit (`/staff/audit`)** — filterable list of audit entries (§20.1).

**h) Demo (`/staff/demo`)** — §19 controls.

**Emergency handoff** list appears as a collapsible panel on Register: today's redirected patients (time, name, red flags, staff).

### 11.3 Doctor View (`/doctor`, role DOCTOR)
**Top bar:** doctor name, dept, room, status toggle (Available / Break / Off duty), counters (New waiting, Urgent waiting, Review waiting, Seen today).

**Left panel — queue (live):**
- **New lane** list (computed order) and **Review lane** list (reserved-to-me first, marked "Yours").
- Each row: token, name, age, band chip, tags, waited time, top reason.
- Big **Call next** button (disabled while the doctor has an active patient or is on break). "Call specific" via row menu → reason dialog.

**Right panel — active patient:**
- **CALLED state:** token, name, room, timer since call; buttons **Start consult** and **Not here**.
- **Consult screen (NEW lane):**
  - Patient header: name, age, gender, phone (masked last 4 shown), tags.
  - Triage card: final band, reasons, confidence, LLM summary, symptoms, duration, severity, whether staff changed the band.
  - History: previous visits (date, dept, doctor, outcome, advice; click to expand).
  - Fields: **Chief complaint** (prefilled from summary), **Clinical notes**, **Advice / prescription** (free text).
  - Actions: **Complete** · **Order tests** (test checklist + notes) · **Refer** (dept + note + band) · **Change band** (reason).
- **Review screen (REVIEW lane):** the original consult notes, test list with result files (open/preview), **fusion viewer** if applicable (§10.6), fields for review notes and advice, actions **Complete** · **Order more tests** · **Refer**.
- Empty state: "No active patient — click Call next."

### 11.4 Diagnostics Desk (`/diagnostics`, role TECHNICIAN)
- Tabs **Lab** / **Radiology**, test-type filter, search by token.
- Worklist per §9.4.
- Order detail drawer: patient, test, ordering doctor, note, file upload (drag-and-drop), note field, **Mark completed**, **Cancel (reason)**.
- After completing an MRI/PET pair: toast "Fusion started" → status chip "Fusion ready" or "Fusion failed".
- Recently completed list (today).

### 11.5 Patient Page (`/p/:publicId`, public, mobile-first)
- Language toggle **English / हिंदी** (remembered in browser storage).
- **Status card** by status:
  - `WAITING`: big token, dept, lane name, "{ahead} ahead of you", estimate range, max-wait promise text.
  - `CALLED`: full-screen alert "Go to Room 102 now" (vibration + beep if the page is open).
  - `IN_CONSULT`: "With Dr. Kaur in Room 102".
  - `MISSED`: "You missed your call. Please go to the registration desk within {mm:ss} to rejoin."
  - `TESTS_PENDING`: list of tests → location name + floor (EN/HI) + status (Pending/Done). *(Phase 2)* a 2D floor map and AR wayfinding per location (§27, §28 Q2).
  - `REPORTS_READY`: "All reports ready. Come to the registration desk to check in for review. Valid until {date}."
  - `COMPLETED`: outcome message (treated → "Visit complete. Advice: …"; referred → auto-switches to the new visit; emergency → "Please go to Emergency E-1"; no-show/expired → explanation).
- "Almost your turn" banner when ahead ≤ 3.
- **Timeline:** Registered → Waiting → Called → Consult → Tests → Reports ready → Review → Done (completed steps ticked, times shown).
- Footer: hospital name, "Rules of the queue" link (opens the fairness rules in the selected language).

### 11.6 TV Board (`/tv`, public, 1920×1080, optional `?dept=M,O` filter)
- One column per department (default all three).
- Top of each column: **NOW CALLING** — last 3 calls ("M-043 → Room 102"), newest highlighted for 10 s.
- Below: three lane blocks — **Urgent care**, **General** (Priority + Routine combined, in computed order), **Reports review** — each listing the next 8 tokens only.
- Footer ticker (rotating, English/Hindi): "No one waits endlessly: after 90 minutes you move to the front." · "1 report review after every 3 new patients." · "Urgent cases are confirmed by our staff."
- Status line per dept when relevant: "Doctors on break — your place is safe."
- **Enable sound** button (browsers require one click before audio); then voice announcements per §14.2.
- Shows only tokens and room numbers — never names, scores or symptoms.

---

## 12. Token, slip and patient link

### 12.1 Token format
- New lane: `{deptCode}-{seq}` → `M-043` (3 digits, zero-padded).
- Review lane: `{deptCode}R-{seq}` → `NR-002`.
- Sequences are per department, per lane type, per date; they reset at 00:00 IST.
- Referral visits get a new token in the target dept's New sequence.
- Rejoined patients keep their token.

### 12.2 Public link
- `publicId` = 10-character random ID (nanoid) per visit; URL `http://{host}/p/{publicId}`.
- On referral, the old link redirects to the new visit.

### 12.3 Printable slip (80 mm thermal-receipt style, via browser print)
Contents: hospital name · date & time · **token (very large)** · department · lane label (Urgent care / General / Reports review) · estimated wait range at registration · "Watch the TV screen for your room number" · max-wait promise · QR code to the patient link · short line in Hindi with the same key info.
The band and symptoms are **not** printed.

---

## 13. Transparency and fairness design ("no black box")

| # | Mechanism | Where |
|---|---|---|
| F1 | Named lanes everyone can see: Urgent care · General · Reports review | TV, slip, patient page |
| F2 | Only staff-confirmed patients enter Urgent care; a human decides, visibly at the desk | Staff Desk |
| F3 | Max-wait guarantee (90 min) shown and enforced by the cap rule | TV ticker, slip, patient page, §7.2 |
| F4 | Every patient sees their own position and estimate range, live | Patient page |
| F5 | The review interleave rule is publicly stated | TV ticker, rules page |
| F6 | Rules of the queue page and printable poster in English and Hindi (deliverable) | Patient page link, `/rules` printable |
| F7 | No private data on public screens: tokens and rooms only | TV, slip |
| F8 | Every band change, override and specific call requires a reason and is audited | Audit log |
| F9 | Fairness stats per day (average/max wait per band, capped count, overrides) | Staff Stats |

---

## 14. Languages and voice announcements

### 14.1 Languages
- UI languages for **Patient Page, TV Board, slip, rules page**: English + Hindi (i18next, translation files `en.json`, `hi.json`).
- Staff Desk, Doctor View and Diagnostics Desk: English only.
- Symptom free text: any language (LLM handles English, Hindi, Hinglish; Punjabi best-effort).
- Chips show English + Hindi labels on the Staff Desk.

### 14.2 Voice announcements (TV)
- Browser Web Speech API (`speechSynthesis`), free and offline-capable on macOS Chrome.
- Each call is announced twice: Hindi then English.
  - Hindi: "टोकन एम शून्य चार तीन, कृपया कमरा एक सौ दो में जाएँ।"
  - English: "Token M zero four three, please go to Room one zero two."
- Tokens are spoken character by character. Announcements are queued (never overlap). Voice: `hi-IN` and `en-IN` if available, else default.
- Toggle on the TV: sound on/off; language order configurable.

---

## 15. Real-time updates

- **Socket.IO** on the Node server; clients join rooms on connect.
- Pattern: the server emits small "something changed" events; clients **refetch** the affected data (TanStack Query invalidation). Simple and consistent.

| Socket room | Joined by |
|---|---|
| `dept:{M|O|N}` | Staff Desk, Doctor View (own dept), TV (shown depts) |
| `doctor:{doctorId}` | That doctor |
| `visit:{publicId}` | Patient Page |
| `diagnostics` | Diagnostics Desk |
| `staff` | Staff Desk |

| Event | Room(s) | Payload | Client reaction |
|---|---|---|---|
| `queue:changed` | `dept:{x}`, `staff` | `{ dept }` | Refetch queues/counters |
| `visit:called` | `dept:{x}`, `visit:{id}` | `{ token, roomName, dept, lane }` | TV highlight + voice; patient alert |
| `visit:changed` | `visit:{id}`, `doctor:{id}` | `{ publicId, status }` | Refetch visit |
| `tests:changed` | `diagnostics`, `doctor:{id}`, `visit:{id}` | `{ visitId }` | Refetch worklist / visit |
| `fusion:changed` | `doctor:{id}`, `diagnostics` | `{ visitId, fusionStatus }` | Refetch viewer |
| `roster:changed` | `dept:{x}`, `staff` | `{ dept }` | Refetch roster/counters |

Reconnect: clients refetch everything on reconnect.

---

## 16. Data model (MongoDB / Mongoose)

```ts
Department { _id, code: 'M'|'O'|'N', name, nameHi }

Room       { _id, code: '102', name, nameHi, type: 'REGISTRATION'|'WAITING'|'EMERGENCY'|'CONSULT'|'LAB'|'RADIOLOGY',
             deptCode?: string, floor: 'Ground'|'First', mapX?: number, mapY?: number }   // mapX/mapY: Phase 2 floor map, unused in v0.1

Doctor     { _id, name, deptCode, userId }

User       { _id, email, passwordHash, role: 'STAFF'|'DOCTOR'|'TECHNICIAN', name, doctorId? }

Roster     { _id, date: 'YYYY-MM-DD', doctorId, roomCode,
             status: 'AVAILABLE'|'BUSY'|'BREAK'|'OFF_DUTY', newSinceReview: number }
             // unique (date, doctorId); unique (date, roomCode)

Patient    { _id, name, age, gender: 'M'|'F'|'O', phone, createdAt }
             // index phone

Visit {
  _id, publicId, patientId, deptCode,
  lane: 'NEW'|'REVIEW',
  status: 'WAITING'|'CALLED'|'IN_CONSULT'|'MISSED'|'TESTS_PENDING'|'REPORTS_READY'|'COMPLETED',
  outcome?: 'TREATED'|'REFERRED'|'EMERGENCY'|'NO_SHOW'|'EXPIRED'|'NOT_SEEN_DAY_END',
  token?: string, reviewToken?: string, date: 'YYYY-MM-DD',
  band: 'URGENT'|'PRIORITY'|'ROUTINE',
  tags: ('FOLLOW_UP'|'REFERRAL'|'REJOINED'|'NURSE_CHECK')[],
  triage: {
    chips: string[], freeText?: string, duration: string, severity: string,
    symptoms: string[], redFlags: string[], reasons: string[],
    suggestedBand: string, confidence: 'HIGH'|'MEDIUM'|'LOW',
    llmStatus: 'OK'|'FAILED'|'SKIPPED', llmRaw?: object, summaryEn?: string,
    changedByStaff: boolean, changeReason?: string, ms: number
  },
  arrivalAt: Date,              // NEW: registration (or original for referral); REVIEW: check-in time
  calledAt?: Date, consultStartAt?: Date, consultEndAt?: Date,
  doctorId?: ObjectId, roomCode?: string,
  missedAt?: Date, rejoinCount: number, rejoinPosition?: number,
  preferredDoctorId?: ObjectId, reviewReservedUntil?: Date, reviewValidUntil?: Date,
  referredFromVisitId?: ObjectId, referredToVisitId?: ObjectId,
  consult:  { chiefComplaint?, notes?, advice? },
  review:   { notes?, advice? },
  fusionStatus: 'NOT_APPLICABLE'|'PENDING'|'READY'|'FAILED',
  fusion?: { imagePath, metrics: { entropy, ssim, mutualInformation, qabf }, model, ms },
  isSimulated: boolean,
  createdAt, updatedAt
}
// indexes: (deptCode, status, lane), (publicId unique), (patientId), (date, deptCode)

TestOrder {
  _id, visitId, testKey, category: 'LAB'|'RADIOLOGY', locationCode,
  status: 'ORDERED'|'COMPLETED'|'CANCELLED',
  orderedBy: ObjectId, orderedAt, note?,
  files: { path, mimeType, originalName, size }[],
  completedBy?: ObjectId, completedAt?, resultNote?, cancelReason?
}

Counter   { _id: '{date}:{dept}:{NEW|REVIEW}', seq: number }      // atomic $inc for tokens

AuditLog  { _id, at, actorUserId, actorRole,
            action: 'BAND_CHANGED'|'CALL_SPECIFIC'|'RED_FLAG_OVERRIDDEN'|'REDIRECT_EMERGENCY'|'REJOIN'|
                    'NOT_HERE'|'REFERRAL'|'ROSTER_CHANGED'|'TEST_CANCELLED'|'CHECK_IN',
            visitId?, details: object, reason? }

Settings  { _id: 'global', ...all values in §18 }
```

---

## 17. API specification

Base URL `/api`. JSON unless noted. Auth via `Authorization: Bearer <JWT>`. Errors: `{ error: { code, message } }` with standard HTTP codes. Request validation via `zod`.

### 17.1 Auth
| Method | Path | Role | Body / Notes | Response |
|---|---|---|---|---|
| POST | `/auth/login` | public | `{ email, password }` | `{ token, user }` |
| GET | `/auth/me` | any | – | `{ user }` |

### 17.2 Reference data
| GET | `/departments` · `/rooms` · `/doctors` · `/tests/catalogue` · `/settings` | any logged-in |

### 17.3 Patients and registration (STAFF)
| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/patients/lookup?phone=` | – | `{ patient?, recentVisits[], activeVisitsToday[] }` |
| POST | `/triage/preview` | `{ age, chips[], freeText?, duration, severity }` | `{ suggestedBand, reasons[], redFlags[], symptoms[], confidence, llmStatus, summaryEn, ms }` (nothing saved) |
| POST | `/visits` | `{ patient: {name, age, gender, phone}, deptCode, followUp, triageInput, triageResult, finalBand, changeReason? }` | `{ visit, slip }` — creates patient if new; 409 if active visit exists in dept today |
| POST | `/visits/emergency` | `{ patient, triageInput, triageResult }` | `{ visit }` (outcome EMERGENCY) |
| POST | `/visits/:id/keep-in-opd` | `{ band, reason }` | used when overriding a red flag (or included in `/visits` with `redFlagOverrideReason`) |

### 17.4 Queues
| Method | Path | Role | Response |
|---|---|---|---|
| GET | `/queues/:dept` | STAFF, DOCTOR | `{ newLane[], reviewLane[], missed[], counters }` (computed order + scores + estimates) |
| POST | `/queues/next` | DOCTOR | `{ visit }` or `{ empty: true }` |
| POST | `/visits/:id/call` | DOCTOR | body `{ reason }` — call specific |

### 17.5 Visit actions
| Method | Path | Role | Body |
|---|---|---|---|
| GET | `/visits/:id` | STAFF, DOCTOR, TECHNICIAN | full visit + patient + history + tests |
| POST | `/visits/:id/start` | DOCTOR | – |
| POST | `/visits/:id/not-here` | DOCTOR | – |
| POST | `/visits/:id/complete` | DOCTOR | `{ chiefComplaint?, notes?, advice? }` |
| POST | `/visits/:id/order-tests` | DOCTOR | `{ tests: [{ testKey, note? }], notes? }` |
| POST | `/visits/:id/refer` | DOCTOR | `{ targetDept, note, band }` |
| POST | `/visits/:id/band` | STAFF, DOCTOR | `{ band, reason }` |
| POST | `/visits/:id/rejoin` | STAFF | – |
| POST | `/visits/:id/check-in` | STAFF | – (REPORTS_READY → REVIEW WAITING) |
| GET | `/visits/search?q=` | STAFF | phone or token search |

### 17.6 Roster
| GET | `/roster/today` | STAFF, DOCTOR |
| PATCH | `/roster/:id` | STAFF (any), DOCTOR (own status only) — `{ roomCode?, status? }` |

### 17.7 Diagnostics (TECHNICIAN)
| Method | Path | Body |
|---|---|---|
| GET | `/tests/worklist?category=LAB|RADIOLOGY&testKey=` | – |
| POST | `/tests/:orderId/complete` | multipart: `files[]`, `resultNote?` |
| POST | `/tests/:orderId/cancel` | `{ reason }` |
| GET | `/files/:visitId/:orderId/:filename` | authenticated file download |

### 17.8 Fusion (internal + doctor)
| Method | Path | Role | Notes |
|---|---|---|---|
| POST | `/fusion/:visitId/run` | DOCTOR, TECHNICIAN | manual re-run if failed |
| GET | `/fusion/:visitId/image` | DOCTOR | fused PNG |

### 17.9 Public (no auth)
| Method | Path | Response |
|---|---|---|
| GET | `/public/visit/:publicId` | status-card data only (token, dept, lane, status, ahead, estimate, room, tests with locations, timeline, outcome text, doctor display name) |
| GET | `/public/tv?dept=M,O,N` | per dept: last 3 calls, next 8 tokens per lane, break status |
| GET | `/public/rules` | rules text (EN/HI) |

### 17.10 Stats, audit, demo (STAFF)
| GET | `/stats/today?dept=` | §20.2 |
| GET | `/audit?from&to&action&dept` | paginated |
| POST | `/demo/start` · `/demo/stop` · `/demo/reset` · GET `/demo/status` | §19 |

---

## 18. Configuration (Settings document; editable in DB, defaults below)

| Key | Default | Meaning |
|---|---|---|
| `bandPoints` | `{ URGENT: 60, PRIORITY: 30, ROUTINE: 0 }` | Head start per band (minutes-equivalent) |
| `agingRate` | `1.0` | Points per minute waited |
| `maxWaitMinutes` | `90` | Cap: patients waiting this long go to the front |
| `reviewInterleave` | `3` | New patients per 1 review |
| `reviewReservationMinutes` | `30` | Preferred-doctor reservation window |
| `reviewValidityDays` | `7` | Days to return for review after ordering tests |
| `missedRejoinMinutes` | `30` | Window to rejoin after a missed call |
| `rejoinPosition` | `2` | Rejoined patient goes after this many patients |
| `maxRejoins` | `1` | Rejoins allowed per visit |
| `followUpLookbackDays` | `60` | Auto-tick Follow-up if a visit exists within this window |
| `defaultConsultMinutes` | `{ NEW: 5, REVIEW: 2 }` | Starting average for estimates |
| `almostTurnThreshold` | `3` | "Almost your turn" when this many or fewer ahead |
| `opdOpenTime` / `opdCloseTime` | `09:00` / `16:00` | Day-end handling (T16) |
| `registrationCloseTime` | `13:00` | After this, Register shows a warning (not blocked) |
| `llmModel` | `llama3.2:3b` (Week 1 benchmark, §8.7) | Ollama model name |
| `llmTimeoutMs` | `6000` | Triage LLM timeout |
| `fusionServiceUrl` | `http://localhost:8001` | Python service |
| `fusionTimeoutMs` | `60000` | Fusion call timeout |
| `ttsOrder` | `['hi','en']` | Announcement language order |

A housekeeping job runs every 60 s: expires missed windows (T7), review validity (T13), reservations, and day-end (T16).

---

## 19. Demo mode (live simulator)

### 19.1 Purpose
Make the OPD look and behave like a real busy morning in front of the panel, with the presenter controlling one doctor.

### 19.2 Controls (`/staff/demo`)
| Control | Default |
|---|---|
| **Preload morning** — creates ~40 waiting patients across depts with `arrivalAt` spread over the last 0–100 min (so aging and the cap are visible) | – |
| Arrival interval (new simulated patient every N seconds) | 20 s |
| Band mix | Urgent 15% · Priority 35% · Routine 50% (+ red flag 3%) |
| Department mix | M 50% · O 25% · N 25% |
| Use real triage (calls the LLM for each simulated patient) | On |
| **Auto-doctors** — bots act for every doctor except those logged in by a human: call next, start, complete after a random 30–90 s; 10% order tests; 5% not here | On |
| Auto-technician — completes ordered tests after 60–120 s; for MRI/PET uses dataset image pairs (so fusion runs) | On |
| Auto check-in — reports-ready simulated patients check in after 30–60 s | On |
| **Start / Stop / Reset** (Reset deletes all `isSimulated` records and resets today's counters) | – |

### 19.3 Simulated patient generation
- Names from a list of common North Indian names; ages from a realistic distribution; phone `9XXXXXXXXX` random.
- Symptoms from a pool of ~60 templates (English, Hinglish, Hindi) tagged with expected band, e.g. "bukhar 3 din se, body pain" (Routine/Priority), "seene mein dard aur pasina" (red flag).
- All simulated records have `isSimulated = true`.

---

## 20. Audit log and fairness statistics

### 20.1 Audit log
Every action in the `AuditLog.action` list is recorded with actor, time, visit and reason. Viewable and filterable on Staff → Audit.

### 20.2 Fairness statistics (today, per dept and overall)
- Patients registered / seen / in queue / referred / redirected to emergency / no-shows
- Average and maximum wait (arrival → called) **per band**, and for the Review lane
- Number of patients who hit the cap
- Number of band changes by staff and doctors; number of specific calls
- Triage: % HIGH / MEDIUM / LOW confidence; % LLM fallback
- Average consult duration (New, Review)
- Simple bar chart of average wait per band (Recharts)

---

## 21. Edge cases

| # | Case | Handling |
|---|---|---|
| E1 | Same patient registered twice in the same dept on the same day | Blocked (409) with link to the existing token |
| E2 | Same patient in two different depts the same day | Allowed (separate visits) |
| E3 | Doctor clicks Call next while having an active patient | Button disabled; API returns 409 |
| E4 | Two doctors click Call next simultaneously | Atomic claim; loser gets the next candidate |
| E5 | New lane empty, reviews waiting | Call the review regardless of interleave count |
| E6 | Both lanes empty | "No patients waiting" |
| E7 | Preferred doctor absent at check-in | Review goes straight to the dept pool |
| E8 | Preferred doctor goes off duty mid-reservation | Reservations released immediately |
| E9 | All doctors of a dept on break | Queue intact; TV "Doctors on break"; estimates "Paused" |
| E10 | LLM down, slow or invalid output | Keyword + rules only; `llmStatus = FAILED`; confidence per §8.8 |
| E11 | Free text in an unsupported language | LLM best effort; LOW confidence → nurse check |
| E12 | Staff disagree with a red flag | "Keep in OPD" with mandatory reason; audited; band defaults to URGENT |
| E13 | Patient missed twice | Second miss → NO_SHOW |
| E14 | Patient returns after the rejoin window | Staff re-register (new token) |
| E15 | Patient returns after review validity | Shown as expired; register as follow-up |
| E16 | Patient checks in while some tests are still pending | Check-in disabled; pending tests listed |
| E17 | Patient never goes for a test | Technician cancels it with a reason, or validity expires |
| E18 | Doctor orders more tests during review | Loop repeats; `reviewValidUntil` reset; new review token on next check-in |
| E19 | Referral to the same dept | Not allowed (dept excluded from the list) |
| E20 | Referral when target dept has no doctor on duty | Created; staff warning shown |
| E21 | Fusion service down | `fusionStatus = FAILED`; originals shown; manual re-run button |
| E22 | Only MRI or only PET ordered | No fusion (`NOT_APPLICABLE`); images shown normally |
| E23 | Uploaded file wrong type or too large | Rejected with a clear message |
| E24 | Day end with patients still waiting | NEW-lane WAITING/CALLED → `NOT_SEEN_DAY_END`; REVIEW WAITING → back to `REPORTS_READY` (can check in next day); TESTS_PENDING untouched |
| E25 | Socket disconnects | Client shows "Reconnecting…" and refetches on reconnect |
| E26 | Patient opens an old link after referral | Redirected to the new visit |
| E27 | Patient age < 12 | Allowed; child fever rule applies; Paediatrics is future work |
| E28 | TV sound blocked by browser | "Enable sound" button shown until clicked |
| E29 | Server restarts mid-day | All state in MongoDB; computed queues are identical after restart; roster for today not re-seeded if it exists |

---

## 22. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | Queue fetch and Call next ≤ 300 ms with 200 waiting patients; triage ≤ 3 s typical (6 s cap); socket update ≤ 1 s |
| Reliability | No AI failure blocks registration or consultation; all state persisted in MongoDB |
| Usability | Registration ≤ 60 s; one-click Call next; patient page readable by low-literacy users (large type, icons, Hindi, voice on TV) |
| Accessibility | Large touch targets on the patient page (≥ 44 px); high-contrast TV colours; colour never the only signal (lane names + icons) |
| Compatibility | Chrome latest (macOS, Android); responsive patient page 360 px+ |
| Deployment | Runs on one Mac: Node server, React build (served by Express), MongoDB (local or Docker), Ollama, Python fusion service; LAN access for phones/TV |
| Security (basic) | Hashed passwords (bcrypt), JWT, role checks on every route, input validation, upload type/size checks. Privacy features are out of scope for v0.1 |
| Logging | Server request log + error log; triage timings logged |
| Testing | Unit tests for queue ordering, call-next, triage rules, state transitions; one end-to-end happy-path test |

---

## 23. Tech stack and repository structure

### 23.1 Stack
| Layer | Choice |
|---|---|
| Frontend | React + Vite + **TypeScript**, Tailwind CSS, shadcn/ui, React Router, TanStack Query, socket.io-client, i18next, qrcode.react, Recharts |
| Backend | Node.js + Express + **TypeScript**, Mongoose, Socket.IO, zod, bcrypt, jsonwebtoken, multer, nanoid |
| Database | MongoDB 7 (local install or Docker) |
| LLM | Ollama (local), `llama3.2:3b` |
| Fusion service | Python 3.11, FastAPI, Uvicorn, PyTorch (MPS), OpenCV/scikit-image, NumPy |
| Evaluation | Python: SimPy, pandas, matplotlib, scikit-image |
| Testing | Vitest (server + client), Supertest; pytest for fusion |
| Tooling | Git, ESLint, Prettier, npm workspaces |

### 23.2 Repository layout
```
arogyaflow/
├── PRD.md
├── README.md                  # setup + run instructions
├── client/                    # React app (all 5 screens)
│   └── src/
│       ├── pages/ (login, staff/*, doctor, diagnostics, patient, tv, rules)
│       ├── components/
│       ├── i18n/ (en.json, hi.json)
│       ├── lib/ (api client, socket, tts)
│       └── hooks/
├── server/
│   └── src/
│       ├── models/            # Mongoose schemas (§16)
│       ├── routes/            # REST endpoints (§17)
│       ├── services/
│       │   ├── queue/         # ordering, callNext, estimates (pure functions + tests)
│       │   ├── visits/        # state machine + transitions
│       │   ├── triage/        # keywords.ts, rules.ts, llm.ts, confidence.ts
│       │   ├── tests/         # orders, uploads
│       │   ├── fusion/        # client for Python service
│       │   ├── demo/          # simulator + bots
│       │   └── housekeeping/  # 60 s job
│       ├── socket/
│       ├── seed/              # departments, rooms, doctors, users, roster, symptom templates
│       └── config/            # settings defaults
├── fusion-service/            # FastAPI app, model weights loader, preprocessing, metrics
├── eval/
│   ├── queue_sim/             # SimPy simulation (§25.1)
│   ├── triage_eval/           # 30 cases + language variants + scorer (§25.2–25.3)
│   └── fusion_eval/           # model vs baseline (§25.4)
├── datasets/                  # MRI–PET pairs (gitignored), symptom templates
└── uploads/                   # runtime files (gitignored)
```

---

## 24. Seed data

| Item | Content |
|---|---|
| Departments | M, O, N (§5.1) |
| Rooms | All rooms in §5.2 with floor and map coordinates (placeholder) |
| Doctors | 6 doctors (§5.3), each with a user account |
| Users | `staff1@arogya.demo`, `staff2@arogya.demo` (STAFF); `tech1@arogya.demo` (TECHNICIAN); `{firstname}@arogya.demo` per doctor (DOCTOR); password `demo1234` for all |
| Roster | Today's default mapping (§5.4) |
| Patients | 15 returning patients with 1–3 past completed visits (for history and follow-up demos) |
| Settings | Defaults in §18 |
| Symptom templates | ~60 phrases (EN/Hinglish/Hindi) with expected bands, for demo mode and testing |
| Fusion demo images | ≥ 5 aligned MRI–PET pairs from the dataset, ready to upload |

---

## 25. Evaluation and evidence for the panel

### 25.1 Queue simulation (SimPy)
- Script mirrors §7 rules with the same config values (shared JSON config).
- Scenario: one department, one OPD session (4 h), 2 and 3 doctors, arrival rate 40–70 patients/hour, band mix 15/35/50, consult time ~ lognormal (mean 5 min), 20 random seeds.
- Compare **FIFO** vs **AROGYAflow** (bands + aging + cap + review interleave with 15% returning patients).
- Report: median and 90th-percentile wait per band, max routine wait, % exceeding 90 min, review wait. Charts: bar chart per band, wait distribution.

### 25.2 Triage validation with a doctor
- 30 written patient cases (10 per department), including 6 red-flag cases and mixed languages.
- One doctor (TIET health centre or a local hospital) labels each with Emergency / Urgent / Priority / Routine.
- Report: agreement %, confusion matrix, red-flag sensitivity (must be 100%), cases of disagreement with explanations. Doctor's name/role acknowledged with permission.

### 25.3 Language and consistency check
- 10 cases × 3 phrasings (English, Hinglish, Hindi) → % with identical band. Also age/gender swaps on 5 cases → band must not change except where a rule explicitly uses age.

### 25.4 Fusion evaluation
- Model vs averaging (and max-selection) on all test pairs; EN, SSIM, MI, Qabf (mean ± std); visual grid of 4 examples; inference time on the Mac.

### 25.5 System test
- Run demo mode for 30 minutes; record queue stats, no errors, all transitions exercised.

---

## 26. Build plan and milestones

| Week | Dates | Deliverables |
|---|---|---|
| 1 | 2–8 Nov | Repo + tooling; models + seed; auth; Register with keyword + rules triage (no LLM yet); New-lane ordering + Call next + Doctor View basics; TV board basic; Socket.IO wiring; **Spikes:** Ollama model benchmark (pick `llmModel`), fusion model runs on Mac with one pair |
| 2 | 9–15 Nov | LLM triage + confidence + red-flag flow + band changes; Missed/rejoin; Patient Page + slip + QR; i18n EN/HI + TTS; tests ordering + Diagnostics Desk + uploads; Review lane + check-in + reservation; referrals |
| 3 | 16–22 Nov | Fusion service + auto-trigger + fusion viewer; estimates; Stats + Audit; housekeeping job; Demo mode + bots; wayfinding as text (map/AR Phase 2, §28 Q2); SimPy simulation; fusion eval script |
| 4 | 23–28 Nov | Doctor validation of triage; language check; final metrics; bug bash; report and slides update; rules poster; rehearsal of the §6.4 story ×3 |
| – | 29 Nov | Final evaluation |

---

## 27. Out of scope / future work (to present as Phase 2)

Appointments and ABHA-based booking · ABDM Scan & Share integration · unit-day rosters · senior/junior escalation ("Escalate to consultant") · multi-scan fusion · SMS/WhatsApp/email notifications · billing and pharmacy · admin panel · privacy, consent and DPDP compliance · emergency department module · paediatrics department · DICOM support and PACS/HIS integration · multi-hospital deployment · cloud hosting · regulatory approval and clinical trials · continuous model improvement · patient pre-fill of registration and self check-in for review (§28 Q1, Q6) · **2D floor map and AR wayfinding** (Unity prototype from the mid-sem review) · **LLM case summary (AI prose)**: overview, key points, recurring issues and advice written by the local LLM on top of the v0.1 code-built case history, with citation/dose checks, caching and "Out of date", prefetch, Copy to notes, feedback and the §8A.11 evaluation (PRD §8A, Phase 2).

---

## 28. Open questions

| # | Question | Options | Needed by |
|---|---|---|---|
| Q1 | Can patients pre-fill registration themselves (QR at entrance) before staff confirm? | **Resolved: (b) staff only** in v0.1; patient pre-fill is Phase 2 (§27) | Week 2 |
| Q2 | Wayfinding / AR approach | **Resolved (2026-11-26):** v0.1 shows each destination as text (location name + floor, EN/HI) on the patient page; a 2D floor map and AR wayfinding are Phase 2 (§27) | Week 3 |
| Q3 | Final Ollama model | **Resolved: `llama3.2:3b`** + `vocab` prompt (§8.7) | End of Week 1 |
| Q4 | Final fusion model and weights | **Resolved: SwinFusion**, pretrained PET-MRI weights (§10.2) | End of Week 1 |
| Q5 | Doctor for triage validation | **Open:** name / availability; until then the 30 triage cases are author-labelled and the doctor-label targets in §2.3 are not measured | Week 3 |
| Q6 | Patient self check-in for review from the patient page (depends on Q1) | **Resolved: No** in v0.1 (staff check-in at the desk); Phase 2 with Q1 | Week 2 |

---

## 29. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Fusion model won't run or no medical weights | Title component missing | Week 1 spike; fallback model; Colab fine-tune; baseline always available |
| Small LLM weak at Hinglish/Hindi | Poor extraction | Chips as primary signal; few-shot prompt; keyword fallback; benchmark early |
| LLM too slow on the Mac | Slow registration | Smaller model; warm-up; 6 s timeout fallback |
| Solo developer, tight timeline | Incomplete demo | Strict build order; core loop first; demo mode makes partial features presentable |
| Clinical rules questioned by panel | Credibility | Rules as editable data; doctor validation; framed as decision support |
| Earlier reports contained results not from own runs | Integrity risk at final eval | Replace all with results from §25 scripts; keep code and logs ready |
| Live demo failure | Bad impression | Rehearse; seeded data; screen recording backup |
| Network issues at venue | Phones can't reach server | Mobile hotspot from the presenter's phone; patient page also demoable on the laptop |
| Sustained overload (arrivals 2–3× what the doctors can see) | Everyone in the backlog passes the 90-min cap, and §7.2 puts capped patients ahead of new Urgent ones, so Urgent waits fall back to FIFO (queue simulation, `eval/queue_sim/REPORT.md`) | Kept as specified for v0.1 (§2.3 targets are at normal load; never happens up to ρ 1.05). In a real deployment: more doctors on the roster, or keep URGENT ahead of capped Priority/Routine patients (a §7.2 change, Phase 2 decision) |

---

## 30. Acceptance criteria (master checklist)

**Registration and triage**
- [ ] AC1 Staff can register a new patient in ≤ 60 s and print a slip with a working QR.
- [ ] AC2 Phone lookup autofills returning patients and blocks duplicates in the same dept/day.
- [ ] AC3 Triage returns band, reasons and confidence within 6 s even with Ollama stopped.
- [ ] AC4 Any keyword red flag produces a red-flag banner regardless of LLM output.
- [ ] AC5 LOW confidence shows "Nurse please check" with no preselected band.
- [ ] AC6 Changing a suggested band or overriding a red flag requires a reason and creates an audit entry.

**Queues and calling**
- [ ] AC7 New lane order matches §7.2 for the worked example and unit tests.
- [ ] AC8 A patient waiting ≥ 90 min appears at the top of the New lane.
- [ ] AC9 Call next follows the 3:1 interleave and prefers reserved reviews.
- [ ] AC10 Two simultaneous Call next requests never assign the same patient.
- [ ] AC11 Missed → rejoin places the patient after the next 2; second miss → no-show.
- [ ] AC12 Referral creates a target-dept visit with the original arrival time and a new token.

**Tests, review and fusion**
- [ ] AC13 Ordered tests appear on the correct worklist and on the patient page with locations.
- [ ] AC14 Completing the last test sets REPORTS_READY; check-in creates a review token.
- [ ] AC15 Review reserved for the ordering doctor for 30 min, then available to the dept.
- [ ] AC16 MRI + PET completion triggers fusion; the viewer shows MRI | PET | Fused + blend slider.
- [ ] AC17 Fusion failure shows originals and a re-run option.

**Patient-facing**
- [ ] AC18 Patient page updates within 1 s of any status change and alerts on CALLED.
- [ ] AC19 Patient page and TV work in English and Hindi.
- [ ] AC20 TV announces each call in Hindi and English, without overlap.
- [ ] AC21 TV never shows names, scores or symptoms.
- [ ] AC22 Estimates show a range and "Paused" when no doctor is available.

**Operations and evidence**
- [ ] AC23 Roster changes take effect immediately (room shown on calls, break blocks calling).
- [ ] AC24 Housekeeping expires missed windows, review validity and day-end correctly.
- [ ] AC25 Stats page shows per-band average/max waits and override counts.
- [ ] AC26 Demo mode preloads, runs and resets cleanly; the presenter can control one doctor live.
- [ ] AC27 SimPy, triage and fusion evaluation scripts run end-to-end and produce charts/tables.

---

## 31. Glossary

| Term | Meaning |
|---|---|
| OPD | Outpatient Department — patients who see a doctor and go home the same day |
| Triage | Sorting patients by urgency |
| Band | Urgency level: Urgent, Priority, Routine |
| Red flag | A danger sign that means the patient should go to Emergency, not the OPD queue |
| Lane | A visible line: New (Urgent care / General) or Reports review |
| Aging | Waiting time adds to priority so nobody waits forever |
| Cap / max-wait | After 90 minutes waiting, the patient moves to the front |
| Interleave | Mixing reviews into new consults (1 review after every 3 new) |
| Roster | Which doctor sits in which room today |
| Referral | Sending a patient to another department |
| Attendant | Family member accompanying the patient |
| LLM | Large Language Model — here a local AI (via Ollama) that turns symptom text into structured data |
| Ollama | Free tool to run LLMs locally on the Mac |
| MRI / PET | Brain scans: MRI shows structure, PET shows activity |
| Image fusion | Merging aligned MRI and PET images into one image |
| CNN / Transformer | Two kinds of neural networks: CNNs look at local image patches; Transformers relate distant parts of an image. "Hybrid" uses both |
| SSIM, Entropy, MI, Qabf | Image-quality scores for fusion (§10.5) |
| ABHA / ABDM / Scan & Share | India's digital health ID / mission / QR-based instant OPD registration |
| SimPy | Python library for simulating queues |
| Socket.IO | Library for instant (real-time) updates between server and browsers |

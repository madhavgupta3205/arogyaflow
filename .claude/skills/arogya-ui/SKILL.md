---
name: arogya-ui
description: AROGYAflow design system and UI rules. Use for ANY work on client/ — building, styling or reviewing a page, component, layout, colour, typography or copy.
---

# AROGYAflow UI design system

The product is a working tool for a busy government hospital, not a startup landing page. It should feel calm, clinical, dense where staff work, and huge where the public looks. Think of hospital signage and well-made internal tools (Linear, Stripe Dashboard, GOV.UK), not AI-generated SaaS templates.

## 1. Banned (these make it look AI-generated)
- Gradients of any kind, especially purple/blue; glassmorphism; glow effects; neon
- Emoji anywhere in the UI; sparkle ✨ "AI-powered" badges
- Hero sections, marketing headlines, "Welcome back, Dr. Kaur! 👋"
- Every block wrapped in a rounded-2xl card with a drop shadow; cards inside cards
- Fake KPI tiles with trend arrows and percentages we don't actually compute
- Centered single-column layouts on desktop tools
- Decorative illustrations, stock icons used as decoration, lorem ipsum, placeholder avatars
- Animations beyond a 150 ms fade/slide; bouncing, pulsing (except the CALLED alert)
- Exclamation marks in copy; vague copy like "Something went wrong!"

## 2. Tokens (define once in Tailwind theme + CSS variables; never use raw hex in components)

**Colour.** Neutral base (Tailwind `slate`). One brand colour: deep teal `#0F766E` (teal-700) for primary actions and focus rings only.

| Meaning | Background | Text / border | Use |
|---|---|---|---|
| Urgent | red-50 | red-700 | band chip, red-flag banner (red-600 fill, white text) |
| Priority | amber-50 | amber-800 | band chip |
| Routine | slate-100 | slate-700 | band chip (not green; routine isn't "good") |
| Review lane | sky-50 | sky-800 | lane chip, review rows |
| Success / done | emerald-50 | emerald-700 | completed tests, saved |
| Warning / nurse check | amber-100 | amber-900 | flags |

Colour is never the only signal: every chip also has a text label, and lanes have names.

**Typography.**
- UI: **IBM Plex Sans**; Hindi: **IBM Plex Sans Devanagari** (same family, so mixed text looks consistent); tokens, times and IDs: **IBM Plex Mono** or Plex Sans with `font-variant-numeric: tabular-nums`.
- Staff, Doctor, Diagnostics: base 14 px, table text 13 px, page title 18 px semibold. No text larger than 24 px.
- Patient page: base 17 px, token 56 px.
- TV: token in Now calling ≥ 120 px, lane tokens ≥ 56 px, labels ≥ 28 px.
- Weights: 400 and 600 only (500 for table headers).

**Shape and space.** Radius 6 px (`rounded-md`) for inputs, buttons, chips; 8 px max for panels. 1 px `slate-200` borders separate regions; shadows only on overlays (dialogs, popovers, toasts). 4 px spacing grid; desktop page padding 24 px; dense table rows 40 px.

## 3. Layout per screen
- **Staff Desk, Doctor View, Diagnostics (desktop ≥ 1366 px):** left nav 220 px (text + small icon), fixed top bar 52 px, content uses full width. Prefer **tables and split panes** over cards. Doctor View = queue list (left, ~38%) + active patient (right). Exactly one primary (teal) button visible per panel; everything else secondary/ghost.
- **Patient page (mobile, 360 px+):** single column, status card first, large tap targets (≥ 48 px), language toggle top-right, no navigation menu.
- **TV board (1920×1080):** dark `slate-950` background, white text, one column per department, generous spacing, no scrolling, no hover states. The newest call highlighted with a teal left bar for 10 s.
- **Slip (80 mm print):** black on white only, token biggest, QR bottom, no colour.

## 4. Components (shadcn/ui, restyled with the tokens above)
- Buttons 36 px high on desktop, 48 px on mobile. Labels are verbs: "Call next", "Order tests", "Check in".
- Band and lane **chips**: small, rounded-md, background + text colour from the table, uppercase 11 px semibold letter-spaced.
- Tables: sticky header, zebra off, row hover `slate-50`, right-aligned numbers, waited time like `42 min`.
- AI output (triage suggestion, case summary, fused image) gets a small neutral tag **"AI suggestion"** or **"AI · verify"** in slate, never sparkles or brand colour.
- Red-flag banner: full width, red-600 background, white text, the reasons listed, two clear buttons. It is the only loud element in the app.
- Every list/table has real **empty, loading (skeleton rows) and error** states with specific copy, e.g. "No patients waiting in Medicine", "Couldn't load the queue. Retrying…".
- Forms: label above input, helper/error text below in 12 px, Enter submits, visible focus ring (teal).
- Icons: lucide-react, 16 px, stroke 1.75, only where they aid scanning.

## 5. Copy
Short, plain, specific, sentence case. Times as "10:42" and "25–40 min". Write for a tired nurse at 10 am with 60 people in front of her. Hindi strings are proper translations, not transliterations.

## 6. Before calling any UI work done
1. Open the page at its real size (desktop 1366×768, phone 390×844, TV 1920×1080) and look at it.
2. Check against section 1: remove anything banned.
3. Check contrast (text ≥ 4.5:1), keyboard focus, and that nothing overflows with long Indian names (e.g. "Venkatasubramanian Raghunathan") or Hindi text.
4. Check empty, loading and error states by forcing them.
5. Report what you checked and anything you weren't sure about.

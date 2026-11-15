# Claude Code playbook for AROGYAflow (keep this open all week)

## 0. The one idea that makes everything click

There are **two kinds of memory**:

| | What it is | Survives `/clear`? |
|---|---|---|
| **Context** (Claude's short-term memory) | Everything in the current chat: your messages, files it read, command output | ❌ No, `/clear` empties it |
| **The project** (long-term memory) | Files on disk: code, `CLAUDE.md`, `PRD.md`, `PROGRESS.md`, git history | ✅ Yes, `/clear` never touches files |

So `/clear` is like a new engineer starting a shift: they've forgotten yesterday's chatter, but they read the handover note (`PROGRESS.md`), the rules (`CLAUDE.md`, loaded automatically) and the spec (`PRD.md`), and the code is all still there.

**Why clear at all?** Context has a limit, and Claude gets worse as it fills: it forgets instructions and makes more mistakes. A phase of building fills it with old file reads, test logs and failed attempts. Clearing after each phase gives the next phase a fresh, sharp Claude that reads only what it needs. **Nothing is lost, because everything important is in files.**

---

## 1. One-time setup (tonight, ~1 hour)

### 1.1 Tools (Terminal)
```bash
# Homebrew packages
brew install node git python@3.11 gh
brew tap mongodb/brew && brew install mongodb-community
brew services start mongodb-community

# Ollama: install the app from ollama.com (it runs in the menu bar), then:
ollama pull qwen2.5:3b
ollama pull llama3.2:3b
ollama pull qwen2.5:7b        # only with 16 GB+ RAM
```

### 1.2 Claude Code
```bash
curl -fsSL https://claude.ai/install.sh | bash   # if this fails, use the command on code.claude.com/docs/en/quickstart
claude --version
```

### 1.3 Project folder (exactly these files, nothing else)
```bash
mkdir ~/Desktop/arogyaflow && cd ~/Desktop/arogyaflow
git init
mkdir -p .claude/skills/arogya-ui
# copy into ~/Desktop/arogyaflow:
#   CLAUDE.md, PRD.md, BUILD_PLAN.md, PLAYBOOK.md
#   SKILL.md  →  ~/Desktop/arogyaflow/.claude/skills/arogya-ui/SKILL.md
touch PROGRESS.md
git add . && git commit -m "Project docs"
```
**Don't** put the mid-sem report PDF in the folder. It's large, and its old results would confuse Claude.

Optional but smart (a free backup in case your Mac dies): `gh auth login`, then `gh repo create arogyaflow --private --source=. --push`.

### 1.4 First Claude Code start
```bash
cd ~/Desktop/arogyaflow
claude
```
- It asks you to **trust the folder** → yes.
- Type `/login` and sign in with your claude.ai account.
- Type `/status` to check you're signed in with the right plan.

### 1.5 Settings to change (inside Claude Code)
| Command | Set it to | Why |
|---|---|---|
| `/config` | Turn on **Push when actions required** and **Push when Claude decides** | Your phone pings you when Claude needs approval or finishes |
| `/permissions` | Allow: `npm test`, `npm run typecheck`, `npm run dev`, `npm run seed`, `git add`, `git commit`, `python`, `pip` | Stops it asking "allow?" 50 times. (On Pro/Max, *auto mode* may already handle most of this.) |
| `/usage` | Just check it daily | A week of heavy building uses a lot. Know where you stand before starting a big phase |
| `/model` | The most capable model for planning and hard phases (2, 12) | Quality matters most where the logic is hardest |

Install the Claude app on your phone (type `/mobile` in Claude Code to get a QR code to the app store) and sign in with the same account.

### 1.6 Mac settings (for away mode)
- Keep the charger plugged in and the **lid open** (closing it sleeps a MacBook).
- System Settings → Lock Screen / Battery: prevent automatic sleep when on power.
- Or prefix commands with `caffeinate -dis` (shown below), which keeps the Mac awake while that command runs.

---

## 2. Your terminal layout (4 tabs, every day)

| Tab | Command | Purpose |
|---|---|---|
| 1. **Build** | `cd ~/Desktop/arogyaflow && claude --remote-control "AROGYA build"` | Main Claude Code session |
| 2. **App** | `npm run dev` (once Day 1 is done) | Runs the app; open http://localhost:5173 |
| 3. **Fusion** | `cd ~/Desktop/arogyaflow && claude` | Parallel session, only for `fusion-service/` and `eval/` |
| 4. **Shell** | plain terminal | `git log`, `npm run seed`, quick checks |

Ollama and MongoDB run in the background (menu-bar app and `brew services`), so they don't need a tab.
Open VS Code on `~/Desktop/arogyaflow` beside it, only to **read** changes (Source Control panel shows every diff).

---

## 3. How the UI skill loads (you don't have to do anything)

- At session start, Claude Code sees each skill's **one-line description**. The arogya-ui one says "use for ANY work on client/".
- When a task touches the UI, Claude reads the full `SKILL.md` automatically. CLAUDE.md also tells it to.
- To force it, type `/arogya-ui` at the start of a UI prompt, or write "follow the arogya-ui skill".
- To check what's loaded, type `/context`.

---

## 4. Sessions: which, when, why

| Session | When | Name it |
|---|---|---|
| **One per phase** (BUILD_PLAN Prompt 0, 1, 2, …) | Each phase starts fresh, then `/clear` when committed | `/rename p02-queue` |
| **Fusion** (tab 3) | Day 0 spike, then Day 5 | `/rename fusion` |
| **Review** (fresh) | After phases 2, 4, 6, 12, and before the final day | `/rename review-p04` |
| **Questions** | "What does this file do?", "Explain this error" | `/rename questions` |

Rules:
- Never run two sessions on the **same folder area** at once (app vs. fusion is fine).
- New day = new session. Don't continue yesterday's session for new work; let `PROGRESS.md` carry the memory.
- To return to an unfinished phase: `claude --continue` (last session) or `claude --resume` (pick from list).

---

## 5. The phase loop (do exactly this, every phase)

1. In the Build tab: type `/clear` (or open a new session) → `/rename p03-triage`.
2. Press **Shift+Tab** until it shows *plan mode on*.
3. Paste the phase prompt from BUILD_PLAN.md.
4. **Read the plan.** Check that it matches the PRD sections and only touches this phase's files. If anything is off, say so now; fixing a plan is cheap, fixing code is expensive.
5. Approve the plan → Claude builds.
6. Wait for it to show **passing typecheck and test output**. No output = not done. Say: "Show me the test output."
7. In VS Code Source Control, skim the changed files. Look for surprises (files you didn't expect, deleted code).
8. In the browser, click through the feature for 5 minutes. If it's UI: screenshot → paste into Claude Code → "Review this against the arogya-ui skill; list everything generic or AI-looking and fix it."
9. Claude updates `PROGRESS.md` and commits (CLAUDE.md tells it to). Confirm with `git log --oneline -3` in the Shell tab.
10. `/clear`. Next phase.

When context fills mid-phase (check `/context`; roughly half full), type `/compact keep the plan, changed files and test commands` and continue.

---

## 6. When something goes wrong

| Situation | Do this |
|---|---|
| Claude is heading the wrong way | **Esc** (stops it, keeps context), then redirect |
| It made a mess of the last few steps | **Esc Esc** or `/rewind` → choose the point to go back to |
| You've corrected it twice on the same issue | `/clear`, then re-prompt with what you learned ("Last attempt failed because X; do Y instead") |
| The app is broken and you don't know why | Paste the **exact** error: "Here's the error: … Find the root cause and fix it. Don't hide or suppress the error." |
| Everything is broken | Shell tab: `git status`, then `git restore .` (drops uncommitted changes) or `git reset --hard HEAD` (back to last commit) |
| It added something not in the PRD | "Remove X; it's not in the PRD." |
| You want an independent check | New session: `/code-review`, or "Review the last commit against PRD §7. Only report problems that affect correctness or the PRD." |

---

## 7. Away mode (Remote Control): keep building when you're out

Remote Control lets you see and steer the session on **your Mac** from the Claude app on your phone or claude.ai/code. Claude keeps running on the Mac, so **the Mac must stay on, awake and online**.

### Before you leave
1. Make sure you're **present for the plan** (step 4 above). Approve it, then go.
2. Start the session with remote control and keep-awake:
   ```bash
   cd ~/Desktop/arogyaflow
   caffeinate -dis claude --remote-control "AROGYA p04"
   ```
   Or, inside an already-running session, type `/rc`.
3. Open the Claude app on your phone → the session appears in the Code list (or scan the QR shown in the terminal).
4. Give it a task with a **clear finish line**, e.g. "Implement the plan. Keep going until `npm test -w server` and typecheck pass. Then update PROGRESS.md and commit."

### While away
- Your phone gets push notifications for approvals and questions; approve from the app.
- You can type messages and send screenshots from your phone just like in the terminal.
- If the Mac sleeps or Wi-Fi drops, it reconnects when it's back, but **no work happens while it's asleep**.

### Good phases for away mode
Backend logic with tests (Prompts 2, 3, 4, 9), evaluation scripts (11, 14), and the fusion spike.
### Bad phases for away mode
UI phases (5, 6, 7, 13, 15) need your eyes, and first plans need your approval.

---

## 8. Daily rhythm (15–22 Nov)

| Time | What |
|---|---|
| Morning (30 min) | Read `PROGRESS.md`; `/usage`; start the day's first phase **in plan mode**, approve the plan |
| Day | Phase loop. Run backend phases in away mode while you're at college or busy |
| Evening (1 h) | Click through everything built today; UI screenshot reviews; fix list |
| Before sleep | Commit; push to GitHub; write tomorrow's first step in `PROGRESS.md` |

---

## 9. Command cheat sheet

| Command / key | Does |
|---|---|
| `claude` | Start a session in this folder |
| `claude --remote-control "name"` | Start with phone access on |
| `claude --continue` / `claude --resume` | Reopen last session / pick one |
| `/clear` | Empty context (files untouched) |
| `/compact <what to keep>` | Shrink context but keep the important bits |
| `/context` | See how full context is and what's loaded |
| `/rename name` | Name the session |
| `/rc` | Turn on remote control in a running session |
| `/permissions` · `/config` · `/model` · `/usage` · `/status` | Settings and checks |
| `/code-review` | Fresh review of the current changes |
| `/btw question` | Side question that doesn't fill context |
| `/arogya-ui` | Force-load the UI skill |
| **Shift+Tab** | Toggle plan mode |
| **Esc** / **Esc Esc** | Stop / rewind |
| `@path/to/file` | Point at an exact file |
| Paste an image | Share a screenshot (UI review, error popups) |

---

## 10. The ten rules

1. One phase per session; `/clear` after every commit.
2. Plan mode first for anything bigger than a small fix.
3. Point at **PRD sections**, never "read the whole PRD".
4. "Done" means you saw passing tests and typecheck.
5. Commit after every working step; push daily.
6. Paste exact errors and screenshots, not descriptions.
7. Two failed corrections → `/clear` and re-prompt better.
8. Never let it add features that aren't in the PRD.
9. UI: screenshot review against the arogya-ui skill, twice per screen.
10. Away mode only for phases with tests as the finish line, Mac plugged in and awake.

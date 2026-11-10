# cc-code

> Version: **1.27.0** ｜ English ｜ [简体中文](./README.md)

> Since 1.27.0 cc-code ships a **field profile** in two layers: the project profile `.cc-code/profile.json` (generated with full defaults, committed) is the baseline, and the personal `~/.cc-code/profile.json` (never committed) overrides it only for machine- and taste-scoped keys. Tech defaults, workflow numbers and switches live in one place; scripts read it directly, agents read only their own section. See [docs/PROFILE.md](./docs/PROFILE.md).

> A minimalist development workflow system — puts the LLM into a "cognitive sandbox" so it becomes a precise, stable, traceable automated software machine.

## Architecture at a glance

One sentence: **you only make the calls, the controller only relays, six agents each own one layer, and all state lives in files.**

```
                        You (the owner)
      Only step in at key gates: approve requirements / approve tech / say "locked" / answer on errors
                            │
                            ▼
               ┌──────  Controller (orchestrator)  ──────┐
               │   plays no role · reads no code          │
               │   only relays · only writes coordinates   │
               └──┬─────┬─────┬──────┬─────┬──────┬──┘
                  ▼     ▼     ▼      ▼     ▼      ▼
                 pm    uiux  architect dev checker curator
                  │     │      │       │      │       │
              ask needs draw  settle   write  verify   distill
              & infer    proto tech     code   (real    lessons
              platforms  &     specs    in one scripts)  (silent
              & stacks   style & plans  pass   verdicts  background)
```

- The **controller** is not a role: it relays your words to the right agent and back verbatim, and only writes one line into `status.md` — where we are, what is blocked, what is next.
- **Role = agent**: requirements belong to pm, visuals to uiux, tech to architect, code to dev, verification to checker, lessons to curator — vertical ownership, no overreach. Whoever writes the standard never judges the result, and whoever judges never edits the standard.
- **You appear at only 4 kinds of gates**: requirements & prototype approval, tech approval, style "locked" (the single visual gate), and being asked on errors.

## Three chains: how to use it from minute one

Everything in cc-code = **three paired chains + one error line**. Every chain has the same rhythm: **plan → you approve → auto execute → machine verification → deliver**.

```
 Chain 1  New project     plan (needs→proto→tech) → approve ① → approve ② → full build → machine check → ship
 Chain 2  Add a feature   scan conflicts → approve → incremental build → machine check → ship
 Chain 3  Set/restyle UI  direction → style board → you say "locked" → implement → machine check → ship
 Error line  Fix a bug    reproduce (must fail) → root cause → fix plan → auto repair → machine check
```

| You want to… | Entry command | What happens automatically | What you do |
| :--- | :--- | :--- | :--- |
| Build a new project | `/cc-code:plan-mvp` | Preheat pm/uiux/architect once → pm baseline → uiux and architect in parallel → auto `agent-mvp` full build → `check-fix` gate | Review two summaries, approve twice |
| Add a feature | `/cc-code:plan-feature` | conflict scan → auto `agent-feature` incremental build → `check-fix` | Review once, approve once |
| Set or restyle frontend | `/cc-code:plan-uiux` | style board → after you say "locked", auto `agent-uiux` implements | Look at the board, say "locked" |
| Fix an error | `/cc-code:plan-debug` | reproduce → cause → plan → auto `check-fix` repair | Answer one question, only if asked |
| Tiny change | `/cc-code:just-do-it` | dev writes it in one pass, logs it | Nothing |

> Pairing: plan-mvp ⇄ agent-mvp, plan-feature ⇄ agent-feature, plan-uiux ⇄ agent-uiux; errors go through plan-debug, which auto-chains check-fix. Execution commands run with zero questions (spec gaps are suspended and reported once at the end).

## Install

```bash
# 1. Add this repo as a marketplace
/plugin marketplace add http://git.domob-inc.cn/ai-builder-project/cc-code.git

# 2. Install the cc-code plugin
/plugin install cc-code
```

## Quick start

In any project root:

```
/cc-code:init
```

- **New project**: scaffold the workspace and start from pm; **existing project** (no `.cc-code/`): deterministic takeover forensics writes all facts into `active/` and generates a six-page interactive static doc site.
- **Older workspace version**: automatic upgrade migration — archive → inventory → migrate → verify → restore → stamp, with zero deletions.

## Command lifecycle

`plan-mvp` → `plan-uiux` (frontend) → `agent-mvp` (common module first, then modules dependency-driven) → `check-fix` → `pr` → `deploy`; iterations: `plan-feature` ⇄ `agent-feature`; restyling: `plan-uiux` ⇄ `agent-uiux`; bugs: `plan-debug` → (auto) `check-fix`.

## What it is

cc-code is a Claude Code plugin that turns AI coding into an exact, spec-driven pipeline: memory, state and rules live in static files under `.cc-code/` (never in model memory). Work is split by the module codes of the prd module list and executed dependency-driven: one Workflow call per feature, a module starts as soon as its prerequisites finish, and check scripts are organized per module and reused across runs. Everything is planned as requirement assertions, executed in one complete pass, and gated by `/cc-code:check-fix`, which accepts only machine verdicts from real scripts. The constitution: **only results matter** — generated code carries zero comments, because no human will review it.

**Full documentation is maintained in the [Chinese README](./README.md).**

## License

MIT

Copyright (c) 2026 [rongye.liu](https://rongyeliu.com)

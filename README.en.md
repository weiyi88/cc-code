# cc-code

> Version: **1.21.0** ｜ English ｜ [简体中文](./README.md)

> A minimalist development workflow system — puts the LLM into a "cognitive sandbox" so it becomes a precise, stable, traceable automated software machine.
> Constitutional principle: **own the result, not the process** (whether the result meets the requirements is the only yardstick).
> Built on four iron rules: **Context Minimization · Decision Serialization · Memory Externalization · active Three Criteria**.

---

## Table of Contents

- [Design Philosophy](#design-philosophy)
- [Core Logic](#core-logic)
- [Orchestration (1.8.0)](#orchestration-180-role--agent-the-main-thread-only-relays)
- [In-place update + retire-by-move (1.7.0)](#in-place-update--retire-by-move-170)
- [Frontend & Visual (1.11.0)](#frontend--visual-110)
- [Team Collaboration (1.19.0)](#team-collaboration-1190)
- [Installation](#installation)
- [Full Lifecycle](#full-lifecycle)
- [Quick Start](#quick-start)
- [Codex CLI Support (1.1.0)](#codex-cli-support-110)
- [Optional Enhancement: codegraph](#optional-enhancement-codegraph)
- [Skill List (19)](#skill-list-19)
- [Agents (6)](#agents-6)
- [File Layering (L0~L4)](#file-layering-l0l4)
- [Directory Architecture](#directory-architecture)
- [Role Serialization](#role-serialization)
- [Experience Sediment (1.10.0, fully automatic)](#experience-sediment-fully-automatic)
- [The Only Stop Hook](#the-only-stop-hook)
- [Scattered-File Migration](#scattered-file-migration)
- [Onboarding](#onboarding)
- [License](#license)

---

## Design Philosophy

LLMs writing code suffer three diseases: **forgetting the goal mid-way, context rot, and hallucinating from memory**.
cc-code's prescription: **externalize all memory, state, and rules into `.cc-code/` static files**. The AI locates itself by reading files per protocol each session, not by brain capacity.

```
① Memory/log/state fully externalized ── not in the agent, in .cc-code/ static files
② Responsibility verticalized ── each role owns one layer, clean context, no overreach
③ active three criteria ── latest + most complete + purest (hard iron rule)
④ Single source of truth for rules ── each rule is written exactly once, on its
   audience's mandatory path; restating it elsewhere is forbidden
   (copies are the precondition for drift; a prompt library has no tests and no CI,
    so drift never raises an error)
⑤ Anti-vibecoding three diseases:
   logic drift → one-way info flow + codegraph never generates intent layer
   redundancy piling → in-place convergent writes (active three criteria + in-place update)
   arrogant skipping → multi-role separation: planning lands the spec,
                        execution implements it in one pass
```

Which layer a rule belongs to is settled by three questions (still true for another role → shared section / role-specific → that role's card / a subagent needs it → its own system prompt / it constrains artifact format → that template's header). Decision table in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md#规则归属单一出处ssot分层--0131-立规).

## Core Logic

### Role Serialization (pm → uiux → architect → dev)

```
pm ──► uiux ──► architect ──► dev
(logic) (layout+look) (contract)  (code: one full implementation)
```

Each role's must-read / writable / forbidden permissions live only in `templates/Agent.md` §3 (single source; no copy here).
uiux appears on the planning side only (`plan-mvp` / `plan-feature` / `plan-uiux`) and writes two files: `ux.md` (interaction and layout) and `design.md` (style and look). It never writes project code and never appears in any `agent-*` command. Style implementation is done by dev; restyle implementation is done by `agent-uiux`.

### Orchestration (1.8.0): role = agent, the main thread only relays

```
 Human ◄──────────────► Main thread (orchestrator: plays no role, reads no code, never answers for the human)
                         │  writes only status.md (coords/blockers/next + the "Style:" line) + appends to backup/milestone-log.md
                         │
   Planning (plan-mvp / plan-feature)       strictly pm → uiux → architect
     1. dispatch pm (fresh context) ─ one question at a time ◄──► human's words relayed verbatim to the same pm
            ├─ infers which ends exist and each end's form, plus the default stack and the one component-library family → writes them into the requirement summary (no questionnaire, "I picked this… say if you want it changed")
            └─ human approves requirements & prototypes (approval #1) → pm lands prd; uiux lands ux.md (page list / ASCII prototypes / testids / five states / breakpoints / flow)
     2. dispatch architect (fresh context) ─ asks tech points one by one ◄──► human
            ├─ requirement conflict → restated in business language → human decides → pm / uiux hand back a revision summary (no writes in plan mode) → back to architect
            └─ human approves the design (approval #2) → architect lands project / data / api / tasks.md (phases / lanes / tasks; project.md §9 keeps only a pointer)
   Style gate (plan-uiux, frontend projects)
     dispatch uiux ─ direction cards (only for marketing/brand forms when the human gave no direction) → design.md draft → style board
            └─ the human says "定了" (the only visual gate) → design.md locked → agent-mvp's visual foundation
   Execution (agent-*)
     the main thread runs tasks-plan.sh and copies its schedule verbatim (never re-reasons it) →
     lanes ≥2: Workflow runs layer by layer, dispatching dev (one dev subagent per lane;
     Workflow unavailable → fall back to several Agent calls in one message);
     no lanes, a single lane, or nothing to run side by side → dispatch dev serially, one full implementation per lane
     (spec gaps parked, handed over once at the end)
   Restyle (plan-uiux mode two ─► agent-uiux)
     uiux target design.md ─► before/after board ─► "定了" ─► agent-uiux lands it
   Debug (redesigned in 1.21.0; the single entry for errors, human-triggered)
     the inspector reproduces the symptom as a failing check script (a reproduction only counts when the script fails) ─► traces the cause ─► computes the blast radius and the plan ─► reports four sections (error / cause / plan / after-fix effect; before / after ASCII prototypes when pages are involved)
     ├─ normal ─► auto-invokes check-fix: dev fixes per the plan ─► the reproduction script turns green + in-scope assertions pass ─► ticket archived; the reproduction script stays forever as a regression
     └─ cannot reproduce / no expectation source / spec wrong ─► one question to the owner (with a recommended answer); a new page / module / API = a new feature ─► hand to plan-feature (the only exit)
```

| agent | Model tier |
| --- | --- |
| `pm` | opus |
| `architect` | opus |
| `dev` | inherit (main session's) |
| `qa` | sonnet (since 1.17.0 refitted as the inspector: compares only this change against the requirements) |
| `uiux` | opus |
| `curator` | sonnet |

Who writes which file: see `templates/Agent.md` §2 / §3 (single source; not copied here).

Every agent except curator has `memory: project` (stored in the generated project's `.claude/agent-memory/<agent>/`, role-specific lessons only); project conventions are always read from `.cc-code/active/*`, never from memory. On Codex this release only guarantees the generation chain still works (the inherit tier writes no model line and follows the parent session; uiux's opus tier maps to gpt-5.4 + effort high).

**Owner participation points (the only ones in the whole flow)**:

| Moment | What you do | What you don't |
| :--- | :--- | :--- |
| **Requirements & prototypes approval** (plan-mvp / plan-feature) | Review pm's requirement summary (ends / forms / default stack / family) + uiux's page prototypes; approve once | Tech details, visual values |
| **Tech approval** (plan-mvp / plan-feature) | Review architect's design; approve once | Page look |
| **Style "定了"** (plan-uiux, the only visual gate) | Review the style board and say "定了" to lock; max 3 rounds per direction | Code implementation |
| **Direction cards** (conditional) | Only for marketing/brand forms with no direction given: pick from recommended 1 + contrasting 2; saying nothing uses the recommendation | Specific color values |

### Parallel Lanes & Scripted Scheduling (since 1.6.0, redone in 1.18.0): role serialization ≠ single thread

Serialization locks the **role order** and the **dispatch order**, not "one worker per role". Since 1.18.0 "how to split, what to build" lives in the new file `active/tasks.md` (three tables: phases / lanes / tasks, sole writer architect; `project.md` §9 keeps only a pointer). "Which layers, whether lanes can run at once, which lanes are done, which lane owns a changed file" is computed entirely by two zero-LLM scripts; the main thread **copies their output verbatim and never re-reasons it**:

```
 Plan (architect): tasks.md splits phases → lanes → gives each lane its "may write only" paths
                   files several lanes need → a separate "foundation" lane, first
                   must pass the tasks-lint.sh check before landing (never ship a broken table)
        ▼
 Execute (main):   tasks-plan.sh plan <selector>, copy the schedule verbatim
        ▼
 foundation (single thread)
        ▼
 Workflow layer 1: Dev A ┃ Dev B ┃ Dev C      one dev subagent per lane
        ▼
 ━━━━━━ barrier: all written ━━━━━━ ownership check + write the "task progress" line in status.md
        ▼
 Workflow layer 2 … (until every lane of this phase / increment is done)
        ▼
 phase settles (no verify batch, no rounds)
```

| Point | Rule |
| :--- | :--- |
| Who computes the schedule | `scripts/tasks-lint.sh` checkup + `scripts/tasks-plan.sh` for layers / concurrency / done lanes / file ownership (both zero-LLM) |
| How it parallelizes | lanes ≥2: Workflow runs layer by layer (`lanes.workflow.js`); Workflow unavailable → fall back to several Agent calls in one message; ⛔ never one subagent per task |
| When the table is invalid | Planning side intercepts (architect fixes it to LINT=ok before delivering); execution side **degrades loudly** — finishes single-threaded, first line of the report says "not parallelized this run"; never silent, the main thread never repairs the table |
| Progress & resume | Progress lives only in the "task progress" line of `status.md`; resume granularity = the lane (a fully-done lane is skipped whole; dev checks existing work first and fills only the gaps); survives across sessions |
| Single thread is legal | If you cannot split two or more independent lanes, don't split; no lanes → automatic single thread, zero impact on old projects |

Details: `skills/cc-code/references/parallel-lanes.md` (single source).

#### Parallelism by command

| Command | Parallel? | Unit | Who runs in parallel | Trigger | Max at once |
| --- | --- | --- | --- | --- | --- |
| `plan-*` | ❌ | — | — | Q&A, the owner is present | 1 |
| `agent-mvp` | ⚠️ conditional | lanes | multiple devs | `tasks-plan.sh plan <phase>` reports `PARALLEL=yes` (≥2 todo lanes and the check passes) | 3 (default) |
| `agent-feature` | ⚠️ conditional | lanes | multiple devs | `tasks-plan.sh plan <F-number>` reports `PARALLEL=yes` (≥2 todo lanes) | 3 (default) |
| `agent-uiux` | ⚠️ conditional | lanes | multiple devs | `tasks-plan.sh plan restyle` reports `PARALLEL=yes` (≥2 restyle lane rows) | 3 (default) |
| `just-do-it` | ❌ | — | — | too small to be worth a lane | 1 |
| `check-fix` | ⚠️ conditional | inspection slices | multiple inspectors (qa) | this scope splits into >1 slice; slices come from `tasks-plan.sh owners` lane ownership, capped by the tasks.md concurrency cap | 3 (default) |
| `deploy` | ❌ | — | — | single serial command | 1 |
| `pr` | ❌ | — | — | single serial command | 1 |

**Things never run at once**: two phases, and two writers on the same ledger.

### File Layering (know the layer, then the role)

```
┌ L0 Control ─ Agent.md (constitution/permission table)  status.md (coords / blockers / next + Style line) ─ Human/AI ┐
├ L1 Intent  ─ prd.md (per-module logic + rules + assertions A1..An + requirement summary) ──── PM ───┤
├ L2 Surface ─ ux.md (interaction & layout + five-state matrix, U-number issuer) ──────────── uiux ──┤
│              design.md (design spec: color/type/spacing/shape/motion/per-end mapping) ───── uiux ──┤
├ L3 Impl    ─ project.md  data.md  api.md  tasks.md(phases/lanes/tasks) ─ Architect ┤
├ L4 Inspect ─ gates.md (latest inspection detail, standard in prd/ux/design) ── Inspector ─┤
└ backup/    ─ cold archive: ledgers + retired/ verbatim originals (gitignored) ────────────┘
```

### Information Flow Iron Rule (one-way, violation = failure)

```
   L1 Intent ──► L2 Surface (ux interaction/layout + design spec) ──► L3 Impl ──► Code

  ① codegraph only calibrates L3 (fact layer), never generates L1/L2
  ② dev forbidden to edit prd/ux/design/api to fit the implementation
  ③ standard and implementation never in the same file: standard in L1/L2
     (pm writes prd, uiux writes ux/design), code in L3 (dev writes)
  ④ V-scale source = design.md values × ui-gates rules (visual layer paused,
     paused visual layer; kept for plan-uiux pre-lock self-check). The daily flow issues no V ids and
     gates.md no longer has a V section
```

### active Three Criteria

`active/` is the single source of truth, must **always** stay latest, most complete, purest:

```
   Latest    ── each object described in only one place in active, and it's the current state
               ⛔ no new "## Increment F-n" sections → in-place rewrite of the section

   Complete  ── every dimension to verify has a permanent stable number, denominator computable
               A-number (prd.md §1.5 main table) = business logic / chain / interface
               U-number (ux.md §2.3 matrix) = UI layout / interaction five-states
               V-number = visual (design.md values × ui-gates rules; visual layer paused,
               gates.md no longer has a V section)

   Purest    ── every line answers "what is it now", not "how it was decided"
               process artifacts not persisted (change-log one line)
               retired content → backup/retired/<source>.md (moved verbatim, nothing lost)
```

**1.15.0:** zero comments in generated code. The technical constitution (`project.md` §2) gains rule 6: code explains itself, intent is carried by naming and structure. Source and test code may not contain comments, commented-out code, `TODO` markers, redundant branches or dead code — only the shortest, most accurate implementation of the requirement. Tool-read directives (shebang, lint / type-check / compiler directives) do not count as comments. dev checks every touched file once before delivery and strips any hit.

**1.21.0:** the debug chain redesigned and exit gates tiered. **plan-debug becomes the single entry for errors**: the inspector (qa, new "diagnose" mode) reproduces the symptom as a failing check script (a reproduction only counts when the script fails), traces the cause, computes the blast radius (files / lane / assertions — machine-only, never shown to the owner), and writes the fix plan and the after-fix effect, then reports the four sections (error / cause / plan / after-fix effect; with before / after ASCII prototypes when pages are involved) and **auto-invokes check-fix** to finish the fix. `bugs.md` is redesigned as an error ticket (inspector is the sole writer, empty by default, in git; archived when the fix passes, the reproduction script stays forever as a regression). The owner is asked one question (with a recommended answer) only in three cases: cannot reproduce / no expectation source / spec itself wrong; a new page / module / API is a new feature and the only exit is `plan-feature`. **Deleted `agent-debug` and `agent-whole-qa`** (fixing belongs to check-fix's fix loop; the minimal assertion checklist `assertions.md` now serves the inspector; the old dev↔qa loop protocol §1–§8 of `dev-qa-loop` is removed, leaving only parking and the hand-off report). **check-fix runs to completion in one go**: scope is computed against the **remote trunk**'s delivered version (each branch tests its own change; falls back to the local baseline without a remote), plus new subcommands `assertions` (spec diff) and `bugs` (ticket count), number-collision bumping moved before detection, and inspector diagnosis feeding fix rounds 2–3. **pr** is exempt from inspection for docs-only deliveries, auto-handles collisions (bump + rerun all landed checks), and finishes its synchronous part in seconds — push and MR creation move to the background (a delivered marker sends the next task back to the trunk). **deploy** no longer trusts the local inspection state: it re-runs all landed checks on the merged trunk (`rerun`, zero LLM). The visual layer stays paused (`ui-gates` kept for plan-uiux pre-lock self-check; `test/visual/baseline/` no longer created). Not synced to Codex in this release. Skills 19 → 17, agents stay 6.

**1.20.0:** planning completeness — "clear enough" in plan-mvp / plan-feature now has one definition (`Agent.md` §4 item 10): every section pm / uiux / architect own that this change touches must carry a concrete conclusion. The yardstick is what the system already holds — project type (`prd.md` §0 + `project.md` §1), feature modules (`prd.md` §1 module list) and experience (the project / personal / team INDEX). Each section is concluded in four steps, stopping at the first hit: the owner already said it → write it; an experience entry matches → follow its constraint (experience beats the common default); a common default exists → use it without asking and list it under "I chose this for you — say if you want it changed"; only what is specific to the owner's need and has no default is asked, one question at a time. pm and uiux may now read the three experience INDEX files (read-only) and report an "adopted experience" line like architect. No new script, no new file. Not synced to Codex in this release. Skills 19, agents 6 unchanged.

**1.19.0:** team collaboration — several people each hold one task branch in parallel: isolate by card, converge by project, record people by git. Before writing to disk, `plan-feature` / `plan-debug` update the local trunk and cut a task branch `author/type/topic-yymmdd` (e.g. `rongyeliu/feature/order-filter-261103`; the card IS the branch, no card file). If the previous task is not delivered yet it does not cut — the same branch continues and several commits go into one `pr`. `status.md` and `gates.md` become local files outside git, ending multi-person merge conflicts. Assertion / task / page numbers carry a module code (`A-LG-3`, `T-LG-1`, `U-LG.1.e`); existing numbers stay as they are; a collision only bumps what THIS branch added, and the start of `pr` checks it against the latest trunk with the zero-LLM script `scripts/team-check.sh`. New roster `.cc-code/team.md` (maintainer / design owner / release owner, git emails; absent = no guard). `init` is upgrade-only: if the project version stamp is newer than the local plugin it refuses and touches nothing. New `/cc-code:version` compares plugin / project / online versions. Execution hand-off reports gain a "current branch + suggested next step" section. Not synced to Codex in this release. Skills 18 → 19, agents 6 unchanged. See "Team Collaboration" below.

**1.18.0:** the task list + scripted scheduling + Workflow lane concurrency. Phase / lane / task splitting moves from `project.md` §9 to the new file `active/tasks.md` (L3, sole writer architect, three tables plus the concurrency cap and five iron rules; §9 becomes one pointer line). Scheduling goes entirely to two zero-LLM scripts — `scripts/tasks-lint.sh` checkup and `scripts/tasks-plan.sh` for layers / concurrency / done lanes / file ownership; the main thread copies their output verbatim instead of re-reasoning. Lanes ≥2 run through Workflow layer by layer (one dev subagent per lane, ⛔ never one subagent per task); Workflow unavailable → fall back to several Agent calls in one message. An invalid lane table is intercepted at planning (architect fixes it to LINT=ok before delivering) and **degrades loudly** at execution (finishes single-threaded, first report line says "not parallelized this run", no more silent single-threading). Progress lives in one "task progress" line of `status.md`; resume granularity = the lane, across sessions. check-fix slices now come from `tasks-plan.sh owners`. On upgrade, init back-fills tasks.md and dispatches architect to migrate §9 into it; Codex is not synced in this release. Adds 2 scripts and `skills/cc-code/references/lanes.workflow.js`; skills stay 18, agents stay 6.

**1.17.0:** adds the pre-delivery gate `/cc-code:check-fix` — a script scopes this change (`scripts/check-scope.sh`: scope / fingerprint / dependency surface, zero LLM) → inspectors gather evidence against the requirements (assertions turned into scripts, real interface calls, real browser clicks) → failures fixed on the spot (max 3 rounds) → only then may `pr` / `deploy` run. Development status and inspection status are recorded separately in `status.md`: the exit commands trust only the inspection status, whose fingerprint binds to the current code and expires automatically after any change (computed by the script's `verify`). Everything that can be scripted is scripted. qa is refitted as the **inspector** (agent id unchanged): it compares only this change — no full acceptance, no visual layer, no baselines, no bug records. `agent-whole-qa` and the bug chain (plan-debug / agent-debug) are paused, kept as-is, to be redesigned; Codex is not synced in this release. Skills 17 → 18, agents stay 6.

**1.16.0:** execution without verification — after the plan's assertions land, dev implements everything in one pass; all qa participation except agent-whole-qa (planning, execution, exit commands), self-check, self-repair and the dev↔qa loop are removed; agent-whole-qa, the bug chain (plan-debug / agent-debug / bugs.md), gates.md and the qa agent are paused and kept as-is, to be arranged separately.

**1.12.0:** adds `/cc-code:pr` — hands accepted changes to an external review platform: a conventional commit → push a feature branch → open a merge request with the description (what changed / how it was tested / how to roll back / linked spec / blast radius, plus a decision log for high risk), then stops. qa gains "submission evidence": it reruns the commands for this increment's assertions and writes the raw output and screenshots into an evidence file, which the orchestrator pastes into the description verbatim. The orchestrator's single explicit exception becomes "version-control operations"; delivery happens only inside the pr command and never touches the main branch. Rejections and production bugs still go through the debug / feature chains. The entry file `CLAUDE.md` is trimmed to 100 lines. Skills 16 → 17, agents stay 6.

**1.12.1:** faster style locking. Contrast is now computed while the values are written (the design spec gains a "text × background pairing table"; a failing pair is fixed by changing the color value, with no render-and-redo loop). The uiux pre-lock self-check gets a fixed order (overflow first, then the remaining groups, accessibility last as a recheck); repair rounds recheck only what failed, and screenshots are taken once at the final check. Repair rounds are capped at 3; past that, uiux hands back the blocker and a recommended fix for the owner, and never locks with known violations.

**1.14.0:** zero questions while an execution command runs. plan-mvp / plan-feature add a "pre-start assertion check" after the technical plan lands and before work starts automatically: qa reads the specs (read-only) and checks that every acceptance assertion is testable, that its pass criterion is clear, and that everything the owner asked for has a matching assertion. Any gaps are asked one by one while the owner is still there (each with a recommended answer; "use all recommendations" settles them in one go), and work starts only once the check passes. While agent-* runs, a spec gap no longer stops to ask, and is never filled by invention: only that item and whatever depends on it is parked, everything else runs to the end; internal implementation details no assertion covers are the agent's call. The run ends with one hand-off report: results first, then the parked list (one question + recommended answer each), plus the recommended next command and a complete prompt ready to paste (also written into the next step in `status.md`), so the owner answers once and the work resumes.

**1.13.0:** work starts automatically once a plan is approved. After the owner approves the plan (or says "定了" when locking a style), the plan command invokes the matching execution command itself (plan-mvp without a front end / plan-uiux mode one → agent-mvp, plan-feature → agent-feature, plan-debug at "ready to fix" → agent-debug, plan-uiux mode two → agent-uiux) instead of stopping for the owner to type it. Those four execution commands drop the "no automatic invocation" gate; their entry checks still refuse to run without an approved plan. Release (deploy), delivery (pr), plan-free (just-do-it), init, full acceptance and every plan command stay manual-only. On Codex, the plan guard is no longer re-armed when planning ends, and `verify-codex.sh` checks a registered list of which commands are open and which must stay gated.

**1.11.0:** the full frontend UI/UX chain ships — pm infers ten possible frontend forms from the owner's product sketch (no questionnaire), with React + Next.js + the shadcn family as defaults; one project uses exactly one component-library family and one `active/design.md` (the visual half of L2, written by uiux), whose values feed each end's theme. Adds `plan-uiux` (mode one: settle style / mode two: restyle; the only visual gate is the owner saying "定了") and `agent-uiux` (turns a settled-but-unimplemented style into code); uiux moves to opus and appears on the planning side only. qa gains a **visual fourth layer** (VH/VM/VS three-level verdicts, screenshot baselines, theme drift, collection board), and `agent-mvp`'s first phase is fixed as the **visual foundation**. The pen main chain is demoted to an optional medium for direction cards (an old `design.pen` stays in place, never read, written or converted). Skills 15 → 16, agents stay 6, template skeletons 9 → 10.

**1.10.1:** removed `/cc-code:experience-summary`: lessons are filed only by curator, automatically, from failures that really happened in acceptance; there is no manual entry any more (manual filing skipped the three gates, let unverified lessons in, and broke the zero-manual rule). Skills 16 → 15.

**1.10.0:** experience sediment is handed to a new **curator** agent: fully automatic and silent - the owner does nothing, confirms nothing, rules on nothing, and sees exactly one result line in the final report (nothing written when nothing changed).
- After every settlement of an executor (agent-mvp / agent-feature / agent-debug / just-do-it) the orchestrator dispatches curator in the background; qa only marks "consecutive / regression" and the root-cause category on the acceptance matrix, curator runs three gates and files lessons into the right level, architect / dev read the INDEX progressively and report an "adopted experience" line.
- Three libraries share one structure: project `.cc-code/references/`, personal `~/.cc-code/lessons/`, team `~/.cc-code/team/<repo>/` (read-only); append-only, dormant after 7 active days without adoption, archived after 14.
- A new, **only** Stop hook is the safety net (compares timestamps only - no AI, no network) and reminds the main session to dispatch curator if it was forgotten; agents 5 → 6.
- `init` configures everything once: creates the library skeletons and idempotently merges `.claude/settings.local.json` permissions so writing the personal library and pulling the team library never prompt.
- Codex not adapted yet (generation chain unchanged, verification unbroken); agent-whole-qa not wired in this release.

**1.9.3:** upgrade and migration also keep the single-writer rule - `init` dispatches pm / architect / qa per file to backfill, the orchestrator only sorts and dispatches and never writes; `Agent.md` / `CLAUDE.md` are overwritten by the init script from plugin templates; pm does not read milestone-log.

**1.9.2:** fixes the 1.9.1 landing gap - the orchestrator has no browser tools in `allowed-tools`, so the browser lifecycle now belongs to the first qa (owner, opens) and a wrap-up qa (closer, closes); the qa protocol and Workflow script gain owner/closer roles, report-on-lost-instance without relaunching, and explicit artifact paths; PREFLIGHT auto-detects the single browser tool and `Workflow` joins the tool allowlist; project.md §6 gains a QA data-isolation contract.

**1.9.1:** browser acceptance now reuses a **single instance** - one browser for the whole run; concurrent qa agents still test as before, each owning its own tab and re-selecting it before every browser call, never launching a second instance or closing the whole browser. project.md §6 gains three contract rows (browser tool / instance / artifact dir); the qa agent, inventory flow and Workflow script carry the same protocol.

**1.9.0:** agent-whole-qa now runs on Workflow orchestration - inventory → module fan-out → reduce → fix loop (≤3 rounds), falling back to multiple Agent calls when the tool is unavailable; the three executor descriptions state their parallelism bounds; lane reports use a fixed summary skeleton and single-threaded runs say so; README gains a parallelism-by-command table.

**1.8.2:** a constitutional principle now heads the generated project's `CLAUDE.md` - own the result, not the process: the only yardstick is whether the result meets the requirements; only conclusions are persisted; the owner hears results and impact, never implementation; humans step in only when results miss the requirements or the requirements must change.

**1.8.1:** the debug report to the owner is now four business-language segments (symptom / root cause / blast radius / fix) instead of the old trio - inform only, never persisted; only the conclusions land in B-n (the "impact" field became "blast radius", covering affected features/pages plus the regression test surface).

### In-place update + retire-by-move (1.7.0)

`active/` holds only the project's **latest state and content**. Before writing, triage as below; each role touches only the files it owns:

```
         about to write an active file
                 │
    ┌────────────┼──────────────┬────────────────┐
    ▼            ▼              ▼                ▼
  changed       is new        is retired       unchanged
                           (done/fixed/voided)
    │            │              │                │
    ▼            ▼              ▼                ▼
edit only     insert into    move verbatim to   touch nothing
those lines   its section    backup/retired/    (saves tokens,
              not EOF        then drop from      keeps cache)
    │            │           active              │
    └────────────┴──────┬───────┴────────────────┘
                        ▼
     append 1 row to backup/change-log.md (detail col = retired path)
```

| ⛔ Forbidden | Why |
| --- | --- |
| Rewriting the whole file | Unchanged lines rewritten = wasted tokens + cache miss |
| Appending new content/sections at EOF | One object scattered across N patches; readers must stitch |
| Keeping history in active (old rounds / fixed / voided / strikethrough corpses) | A fat active is re-read in full every session |
| Deleting retired content outright | Not one word may be lost — move to `backup/retired/` first, then drop from active |

> Effect: active's size is driven by **how many rules exist now**, not by how many times it was used.
> `backup/` is gitignored, so size is a non-issue; retired content stays fully readable in `retired/`.

## Frontend & Visual (1.11.0)

> Goal: the generated project's frontend loses its AI smell, gains taste, and is visually aligned (elements line up on the grid, edges, baselines and spacing).
> Single source of truth: verdicts / rule ids / thresholds = `skills/cc-code/references/ui-gates.md` (visual layer paused; kept as the plan-uiux pre-lock self-check asset); forms / default stack / families / three knobs / translation table = `skills/cc-code/references/frontend-forms.md`; parking & hand-off protocol = `skills/cc-code/references/dev-qa-loop.md`.

### Five-stage chain

```
pm ──► uiux ──► architect ──► dev
(infer ends/forms) (ux.md + design.md) (family/visual infra) (theme/pages, one full implementation)
   │                 │                       │                    │
 §0 summary        L2 two files        project.md §1.1/§6 + tasks.md    theme=generated
                 (planning side only)    (never reads design.md)  (never hand-edited)
```

| Role | Only does | Never does |
| :--- | :--- | :--- |
| pm | Infers which ends exist and each end's form from the product sketch; writes the default stack and family into `prd.md` §0 | Send a questionnaire, write visual values, read `ux.md` / `design.md` |
| uiux | Writes `ux.md` (layout and interaction) and `design.md` (style and look); produces direction cards and the board in `plan-uiux` | Write project code, appear in any `agent-*`, touch `status.md` / `gates.md` |
| architect | Writes `project.md` §1.1 family / §6 visual infrastructure / the `tasks.md` phase table (visual-foundation first phase; §9 keeps only a pointer) | Read `design.md` (visual values are not its business) |
| dev | **Generates** each end's theme files from `design.md`, implements pages, builds the visual foundation | Hand-edit theme artifacts, hardcode colors outside the theme entry, mix a second family |

The visual fourth layer (V verdicts, screenshot baselines, collection board) lives in the ui-gates ruleset (`skills/cc-code/references/ui-gates.md`); the daily flow issues no visual verdicts since 1.16.0, and with `agent-whole-qa` deleted in 1.21.0 baselines and the collection board enter the paused layer (originals in git history).

### Ten forms · default stack · one family

| Item | Rule |
| :--- | :--- |
| Ten forms | Marketing landing page / SaaS or Web App productivity tool / B2B admin / content & docs portal / cross-platform native app / mobile H5 marketing microsite / hybrid app / cross-compiled mini program / native mini program / no frontend |
| First-release scope | Four web forms + mobile H5 (hybrid app counts as H5); native app is not promised (visual section says "unverifiable"); mini programs only register the driver-tool contract slot, the rule pack is deferred |
| Default stack | React + Next.js (never asked unless the owner requests otherwise); docs default to a Next.js docs framework; a pure internal heavy admin that only needs speed may switch to Ant Design |
| One family | Exactly one component-library family per project (shadcn by default), each end using the family's matching version; if no family covers every end → pm states the consequence in §0 and asks the owner, never assembles a second family |
| One design spec | `active/design.md` is the project's only visual source of truth; per-end differences go only into §9 theme mapping, values feed each end's theme entry; dev-generated theme files are artifacts and must never be hand-edited |
| One-line criterion | Still true after swapping the skin → `ux.md`; changes with the skin → `design.md` |

### Two modes · visual two gates (start / 定了)

```
 plan-uiux (owner present)                          agent-uiux (pure machine)
 ─────────────────                                ────────────────
 Mode one: settle style (new project)              Only takes "Style: settled-unimplemented"
   direction cards (conditional) → design.md draft   dev regenerates the theme + adjusts look/layout,
   → style board → self-check → owner says "定了"     one full implementation; no qa regression,
   → locked → agent-mvp                             no baselines
 Mode two: restyle (launched UI)
   uiux target design.md → before/after board
   → "定了" → restyle-pending → agent-uiux
```

| Gate | Content |
| :--- | :--- |
| ① Start gate (per phase) | This phase touches pages and `design.md` is unlocked → the executor **refuses** and points to `plan-uiux`; pure-backend / no-UI phases pass and are marked "not applicable"; an old project's cold-start exemption is granted **once** |
| ② The only visual gate | Only the owner saying "定了" locks `design.md`; max 3 rounds per direction, a direction change restarts the count, still undecided → stop and hand to the owner |

**Check timings**: two — pre-lock self-check (uiux, before style lock) and the pre-delivery check-fix inspection (the inspector compares this change). Post-development qa checks are gone from the daily flow since 1.16.0; the visual verdicts remain paused.

### Visual fourth layer: the ruleset (paused layer)

| Verdict | Prefix | Blocks | Enters denominator | Destination |
| :--- | :--- | :--- | :--- | :--- |
| Blocking | `VH` | Yes | Yes | (visual layer paused) |
| Minor | `VM` | No | Yes (with its group row) | Row + Minor Failures |
| Human judgement | `VS` | No | No | **Collection board** (`.cc-code/docs/qa/`), the owner looks |

- **Machine checks are written as test-runner tests** (Playwright) committed under `.cc-code/test/visual/`; the Playwright browser tool is only for exploratory evidence; performance only via the Lighthouse CLI.
- **The visual model gives evidence, never verdicts**: its output may only feed VS leads and the collection board; it never blocks.
- Nine group codes: 01 design values (pre-lock) / 02 dependencies & source / 03 color & theme consistency / 04 type & typography / 05 layout & composition / 06 visual alignment / 07 text & content / 08 motion / 09 responsive & accessibility & performance & baseline.

### Visual foundation · dual-viewport smoke (baselines and collection board are paused)

| Item | Rule |
| :--- | :--- |
| Visual foundation | The `tasks.md` phase table's **first phase is fixed** (`project.md` §9 keeps only a pointer): theme entry + global shell + component gallery (a **non-shipping** route in the project); no review, no baseline — once done, business pages may start |
| Dual-viewport smoke | After `deploy`, the orchestrator captures the home page + one main-flow page at **390 / 1440** and samples performance at the same page/viewport; evidence only, no new thresholds |
| Directory ownership | `.cc-code/design/` (uiux: direction cards, board, screenshots); the qa-owned directories (`.cc-code/test/visual/`, `baseline/`, `.cc-code/docs/qa/`) are kept as-is for the paused flows |
| Ignore policy | Ignore transient artifacts only (`docs/qa/artifacts/`, `coverage/`, `test-results/`); ⛔ never ignore screenshots with a global `*.png` / `screenshots/` wildcard; ⛔ the design directory and baselines must be committed |

### Visual boundaries of other commands

| Command | What it does visually |
| :--- | :--- |
| `agent-mvp` / `agent-feature` | Judge the start gate per phase; dev references theme values only and uses one family; no post-development visual checks in the daily flow |
| `agent-uiux` | Restyle only: dev regenerates the theme and adjusts look/layout in one pass; stops and hands to the owner if flow / five states / interfaces are touched |
| `just-do-it` | When frontend files are touched, only a **static scan** of the ui-gates rules: record only, no verdict, no blocking, not in the denominator |
| `deploy` | Home page + one main-flow page × 390 / 1440 screenshots and performance sampling (same as the dual-viewport smoke) |
| `login_auto` | Login page color / type / spacing / radius / shadow come only from the project theme and chosen family |

---

## Team Collaboration (1.19.0)

> In one line: **isolate by card, converge by project, record people by git.** A card = one task branch; the project = `active/` on the trunk (always the newest, most complete copy of the whole project); a person = a git author, appearing only in "who holds the card" and "the team roster".

```
                    trunk (project truth, always newest and most complete)
                 ▲            ▲            ▲
                 │ merged after review │            │
     a/feature/xx-261103  b/debug/yy-261103  c/feature/zz-261103
     (the branch name IS the board: who, what, which day)
```

### Lifecycle

```
 ① Set up    maintainer: init → team.md is created (the runner becomes maintainer) → commit and push
 ② Join      others: pull → install plugin → /cc-code:version → init (only fills local files)
 ③ Build     plan-feature / plan-debug: Q&A → approval → update trunk and cut a task branch → write → auto-build
             previous task not delivered → no cut, same branch continues (several commits go into one pr)
             end report: current branch + suggested next step (inspect → submit review → release)
 ④ Inspect   check-fix (manual)
 ⑤ Deliver   pr: check number collisions and roster guards vs the latest trunk → commit → push → stop
 ⑥ Converge  merged into the trunk after review; the next person's plan pulls the latest
 ⑦ Release   deploy (release owner) → smoke test → can roll back
```

### Task branch

| Item | Rule |
| --- | --- |
| Name | `author/type/topic-yymmdd`, e.g. `rongyeliu/feature/order-filter-261103`; type is only `feature` (`plan-feature`, `plan-uiux`) or `debug` (`plan-debug`) |
| Author code | the part of the git email before `@`, lower-case, letters and digits only |
| Topic | lower-case English with hyphens, at most 20 characters |
| When to cut | `plan-feature`: after approval one and before writing; `plan-debug` does not enter plan mode, so it cuts at the very start. `plan-mvp` and `plan-uiux` do not cut and stay on the current branch |
| On a clean trunk | update the local trunk (fast-forward only, never merge) → cut a new branch |
| On your own unmerged branch | no cut, same branch continues; if the previous task is done but uncommitted, commit it once automatically (no push) |
| On a merged branch / someone else's branch | go back to the trunk, update, cut a new branch |
| Uncommitted changes and a switch is needed | stop, tell the owner verbatim, never act on its own |
| Decision script | `scripts/team-check.sh branch` (zero LLM; the single source of the rules) |

### Local files

`active/status.md` (progress) and `active/gates.md` (inspection detail) are rewritten on every run / inspection, so several people each holding a branch would always conflict. Since 1.19.0 they are **not in git**: everyone knows their own progress; when work is handed over, run `plan-*` once to re-locate. `init` removes these two from the git index of an already-tracking old project (the files stay on disk; the removal rides on the next commit); a fresh clone has none and `init` creates them from the templates.

### Numbers carry a module code

| Series | New rule | Existing |
| --- | --- | --- |
| A assertion | `A-<module>-<seq>`, e.g. `A-LG-3` | `A1..An` kept as is |
| T task | `T-<module>-<seq>`, e.g. `T-LG-1` | `T1..Tn` kept as is |
| U interaction | new page `U-<page>.<element>.<state>`, e.g. `U-LG.1.e` | `U2.1.e` kept as is |
| Module code | first column of the module list; a new module gets a 2–3 letter upper-case code, unique project-wide | `M1`, `M2` are used as codes directly |

On a collision (two people picked the same code or sequence) only what **this branch added** is bumped; what is already on the trunk is never touched. The start of `pr` runs `team-check.sh collide` against the latest trunk (zero LLM); the matching writer agent fixes it (prd→pm; ux→uiux; tasks→architect), at most 3 rounds, otherwise it is handed to the owner.

### Team roster team.md

| Role | May do |
| --- | --- |
| Maintainer | edit this file; upgrade the project; edit the plugin spec files (`CLAUDE.md` / `AGENTS.md` / `Agent.md`) and the version stamp |
| Design owner | run `plan-uiux`, `agent-uiux` |
| Release owner | run `deploy` |

Members are git emails; several people, or one person in several roles. **No file = no guard**, so single-person projects are unaffected. Guards sit only at cc-code's own exits: at the start of `plan-uiux` / `agent-uiux` / `deploy`, and at the exit of `pr`. Identity comes from the local git email — a **gentleman's agreement, not a permission system**: hand-editing md files or pushing around `pr` is beyond cc-code's reach.

### Upgrade-only versions

| Project version vs local plugin | What `init` does |
| --- | --- |
| no `.cc-code/` | create |
| equal | only fill local files |
| plugin newer | upgrade (in a team project the maintainer on the roster runs it and commits) |
| plugin older | **refuse, touch nothing**, tell the user to update the plugin first |

Versions are compared per `x.y.z` segment numerically, never as strings. `/cc-code:version` reads the local plugin / project / online versions (read-only) and advises (the online version comes from `git ls-remote --tags`, not from any raw URL).

---

## Installation

```bash
# 1. Add this repo as a marketplace
/plugin marketplace add https://github.com/weiyi88/cc-code

# 2. Install the cc-code plugin
/plugin install cc-code
```

After install you get the `/cc-code:*` command family, 17 skills, 6 companion agents, and one Stop hook.

## Full Lifecycle

```
/cc-code:init          Scaffold (9 canonical skeletons + tasks.md task list + bugs.md debug note + migrate scattered files + stamp version
                       + design dir and screenshot-baseline dir + refresh .cc-code/README.md handbook)
                       Old-version fields auto-run upgrade migration (zero deletion)
       ↓
Session open (2 steps)  Read Agent.md (permission table) → status.md (set coords + the "Style:" line)
       ↓
/cc-code:plan-mvp  ⭐ First action call EnterPlanMode → probe + three-piece-set in plan
                       pm infers ends/forms plus the default stack and family (no questionnaire)
                       → uiux writes page prototypes → [approval #1: requirements & prototypes]
                       → architect asks tech points → [approval #2: tech]
                       → land six docs (prd/ux/project/data/api + the tasks.md task list; design.md is left to plan-uiux)
       ↓
/cc-code:plan-uiux   (mandatory for frontend) Mode one: direction cards (conditional) → design.md draft
                       → style board → owner says "定了" (the only visual gate) → locked
       ↓
/cc-code:agent-mvp  Pure execution (dev implements everything in one pass — no qa, no self-check, no fix loop,
                       zero mid-run confirmation; lanes ≥2 → Workflow layer by layer, schedule computed by
                       tasks-plan.sh and copied verbatim, one dev per lane;
                       first phase is the visual foundation: theme + global shell + component gallery; later pages reference the theme only)
       ↓
/cc-code:check-fix   Pre-delivery gate (one complete run): scopes this change against the remote trunk →
                       bumps number collisions first → inspectors gather evidence against the requirements
                       (assertions turned into scripts, real interface calls, real browser clicks)
                       → failures fixed on the spot (max 3 rounds, diagnosis included) → only then pr
       ↓
/cc-code:pr            Deliver to the review platform (the synchronous part — checks + commit + delivered
                       marker — takes seconds; push and MR creation run in the background; docs-only exempt
                       from inspection; collisions auto-bumped)
       ↓
/cc-code:deploy        Launch (reads the deployment contract in project.md, any platform mix; re-runs all
                       landed checks on the merged trunk before shipping; the orchestrator smoke-tests
                       production with 390 / 1440 screenshots and performance sampling; rollback to revert)

────────── After MVP delivered, feature iteration takes this branch ──────────

/cc-code:plan-feature  ⭐ First action call EnterPlanMode → spec checkup + lock baseline
                           + codegraph blast radius → per-conflict hard-gate ruling
                           + new-page layout in two tiers (reuse locked values: no gate but register / new values: back to plan-uiux)
                           + converge in place (landing = final)
                           + status.md names F-n and new assertion ids
       ↓
/cc-code:agent-feature  Incremental pure execution (increment = the F-n assertion list status.md names; dev implements
                       it in one pass; lanes ≥2 → Workflow layer by layer) → also runs /cc-code:check-fix before pr / deploy

────────── A launched UI needs a new look (requirements unchanged) ──────────

/cc-code:plan-uiux     Mode two: restyle: uiux target design.md → before/after board
                       → owner says "定了" → status "settled-unimplemented"
       ↓
/cc-code:agent-uiux    Land it: dev regenerates the theme + adjusts look/layout in one pass;
                       lanes ≥2 → Workflow layer by layer; stops and hands to the owner if flow/states/interfaces are touched

────────── Anytime, an error takes this branch (redesigned in 1.21.0) ──────────

/cc-code:plan-debug        The single entry for errors: the inspector reproduces the symptom as a failing check
                           script (a reproduction only counts when the script fails) → traces the cause →
                           computes the blast radius and the plan → reports four sections (error / cause /
                           plan / after-fix effect; before / after ASCII prototypes when pages are involved;
                           blast radius never shown to the owner). Asks one question (with a recommended answer)
                           only when it cannot reproduce / finds no expectation source / the spec itself is wrong;
                           a new page / module / API is a new feature → hand to plan-feature (the only exit)
       ↓
(auto) check-fix           Fixes and verifies: dev fixes per the plan → the reproduction script turns green +
                           in-scope assertions all pass → the ticket is archived; the reproduction script stays
                           forever as a regression; still failing after 3 rounds → hand-off report

────────── Anytime ──────────

/cc-code:init                Run again after plugin upgrade: field migration + handbook refresh
```

**The daily line is three pairs plus one error entry**: plan-mvp ⇄ agent-mvp, plan-feature ⇄ agent-feature, plan-uiux ⇄ agent-uiux (chained automatically after approval); errors go to plan-debug, which auto-invokes check-fix. Since 1.14.0 execution commands **ask nothing while running**: spec gaps are parked and handed over once at the end. Since 1.17.0 the exit is preceded by the manual `/cc-code:check-fix` gate; since 1.21.0 check-fix runs to completion in one go (fixing and diagnosing included), `pr` trusts only a passing inspection (docs exempt, background-friendly), and `deploy` trusts a full rerun on the trunk. Since 1.18.0 the phase / lane / task split lives in `active/tasks.md`, the schedule is computed by scripts (copied verbatim) and lane concurrency runs through Workflow.
The `cc-code` skill manages the runtime protocol (role routing + layering) in the background; `init` is the entry. Only one Stop hook (safety net for experience sediment); all other state is written by AI in-conversation.

## Quick Start

In any project root:

```
/cc-code:init
```

- **New project**: scaffold + stamp version, switch to PM, await requirements.
- **Existing project (no `.cc-code/`)**: back up old `CLAUDE.md` → `.cc-code/backup/YYYY-MM/CLAUDE.md.legacy`; the orchestrator only sorts, dispatching pm / uiux / architect per file to split and backfill `active/` per the mapping table (`prd`→pm, `ux`/`design`→uiux, `project/data/api`→architect; `gates/bugs` are paused with their qa owner and kept as-is); `Agent.md` and root `CLAUDE.md` are overwritten by the init script from plugin templates.
- **Frontend projects**: `init` creates `.cc-code/design/` (direction cards and boards) and `.cc-code/test/visual/baseline/` (screenshot baselines); both are committed. The upgrade track runs a mechanical frontend probe: with no frontend, `design.md` is created as a skeleton marked "not applicable (no frontend)" and uiux is not dispatched.
- **Old-version field (has `.cc-code/` but version stamp missing or older)**: auto upgrade migration — **archive → audit → migrate → verify → relocate → stamp**. `init.sh` uses `rm` zero times; old files only `cp` snapshot and `mv` relocate, always recoverable. If the verify gate fails, stop, no stamp; next `init` still judges as pending-upgrade. Since 1.18.0 a missing `tasks.md` is back-filled; when `project.md` §9 has real content, architect is dispatched to move the phase / lane tables into tasks.md and §9 becomes a pointer.

> Root `CLAUDE.md` is a pure entry guide (session-open protocol + three iron rules + file index), no business state. Claude Code natively auto-loads it, guiding into the `.cc-code/` state machine.

## Codex CLI Support (1.1.0)

One repo, dual-runtime distribution: `skills/`, `agents/`, `CLAUDE.md` are the **single source** (consumed directly by Claude Code); everything Codex-side is **generated** (by `scripts/sync-codex.sh`, never hand-edit; `scripts/verify-codex.sh` reports drift).

### Install (Codex CLI ≥ 0.149.0)

```bash
codex plugin marketplace add weiyi88/cc-code
codex plugin add cc-code@cc-code-marketplace
```

Project side (run once after field init, distributes the guardrails):

```bash
bash "$CLAUDE_PLUGIN_ROOT/scripts/init.sh" --codex   # or point at scripts/init.sh in this repo
```

`--codex` does three things: `AGENTS.md → CLAUDE.md` symlink (one constitution for both runtimes), `.codex/hooks.json + gate.sh` (plan-mode write interception), `.codex/agents/*.toml` (six role sandboxes; stale toml of agents deleted at source are cleaned up). **On first run codex asks you to review and trust gate.sh in `/hooks` — trust once and it takes effect.**

### The plan cage on Codex

Users type exactly one command (e.g. `$cc-code:plan-mvp build a pomodoro web app`) — arming is done by the AI's engine self-check, zero extra steps:

```
$cc-code:plan-mvp fires
   └─ AI first action self-check: is EnterPlanMode available?
       ├─ Claude Code ──► call EnterPlanMode (unchanged)
       └─ Codex      ──► Bash touch plan-lock itself (guard arms automatically)
                           exit is also AI-run rm; the owner only approves the write list
```

| Layer | Mechanism | Strength |
| :--- | :--- | :--- |
| Automatic | plan-mvp / plan-feature arming is AI-run on trigger (plan-debug does not enter plan mode, so it never arms); the hook blocks all Edit/Write/apply_patch | Engine-level block |
| Hardening | Optionally run built-in `/plan` first (engine-level read-only, double layer) | Engine-level read-only |
| Exit | AI presents write list → owner approves → AI `rm .cc-code/.runtime/plan-lock` | In-conversation consent |

### Known residual gaps (honest list)

- Claude's `allowed-tools` allowlist has no Codex equivalent; role sandboxes (`sandbox_mode`) carry the main permission boundary.
- Claude tool names like `EnterPlanMode` mentioned in skill bodies are ignored by Codex — write safety is backstopped by the guard above; flow safety relies on following the sequence.
- The 19 skill descriptions may be auto-shortened by Codex's context budget (slightly weaker implicit triggering; explicit `$` invocation is unaffected). The new `pr` command's explicit gate is produced by the generation chain, and `verify-codex.sh` checks gate coverage for every command.
- `check-fix` (added in 1.17.0), the inspector refit, the 1.18.0 task list (tasks.md) / scripted scheduling / Workflow lane concurrency, the 1.19.0 team collaboration (task branches, `team.md`, `version`) and the 1.20.0 planning completeness (the "clear enough" definition, pm / uiux reading the experience INDEX) are not synced to Codex in this release.

## Optional Enhancement: codegraph

[codegraph](https://github.com/colbymchenry/codegraph) is a code knowledge-graph index. cc-code **runs fully without it**; installing upgrades four capabilities:

| Capability | Installed | Not installed (degraded) |
| --- | --- | --- |
| Incremental blast radius | `impact` computes transitive closure, know blast scope from one change | Glob/Grep surface guess, radius underestimated |
| Redundancy detection | Auto-scan dead code / orphan files / duplicate impls | manual Grep, easy to miss |
| Precise regression | `affected` computes only-what-a-change-touches via the import graph | Manual guess of what to re-check |
| Contract calibration | Architect auto-checks `api.md` / `data.md` impl status | Manual Grep, error-prone |

### Fully Silent Design (zero cognitive load)

```
Install once   /cc-code:init detects missing → popup with benefits → user approves → install
               npm i -g @colbymchenry/codegraph   ⚠️ scoped package name
Build index    init builds silently in background, never blocks entry
Stay fresh     codegraph built-in watcher auto-syncs + daemon catch-up on revival
               ⛔ user never needs manual sync / index
Anomaly        reports one line (corrupt index / rebuild suggestion); zero output when healthy
```

`init.sh` only probes, never installs (modifying global env is high-risk and scripts can't interact); the user decides.

### Iron Rule: codegraph answers "what is", never "what should be"

| Role | Permission | Notes |
| --- | --- | --- |
| PM | ❌ fully forbidden | Inferring intent from status = L1/L2 polluted by L3 = system failure |
| Architect | ✅ fully open | Calibrate L3 contracts; `explore`/`node`/`files`/`callers`/`callees`/`impact` |
| Dev | ⚠️ read-only locating | Find existing impls to avoid reinventing; never override contracts |

### Prerequisites for `affected` precise regression

The test-infrastructure contract is registered in `active/project.md` §6 (kept; since 1.16.0 execution commands no longer refuse to run when it is absent — precise regression simply degrades; check-fix evidence gathering uses these commands too). Three iron rules:

1. **Test code must be in git** — codegraph respects `.gitignore`; ignored tests aren't indexed → `affected` permanently fails. What should be ignored is test **artifacts** (`coverage/` / `test-results/` / `.cc-code/docs/qa/artifacts/`), not test **code**. `init`'s new `.cc-code/test/` is not ignored by default; neither may be the visual tests `.cc-code/test/visual/`, the baselines `baseline/`, or the design directory `.cc-code/design/` — ⛔ never use a global `*.png` / `screenshots/` wildcard to ignore screenshots.
2. **Tests must import the source under test** — static `import` ✅ dynamic `await import()` ✅ pure HTTP-interface scripts ⛔ (no import edge to trace).
3. **Non-standard names must register a glob** — defaults match `*.spec.*` / `*.test.*` / `__tests__/`; others need `--filter`.

## Skill List (19)

**Framework Core (manages flow)**

| skill | Trigger | Purpose |
| --- | --- | --- |
| `init` | `/cc-code:init` | First run scaffolds the management folder and core docs; existing projects auto-upgrade, zero deletion |
| `cc-code` | auto | Flow steward auto-loaded in projects with `.cc-code/`: plan→dev; plan lands the assertions, dev implements them in one pass |
| `plan-mvp` | `/cc-code:plan-mvp` | New project: pm asks through requirements and infers ends/forms (no questionnaire), uiux drafts page prototypes; after [requirements & prototypes approval] architect asks tech points and lands docs after [tech approval] |
| `plan-feature` | `/cc-code:plan-feature` | Scans existing code and the locked visual spec for conflicts before adding a feature; new pages follow two tiers (locked values: no gate but register / new values, components or motifs: back to `plan-uiux`) |
| `plan-uiux` | `/cc-code:plan-uiux` | Settle the frontend style: direction cards (conditional) → `design.md` draft → style board; only the owner saying "定了" locks it. Restyling a launched UI also runs here (mode two) |
| `agent-mvp` | `/cc-code:agent-mvp` | Write code per the approved plan: first phase is the visual foundation (theme + global shell + component gallery), later pages reference theme values only; dev implements everything in one pass — no qa, no fix loop; lanes ≥2 → Workflow layer by layer (schedule computed by tasks-plan.sh, copied verbatim) |
| `agent-uiux` | `/cc-code:agent-uiux` | Turn a "settled but unimplemented" style into code: dev regenerates the theme and adjusts look/layout in one pass; lanes ≥2 → Workflow layer by layer |
| `agent-feature` | `/cc-code:agent-feature` | Only write code the feature touches — fast and safe; no tests run, no checks; lanes ≥2 → Workflow layer by layer |
| `plan-debug` | `/cc-code:plan-debug` | The single entry for errors: the inspector reproduces (must fail) → traces the cause → computes the blast radius and plan → reports four sections (with before / after prototypes for pages) → auto-invokes check-fix to finish the fix |
| `check-fix` | `/cc-code:check-fix` | Pre-delivery gate (one complete run): scopes this change against the remote trunk → bumps number collisions first → inspectors gather evidence against the requirements → failures fixed on the spot (max 3 rounds, diagnosis included) → only then `pr`; also auto-invoked by plan-debug |
| `short` | `/cc-code:short` | One-sentence answers (≤50 chars) for simple questions, nothing more |
| `just-do-it` | `/cc-code:just-do-it` | Tiny change, one sentence, done: dev writes, one log entry; frontend files get a static scan only (record only) |
| `deploy` | `/cc-code:deploy` | Ship every component per the deployment contract; re-runs all landed checks on the merged trunk before shipping; the orchestrator smoke-tests production (390 / 1440 screenshots and performance sampling); one-command rollback |
| `pr` | `/cc-code:pr` | The synchronous part (checks + commit + delivered marker) takes seconds, then you can leave: push and the five-part-description merge request run in the background; docs-only deliveries are exempt from inspection; collisions auto-bumped (1.21.0) |
| `version` | `/cc-code:version` | Compare the local plugin, the project and the online latest version (read-only, upgrade-only) and say whether to update (1.19.0) |

**Tool Attachments (do work, unrelated to state machine)**

| skill | Purpose |
| --- | --- |
| `project_resume` | Scan the codebase and write the project intro copy for you |
| `login_auto` | A ready-made login suite: password / Google / email code + password reset; the login page look comes only from the project theme |

## Agents (6)

Six agents map one-to-one to cc-code roles (**role = agent**; the main thread only orchestrates), **independent of any specific project**; all project conventions defer to `.cc-code/active/project.md` (test / build commands come only from its test-infra contract, kept; execution commands no longer refuse to run when it is absent; check-fix evidence gathering uses these commands too):

| agent | Model | cc-code Role | Responsibility |
| --- | --- | --- | --- |
| `pm` | opus | PM | Asks requirement questions one by one; infers which ends exist and each end's form and writes the default stack and family into `prd.md` §0 (no questionnaire); lands `prd.md` only once approved. Serves plan-mvp / plan-feature; never reads `ux.md` / `design.md` |
| `architect` | opus | Architect | codegraph recon + tech Q&A, lands project/data/api plus project.md §1.1 (component family), §6 (test & visual infrastructure), §8 (deploy contract), tasks.md (phases / lanes / tasks, three tables, sole writer; project.md §9 keeps only a pointer, the visual-foundation first phase lives in the tasks.md phase table); never reads `design.md` |
| `dev` | inherit | Dev | Implements prd/ux/design/api/data in one full pass — no qa, no self-check, no self-repair; **generates** each end's theme files from `design.md` (artifacts, never hand-edited), builds the visual foundation, references theme values only; in lane mode takes a pointer-style task order (selector + lane + covered assertions + may-write-only) and implements in tasks.md task order, one dev subagent per lane |
| `qa` | sonnet | Inspector (refitted from QA since 1.17.0) | Compares only this change in check-fix: turns in-scope assertions into scripts, runs them and gathers evidence (real interface calls, real browser clicks); verdicts come only from script results; no full acceptance, no visual layer, no baselines, no bug records |
| `uiux` | opus | UIUX (L2 two-file author) | Writes `ux.md` (form table / page list / ASCII prototypes / testids / five states / breakpoints / flow) and `design.md` (style and look); produces direction cards, style board and screenshots in `plan-uiux`; **no project code**, appears only in plan-mvp / plan-feature / plan-uiux |
| `curator` | sonnet | Curator (experience libraries, silent in background) | The only writer of every experience library: runs the three failure gates after executor settlements and check-fix closes (failure marks come from the inspector-maintained gates.md, A/U rows only), classifies, appends, dedups, sleeps / archives, rebuilds INDEX; returns one line only; never touches active files, source or the visual section |

> Agents define "how to do"; cc-code defines "what to do + where"; `.cc-code/active/` is the only coupling interface.

## File Layering (L0~L4)

```
┌ L0 Control ─ Agent.md (constitution/permission table)  status.md (coords / blockers / next + Style line) ─ Human/AI ┐
├ L1 Intent  ─ prd.md (per-module logic + rules + assertions A1..An + requirement summary) ──── PM ───┤
├ L2 Surface ─ ux.md (interaction & layout + five-state matrix, U-number issuer) ──────────── uiux ──┤
│              design.md (design spec: color/type/spacing/shape/motion/per-end mapping) ───── uiux ──┤
├ L3 Impl    ─ project.md  data.md  api.md  tasks.md(phases/lanes/tasks) ─ Architect ┤
├ L4 Inspect ─ gates.md (latest inspection detail, standard in prd/ux/design) ── Inspector ─┤
└ backup/    ─ cold archive: ledgers + retired/ verbatim originals (gitignored) ────────────┘
```

### Information Flow Iron Rule (one-way, violation = failure)

```
   L1 Intent ──► L2 Surface (ux interaction/layout + design spec) ──► L3 Impl ──► Code

  ① codegraph only calibrates L3 (fact layer), never generates L1/L2
  ② dev forbidden to edit prd/ux/design/api to fit the implementation
  ③ standard and implementation never in the same file: standard in L1/L2
     (pm writes prd, uiux writes ux/design), code in L3 (dev writes)
  ④ V-scale source = design.md values × ui-gates rules (visual layer paused,
     paused visual layer; kept for plan-uiux pre-lock self-check). The daily flow issues no V ids and
     gates.md no longer has a V section
```

## Directory Architecture

### Plugin side (github.com/weiyi88/cc-code)

```
cc-code/
├── .claude-plugin/   marketplace.json + plugin.json
├── skills/           17 skill directories (cc-code/references/ holds parallel-lanes.md and the lanes.workflow.js lane Workflow script)
├── agents/           6 agents (pm / architect / dev / qa / uiux / curator)
├── scripts/          init.sh (three-track scaffold + scattered-file migration + upgrade archive/audit/relocate, zero rm) / sync-codex.sh / verify-codex.sh / check-scope.sh (check-fix scope / fingerprint / dependency surface, zero LLM) / tasks-lint.sh + tasks-plan.sh (task-list checkup and scheduling: layers / concurrency / done lanes / file ownership, zero LLM) / team-check.sh (team collaboration: task-branch decision / number-collision and roster guards / version compare, zero LLM)
├── templates/        md skeletons (L0~L4 ten items (incl. design.md / tasks.md) + bugs.md debug sticky note + experience INDEX / topic skeletons)
├── docs/             ARCHITECTURE.md
└── hooks/            the only Stop hook (safety-net reminder for experience sediment: timestamps only, no AI, no network)
```

### Project side (generated by /cc-code:init)

```
project-root/
├── CLAUDE.md              🧭 Entry guide (Claude natively auto-loads, pure protocol no business state)
└── .cc-code/
    ├── README.md          🧭 Handbook (refreshed each init: project logic / Skill / usage / examples)
    ├── active/          🔴 Hot data (read every conversation, layered L0~L4)
    │   ├── Agent.md       L0 role routing table / supreme constitution
    │   ├── status.md      L0 current coords / blockers / next + "Style:" line + "task progress:" line (main thread writes; milestones in backup/milestone-log.md; ⭐ since 1.19.0 a **local file, not in git**)
    │   ├── prd.md         L1 per-module business logic + rules + assertions + §0 requirement summary (PM)
    │   ├── ux.md          L2 interaction & layout + five-state matrix (uiux)
    │   ├── design.md      L2 design spec (color/type/spacing/shape/motion/component look/per-end mapping; uiux)
    │   ├── project.md     L3 tech constitution (Architect; §1.1 component family / §6 visual infra / §9 pointer to tasks.md)
    │   ├── tasks.md       L3 task list: phases / lanes / tasks, three tables (sole writer architect; progress is not here, it lives in the status.md "task progress" line)
    │   ├── data.md        L3 data contract interface ↔ DB columns (Architect)
    │   ├── api.md         L3 interface contract method/path/in/out/error codes (Architect)
    │   ├── gates.md       L4 latest inspection detail (written by the check-fix inspector, dev may not read; keeps the consecutive/regression and root-cause columns; ⭐ since 1.19.0 a **local file, not in git**)
    │   └── bugs.md        🐛 Error tickets B-n (inspector is the sole writer; registered by plan-debug, archived by check-fix; empty by default, in git)
    ├── design/          🎨 Direction cards / style boards / board screenshots (uiux writes, not project code, **in git**)
    ├── docs/qa/artifacts/check/  🔵 check-fix / pr machine artifacts (scope / assertions / ticket count / state / delivered marker; not in git)
    ├── test/           ⭐ Test code directory (kept as-is; nothing written daily; index base for `affected` when used)
    │   └── visual/       👁 Visual machine-check tests + baseline/ (qa-owned; kept as-is, paused)
    ├── images/          🔵 Screenshots (init migrates, flat storage)
    ├── scripts/         🔵 Scattered-script archive
    ├── references/      🟢 Project-level experience library (curator maintains it automatically: INDEX + topic files + archive/ + log/, roles read on demand)
    ├── backup/          🧊 Cold data (change-log / milestone-log / retired/ originals / CLAUDE.md.legacy; gitignored)
    │   └── YYYY-MM/     On upgrade: pre-upgrade-<old>/ read-only snapshot + upgrade_audit.md + superseded/ relocated
    ├── team.md          👥 Team roster (maintainer / design owner / release owner, git emails; in git; no file = no guard)
    └── .cc-code_version 🔖 Field version stamp (decides whether init runs upgrade migration; upgrade-only)

Cross-project libraries (outside .cc-code/, created by init):
~/.cc-code/
    ├── lessons/         🟢 Personal library (curator writes, follows the person, same structure as the project library)
    └── team/<repo>/     🟢 Team library (read-only; curator only clones and pulls)
```

> Ignore policy: ignore transient artifacts only (`.cc-code/docs/qa/artifacts/`, `coverage/`, `test-results/`); ⛔ never ignore screenshots with a global `*.png` / `screenshots/` wildcard — `.cc-code/design/` and `.cc-code/test/visual/baseline/` must be in git.

## Role Serialization

```
pm ──► uiux ──► Architect ──► Dev
(logic) (layout+look) (contract)  (code: one full implementation)
```

Each role's must-read / writable / forbidden permissions live only in `templates/Agent.md` §3 (single source; no copy here). uiux appears on the planning side only and writes both L2 files, `ux.md` and `design.md`.

## Experience Sediment (fully automatic)

Experience libraries are maintained by the **curator** agent, automatically and silently: the owner does nothing, confirms nothing, rules on nothing, and sees only one result line in the final report (nothing written when nothing changed). Failure-lesson accumulation resumed with check-fix (since 1.17.0): the source is the inspector-maintained `gates.md` (its consecutive/regression and root-cause columns, A/U assertion rows only; visual V rows never enter); a check-fix close dispatches curator in the background, same rule as an executor settlement.

### Who files it · when

| Role | Part in experience maintenance |
| --- | --- |
| **curator** | The **only writer** of every library: runs the three failure gates after settlements and check-fix closes, dedup, sleep / archive, rebuild INDEX |
| **qa (inspector)** | In the check-fix fix loop, marks consecutive / regression and the root-cause category on A/U assertion rows in `gates.md` (the two columns curator relies on); never files lessons itself |
| **Orchestrator** | Only dispatches and forwards reports verbatim; never writes a library |
| **architect / dev** | Read experience as reference questions; the completion report must carry one "adopted experience" line |
| **pm / uiux** | During planning, read the three INDEX files only; matched constraints become conclusions in their own sections; the landing summary carries one "adopted experience" line |

```
 Stage / increment completes
        │
        ▼
 Orchestrator dispatches curator in background ── forwards verbatim: the completion
        │                                           report, adopted-experience lines
        ▼
 ① write start timestamp
 ② record adoptions / invalidations, ③ record active day
 ④ dedup / restore (mechanical self-check first)
 ⑤ dormancy / archive sweep ─► ⑥ pull team libraries (at most once per active day) ─► ⑦ rebuild INDEX
        │
        ▼
 One result line ─► merged into the final report (nothing written if no change)

 Safety net: orchestrator forgot ─► Stop hook sees a completion record newer than the start timestamp ─► reminds to dispatch once
```


### Three gates for failure lessons

Failure lessons are filed from marks the inspector leaves on `gates.md` assertion rows during the check-fix fix loop (trigger: consecutive / regression; root cause: implementation defect / design omission; evidence: root cause + source change + repro). A/U rows only — visual V rows never enter the gates. The full rules live in `agents/curator.md`.

### How to classify: three levels

| Level | Location | Who writes |
| --- | --- | --- |
| Project | `.cc-code/references/` | curator |
| Personal | `~/.cc-code/lessons/` | curator |
| Team | `~/.cc-code/team/<repo>/` | read-only; curator only clones and pulls (at most once per active day, time-boxed, failures skipped silently) |

```
 A lesson worth writing
        │
 Do collaborators need it? ──yes──► Project
        │no
 Still true without project nouns? ──no──► Project
        │yes
 Technology's own behavior, or this project's choice? ──project's choice──► Project
        │technology's behavior
 Would a different business hit it again? ──no──► Project
        │yes
 Would the answer flip under a different business / compliance / cost goal? ──yes (trade-off)──► Project only
        │no
        ▼
     Personal          (when unsure, always Project)
```

### Structure: progressive disclosure

All three levels share one structure:

| File | Role |
| --- | --- |
| `INDEX.md` | Entry point. One line per topic: topic, when to read, live count, dormant entries; a derived file regenerated by curator every run |
| `<topic>.md` | One file per topic, English kebab-case name (e.g. `async-queue.md`, `db-timezone.md`); same topic appends to the same file, an identical constraint is not added again - only one adoption is logged |
| `archive/<same-topic>.md` | Archived entries, full text preserved |
| `log/` | Append-only logs: adoption log, active-day log (project library also keeps a processing log and the start timestamp; personal library keeps the team-pull record) |

Each entry has five fields, not a wasted word, no code:

| Field | Content |
| --- | --- |
| Title | `<project>-<role>-<date>` (same-day duplicate gets -2) |
| Background | What was being done |
| Input | Conditions and dependencies at the time |
| Output | What was expected |
| What happened | What actually went wrong and why |
| Constraint | One sentence that must be obeyed from now on; scope goes in parentheses at the end |

Forbidden: assertion numbers, measured / expected values, secrets, accounts, customer names, internal addresses, code. Curator self-checks mechanically before writing and rewrites any hit.

### Append-only · lifecycle

Entry files are only appended to - never overwritten or deleted - by appending at the end, safe for concurrent sessions. An **active day** = a day on which a curator settlement ran in the library's scope (the personal library counts any project).

| State | Criterion | Action |
| --- | --- | --- |
| Normal | Adopted within the last 7 active days (or just written) | — |
| Dormant | 7 consecutive active days without adoption | Marked in INDEX, readers may skip it; adoption revives it |
| Archived | 14 consecutive active days without adoption, or reported "not applicable / invalid" | Moved to the same-topic file under `archive/` (curator's only move; full text preserved); when the topic recurs, curator checks the archive first and restores if it can |

### Who reads · when

| Who | When | Reads |
| --- | --- | --- |
| pm / uiux | First dispatch in plan-mvp / plan-feature | The project / personal / team INDEX (read-only), opening a topic only when it matches the project type or a module in scope; matched constraints become conclusions in the corresponding `prd` / `ux` sections |
| architect | First dispatch at step 6 of plan-mvp / plan-feature; when plan-debug routes a contract error to it | The project / personal / team INDEX (skipped if absent), opens a topic only on a hit. Project level feeds the design directly; personal / team level is written into `project.md` §5 special constraints when the plan lands |
| dev | When the executor's dispatch explicitly lists it | Project `references/INDEX.md` + `project.md` (including cross-project experience transcribed by architect) |
| qa | — | No experience library |

The landing summaries of pm / uiux / architect and dev's completion report must each carry one line "adopted experience: <entry title> / none / not applicable: <entry title>"; the orchestrator asks for it if it is missing and forwards these lines verbatim to curator (dispatched when a stage or increment completes; after an architect lands a plan in plan-*, a separate adoption-only background curator run); adoptions are logged, "not applicable" is archived immediately.

Priority: active files > project > personal > team; conflicts between experiences are reported on that line, never auto-resolved; experience is a reference question, never the acceptance yardstick.

### Team import · one-time setup · review

- **Team import**: give a git address in the conversation and say it is team experience; the orchestrator dispatches curator to clone it into `~/.cc-code/team/<repo>/`. No new command.
- **init configures it once**: creates the project and personal library skeletons and idempotently merges the required permissions into the generated project's `.claude/settings.local.json` (machine-local, not committed; existing settings are not broken), so writing the personal library and pulling the team library never prompt.
- **Post-launch review**: if the total adoption count is still 0 thirty days after launch, review or retire the mechanism.

## The Only Stop Hook

cc-code has exactly **one** Stop hook, with a single job: the safety net for experience sediment. All other `.cc-code/` files are still written by AI in-conversation.

```
 Session wrap-up (Stop)
      │
      ▼
 Already inside a hook continuation? ──yes──► exit at once (loop guard)
      │no
 Project has .cc-code/ and a start timestamp? ──no──► exit silently
      │yes
 Acceptance record newer than curator's start timestamp? ──no──► exit silently
      │yes
      ▼
 Give the main session a non-error hint ─► orchestrator dispatches curator once in background (ignore if already dispatched)
```

- **Very fast**: compares two file timestamps only - no AI, no network.
- **No false alarms**: curator's very first step writes the start timestamp.
- **Only a reminder**: never errors, never blocks the main session.
- **Since 1.17.0**: the safety net is live again via check-fix — the inspector updates gates.md at close, and a modification newer than the start timestamp triggers the reminder.

> Design history: early versions had a Stop Hook for `errors.md` cold slicing. From 0.5.0 `errors.md` was abolished (pitfalls go into commit messages / git blame, natural trace), the Hook lost its only job and was removed - fitting "one thing does only its own logic": no logic, don't keep it. From 1.10.0 experience sediment runs as a background agent, and "was curator really dispatched after settlement" is a **mechanically decidable** question (two timestamps), so this single hook returns, doing the safety net only.

## Scattered-File Migration

`/cc-code:init` cleans project-root scattered files with a "default don't move" judgment chain — better to miss than to miskill:

```
root file ──► ① protected whitelist? ──► ② git-tracked? ──► ③ referenced? ──► ④ temp-looking name?
               (any hit → SKIP)                              (then move)
                                                                ↓ none match
                                                            keep in place + log needs_review.md
```

The old "default move" would miskill `setup.py`/`manage.py`/`AGENTS.md`/`build.sh` infra — reversed.

## Onboarding

After each project init, `.cc-code/README.md` generates a **handbook** (project logic / Skill list / usage / examples), and **auto-refreshes to the latest version each `/cc-code:init`** — collaborators unfamiliar with cc-code can just read it, no need to browse this repo.

## License

MIT

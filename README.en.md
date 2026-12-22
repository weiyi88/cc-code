# cc-code 3.0.0

[中文](README.md) | [Architecture](docs/04-implementation.md)

cc-code is a development-chain plugin for Claude Code. Its goal is not "more agents"; it makes requirement confirmation, acceptance-standard confirmation, tests-before-code, independent acceptance, and failure escalation auditable. For the same request, the developer explicitly confirms the business content and then the exact acceptance standards. The system prepares and statically checks the test scripts before development, then develops, verifies independently, and runs regression. On the third failure of the whole task it stops and hands control back instead of retrying forever.

## What it solves

| Common problem in chat-driven development | What cc-code does |
|---|---|
| Requirements are repeated until nobody knows what was agreed | The first package fixes the logic, prototype, and scope table; only business content is confirmed |
| Standards are mixed with requirements and get relaxed by the model | The second package shows every exact standard; execution waits for a separate confirmation |
| Code is written first and tests are fitted to it | All test scripts are written from assertions first, then statically preflighted; failed preflight blocks development |
| Developers certify their own work | The developer role edits business code only; script writing and acceptance are independent |
| Random retries after failures | One task-wide failure ledger: at most 2 repairs, and the third failure stops and returns to the human |
| Shared-module changes hide affected features | Reverse dependency finds direct and indirect dependents; unknown cases escalate to full regression |
| New sessions restart or reset the count | State and task ID are persisted; work can resume and the failure ledger is not reset |
| Parallel runs interfere with each other | Serial by default; only explicitly isolated cases may run in parallel |

## Install and start

```text
/plugin marketplace add https://github.com/weiyi88/cc-code.git
/plugin install cc-code
/cc-code:init
/cc-code:plan-mvp I want to build ...
```

Start a new project with `init`. For an existing codebase, also run `init` first, then describe the change with `plan-feature`. `init` lists the files it will create or merge and asks for explicit confirmation; repeated runs do not delete existing content.

The old phrase "approve and switch to automatic mode" is obsolete. The flow now uses two separate explicit confirmations: business requirements first, complete acceptance standards second.

## 15 entries: dual invocation, but invocation is not authorization

All 15 entries can be invoked by the developer with `/cc-code:<name>` and can also be selected by the model when the situation matches. **Being invocable does not grant permission to write files, dispatch developers, commit, or deploy.** Loading a skill has no side effects: it does not start execution, dispatch workers, write state or business files, or inject runtime configuration. Each entry enforces its own boundary.

| Entry | Purpose | Authorization and side-effect boundary |
|---|---|---|
| `init` | Initialize `.cc-code/`, project entry, and config | Lists writes and merges first; requires explicit confirmation; repeatable without deletion |
| `plan-mvp` | Plan a new project or all modules | Requires explicit planning intent and no active task; no business files before both confirmations |
| `plan-feature` | Plan a feature or UI change in an existing project | Same as above; derives a module table from existing code and only plans involved modules |
| `plan-debug` | Plan a bug fix | Same as above; also gives problem locations, cause, fix method, impact, and regression assertions |
| `agent-mvp` | Deliver an approved `plan-mvp` | Entered only after the second confirmation or as a stage resume; refuses execution without authorization |
| `agent-feature` | Deliver a feature change | Same boundary; implements the approved scope and uses scripts for new/changed assertions |
| `agent-uiux` | Deliver visual-only changes | Pure visual work only: regenerate theme and affected pages; function and test IDs stay unchanged |
| `check-fix` | Run `plan-debug` or resume checking | Enters checking after the second confirmation; can resume across sessions with the same task and ledger |
| `pr` | Prepare branch, commit, push, and merge request | Shows the action list first and needs explicit confirmation; no direct main-branch edits, force push, or merge |
| `deploy` | Deploy under the deployment contract | Shows contract, target, and changes first; production deploy, migration, DNS, deletion, and rollback are confirmed separately |
| `version` | Read or handle version information | Read-only unless given an explicit instruction; never edits business code on its own |
| `just-do-it` | Route a request to the right planner | After confirmation hands off to `plan-feature` or `plan-debug`; never develops directly or skips confirmations |
| `login_auto` | Read-only login check and plan | Writes nothing automatically; hands results to `plan-feature` only after explicit confirmation |
| `project_resume` | Read and report current progress | Read-only; does not advance tasks or edit files |
| `short` | Output status in at most 50 characters | Read-only; grants no file, task, or command permission |

`pr` and `deploy` are separate actions after the chain. The chain stops at "ready for PR" and never commits, pushes, merges, or deploys automatically.

## Three mainlines

| Mainline | Entries | Use case | Testing and verification |
|---|---|---|---|
| New project / all modules | `plan-mvp` -> `agent-mvp` | New project or all modules in one delivery | No old version to compare, so no red-green; still tests-before-code, static preflight, independent acceptance, and regression |
| Feature or UI change | `plan-feature` -> `agent-feature` / `agent-uiux` | New or changed behavior; pure visual work uses `agent-uiux` | New/changed assertions run red-green; existing assertions regress |
| Bug fix | `plan-debug` -> `check-fix` | Fix a defect in existing behavior | Fix plan and fix assertions; no separate pre-fix reproduction step; red-green proves reproduction and fix |

`just-do-it` is not a fourth bypass path: after confirmation it routes to `plan-feature` or `plan-debug`. `agent-uiux` only regenerates theme and affected pages from the new `design.md`; it does not change behavior or test IDs.

```text
             +------------------+        +------------------+        +-------------------+
             | plan-mvp         |------->| agent-mvp        |------->| acceptance        |
             +------------------+        +------------------+        +-------------------+
                                                                               |
             +------------------+        +------------------+                 v
 intent ---->| plan-feature     |------->| agent-feature    |------->+-------------------+
             +------------------+        | or agent-uiux    |        | independent gate  |
                                         +------------------+        | and regression    |
             +------------------+        +------------------+        +-------------------+
             | plan-debug       |------->| check-fix        |                 |
             +------------------+        +------------------+                 v
                                                                   +-------------------+
                                                                   | pass -> ready PR  |
                                                                   | fail -> ledger    |
                                                                   +-------------------+
```

## Two explicit confirmations

Planning starts with a task ID. `scripts/facts.mjs` maps Git file names to the module index and estimates impact without reading business file contents. The package contains candidate requirements and candidate standards, not finished test scripts. Agreeing to requirements is not agreeing to standards.

| Confirmation | What the developer must see | What happens after approval | What does not happen |
|---|---|---|---|
| First: business requirements | Logic diagram (pure logic ASCII), prototype diagram (pages numbered with P IDs; frontend changes need an ASCII prototype; visual-only changes also require an ASCII prototype of affected pages or a before/after comparison in ASCII), script-generated change comparison and effort table (never hand-edited numbers), open questions; `plan-debug` also shows the fix plan | Freezes the draft and hashes; outputs the complete second standard text; stage becomes "confirming standards" | No requirement or business file is written; no developer is dispatched; no static preflight |
| Second: acceptance standards | The full exact standards; must be shown completely, never summarized or sampled; lost text can be retrieved | Verifies frozen text, hashes, project and chain; writes requirements/design, archives the plan, binds the existing task ID, records the approval baseline, generates execution arguments, then proceeds automatically | A vague "approve" without seeing and confirming the standards is not the second confirmation |

The second confirmation requires the developer to explicitly say "confirm standards and execute" (「确认检测标准并执行」). A first approval of requirements is not approval of standards. The scripts also check project ID, chain, input hash, and full standard text; any drift rejects application and leaves the stage unchanged.

The two confirmations can happen through plan-mode exit approval, or through a script submission when plan mode is not used. After the second confirmation the system does not wait for "continue": it first generates all test scripts, statically preflights them, dispatches development or repair, and then runs independent acceptance. For `check-fix`, the stage becomes "checking" after the second confirmation; other execution entries become "executing" and move to "checking" after development starts the gate.

| State | Meaning |
|---|---|
| idle | No active task |
| planning | Building the first confirmation package |
| standards | Requirements draft frozen; waiting for the complete second confirmation |
| executing | Approved; generating scripts or developing |
| checking | Gate, independent acceptance, or repair rounds |
| ready for PR | Acceptance passed; chain stops before commit |
| blocked | Stopped and handed back, or waiting for explicit action |

A separate "human required" flag exists. Once set, the gate will not start the app or rewrite results; later entries only report the stopped state and do not open a new budget.

## Tests before code and static preflight

Every mainline generates all test scripts from the standards before development is dispatched. Before the complete set exists, no business development is dispatched. In script-writing mode the checker reads only the full standards and assertions, not business code it could loosen tests around.

Static preflight is **static**: it does not run tests or start the app. It checks the approved task and write scope, task ID, build arguments, non-empty regression, requirement text rules, that every regression-module assertion has a script, and static script problems.

| Static preflight result | Meaning |
|---|---|
| `MISSING` | No script for the assertion |
| `EMPTY` | No executable body after removing comments |
| `SYNTAX` | Node static syntax check fails |
| `WEAK` | Missing required test library import/run/application access/expectation, or required test ID, quoted copy, or error-state check |
| `STALE` | Standards changed but script hash is still old |

`VACUOUS` is not a static preflight result. It belongs to the gate's empty-environment counterproof: scripts are run before the app starts, and any script that passes has not proved anything.

Only `PREFLIGHT=ok` permits development or repair. Failure revokes permission, stops dispatch, and hands the task back to the developer. The digest of any frozen visual plan is retained so a rerun cannot silently accept a replacement. Static preflight is not acceptance: the gate handles installation, build, start/stop, script execution, and red-green.

## Gate, independent acceptance, and the failure ledger

The gate has prepare and run stages so one subagent command does not exceed its time budget. It installs dependencies, registers scripts, checks assertion coverage, runs the empty-environment counterproof, scans for forbidden comments in generated code, builds, starts the app, runs tests, checks red-green, and stops the app. The gate returns results and the next step; it does not edit business code.

| Gate result | Meaning and next step |
|---|---|
| `GATE=pass n/n` | All checks passed; only then may finish pass |
| `GATE=unverified` | Evidence is incomplete; not a pass, and finish pass is refused |
| `GATE=human-required` | Task failure budget exhausted; stop and hand back to the human |
| `GATE=scripts` | Missing, syntax-invalid, empty, weak, or faulty scripts; checker rewrites or stops |
| `GATE=fail` | Test failure; fix or diagnose as instructed; the same assertions failing in consecutive rounds trigger a premise check |
| install / build / start / port / profile failure | Also counts against the task-wide ledger and returns its specific reason |

The developer role changes business code only: not requirements, not scripts, no gate runs, no self-certification. The checker writes scripts, judges failures, and performs independent acceptance and diagnosis; it does not edit business code or relax assertions. The runner only executes given commands in the project root and returns required output verbatim; it does not judge, edit, install, or retry.

The **task-wide failure ledger** is keyed by task ID and shared across modules, entries, stages, and sessions. It is never reset by a retry, resume, or re-entry.

| Cumulative failure | Action |
|---|---|
| 1st | First repair |
| 2nd | Second repair |
| 3rd | Stop immediately, mark human required, hand back; no more attempts, repairs, or new budget |

So a task gets at most 2 repairs and a hard cap of 3 failures. Configuration may lower the repair limit but cannot raise the global hard cap. Business test failures, script problems, zero-comment violations, install/build/start failures, and anything needing repair to go green all count against this same ledger. **Expected RED** from red-green does not count: it proves that a new assertion fails on the old version and is evidence, not a task failure.

## Red-green

`plan-feature` and `plan-debug` run new or changed assertions against the old version in an isolated temporary git worktree on another port, using the current scripts.

| Result | Meaning | Counts as failure? |
|---|---|---|
| RED | A business assertion explicitly fails on the old version | No; proves the assertion distinguishes the change |
| GREEN | The old version already passes | The checker tightens a weak script or refers pre-existing behavior to a human. Neither counts as a pass. |
| MISSING | New assertion script not found | Does not pass |
| UNVERIFIED | Old version cannot start, old commit is missing, timeout, or script fault | Not RED; does not pass |

Only pass or an explicit skip is valid. `plan-mvp` has no old version and skips red-green, while still running full tests and acceptance.

## Reverse dependency and approval baseline reconciliation

**Reverse dependency** starts from changed modules and follows "who depends on this" backwards to direct and indirect dependents; suspended modules are excluded from regression.

| Situation | Regression scope |
|---|---|
| Ordinary change | Owner modules of changed files + assertion modules + required regression modules + contract regression, plus their reverse dependents |
| Missing dependency, unknown module, unowned changed file, common-module change | Escalate to all non-suspended modules |

**Approval baseline reconciliation** records the scope manifest and approved write paths at the second confirmation. It also records the pre-write commit and the IDs of new/changed assertions. Preflight and gate-start compare the current scope with that baseline.

| Check | Result |
|---|---|
| Only files in approved write paths changed | Pass |
| Change outside approved write paths, or pre-work without proof before preflight | Reject with out-of-scope or preflight-baseline error |
| Pre-existing uncommitted changes before approval | Included in the baseline, so they do not false-block |
| Requirements, standards, archived plan, contract, or task ID drift | Reject; an old approval cannot authorize new content |

Reverse dependency decides "what must regress"; the approval baseline decides "what may change". The former prevents missed coverage; the latter prevents unauthorized edits.

Preflight records the contents of the assertion scripts by hash. Preparation, execution and completion check the task, standards, business files, test list, runner and configuration. Changes to code or configuration invalidate earlier results.

The evidence cache runs in **shadow mode**. The gate fingerprints inputs before execution and compares the prediction with the actual result afterwards. All required checks still run on a hit. Reports distinguish measured checks from reuse (always zero), and a mismatch invalidates the hit.

One session claims the main workflow for a task. Other sessions cannot dispatch it while that claim is held. The claim is released at session end. The terminal report shows the first 12 characters of the input fingerprint and the failed rounds. `.cc-code/.runtime/report.json` retains the full fingerprint, per-assertion results and failure history. Verification before submission rechecks files, scripts, configuration and pass records, rejecting stale evidence.

### Frontend acceptance

The second confirmation includes visual requirements, even for styling-only changes. Once approved, a checker specifies pages, interactions and expected results. Preflight checks static routes in the regression set and both viewport sizes, then freezes the plan. After functional checks pass, a real browser exercises the page at 390×844 and 1440×900, measures computed styles and layout (1 CSS px tolerance for position and size), and saves PNGs. A separate checker compares every image with the prototype and checks dynamic pages, state coverage, occlusion and overflow. An unavailable browser, missing screenshots, a rejected review or changed evidence blocks delivery.

Use sanitized test data only. Images and indexes stay in the Git-ignored `.cc-code/.runtime/visual.*` directories. A receipt binds the review to the evidence, not to a verified reviewer identity.

The chat fallback requires separate replies for the same session, task and draft: first `确认需求` or `需求没问题`, then `确认检测标准并执行`. File tools check the stage, role, paths, symlinks and preflight status before writing. These checks do not sandbox arbitrary shell processes or replace OS permissions.

## Parallelism and duration scheduling

`check.parallelism` defaults to `1` and accepts `1..16`:

- Serial by default. Empty, non-integer, out-of-range, invalid, or `1` values all fall back to serial; bad config cannot cause unbounded concurrency.
- Only scripts that **explicitly declare isolation** on the first line with `export const isolated = true;` may run in parallel. The semicolon is optional; indentation and comments do not count. Undeclared scripts run alone.
- Isolation includes independent data, random suffixes, no shared global state, and separate app instances/ports when needed.
- Each script gets its own temporary directory and a hard timeout (default 60 seconds). A failed script gets one retry. Passing on retry is marked `FLAKY`; failing again is `FAIL`. Timeout kills the whole process group. Missing or empty lists are counted truthfully, never skipped.
- Historical millisecond durations are used **only for ordering explicitly isolated parallel cases**, never to change pass/fail semantics. History stores numeric durations keyed by script hash, contains no paths or secrets, and is written atomically; missing or corrupt history is ignored.

## Configuration

Priority: environment variable > project `.cc-code/profile.json` > plugin default. Values are read live when used; invalid values are reported and fall back.

| Key | Default | Range / values | Meaning |
|---|---|---|---|
| `workflow.concurrency` | `auto` | `auto` or positive integer | `auto` means CPU cores minus 2, clamped to 1..16 |
| `workflow.fixRounds` | `3` | 1..10 | Counts the first failure. Legacy values above 3 are capped at 3, allowing at most two automatic repairs. |
| `workflow.scriptRounds` | `2` | 1..5 | Legacy setting. Script rewrites share the task budget; there is no separate allowance. |
| `check.parallelism` | `1` | 1..16 | Parallel scripts in one module; isolated cases only, serial by default |
| `check.timeoutSeconds` | `60` | 1..600 | Hard timeout per test script in seconds |
| `check.startTimeoutSeconds` | `120` | 1..900 | App startup wait in seconds |
| `check.waitMs` | `10000` | 1000..60000 | Page wait in milliseconds |
| `check.browserChannel` | `auto` | `auto` / `chrome` / `msedge` / `bundled` | Browser channel |

Default stack: web React + Next.js + shadcn components + Tailwind; admin shadcn-admin base (Vite + React + TanStack Router); docs Next.js documentation framework; API follows the frontend stack or the developer's choice. These can be overridden in project config.

## Files in a generated project

| Path | Purpose |
|---|---|
| `CLAUDE.md` | Project entry; only appends a reference to `.cc-code/CLAUDE.md` |
| `.claude/settings.json` | Merges permission to invoke execution entries |
| `.cc-code/CLAUDE.md` | Injected copy of the project constitution; do not hand-edit |
| `.cc-code/prd/_index.md`, `prd/<id>-<name>.md` | Module requirements and acceptance standards; written after the second confirmation |
| `.cc-code/design.md` | Frontend design conventions when applicable |
| `.cc-code/plans/` | Approved plan archive |
| `.cc-code/profile.json` | Project config; initialized to an empty object so defaults follow the plugin |
| `.cc-code/test/check/check-lib.mjs` | Shared test library |
| `.cc-code/test/check/<module>/` | Permanent regression scripts, coverage list, and runner; commit these |
| `.cc-code/.runtime/` | State, gate results, failure ledger, preflight proof; gitignored |
| `.cc-code/status.md` | Script-generated status page; gitignored |
| `.cc-code/deploy.md` | Deployment contract, generated when needed by first deploy |
| `.cc-code/.cc-code_version` | Project version stamp; a project newer than the plugin is refused |

## Project constitution

1. **Use tools and scripts before LLM judgment.** Scope, numbering, dependency, build, tests, and reconciliation are scripted; the model only judges and writes what scripts cannot.
2. **Only results matter.** The only ruler is whether requirements, design, API, and data are satisfied; implementation process and code style are not scored.
3. **Developer cognitive load is business logic and frontend prototypes only.** Numbering, archiving, scheduling, health checks, branches, and validation are scripted; humans judge business and interface.
4. **Zero comments in generated projects.** Source and tests contain no line comments, block comments, documentation comments, commented-out code, or TODO/FIXME markers; tool directives are exempt.

The constitution lives at the plugin repository root and is injected mechanically; never hand-edit the project copy.

## Practical notes

- **Scale config**: set workflow concurrency, check timeout, and the cumulative failure limit in `.cc-code/profile.json`. Parallel checks default to serial; raise `check.parallelism` only for explicitly isolated cases.
- **Codegraph is optional**: it helps planning and impact lookup by symbols and references, but is not required and makes no speed promise.
- **Browser**: the gate prefers system Chrome. If no usable system Chrome exists, use the plugin's `check-scope.sh install-browser`. Do not run a bare Playwright install command, which can wipe the cache.
- **Resume**: use `project_resume` to inspect progress without changing state. In a new session, the original `agent-*` entry resumes development only for modules with missing or invalid checkpoints. `check-fix` resumes tasks already in testing. Checkpoints never skip preflight or regression, and resuming never resets the failure ledger.
- **Skill loading**: when the model selects an entry it is only preparing to work within that boundary; file writes, developer dispatch, commits, and deploys still require their own confirmations and authorization.
- **Legacy compatibility**: `v1.27.8-final` is the last tag of the old multi-role chain. Version 3.0.0 follows the three mainlines and role boundaries described here.

## Version and license

Version **3.0.0**. See [docs/04-implementation.md](docs/04-implementation.md) for architecture, script responsibilities, and maintenance rules. MIT License.

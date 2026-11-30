# cc-code

> [简体中文](./README.md) ｜ English

A development workflow plugin for Claude Code. **You only run three commands**: `plan-mvp`, `plan-feature`, `plan-debug`. Planning happens in plan mode with a single context that splits the request into modules, features and testable assertions; you approve once. Development, checking and fixing then run automatically and stop before the pull request with a final report.

## Flow

```
 init (once per project)
   │
 plan-mvp / plan-feature / plan-debug     plan mode, read-only; write the confirmation package
   │  hook: script validates the package, rejects it if incomplete
   ▼
 you approve: logic diagram / ASCII prototypes / change table   ("Yes, and use auto mode")
   │  hook: script writes the specs into .cc-code/, stage → executing
   ▼
 agent-* (automatic)   Workflow: all modules built in parallel against written contracts,
   │                   checkers write scripts alongside (≤4 assertions each); shared pool min(16, CPU-2), devs first
   ▼
 check-fix (automatic) install → register & lint scripts → build → start → run scripts
   │                   → triage (code / script / spec) → fix, ≤3 rounds
   │                   plan-feature / plan-debug: red-then-green, new assertions must fail on the old version
   ▼
 final report, stops before /cc-code:pr
```

## What gets stored

Only what the code cannot tell: requirements with assertions, page prototypes with test ids, endpoint list, key decisions, project commands, design tokens, approved plans and the check scripts. Implementation details stay in the code.

## Why it holds together

| Goal | Mechanism |
| --- | --- |
| Fast | One planning context, no role relay; dependency-driven parallel builds; checkers only write scripts (one shared check-lib), registration happens once in check-fix; reruns need no LLM |
| Stable | Chain stage changes only through a state script; hooks inject the stage at session start, on every prompt and after compaction, and block stopping mid-chain |
| Correct | Module → feature → assertion split enforced by script; independent checker writes scripts before seeing the code and never relaxes an assertion; a lint verifies each script really checks the test ids, quoted copy, error codes and status codes; new assertions must fail on the pre-change version (red-then-green) |

## Install

```
/plugin marketplace add http://git.domob-inc.cn/ai-builder-project/cc-code.git
/plugin install cc-code
/cc-code:init
/cc-code:plan-mvp <your idea>
```

Current version: 2.1.0. The previous multi-role architecture is kept at tag `v1.27.8-final`. License: MIT.

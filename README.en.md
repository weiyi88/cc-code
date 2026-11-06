# cc-code

> Version: **1.23.0** ｜ English ｜ [简体中文](./README.md)

> A minimalist development workflow system — puts the LLM into a "cognitive sandbox" so it becomes a precise, stable, traceable automated software machine.

## What it is

cc-code is a Claude Code plugin that turns AI coding into an exact, spec-driven pipeline: memory, state and rules live in static files under `.cc-code/` (never in model memory), and a strict role chain — **pm → uiux → architect → dev** — is orchestrated by a controller that only relays. Work is split by the module codes of the prd module list and executed dependency-driven: one Workflow call per feature, a module starts as soon as its prerequisites finish, and check scripts are organized per module and reused across runs. Everything is planned as requirement assertions, executed in one complete pass, and gated by `/cc-code:check-fix`, which accepts only machine verdicts from real scripts. The constitution: **only results matter** — generated code carries zero comments, because no human will review it.

## Install

```bash
/plugin marketplace add https://github.com/weiyi88/cc-code
/plugin install cc-code
```

## Quick start

In any project root:

```
/cc-code:init
```

## Command lifecycle

`plan-mvp` → `plan-uiux` (frontend) → `agent-mvp` (common module first, then modules dependency-driven) → `check-fix` → `pr` → `deploy`; iterations: `plan-feature` ⇄ `agent-feature`; restyling: `plan-uiux` ⇄ `agent-uiux`; bugs: `plan-debug` → (auto) `check-fix`.

**Full documentation is maintained in the [Chinese README](./README.md).**

## License

MIT

Copyright (c) 2026 [rongye.liu](https://rongyeliu.com)

# cc-code

> A minimalist development workflow system — it puts the LLM into a "cognitive sandbox" so it becomes a precise, stable, traceable automated software machine.

**Full documentation is maintained in Chinese: [README.md](./README.md).** This file is a short English summary; when the two disagree, the Chinese README is authoritative.

## Architecture at a glance

- **Role = agent.** The controller orchestrates and relays only; it plays no role and reads no code. Six agents each own one layer: `pm` (business requirements), `uiux` (interaction layout + visual spec), `architect` (tech contracts), `dev` (code), `checker` (script-proven verification), `curator` (lessons, silent background).
- **State lives in files.** Memory, status and rules live under `.cc-code/`; every session re-reads them instead of relying on model memory.
- **Planning has no approval gate.** Requirements, layout and tech are written while they are being asked; unanswered questions continue on a default and are marked "to confirm", and answers are applied in place.
- **Execution never asks mid-run.** Spec gaps are parked and reported once at the end, with the exact command to resume.
- **One visual gate.** The first style pass locks itself when the static self-check passes; restyling waits for you to say "locked".

## Lifecycle

```
plan-mvp → plan-uiux (frontend) → agent-mvp → check-fix → pr → deploy
plan-feature → agent-feature → check-fix
plan-uiux (restyle) → agent-uiux → check-fix
plan-debug → check-fix (automatic)
```

`check-fix` is the delivery gate: it scopes this round's changes, writes and runs real scripts (real API requests, real browser clicks), fixes failures in place for up to three rounds, and only a machine verdict of "conforms" allows `pr` / `deploy`.

## Install

```bash
/plugin marketplace add http://git.domob-inc.cn/ai-builder-project/cc-code.git
/plugin install cc-code
```

## Quick start

In any project root:

```
/cc-code:init
```

New projects scaffold the workspace and start from `pm`; existing projects get deterministic takeover forensics that writes all code-verifiable facts into `.cc-code/active/` and generates a static documentation site.

## License

MIT
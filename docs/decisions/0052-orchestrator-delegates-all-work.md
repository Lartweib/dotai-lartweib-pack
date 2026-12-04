---
status: accepted
date: 2026-12-04
tags: [router, orchestrator, subagents, rules]
supersedes: []
---

# 0052 · The main session orchestrates and delegates all work

## Context

The owner expects the main session to be a pure orchestrator: always available to chat, with every piece of work sent to a subagent. In practice the main session did the work itself in every project. The cause was the rendered `core.md` rule, which said the opposite: the task router had the main session do Small changes ("Do it, no plan") and Bugs ("Failing test, fix, verify") itself, Medium was "Plan, implement, `reviewer`", and the delegation paragraph ended "Keep small changes, bugs and exploration here". Only research, audits and bulk work left the session. The design intent ([0004](0004-keep-1m-context-thin-orchestrator.md) thin orchestrator; [DESIGN](../DESIGN.md) "Claude Code is reserved for orchestrating, designing and judging") never reached the rules.

## Decision

- The main session only talks with the user, plans and splits the work, launches subagents, and judges what comes back. It never edits project files, explores the codebase or runs the work itself, whatever the size; a one-line change goes to a subagent too.
- Scope: `core.md` is the root rule of every harness and is also loaded by subagents and delegated jobs, so the paragraph says "In the main session" and states that a subagent or delegated job does the task it was given itself and never hands it on. The `worker` subagent and both `delegate` job prompts repeat it. A test (`base/tests/core-rule.test.mjs`) fails if the scoping or the subagent clause is lost.
- Exception: the main session writes `HANDOFF.md`, `STATUS.md`, delegate spec files and memory entries itself (small, session-bound, and needed to hand work on).
- Routing in `core.md`: reading code to `explorer`; any code or file change, test or measurement to `worker` (one per independent fix, in parallel, in the background, in separate worktrees when two would touch the same repo); external research to `researcher`; research, audits and bulk mechanical work to the `delegate` skill first, with subagents when it returns DEFER or the job needs the session's context; review to `reviewer`; verification of results by a separate subagent, not the main session.
- The router table stays, with every row's workflow delegated. Caps and the cost rules (explicit model and effort on every launch, the roster) are unchanged.
- The `delegate` skill's fallbacks ("do it yourself") now point to a subagent, and so does `fallbackAdvice` in `delegate-core.mjs` (DEFER/ASK: "Give it to a subagent (worker or researcher) ..."). A delegated result is verified by a `reviewer` or `worker`, not the main session. The "Autonomous backlog" and "Audit, migration, research" rows name who executes. `shell-guard`'s "do the task yourself" message is for delegated jobs and stays.

## Considered options

- **A (chosen):** state the orchestrator role in the always-on rule and delegate every row.
- **B:** keep the router and add a "prefer subagents" line. Rejected (inferred): the table rows still said "Do it", and the rows won.
- **C:** enforce it with a hook that blocks edits in the main session. Not chosen at first (policy lives in rules first, [0014](0014-base-principles-scripts-hooks-deny.md)); adopted in the update below after the rule alone failed.

## Consequences

- Good: a main context that stays clean and available to the user; independent fixes run in parallel.
- Accepted cost: more subagent launches, each with startup cost and latency, even for a one-line change.
- Pending: measure from the launch log whether the main session still edits files; the rules budget (<= 2,500 tokens, [0046](0046-split-always-on-budget.md)) is checked by `scripts/check.mjs`.

## Update 2026-12-04: enforcement with a PreToolUse guard

Trial (Claude Code 2.1.336, Sonnet, `-p`, the new `core.md` loaded): asked "Fix the typo in README.md" the main session ran Bash `cat`, Read and Edit itself with no Agent call; asked "What does util.js do?" it Read the file itself. The rule is advice; nothing enforced it.

- **Signal.** The hooks reference says `agent_id` and `agent_type` "tell your script which agent a hook fired in", and that when a subagent calls a tool, "`PreToolUse` and `PostToolUse` fire the same configured hooks as in the main conversation, and the input carries the `agent_id` and `agent_type` common input fields". Captured payloads (2.1.336, isolated project, a logging hook): the main session's `Agent` call has neither field; an `explorer` subagent's `Read` has `agent_id` (`a0b2650dfc3fbd03d`) and `agent_type` (`explorer`). `agent_type` alone is not the test: the docs say it is also present when the session runs with `--agent`. The guard keys on `agent_id`.
- **Guard.** `base/dotai/tools/orchestrator-guard.mjs`, a `PreToolUse` hook on `Edit|Write|MultiEdit|NotebookEdit|Read|Grep|Glob` in the `claudecode` block of `hooks.jsonc` (a separate entry; it runs beside `read-guard`, and a deny from either wins). Without `agent_id` it denies, with the subagent to use (`worker` for changes, `explorer` for reading and searching). With `agent_id` the call passes untouched.
- **Allowed in the main session.** Writes: `HANDOFF.md` and `STATUS.md` anywhere; `*spec*.md`; anything under the project's `.dotai/` (delegate jobs, specs, results) and the pack home; the session scratchpad (the payload's `scratchpad_dir`, or a `scratchpad` folder under `<temp>/claude`); Claude Code's memory (`<config>/projects/*/memory/`). Reads and searches also pass anywhere under a `.claude` or `.dotai` directory and under the user's `~/.claude` and `~/.dotai` (skills, plans, persisted tool results, delegate results). `Grep` and `Glob` without a path search the working directory and are denied.
- **Delegated children.** A job launched by `delegate-backend` is a main session of its own that is the worker; `DOTAI_DELEGATE_CALLER` (set for every child, even emptied) turns the guard off for it.
- **Escape hatch.** `DOTAI_ORCHESTRATOR=off` in the environment Claude Code starts with. The hook inherits that environment, and a command the model runs in Bash cannot change it. The deny text does not mention it.
- **Fails open.** An unparseable payload, an unknown tool or an internal error prints nothing and exits 0.
- **Known gaps.** (1) Bash is not classified: the main session can still run `cat`, `sed -i` or a redirect, and the trial shows it does; it stays allowed because the orchestrator needs `delegate-backend`, `git` and `gh`. A later change can classify commands (allow the backend, git/gh status, deny file-content readers and writers). (2) agy and OpenCode: no subagent signal is known in their hook payloads (agy's carries `toolCall`, `conversationId`, `workspacePaths`), so the guard is not wired there and the rule stays advisory. (3) Other file tools (`WebFetch` to local files, MCP file servers) are not matched. (4) A main session started with `--agent` is still guarded; that is intended.

## Evidence

- [0004](0004-keep-1m-context-thin-orchestrator.md), [0020](0020-drop-sdd-lightweight-task-router.md), [0046](0046-split-always-on-budget.md).
- The owner's report that the main session works in every project.

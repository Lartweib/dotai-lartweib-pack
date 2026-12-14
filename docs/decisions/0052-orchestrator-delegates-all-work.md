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
- **Allowed in the main session.** Writes: `HANDOFF.md` and `STATUS.md` anywhere; anything under the project's `.dotai/` (delegate jobs, specs, results; the delegate skill keeps specs there or in the scratchpad, so no longer any `*spec*.md` in the project) and the pack home; the session scratchpad (the payload's `scratchpad_dir`, or a `scratchpad` folder under `<temp>/claude`); Claude Code's memory (`<config>/projects/*/memory/`). Reads and searches also pass anywhere under a `.claude` or `.dotai` directory and under the user's `~/.claude` and `~/.dotai` (skills, plans, persisted tool results, delegate results). `Grep` and `Glob` without a path search the working directory and are denied.
- **Delegated children.** A job launched by `delegate-backend` is a main session of its own that is the worker; `DOTAI_DELEGATE_CALLER` (set for every child, even emptied) turns the guard off for it.
- **Escape hatch.** `DOTAI_ORCHESTRATOR=off` in the environment Claude Code starts with. The hook inherits that environment, and a command the model runs in Bash cannot change it. The deny text does not mention it.
- **Fails open.** An unparseable payload, an unknown tool or an internal error prints nothing and exits 0.
- **Shell commands (Bash, PowerShell).** The trial showed the main session reading with `cat` through Bash, so the same hook also matches `Bash|PowerShell` (beside `shell-guard`; both run). The intent is context hygiene, not lockdown: the orchestrator must not do work itself, even small work, and fill its context; a disposable subagent does it. So the shell is allowed by default and only the work patterns are denied, with the subagent to use (`worker` for changes and running, `explorer` for reading), told to be disposable. The patterns are one documented constant, `SHELL_WORK` in the guard: file changes (`mv`, `cp`, `rm`, `mkdir`, `tee`, `sed -i`, `perl -i`, `Set-Content`...; redirections into files; `git add|commit|checkout|restore|merge|rebase|stash|reset...`; package installs and runs), content dumps of project files (`cat`, `head`, `tail`, `type`, `Get-Content`, `grep`, `rg`, `findstr`, `Select-String`, `sed`, `awk` with a file argument; a recursive search with no path), and running work (`npm|pnpm|yarn|bun test|run|build`, `node <script>` other than `delegate-backend.mjs`, `python`, `go`, `cargo`, `dotnet`, `pytest`, `make`, `godot`...). Everything else passes: `git status|log|diff|fetch|branch`, `gh` views and checks, `dotai`, `engram`, `ls`, `pwd`, `cd`, the delegate backend, filters on a pipe (`git log | head`), and redirects to `/dev/null`. Writes and reads on the coordination paths above pass for shell commands too. A line is denied if any command in it (looking through wrappers, `sh -c` and substitutions) is a work pattern. The lists are a nudge for a cooperative model, not a security boundary: a determined command gets around them (a script that edits, an unlisted tool).
- **Known gaps.** (1) The shell lists are heuristics and miss unlisted tools (see above). (2) agy and OpenCode: no subagent signal is known in their hook payloads (agy's carries `toolCall`, `conversationId`, `workspacePaths`), so the guard is not wired there and the rule stays advisory. (3) Other file tools (`WebFetch` to local files, MCP file servers) are not matched. (4) A main session started with `--agent` is still guarded; that is intended.

## Evidence

- [0004](0004-keep-1m-context-thin-orchestrator.md), [0020](0020-drop-sdd-lightweight-task-router.md), [0046](0046-split-always-on-budget.md).
- The owner's report that the main session works in every project.

## Update 2026-12-12: partially superseded by 0053

[0053](0053-relax-pure-orchestrator-rule.md) relaxes the pure-orchestrator rule: the main session does small work itself and delegates work that is large, long-output, research or broad reading, or needing an independent review. "It never edits project files, explores the codebase or runs the work itself, whatever the size", the router's "all delegated" rows and "verify by a separate subagent, never the main session" no longer hold as stated. The guard is advisory by default (a note, the call runs); the denial described above is now opt-in strict mode, `DOTAI_ORCHESTRATOR=strict`. The coordination-file exceptions, the scoping to the main session, the signal (`agent_id`), the shell patterns and the escape hatch stand.

## Update 2026-12-14: the budget is not checked by `scripts/check.mjs`

The Consequences line saying the rules budget is checked by `scripts/check.mjs` was wrong: that script has no budget check, and the engine has none yet ([0046](0046-split-always-on-budget.md), update 2026-12-14).

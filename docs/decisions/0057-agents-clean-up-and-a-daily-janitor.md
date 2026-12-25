---
status: accepted
date: 2026-12-25
tags: [cleanup, worktrees, hooks, guard, rules]
supersedes: []
---

# 0057 · Agents clean up after themselves, and a daily janitor catches the rest

## Context

Agent sessions filled the author's disk. Measured on 2026-12-25, read-only:

- Claude Code's temp directory held tens of GB. Nine in ten session folders were idle for a week or more, with under 2% of the weight: the weight is recent. More than a third of it was task output of two sessions. The two largest files were a bare `python` repeating a console error for about ten minutes, which matches the pack's own Bash timeout (600 s).
- Dozens of linked worktrees held about as much. Fewer than 5% passed a strict test (clean, merged, no ignored files of their own, idle for a day). Dates mislead: the index and the HEAD log disagreed by weeks in some.

Trials the same day, in throwaway directories:

- `git worktree remove` (git 2.51.0.windows.1) follows a junction and deletes the real files behind it, with or without `--force`, also when the junction is in an ignored subfolder. Node's recursive `rm` deletes only the link.
- `python` with no console wrote 6 MB in 3 s; with `PYTHON_BASIC_REPL=1` it exited in 0.1 s.

Claude Code deletes a session's scratchpad together with its transcript, after `cleanupPeriodDays` (30 by default). Its docs do not mention task output files, and no size cap was found.

## Decision

1. **Rule.** Whoever closes a task saves what is worth keeping, removes what they created, and lists the rest. The main session removes a subagent's worktree once it is integrated.
2. **Safe removal.** `janitor.mjs rm <path>` refuses when there are uncommitted or hidden changes, commits on no branch, submodules, another repository inside, a lock, an open session inside, or a git answer that is not complete. It lists ignored files that exist nowhere else, and goes on only with `--discard-ignored`. It never follows a link and keeps the branch. `shell-guard` denies `git worktree remove` and names this command; `orchestra-lanes rm` uses it too.
3. **Daily janitor.** `session-start` starts it in the background at most once a day, in Claude Code only. In closed sessions it cuts task outputs over 100 MB that are idle for a day to their first and last 64 KB. This happens in the default mode, `report`. Session folders idle for 3 days are only counted until the user sets `DOTAI_JANITOR=clean` (`janitor.mjs report` lists the largest); folders with a git repository are never deleted. `DOTAI_JANITOR=off` disables it.
4. **Worktrees are never removed automatically.** The janitor counts those idle for 3 days, and the session start of that repository says so once per report.
5. **Fail closed.** If the janitor cannot find the session that started it among the open ones, or cannot read an entry, it deletes nothing. A transcript changed in the last 3 days also keeps its folder, whatever the list says.
6. **`PYTHON_BASIC_REPL=1`** goes in the base settings.

Each tool removes only what it created: Otea owns the worktrees under `.otea/`, and the janitor leaves them alone, as it does any locked worktree.

## Considered options

- **A (chosen):** rule, safe command, and a janitor started by `SessionStart`.
- **B:** cleaning in `SubagentStop` or `SessionEnd`. Rejected: their documented input has no worktree path, and an interrupted session may not run them.
- **C:** a lower `cleanupPeriodDays`. Rejected: it deletes transcripts too.
- **D:** `dotai doctor`. Rejected: someone must remember to run it, and it needs an engine change.
- **E:** an operating system scheduled task. Rejected: the pack cannot install one, and each system has its own.
- **F:** removing worktrees by age. Rejected: age does not say whether the user still wants one.

## Consequences

- Good: runaway outputs and forgotten folders have a limit, and removing a worktree no longer risks files outside it.
- Accepted cost: about 130 always-on tokens (estimated), and disk use between two daily runs.
- Accepted cost: a deleted folder cannot be recovered, and a session resumed later does not find its scratchpad.
- Risk: the list of open sessions (`<config>/sessions/<pid>.json`) is not documented. Point 5 covers a change of format, not a session in a config directory the janitor has never seen.
- Pending: read a week of reports, then decide whether `clean` becomes the default.
- Verified on Windows only. There, renaming the directory first fails while something uses it; other systems have no such stop.
- An independent review (2026-12-25) found ways the first version could lose work: locks, submodules, nested repositories, incomplete git answers. Each now has a refusal, most with a test.

## Evidence

- Real headless session, Claude Code 2.1.358, 2026-12-25: the janitor found its own session, and the guard denied `git worktree remove`.
- [Claude Code hooks](https://code.claude.com/docs/en/hooks), [Claude directory](https://code.claude.com/docs/en/claude-directory), [worktrees](https://code.claude.com/docs/en/worktrees).
- `base/dotai/tools/janitor.mjs` and `base/tests/janitor.test.mjs`.

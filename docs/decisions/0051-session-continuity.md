---
status: accepted
date: 2026-12-04
tags: [memory, engram, hooks, base, sessions]
supersedes: []   # partially refines 0042: what SessionStart injects and when the session summary is saved
---

# 0051 · Session continuity: save a mechanical summary at session end, inject the latest three per project

## Context

The owner's goal: any new session in any project must know what earlier sessions worked on. [0042](0042-memory-save-policy.md) did not deliver that. It saved the session summary only at `PreCompact`, so a session that never compacted left nothing behind, and it injected only preferences and pinned items at `SessionStart`, never recent context. 0042 chose that after measurement 3 found generic session summaries low in value (about a ninth of the store, rarely retrieved) and saves far outnumbering reads.

The summary is built from the transcript with no model call, so saving it costs no tokens. What was missing was the trigger and the reader.

- Claude Code's `SessionEnd` has a 1.5 s budget unless the hook declares a `timeout`, which raises it up to 60 s (Claude Code hooks reference).
- Sessions can end without `SessionEnd` (a closed terminal), so `Stop` is needed as a fallback.
- Claude Code writes its own session recap into the transcript (`type: system`, `subtype: away_summary`), a better lead than a prompt list.

## Decision

- **Save:** `memory-compact` runs at `PreCompact`, `SessionEnd` and `Stop` (Claude Code). `Stop` is throttled to one save per session every 10 minutes (state in `session-saves.json` in the pack home). All saves use `--topic session-summary/<id>`, so later saves update in place.
- **Content:** built from the transcript, no model. It leads with Claude Code's own recap when present, takes the goal from the transcript head for long sessions, ignores the compaction-summary entry as a prompt, and lists only files inside the project.
- **Inject:** `session-start` on startup, `/clear`, fork and in agy (not on resume or after compaction) adds the latest three session summaries of the current project, newest first, through `engram context <project>`. Nothing is injected outside a project or when the root is the home folder, and nothing is saved there either.
- **Caps:** preferences at most 1200 characters, recent sessions at most 1200 characters, about 600 tokens in total (so 0051 doubles the ~300 tokens that [0041](0041-engram-via-cli-and-hooks.md) allowed for SessionStart memory).
- **Order:** by creation time of each session's summary (a later save of the same session updates it in place and does not move it).
- **Search fallback:** `engram context` lists only about 20 recent observations of every type, each cut at about 300 characters, so in a busy project the summaries can be pushed out. When it yields fewer than three, `engram search "Session summary" --type session_summary --project <p> --limit 20` fills the rest, sorted by the date on each result, skipping any summary already taken from the context (matched by body text). The two calls run one after the other with a 5 s timeout each, beside the preference search, inside the hook's 15 s.
- **Not injected:** pinned items. The CLI (v1.20.0) has no command that lists them; pinning is MCP-only.
- **Stop throttle:** the attempt time is recorded even when the save fails or times out, so a broken engram costs one try per window.
- **Hooks:** `sessionEnd` and `stop` in `base/.rulesync/hooks.jsonc`, with `timeout: 30`.

## Considered options

- **A (chosen):** mechanical summary and recap at `SessionEnd`, `Stop` and `PreCompact`; inject the last three per project.
- **B:** a model-written summary ritual at the end of each session. Rejected: token cost on every session, it depends on the model remembering to do it, and measurement 3 of 0042 showed generic model-written summaries were rarely used.
- **C:** `HANDOFF.md` and `STATUS.md` only. Rejected: it depends on the model, and they are rarely written; they remain for deliberate handoffs.

## Consequences

- Good: every Claude Code session leaves a record at no token cost; new sessions open with recent context of their own project.
- Accepted cost: the summary is mechanical, so it is coarser than a written one; about 300 more tokens at session start; more writes to the store, which 0042 wanted to limit. The `--topic` upsert keeps it to one observation per session.
- Known gaps: agy has no `PreCompact` or `SessionEnd` event and keeps SQLite transcripts, so agy sessions receive the injection but do not save summaries. OpenCode gets neither: its rulesync plugin runs session hooks without stdin.
- Pending: whether the store needs pruning of old session summaries.

## Evidence

- Real trial 2026-12-04: `claude -p` with Haiku in a throwaway project fired `Stop` and `SessionEnd`; one summary per session was saved. Staged Claude settings show both hooks.
- Injection smoke run 2026-12-04 on this repo's real store (read-only): the real `engram context` output was parsed and three summaries were injected, newest first.
- `node scripts/check.mjs` passes, with tests for the compaction, throttle and injection paths.
- [0041](0041-engram-via-cli-and-hooks.md), [0042](0042-memory-save-policy.md).

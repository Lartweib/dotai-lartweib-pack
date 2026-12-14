---
status: accepted
date: 2026-12-14
tags: [cost, models, hooks, delegation]
supersedes: []   # partially: only 0030's premise that effort cannot be set per launch, and what follows from it
---

# 0054 · The agent guard accepts an effort set on the launch

## Context

[0030](0030-explicit-model-and-effort-enforcement.md) rejected any agent whose definition declares no effort, generic built-ins included, because in Claude Code "effort is never in the `Agent` tool input and cannot be set per launch". The `Agent` tool now has an `effort` parameter (`low`, `medium`, `high`, `xhigh`, `max`). Whether it takes effect had to be proved from what the harness reports, not from what a model says.

**Probe, 2026-12-14** (Claude Code 2.1.346, headless, throwaway repo, Sonnet main session at `--effort medium`). The effective value was read from `CLAUDE_EFFORT` in the subagent's own shell, and from the `effort.level` field of the `PreToolUse` payload of the subagent's `Bash` call (the two agreed in every run):

| Run | Definition declares | Launch passes | Effective |
|---|---|---|---|
| 1 | `low` (custom agent) | `high` | `high` |
| 2 | `low` (custom agent) | nothing | `low` |
| 3 | built-in `general-purpose` | `high` | `high` |
| 4 | built-in `general-purpose` | nothing | `medium` (the session's) |

The probe covered one custom agent and `general-purpose` only; the precedence for other built-ins (`Explore`, `Plan`) and plugin agents is assumed, not measured.

So the precedence is launch, then definition, then session. The `Agent` payload the hook sees carries `tool_input.effort` when the model passed it. Four runs, about 0.30 USD in total. The tool's own description asks the model to set `effort` only when the user or its instructions ask for it; the base rule is that instruction.

## Decision

The guard resolves an agent's effort in the order Claude Code applies it:

1. a valid `effort` on the launch;
2. the definition's own `effort`;
3. the user's `agents.defaultEffort` entry for that agent (0030's explicit acceptance, now overridden by any launch effort).

A launch with none of the three is still denied, and the denial now says to pass `effort` on the launch or to launch a pack agent. An invalid launch effort counts as none. Everything else in 0030 stands: `model` required on every launch, the Opus allowlist by role, the criterion in the rejection, `CLAUDE_CODE_SUBAGENT_MODEL` as a net. The launch log records the effective effort by the same order, so a launch that overrides its definition is logged at the level it ran (an `agents.defaultEffort` value is still only recorded, not enforced). An entry for a launch that passed an effort also carries `launchEffort` and `definitionEffort` (empty when the definition declares none); the log's readers ignore unknown fields.

**Ceiling.** A launch effort of `low`, `medium` or `high` is accepted. `xhigh` or `max` is denied unless the agent's definition or the user's `agents.defaultEffort` already sets that level or a higher one; the same rule for every agent, `judge` included. The denial says to pass `high` or lower, or to name the agent under `agents.defaultEffort`. Why: without it any launch could pass `max`, which reopens the silent spending that [0030](0030-explicit-model-and-effort-enforcement.md) closed, and the model decides the value (the tool's own description asks it to set `effort` only on instruction). The cost that remains: a launch can still raise any agent to `high`, for example an `explorer` declared at `medium`; the log is the record. A launch with no effort behaves as above.

The base rule asks for `model` on every launch and for `effort` unless the agent's definition declares it. The pack's agents keep declaring theirs; a built-in or plugin agent is launched with `effort` set.

## Considered options

- **A (chosen):** accept the launch effort as the first source. The built-ins become usable without a config entry, and the log shows the level that ran.
- **B:** keep denying built-ins. Rejected: the reason (no way to set effort per launch) no longer holds, and the pack's own cheap agents are not enough when a plugin or a one-off job needs another level.
- **C:** require `effort` on every launch, even for agents that declare one. Rejected (ours): it repeats what the definition already fixes and adds a failure case with no benefit.

## Consequences

- Good: no silent inheritance without needing a definition; one launch can raise or lower a definition's effort and the log is truthful.
- Accepted cost: the guard checks that a level is present, valid and within the ceiling, not that it is a good choice, as with `model`.
- A definition's effort no longer guarantees the level that runs: a launch can override it. The log is the record.
- Claude Code only. agy and OpenCode stay unhooked (0030, update 2026-11-03).

## Evidence

- The probe above (raw runs kept outside the repo); the tool schema of Claude Code 2.1.346.
- [0030](0030-explicit-model-and-effort-enforcement.md), [0018](0018-explicit-model-and-effort-per-delegation.md).

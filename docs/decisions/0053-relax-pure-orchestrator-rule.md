---
status: accepted
date: 2026-12-12
tags: [router, orchestrator, subagents, rules, guard]
supersedes: []
---

# 0053 · Relax the pure-orchestrator rule: the main session does small work itself

## Context

[0052](0052-orchestrator-delegates-all-work.md) made the main session a pure orchestrator ("a one-line change goes to a subagent too"). It was adopted because the rendered rule had the main session do Small changes and Bugs itself, the owner wanted a main context that stays clean and available to chat, and independent fixes should run in parallel. Accepted cost: more launches, with startup cost and latency. Its own trial found the rule alone was ignored, so a `PreToolUse` guard (`base/dotai/tools/orchestrator-guard.mjs`) denies those calls. Related: [0004](0004-keep-1m-context-thin-orchestrator.md).

This record reopens the cost, not the goals, which still hold for large work.

Sources (quotes checked by automated page extraction; no Anthropic measurement found comparing specialized agents with one generalist):

- [Fold subagents into the main loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (2026-10-22): fewer subagents "can improve quality"; keep one when a single loop degrades from context bloat.
- [Best practices](https://code.claude.com/docs/en/best-practices) and [Subagents](https://code.claude.com/docs/en/sub-agents) (undated): a subagent does not improve the same task and can be slower; use it for parallel work, long output, an unbiased reviewer; stay in the main conversation when phases share context.
- [Prompting Sonnet 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5) (undated): stopping reviewer launches cut cost by about a third, same quality.
- Counter-evidence, not coding: [multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system) (2025-06-13), [arXiv 2512.08296](https://arxiv.org/abs/2512.08296) (-70.0% sequential planning, +80.8% decomposable).
- Local: the guard blocked reading a background `delegate` run's output, which the `delegate` skill requires.

**Trial, 2026-12-12.** Headless Claude Code, Opus at medium effort, throwaway Node project; 12 counted runs (3 tasks x 2 modes x 2 repetitions), all passed the same external check. Medians, 0052 strict vs relaxed:

| Task | Strict | Relaxed |
|---|---|---|
| One-line change | 18.6 s / $0.235 | 8.2 s / $0.156 |
| Change relying on an earlier turn | 34.6 s / $0.176 | 27 s / $0.203 |
| Three bugs plus a question over about 30 files | 80 s / $0.614 | 25.5 s / $0.225 |

Relaxed launched no subagents in any run, even in the third task, where the first draft's boundary required delegation, despite the notices. Strict passed the conversation details to its worker correctly: the feared context loss did not appear. Final main context was similar (task 2: relaxed about 33k vs 28k tokens; task 3: about 40k vs 44k). Relaxed made 4 to 14 guard-flagged direct calls per run and did fine, so (ours) the boundary is described by size and output, not a call count.

Limits: n=2 per cell; small tasks; no long sessions, where 0052's clean-context goal matters most; cost noisy with prompt-cache state; rules via the system prompt, not `CLAUDE.md`; the strict guard denied nothing, so the trial does not show whether the guard is needed. One run was replaced because a needed tool was not allowed.

**Hooks question, resolved.** Verified in a real run: a `PreToolUse` hook that exits 0 and prints `{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"<one line>"}}` lets the call run and the model sees the note. Plain stdout is not shown to the model.

## Decision

The main session does small work itself and delegates the rest. This partially supersedes [0052](0052-orchestrator-delegates-all-work.md): its rule that the main session never does work itself, and the guard's deny-by-default. Its coordination-file exceptions, scoping, routing by subagent type and guard mechanics stand. 0052 stays accepted for those.

- **Does itself:** small work: short changes and simple fixes, even several independent ones, and work that leans on this conversation (a change just discussed, a fix on code it just reviewed, reading a delegate result).
- **Delegates:** work that is large, produces long output (full test runs, large diffs, logs), is research or broad reading (many files, unknown location, external sources), or needs an independent review from a fresh context. Having several independent parts is not a reason to delegate by itself.
- **Moves on when it outgrows:** a task that turns large or needs a design decision goes to a subagent; a failed check within the Small or Bug cap stays.
- Unchanged from 0052: the coordination-file exceptions, scoping to the main session, explicit model and effort on launches, caps.

Guard: advisory by default. It exits 0 and prints the `additionalContext` note; the call runs. The 0052 deny behaviour remains as opt-in strict mode (`DOTAI_ORCHESTRATOR=strict`), with the same detections as 0052, so the change is reversible. In every mode it allows reading delegate results and background task output (the session's own `<temp>/claude/<id>/<session-id>/tasks/<task-id>.output`, read only). `DOTAI_ORCHESTRATOR=off` and the delegated-child bypass stay. Advice does not guarantee compliance: the notices did not change behaviour in the trial, acceptable only because the boundary no longer asks for that delegation (ours).

Which calls get a notice (implementation, stateless): only calls whose shape signals broad reading or long output, the cases the boundary says to delegate: `Grep` and `Glob`, content searches in the shell (`rg`, `grep`, `findstr`...), and test, build, script and package-manager runs. Single-file reads, edits, file changes and git changes in the shell are small by the boundary and get no notice. The guard keeps no state, so it cannot count calls or measure size; the notice wording is a nudge to delegate if the work is large, not an order. Only Claude Code consumes the notice: the guard is wired only there (agy and OpenCode payloads carry no subagent signal), and for any other harness advice is dropped silently.

## Considered options

- **A:** keep 0052. Cleanest context, strongest enforcement; costs a launch for small work and blocks delegate-result reads. Sources and trial show no quality gain from delegating small work.
- **B (chosen):** the boundary above, advisory guard, strict opt-in.
- **C:** drop the orchestrator role. Simplest, but no steer toward the cases where subagents help.

## Consequences

- Good (ours): fewer launches, less latency, no cold-start context gathering; delegate results readable.
- Accepted cost: the main context fills and compacts sooner; the boundary is a judgement and the model may do too much; the trial cannot show this over long sessions. Mitigation: the notices, which stay in the transcript (the guard keeps no log of its own).

## Confirmation

What remains is long real sessions in the new mode, reading the notices in the transcripts, compactions and final context size. Go back to strict if we repeatedly observe (thresholds ours): a session compacting before its task finishes; notices piling up (the trial's 4 to 14 per run counted every 0052 detection; notices now cover fewer calls, so the same behaviour counts lower), or direct calls returning long output; the main session unavailable to chat during work; or defects an independent review would have caught.

## Implementation

- `base/.rulesync/rules/core.md` and `base/tests/core-rule.test.mjs`.
- `base/dotai/tools/orchestrator-guard.mjs` (mode, `additionalContext` output, allowed reads) and its test; `base/.rulesync/hooks.jsonc` comment; `base/tests/wiring.test.mjs` if wiring changes.
- The `worker` subagent, `base/.rulesync/skills/delegate/SKILL.md`, `docs/RUNTIME.md`, `docs/DESIGN.md` if it restates the role.
- Update notes on 0004, 0020 and 0052. 0052 is marked partially superseded in the index and stays `accepted`: strict mode and its mechanics are still in force.

## Evidence

- [0052](0052-orchestrator-delegates-all-work.md), [0004](0004-keep-1m-context-thin-orchestrator.md), [0020](0020-drop-sdd-lightweight-task-router.md); commit 9261b56.
- The sources, local observation and trial under Context.

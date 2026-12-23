---
status: accepted
date: 2026-12-23
tags: [review, subagents, prompts, measurement]
supersedes: []   # partially: only 0036's cap of 5 findings
---

# 0055 · The reviewer reports every finding

## Context

A prompt audit for Claude Opus 5.6 (Claude Code's `/doctor prompt-audit`) proposed changes to the base rules, agents and skills. Those that change behaviour were compared with the current text before adopting any.

**Trial, 2026-12-23.** Headless Claude Code 2.1.356, medium effort, throwaway projects, the user's rules and hooks not loaded, the text under test appended to the system prompt. Each agent ran on the model it declares; the router and `spec` ran on Opus.

| Text | Runs per variant | Current | Proposed | Result |
|---|---|---|---|---|
| `reviewer`: no cap of 5, add severity and confidence (diff with 10 planted bugs) | 4 | 5 of 10 bugs detailed in every run | 10 of 10 in every run | Adopted |
| Router: no `worker`s named in the table rows, small tasks | 6 | no worker launched | no worker launched | No difference |
| Router: same, one large prototype | 2 | 0.87 and 0.99 USD, about 4 min, one `worker` | 1.54 and 1.64 USD, 6 to 8 min, none | Rejected: costs more |
| Router: no "Plan" step | 3 | all pass | all pass | Rejected: no gain |
| `explorer`: no 200-word limit | 7 | every call site found, over the limit when needed | same | Rejected: no gain |
| `spec`: no line limits | 2 | 132 and 150 lines | 122 and 123 lines | Rejected: no gain |

The capped reviewer did not hide the other bugs in the pilot run read in full: it named them and said the limit left them out. The caller still had to ask again for the details, while the router allows one review pass.

## Decision

The `reviewer` reports every finding, most severe first, each with location, evidence, severity and confidence. This replaces only the cap of 5 in [0036](0036-single-reviewer-by-focus.md); its focuses, triggers, skips, single pass and model stand. The caller decides what to fix from severity and confidence.

The other texts stay as they are. A dated-looking instruction is changed when a comparison shows a gain, not on the audit's word.

## Considered options

- **A (chosen):** remove the cap, ask for severity and confidence.
- **B:** keep the cap. Rejected: half of the planted bugs came without location or evidence.
- **C:** adopt every proposal of the audit. Rejected by the trial: one raised cost, three changed nothing.

## Consequences

- Good: one pass gives the caller all it needs to fix.
- Accepted cost: reports are nearly twice as long (about 480 words against 260) and carry more low-severity notes, also on a diff with a single bug.
- Limits: few runs, small synthetic fixtures, planted bugs that are easy to spot. The quality of the two prototypes was not compared.

# Runtime

- **Status:** implemented (pack v0.4.0). Describes the runtime of the reference pack as built and decided; only sections 3.b and 4 (the agent guard) were re-checked against the code, on 2026-12-14; the rest was last verified on the `verified-at` date.
- **verified-at:** 2026-11-01
- **covers:** [0008](decisions/0008-always-on-budget-values.md), [0009](decisions/0009-directional-delegation-with-quota-config.md), [0010](decisions/0010-onboarding-profile-classification.md), [0014](decisions/0014-base-principles-scripts-hooks-deny.md), [0016](decisions/0016-review-web-approval-by-criterion-type.md), [0017](decisions/0017-statusline-in-base.md), [0030](decisions/0030-explicit-model-and-effort-enforcement.md), [0019](decisions/0019-quota-cap-by-who-is-in-charge.md), [0020](decisions/0020-drop-sdd-lightweight-task-router.md), [0021](decisions/0021-orca-extend-dont-fork.md), [0022](decisions/0022-delegate-visible-orca-backend.md), [0023](decisions/0023-workflows-by-task-type-v2.md), [0024](decisions/0024-sessions-by-topic-clean-context.md), [0027](decisions/0027-review-rounds-preset-in-the-tracker.md), [0028](decisions/0028-standalone-and-orca-variants.md), [0029](decisions/0029-reference-pack-v1-scope.md), [0034](decisions/0034-delegate-packaging-base-tool-variant-runners.md), [0031](decisions/0031-orca-single-delegation-terminal-agy-p.md), [0032](decisions/0032-variant-parity-by-use-case.md), [0033](decisions/0033-coexist-with-orca-installed-skills.md), [0035](decisions/0035-task-router-refinements.md), [0036](decisions/0036-single-reviewer-by-focus.md), [0037](decisions/0037-base-subagent-roster.md), [0038](decisions/0038-base-bash-guards-ask-and-deny.md), [0039](decisions/0039-artifact-reads-guarded-by-size.md), [0040](decisions/0040-project-onboarding-and-on-demand-profiles.md), [0041](decisions/0041-engram-via-cli-and-hooks.md), [0042](decisions/0042-memory-save-policy.md), [0051](decisions/0051-session-continuity.md), [0053](decisions/0053-relax-pure-orchestrator-rule.md), [0054](decisions/0054-launch-effort-in-the-agent-guard.md)

This document is a map of how the reference pack behaves at runtime. The engine that installs it is described in [the engine's ARCHITECTURE.md](https://github.com/Lartweib/dotai/blob/main/docs/ARCHITECTURE.md), and the format this pack follows in [PACK-FORMAT.md](https://github.com/Lartweib/dotai/blob/main/docs/PACK-FORMAT.md). The why lives in the [decision records](decisions/README.md) and the detail in [DESIGN.md](DESIGN.md). Anything not yet decided is marked as pending and points to [OPEN-QUESTIONS.md](OPEN-QUESTIONS.md). Anything not stated by a source document is marked `(inferred)`.

## 1. Overview

The pack adds its own modules to the base (`delegate`, statusline, task router) and an onboarding step that detects the project's stack. Orca is an optional interface layer that the pack supports through a variant ([0028](decisions/0028-standalone-and-orca-variants.md)). Review cards live in an external tracker that the pack declares ([0027](decisions/0027-review-rounds-preset-in-the-tracker.md)).

```mermaid
flowchart TB
  subgraph DOTAI["dotai engine"]
    direction TB
    LOAD["Load pack: base, profiles, variants as layers"]
    ADP["Adapters: Claude Code, agy, OpenCode"]
    SAFE["Backup, restore, install modes"]
    DOC["doctor"]
    LOAD --> ADP
    SAFE --- ADP
    DOC --- ADP
  end

  PACK[("Pack: rules, agents, skills, hooks, MCP, cost policy, delegate")]
  PACK --> LOAD

  subgraph HARNESS["Target harnesses"]
    CC["Claude Code: main hub"]
    AGY["agy: delegate and fallback hub"]
    OC["OpenCode: minimal and occasional"]
  end

  ORCA["Orca: optional interface layer"]
  ENG[("engram: shared memory")]

  DOTAI -- "apply" --> CC
  DOTAI -- "apply" --> AGY
  DOTAI -- "apply" --> OC

  CC -- "delegate (primary: claudecode, default)" --> AGY
  AGY -. "delegate (primary: agy)" .-> CC
  OC -. "only free models and third-party credits" .- OC_NOTE["Never Claude via API"]

  ORCA -. "optional agent visibility" .- CC
  ORCA -. "optional tab" .- AGY

  CC --- ENG
  AGY --- ENG
```

One-way routing ([0009](decisions/0009-directional-delegation-with-quota-config.md), [0050](decisions/0050-delegation-direction-as-user-configuration.md)): `primary` in the user's `delegate.yaml` (`claudecode`, the default, or `agy`) is the only harness that delegates, to the other one (the secondary) or to OpenCode. The secondary and OpenCode never delegate, and no harness delegates to itself (its subagents do that work). An agy primary passes `--from agy`.

```mermaid
flowchart LR
  P["Primary (claudecode or agy)"] -- "delegate" --> S
  subgraph S["Secondary"]
    G["agy: Gemini pool"]
    T["agy: third-party pool"]
    C["Claude Code: claude pool"]
  end
  G -- "over the threshold, with --alt" --> T
  S -- "over the threshold or exhausted" --> SELF["Primary does it itself on the model the cost policy fits, or defers and tells the user"]
  S -- "never" --x P
  P -. "occasional" .-> OC["OpenCode: target only, never Claude models"]
```

## 2. Source levels

What each source level contains ([DESIGN §3 and §4](DESIGN.md#3-global-base)):

| Level | Content | Always-on cost |
|---|---|---|
| **Base** | Core `AGENTS.md`, cost policy, task router ([0020](decisions/0020-drop-sdd-lightweight-task-router.md)), sessions-by-topic rule ([0024](decisions/0024-sessions-by-topic-clean-context.md)), `delegate` skill, hooks (`PreToolUse` on `Agent`, `timeout`, Bash guards that ask for destructive commands and filter denied paths, a size-based `Read` hook for artifacts), `permissions.deny` for secrets, `memory` skill and Engram hooks, statusline, janitor ([0057](decisions/0057-agents-clean-up-and-a-daily-janitor.md)) | Rules ≤ 2,500, listing ≤ ~2,000, total warn 4,000 in Claude Code and agy ([0046](decisions/0046-split-always-on-budget.md)) |
| **Profiles** (flat and combinable, [dotai 0023](https://github.com/Lartweib/dotai/blob/main/docs/decisions/0023-flat-profiles-and-layer-merge-rules.md)) | The v1 set of [0044](decisions/0044-v1-profile-set.md) (manifest `dotai.yaml`): `autonomous-orchestra`, `cloudflare`, `desktop`, `godot`, `seo`, `tooling`, `ui`, `video`, `web` | `web` ~1.1k, `godot` 1–3k, `tooling` ≤0.7k, `desktop` ≤0.5k |
| **Modules** | `delegate`, guards, panel, clash cleanup (`dotai-analyze`); per [dotai 0004](https://github.com/Lartweib/dotai/blob/main/docs/decisions/0004-installer-language-and-shape.md), opt-in | On demand |

Resolved:

- Headless agy is a viable hub ([0043](decisions/0043-v1-is-the-complete-pack.md), update 2026-11-02). It has no quota signal under `-p`; for v1 an unknown quota counts as available and exhaustion is detected from the quota error when it arrives ([0022](decisions/0022-delegate-visible-orca-backend.md#update-2026-10-26-unknown-quota-counts-as-available), [0043](decisions/0043-v1-is-the-complete-pack.md), update 2026-11-19). A real quota-error sample is a TODO(trial) for real use.
- No mods in v1, so the mods API stability no longer matters for the panel ([0044](decisions/0044-v1-profile-set.md), update; measurement 12).

## 3. Runtime

### 3.a `delegate` from the primary to the secondary

Written for the default direction, Claude Code to agy. With `primary: agy` ([0050](decisions/0050-delegation-direction-as-user-configuration.md)) the same contract launches `claude -p --output-format json` (plan mode for research and audit, `acceptEdits` with no prompts for code, `CLAUDE_CONFIG_DIR=<home>/.dotai/isolated/claude` in an isolated install), reads Claude Code's quota from its statusline's `rate_limits.json` (mostly stale, so unknown), and in `orca` types `claude -p` into the terminal.

Validated in [0022](decisions/0022-delegate-visible-orca-backend.md). The reference pack declares two variants ([0028](decisions/0028-standalone-and-orca-variants.md)): `standalone`, where its own backend launches; and `orca`, where Orca launches, waits and closes (an Orca terminal running `agy -p` for a single delegation, [0031](decisions/0031-orca-single-delegation-terminal-agy-p.md); `orca orchestration` for several workers) and the pack only adds its contract. The engine knows nothing about Orca; it only applies the chosen variant as a layer. Packaging ([0034](decisions/0034-delegate-packaging-base-tool-variant-runners.md), engine answers in its 2026-11-01 update): one backend-agnostic `delegate` skill and one shared contract tool in the base, `delegate-core.mjs` (a library the backends import, with no wrapper; 0034 update 2026-11-03), and one backend tool per variant named `delegate-backend` (there is no `runners/` directory). In both variants, the pack's base tool validates the model/effort pair beforehand and confirms the actual model afterwards, because Orca's `launch.effective` is not evidence. When the secondary's quota is out, the primary gives the task to a subagent (worker or researcher) on the model the cost policy fits, or defers and notifies ([0009](decisions/0009-directional-delegation-with-quota-config.md), [0050](decisions/0050-delegation-direction-as-user-configuration.md)); the work never moves to another harness by itself.

Quota freshness: `rate_limits.json` is written only while an interactive agy session with the statusline runs ([0022](decisions/0022-delegate-visible-orca-backend.md)), so a headless `standalone` delegation will often find a stale `ts`, which counts as unknown. Unknown quota counts as available; exhaustion is detected by the quota error from `agy -p`, which marks the pool exhausted for the run ([0022, update 2026-10-26](decisions/0022-delegate-visible-orca-backend.md#update-2026-10-26-unknown-quota-counts-as-available)).

Visibility in v1: in `standalone`, a live viewer of the subagent tree read from the launch log, in a side terminal ([0032](decisions/0032-variant-parity-by-use-case.md)), plus the statusline's `delegate:` line and the launch log ([0030](decisions/0030-explicit-model-and-effort-enforcement.md)); the base `Agent` hook appends Claude Code subagent launches to the same log, so the viewer shows one tree; the panel named in [0028](decisions/0028-standalone-and-orca-variants.md) comes after v1 ([0029](decisions/0029-reference-pack-v1-scope.md)). In `orca`, Orca shows the delegation as a child agent or tab.

```mermaid
sequenceDiagram
  participant CC as Claude Code
  participant D as delegate
  participant Q as agy rate_limits.json
  participant B as Backend
  participant A as agy
  participant J as Job file
  participant L as Launch log

  CC->>D: job with model and effort
  D->>D: validate the model and effort pair
  Note over D: --effort only on models that accept it.<br/>On Gemini the level is in the model id
  D->>Q: read quota per pool
  Note over D,Q: a stale ts is treated as unknown.<br/>Unknown quota counts as available
  alt Gemini pool under the threshold
    D->>D: Gemini pool
  else Third-party pool under the threshold
    D->>D: third-party pool
  else Both over the threshold
    D-->>CC: defer and notify, never use Claude if agy is the hub
  end
  D->>B: launch
  alt standalone variant: own runner, headless
    B->>A: agy -p --output-format json
  else orca variant: one worker
    B->>A: orca terminal create running agy -p --output-format json
  else orca variant: several workers
    B->>A: orca orchestration worker-start ...
  end
  A->>J: long result in the job file
  A-->>D: single delegation (both variants): JSON with status, usage and response. orchestration: worker_done, no usage
  D->>J: read result
  D->>A: confirm the actual model (banner or worker-read, launch.effective is not evidence)
  D->>B: close the tab or release the worker in the orca variant
  D->>L: record role, model and effort
  D-->>CC: status, tokens and result
```

### 3.b Subagent launch under the strict hook

Decided in [0030](decisions/0030-explicit-model-and-effort-enforcement.md) and [0054](decisions/0054-launch-effort-in-the-agent-guard.md): the hook requires `model`, and an effort from the launch (`effort` in the `Agent` input, which Claude Code applies over the definition's), else the subagent definition, else the user's `agents.defaultEffort`; a launch effort of `xhigh` or `max` is denied unless the definition or `agents.defaultEffort` already sets that level or a higher one ([dotai 0024](https://github.com/Lartweib/dotai/blob/main/docs/decisions/0024-models-declared-per-harness-no-tiers.md), [HARNESS-NOTES](https://github.com/Lartweib/dotai/blob/main/docs/HARNESS-NOTES.md)). The hook guarantees the model and a level are present; the log records the effective effort and measures the quality of the choice.

```mermaid
sequenceDiagram
  participant CC as Claude Code
  participant H as PreToolUse hook on Agent
  participant S as Subagent
  participant L as Launch log

  CC->>H: Agent without model
  H-->>CC: deny with the selection criterion
  Note over H,CC: Haiku for mechanical work, Sonnet to execute and explore,<br/>Opus to design, judge and arbitrate.
  CC->>H: Agent with model, no effort on the launch or in its definition
  H-->>CC: deny: pass effort or launch a pack agent
  Note over H,CC: Effort order: the launch's tool_input.effort,<br/>then the definition's, then agents.defaultEffort (0054).<br/>A launch effort above high is denied unless the definition<br/>or agents.defaultEffort sets that level or more
  CC->>H: Agent with model and an effort
  alt Opus with a generic agent or outside the role allowlist
    H-->>CC: deny with explanation
  else Within the allowlist
    H->>S: allow
    H->>L: record role, model, effective effort and description
  end
```

Safety net for paths the hook does not cover: `CLAUDE_CODE_SUBAGENT_MODEL=sonnet`.

### 3.c Project onboarding

Decided in [0010](decisions/0010-onboarding-profile-classification.md) and [0040](decisions/0040-project-onboarding-and-on-demand-profiles.md) (the pack backs up affected files before cleaning clashes) and [0047](decisions/0047-adopt-dotai-owned-onboarding.md) (dotai's own session-start hook and `dotai-profiles` skill choose the profiles, [dotai 0045](https://github.com/Lartweib/dotai/blob/main/docs/decisions/0045-dotai-owned-project-onboarding.md); a task that needs a missing profile loads `dotai-profiles`); shape in [DESIGN §4.5](DESIGN.md#onboarding). Mods are always installed at project level (invariant, see §5).

```mermaid
sequenceDiagram
  participant U as User
  participant H as dotai onboarding hook
  participant AN as dotai-profiles skill
  participant CL as dotai-analyze, read-only until approval
  participant DA as dotai apply
  participant P as Project
  participant O as Orca

  H->>U: one line: not set up, or profiles may no longer fit
  U->>AN: load it
  AN->>P: detect stack by content, hints as evidence
  AN->>U: a few targeted questions, then the dry-run plan
  U-->>AN: answers and approval
  AN->>DA: selected profiles
  DA->>P: profile agents, skills and MCP
  DA->>P: mods, always project-scoped
  opt Orca present
    DA->>O: register setup script, step 1 or 2 of the 0021 ladder
  end
  DA-->>U: summary of what was applied
  opt old config clashes
    U->>CL: clean up
    CL->>P: back up, then remove only what the user approved
  end
```

Registering the setup script in Orca is optional and its exact form (`orca.yaml` or the `orca` CLI) is not defined (inferred from [0021](decisions/0021-orca-extend-dont-fork.md): configuration, then external integration).

### 3.d Approval in review cards

Rules from [0016](decisions/0016-review-web-approval-by-criterion-type.md), applied by the `review-rounds` preset of the external tracker ([0027](decisions/0027-review-rounds-preset-in-the-tracker.md)).

```mermaid
sequenceDiagram
  participant AG as Agent
  participant RW as Tracker, review-rounds preset
  participant U as User
  participant Q as Overnight queue

  AG->>RW: card submitted with its criterion type
  alt Taste criterion, such as game feel or visual design
    RW->>U: blocks the merge until approved
    Q->>Q: skip the blocked item
    Q->>Q: continue with the next one
    U-->>RW: approve or give feedback
  else Correctness criterion, such as tests, lint or verifier
    RW->>U: notify only, the automatic gate already verifies
  end
```

## 4. Task router

Classification in the base and one skill per type ([0020](decisions/0020-drop-sdd-lightweight-task-router.md), [0023](decisions/0023-workflows-by-task-type-v2.md)). Sessions-by-topic rule in [0024](decisions/0024-sessions-by-topic-clean-context.md). Quota caps in [0019](decisions/0019-quota-cap-by-who-is-in-charge.md). The main session does small work itself (short changes, simple fixes, work that leans on the conversation) and delegates work that is large, long-output, research or broad reading, or needs an independent review, to subagents (`explorer`, `worker`, `researcher`, `reviewer`) or `delegate`; it always writes `HANDOFF.md`, `STATUS.md`, spec files and memory entries itself, and subagents and delegated jobs do their own work ([0053](decisions/0053-relax-pure-orchestrator-rule.md), which relaxed [0052](decisions/0052-orchestrator-delegates-all-work.md)). In Claude Code a `PreToolUse` hook (`orchestrator-guard`) nudges: by default the call runs, and a call that signals broad reading or long output (`Grep`, `Glob`, content searches, test, build, script and package runs in the shell) gets a one-line `additionalContext` note; single-file reads, edits and small shell changes get none. `DOTAI_ORCHESTRATOR=strict` restores 0052's denial (file edits, project reads and searches, and shell work patterns, unless the payload carries `agent_id`, a subagent), and `off` silences the guard, both set in the environment Claude Code starts with. Reading the session's own background task output is allowed in every mode. The lists are a nudge, not a security boundary. agy and OpenCode have no guard (no subagent signal), so the rule alone applies there.

```mermaid
flowchart TD
  IN["User request"] --> THEME{"Does the topic change from the session?"}
  THEME -- "refinement of the same topic" --> CLS
  THEME -- "related task" --> BATCH["Suggest grouping into a batch"] --> CLS
  THEME -- "different topic" --> CLEAN["Suggest a clean session, without starting it unconfirmed"] --> CLS
  CLS{"Does it authorize a change?"}
  CLS -- "no" --> ANS["Answer or research, without editing"]
  CLS -- "yes" --> TYPE{"Type and risk"}
  TYPE --> S1["Small change: the main session, one check"]
  TYPE --> S2["Bug: failing test, fix, verify; a worker when large"]
  TYPE --> S3["Medium change: plan, implement (workers for the large parts), fresh review"]
  TYPE --> S4["Large feature: interview, SPEC.md, new session"]
  TYPE --> S5["High risk: per-change spec, milestones, fresh review"]
  TYPE --> S6["Exploratory: checkpoints and visual verification"]
  TYPE --> S7["Autonomous backlog: ingredients, caps, separate verifier"]
  TYPE --> S8["Audit or research: bounded workflow, delegate first"]
  S1 --> RUN
  S2 --> RUN
  S3 --> RUN
  S4 --> RUN
  S5 --> RUN
  S6 --> RUN
  S7 --> RUN
  S8 --> RUN
  RUN["Small work in the main session; large, long-output or broad work to subagents or delegate, with declared model and effort"] --> QUOTA{"Work mode"}
  QUOTA -- "interactive" --> SOFT["Soft cap: at the threshold, notify and ask"]
  QUOTA -- "autonomous" --> HARD["Hard cap: stop, save state and report"]
  SOFT --> DONE
  HARD --> DONE
  DONE{"Task closed?"} -- "yes" --> HAND["The main session writes the handoff and suggests /clear"]
  DONE -- "no" --> IN
```

The hard threshold is configuration of the base `delegate` tool at user scope ([0034](decisions/0034-delegate-packaging-base-tool-variant-runners.md)) and is changed only by editing that configuration, never from the chat ([0019](decisions/0019-quota-cap-by-who-is-in-charge.md)). The full verification and cap table per type is in [0023](decisions/0023-workflows-by-task-type-v2.md).

## 5. Invariants

- agy as hub never delegates to Claude, neither directly, nor via its third-party pool, nor via OpenCode with API. Exhaustion is resolved by deferring and notifying ([0009](decisions/0009-directional-delegation-with-quota-config.md)).
- No silent inheritance ([0030](decisions/0030-explicit-model-and-effort-enforcement.md)): every Claude Code delegation declares `model` (the hook rejects it otherwise) and an effort: on the launch, else in the agent's definition (every pack subagent declares one), else named in `agents.defaultEffort`; a launch effort above `high` needs the definition or `agents.defaultEffort` to set that level or more; a launch with none, generic built-ins included, is rejected ([0054](decisions/0054-launch-effort-in-the-agent-guard.md)); every `delegate` job declares model and effort, validated as a pair ([0022](decisions/0022-delegate-visible-orca-backend.md)).
- Quota thresholds and the preferred pool are configuration of the base `delegate` tool at user scope, not chat and not profile content ([0034](decisions/0034-delegate-packaging-base-tool-variant-runners.md)). Soft cap in interactive mode, hard cap in autonomous mode ([0019](decisions/0019-quota-cap-by-who-is-in-charge.md)).
- Mods are installed per project, never at user level ([dotai 0011](https://github.com/Lartweib/dotai/blob/main/docs/decisions/0011-mods-always-project-scoped.md)). The panel, after v1 ([0029](decisions/0029-reference-pack-v1-scope.md)), has per-project extension sections ([DESIGN §7](DESIGN.md#7-delegate-and-quota-routing)).
- Always-on budget, real tokens, both harnesses: rules ≤ 2,500, listing ≤ ~2,000 (≤ ~100 per entry), total warn 4,000 and fail 5,000. No engine check measures it yet (the engine's `doctor` reports drift only; [dotai 0007](https://github.com/Lartweib/dotai/blob/main/docs/decisions/0007-always-on-context-budget.md) is proposed), so `dotai-analyze` and manual measurement are the checks. ([0046](decisions/0046-split-always-on-budget.md))
- Cleanup fails closed: the janitor deletes only in Claude Code's temp directory, only for sessions it can show are closed, and never removes a worktree on its own ([0057](decisions/0057-agents-clean-up-and-a-daily-janitor.md)).
- Scripts and CLI before MCP; policy in config and hooks, not in prompt text. ([0014](decisions/0014-base-principles-scripts-hooks-deny.md))
- Review cards live in an external tracker consumed through the pack; it runs locally and works with agy as hub and without internet ([0027](decisions/0027-review-rounds-preset-in-the-tracker.md)).
- dotai does not depend on Orca: the `standalone` variant's headless backend always works ([0022](decisions/0022-delegate-visible-orca-backend.md), [0028](decisions/0028-standalone-and-orca-variants.md)). Orca is not forked ([0021](decisions/0021-orca-extend-dont-fork.md)).
- SDD is not installed, not even on demand ([0020](decisions/0020-drop-sdd-lightweight-task-router.md)).

## 6. Boundaries and external integrations

The pack does not control these surfaces: it uses them and can break if they change. Verified harness facts are in the engine's [HARNESS-NOTES.md](https://github.com/Lartweib/dotai/blob/main/docs/HARNESS-NOTES.md).

| System | What the pack uses | Source and notes |
|---|---|---|
| **Claude Code** | Hooks (`PreToolUse` on `Agent`, `Bash` and `Read`, and on `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Read`, `Grep`, `Glob`, `Bash` and `PowerShell` through `orchestrator-guard`, which advises in the main session only and denies there in strict mode, [0053](decisions/0053-relax-pure-orchestrator-rule.md), [0052](decisions/0052-orchestrator-delegates-all-work.md); `Stop`; `SessionStart`; `PreCompact`; `SessionEnd`), `statusLine`, `permissions.deny` (secrets; a Read deny also blocks the Bash file commands Claude Code recognizes, [0038](decisions/0038-base-bash-guards-ask-and-deny.md)), mods (panel), variables such as `CLAUDE_CODE_SUBAGENT_MODEL` | [DESIGN §3](DESIGN.md#3-global-base), [0030](decisions/0030-explicit-model-and-effort-enforcement.md) |
| **agy** | `agy -p --output-format json`, `--model`, `--effort` (only where the model supports it), `--json-schema`, `agy models`; quotas in `~/.gemini/antigravity-cli/rate_limits.json` (`gemini_5h_pct`, `gemini_7d_pct`, `p3_5h_pct`, `p3_7d_pct`, `ts`, written by the statusline) | [0022](decisions/0022-delegate-visible-orca-backend.md). Limits: encoding bug in `-p` (worked around with a job file); agy hooks unverified |
| **Orca** (optional) | `orca terminal create` (running `agy -p`, [0031](decisions/0031-orca-single-delegation-terminal-agy-p.md)), `orca orchestration`, `orca terminal wait`/`read`/`close` (`orca` variant of the reference pack, [0028](decisions/0028-standalone-and-orca-variants.md)); `orca skills get <x>` pattern | [0021](decisions/0021-orca-extend-dont-fork.md), [0022](decisions/0022-delegate-visible-orca-backend.md). Ladder: configuration, external integration, upstream issue or PR, minimal patch |
| **engram** | Shared memory from Claude Code to agy, through its pinned CLI and a `memory` skill (no MCP); the session summary is saved by `PreCompact`, `SessionEnd` and `Stop` hooks (Claude Code only) and `SessionStart` injects preferences and the project's latest three session summaries, capped (pinned items are not injected: pinning is MCP-only in v1.20.0) | [0005](decisions/0005-engram-as-memory-backend.md), [0041](decisions/0041-engram-via-cli-and-hooks.md), [0042](decisions/0042-memory-save-policy.md), [0051](decisions/0051-session-continuity.md), [DESIGN §5](DESIGN.md#5-memory-and-code-intelligence). Open risks on Windows |
| **gh** | CLI instead of the GitHub MCP | [DESIGN §2, P1](DESIGN.md#2-cross-cutting-principles) (backed by [0014](decisions/0014-base-principles-scripts-hooks-deny.md)) |
| **OpenCode** | Minimal and occasional target; third-party API credits | [0009](decisions/0009-directional-delegation-with-quota-config.md). Pi was evaluated and not adopted (no subagents, no permission model; [0009](decisions/0009-directional-delegation-with-quota-config.md), update 2026-11-02) |

## Maintenance

Review this file when a decision listed in `covers` changes or pack content appears.

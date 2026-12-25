# dotai-lartweib-pack

[![dotai pack](https://raw.githubusercontent.com/lartweib/dotai/main/docs/images/badge-dotai-pack.svg)](https://github.com/Lartweib/dotai) [![Latest release](https://img.shields.io/github/v/release/Lartweib/dotai-lartweib-pack)](https://github.com/Lartweib/dotai-lartweib-pack/releases/latest)

A configuration for AI coding agents that limits token and quota use: short rules say what to do, and hooks and settings back the ones that matter. It is a pack for [dotai](https://github.com/Lartweib/dotai), a cross-harness configuration engine, and targets Claude Code and Google Antigravity CLI (agy), with OpenCode for occasional use. dotai is the neutral engine; this pack is the opinionated distribution on top, as LazyVim is to Neovim. It is for developers who use these agents daily.

## Install

Requires [dotai](https://github.com/Lartweib/dotai#install) v0.2.0 or later, git 2.41 or later, Node.js 22 or later (every hook and tool is a Node script) and the harnesses you use.

```sh
dotai pack add https://github.com/Lartweib/dotai-lartweib-pack --ref latest
dotai install ~/.dotai/packs/github.com/lartweib/dotai-lartweib-pack --variant standalone
dotai apply --profile web,ui   # inside a project
```

`--ref latest` follows the newest [release](https://github.com/Lartweib/dotai-lartweib-pack/releases); `--ref vX.Y.Z` pins one; no `--ref` tracks `main`. dotai manages every harness it detects; `--harness claudecode,antigravity-cli` leaves OpenCode out. Delegation needs both Claude Code and agy. To delegate from agy instead, put this in `~/.dotai/packs/dotai-lartweib-pack/delegate.yaml`:

```yaml
delegate:
  primary: agy
```

## What you get

- **Base**, user scope, always: the `core` rule (cost policy, task router); skills `delegate`, `memory`, `spec`, `autonomous`, `dotai-analyze`; five subagents (`explorer`, `researcher`, `worker`, `reviewer`, `judge`); guard hooks (`shell-guard`, `read-guard`, `agent-guard`, `orchestrator-guard`) and memory hooks; a [janitor](docs/decisions/0057-agents-clean-up-and-a-daily-janitor.md) for what sessions leave on disk; a quota statusline; deny rules for secrets. See [design](docs/DESIGN.md#3-global-base).
- **Variants**, user scope, pick one: [`standalone`](variants/standalone/README.md) (default) launches the delegated agent itself; [`orca`](variants/orca/README.md) runs it in an Orca terminal and is preselected when `orca` is on `PATH`.
- **Profiles**, per project, combinable; each README lists its tools and measurements: [`godot`](profiles/godot/README.md), [`web`](profiles/web/README.md), [`ui`](profiles/ui/README.md), [`cloudflare`](profiles/cloudflare/README.md), [`vercel`](profiles/vercel/README.md), [`seo`](profiles/seo/README.md), [`video`](profiles/video/README.md), [`tooling`](profiles/tooling/README.md), [`desktop`](profiles/desktop/README.md), [`autonomous-orchestra`](profiles/autonomous-orchestra/README.md).

How the layers combine, with an example, is in [DESIGN §10](docs/DESIGN.md#10-how-the-layers-stack-with-an-example).

## Design decisions

Each entry gives the problem, the choice and the cost accepted. The records hold the evidence.

1. **Policy lives in hooks.** Prompt instructions were not followed, and one full read of a lockfile costs 24k to 75k tokens. `shell-guard` asks before `git reset --hard`, `git stash` or `taskkill /IM`; secret paths are denied; `read-guard` rejects full reads of large artifacts rather than denying the path. Cost: they are text filters, so a determined evasion gets through. [0014](docs/decisions/0014-base-principles-scripts-hooks-deny.md), [0038](docs/decisions/0038-base-bash-guards-ask-and-deny.md), [0039](docs/decisions/0039-artifact-reads-guarded-by-size.md).
2. **The main session does small work and delegates the rest.** Delegating everything cost a launch and a cold start per small change. Short changes stay; large, long-output, broad-reading or review work goes to subagents. `orchestrator-guard` only adds a note to broad reads and test runs (`DOTAI_ORCHESTRATOR=strict` denies them). In a 12-run headless trial (Claude Code, Opus at medium effort, a throwaway project, small tasks, two runs per cell), working in the main session was faster in all three tasks, cheaper in two and dearer in one. Cost: the main context may fill sooner in long sessions, which were not tested; in the trial its final size was similar. [0053](docs/decisions/0053-relax-pure-orchestrator-rule.md), partly superseding [0052](docs/decisions/0052-orchestrator-delegates-all-work.md).
3. **Every launch has an explicit model and effort.** A subagent that inherits the session's settings can run on Opus at high effort unnoticed. `agent-guard` requires a model on the launch and an effort from the launch, the agent's definition or your config, and Opus is allowlisted by role (in the base, only `judge`). A launch may pass up to `high`; `xhigh` or `max` needs the definition or `agents.defaultEffort` to set that level already. Cost: a launch with no effort is denied, and one can still raise an agent to `high`. [0030](docs/decisions/0030-explicit-model-and-effort-enforcement.md), partly superseded by [0054](docs/decisions/0054-launch-effort-in-the-agent-guard.md), [0037](docs/decisions/0037-base-subagent-roster.md).
4. **Delegation crosses harnesses, one way.** An earlier incident had Claude work from OpenCode through the API, consume the credits and leave work half done. `delegate` hands research, audits and bulk work from the primary harness (`claudecode` by default) to the other, under quota thresholds (usage levels above which the other harness is not used); the secondary never delegates back. Cost: if the secondary fails or is out of quota, the primary does the task or defers. [0009](docs/decisions/0009-directional-delegation-with-quota-config.md), [0050](docs/decisions/0050-delegation-direction-as-user-configuration.md).
5. **A capped always-on budget.** Always-on tokens are paid on every request and by every subagent, and rules lose adherence past a few thousand tokens. Limits, in real tokens: rules 2,500; skill and agent descriptions about 2,000; total 4,000 to warn and 5,000 to fail. No tool checks them yet; they are kept by hand. Measured in Claude Code on 2026-11-02 (before later rule edits), the base added 1,759 tokens to a 30,938-token bare first request. Cost: heavy sets such as `seo` need trimming. [0046](docs/decisions/0046-split-always-on-budget.md), [0008](docs/decisions/0008-always-on-budget-values.md).
6. **CLIs instead of MCP servers.** The pack ships none: it uses `gh`, the `engram` CLI (Engram stores agent memory), `agent-browser` and Playwright scripts. Per session, the Engram MCP costs about 1.9k tokens against about 50 for the `memory` skill; the Playwright MCP about 5.3k of schemas against about 290 of output for agent-browser on a 10-step flow; the GitHub MCP 11k to 55k (vendor-reported). Cost: MCP-only features are lost. [0011](docs/decisions/0011-browser-tooling-split.md), [0014](docs/decisions/0014-base-principles-scripts-hooks-deny.md), [0041](docs/decisions/0041-engram-via-cli-and-hooks.md).
7. **Memory through hooks, not a ritual.** In September and October 2026, Engram saves outnumbered reads six to one, many forced by a "save proactively" rule. Hooks now save a summary built from the transcript, with no model call, at `PreCompact`, `SessionEnd` and `Stop`; a new session gets its project's latest three (with preferences, about 600 tokens at most). Cost: the CLI has no conflict detection or pin listing, and saving runs in Claude Code only. [0041](docs/decisions/0041-engram-via-cli-and-hooks.md), [0051](docs/decisions/0051-session-continuity.md).
8. **Profiles per project, not everything global.** Stack rules and skills cost context in projects that never use them. Profiles are flat and a name has one owner, so a capability shared across stacks (`ui`) is its own profile. The `dotai-profiles` skill proposes them from tracked files, once per project. Cost: a project must opt in. [0044](docs/decisions/0044-v1-profile-set.md), [0047](docs/decisions/0047-adopt-dotai-owned-onboarding.md).
9. **Review by risk signals.** Four review lenses (separate passes, each on one concern such as risk or readability) ran automatically and found few severe problems. One `reviewer` (Sonnet, medium effort) now runs by focus (correctness, security, docs drift) on medium and high-risk work, and when a change touches auth, secrets, permissions, hooks, CI or migrations, or changes behavior without a test. Changed-line count never triggers it, and docs or formatting changes skip it. Cost: readability alone goes unreviewed. [0036](docs/decisions/0036-single-reviewer-by-focus.md).
10. **Agents clean up, and a janitor checks.** Sessions left tens of GB of temp files and dozens of forgotten worktrees. A rule asks each task to clean up; once a day the janitor cuts huge outputs of closed sessions and counts idle folders, which it deletes only with `DOTAI_JANITOR=clean`. Worktrees are listed, never removed on their own; `janitor.mjs rm` removes one without following links, which `git worktree remove` does on Windows. Cost: a deleted folder cannot be recovered. [0057](docs/decisions/0057-agents-clean-up-and-a-daily-janitor.md).

All records are in the [decision log](docs/decisions/README.md); see also [RUNTIME](docs/RUNTIME.md) and [OPEN-QUESTIONS](docs/OPEN-QUESTIONS.md).

## Everyday commands

- `dotai install <pack> --dry-run` and `dotai apply --profile a,b --dry-run` show the plan and write nothing.
- `dotai pack update github.com/lartweib/dotai-lartweib-pack` shows what changed, then updates.
- `dotai restore` undoes the last install; `dotai restore --project` undoes the apply in this project.
- `dotai doctor` reports files that changed outside dotai.
- `node ~/.dotai/tools/janitor.mjs report` shows what the janitor would clean; `worktrees` lists this repository's, and `rm <path>` removes one.

The full CLI is in dotai's [CLI-JSON](https://github.com/Lartweib/dotai/blob/main/docs/CLI-JSON.md).

## Repository layout

`dotai.yaml` is the manifest. `base/`, `variants/<name>/` and `profiles/<name>/` share one shape: `.rulesync/` (rules, skills, subagents, hooks, permissions) and `dotai/` (settings, tools). `scripts/check.mjs` runs the checks; `docs/` holds the [design](docs/DESIGN.md) and the records.

## Development and releases

Run `node scripts/check.mjs` before a pull request: tests, `dotai validate` per variant, the tree check dotai runs on `pack add`, a privacy guard over tracked files, and the tag against `dotai.yaml`. Pull requests follow [the template](.github/pull_request_template.md); the `commits` check requires [conventional commits](https://www.conventionalcommits.org/) (run it with `node .github/scripts/check-commits.mjs origin/main HEAD`).

Releases are SemVer tags `vX.Y.Z` on `main`, equal to `version` in `dotai.yaml`; [release-please](https://github.com/googleapis/release-please) opens the release pull request from the commits ([0048](docs/decisions/0048-versioning-and-release.md)). Questions and bug reports go to the [issues](https://github.com/Lartweib/dotai-lartweib-pack/issues).

## License

[MIT](LICENSE). The vendored Cloudflare skills in `profiles/cloudflare/` are Apache-2.0, with their `LICENSE` and `NOTICE` files beside them.

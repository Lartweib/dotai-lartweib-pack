# dotai-lartweib-pack

## What this repo is

The reference pack for the dotai engine: the maintainer's own configuration for AI coding agents, packaged in the dotai pack format. Think LazyVim for Neovim: an opinionated distribution on top of a neutral engine.

- Engine repo: sibling checkout at `../dotai` (Go engine).
- Engine docs: `../dotai/docs/` (ARCHITECTURE, HARNESS-NOTES, decisions).
- Status: the v1 content is complete, with tests. The pack version and engine range are in `dotai.yaml`; trial results are in the READMEs and ADRs. Pending: engine items (external skills and plugins, a budget check in `dotai doctor`, dotai 0007) and the TODO(trial) items in the READMEs.
- Checks: `node scripts/check.mjs` (tests, `dotai validate`, tree and privacy guards); see pack 0048.

## How it relates to the engine

The engine contains nothing personal; everything opinionated lives here (dotai 0010, 0015).

`../dotai/docs/PACK-FORMAT.md` is the contract. Follow it exactly:

- `dotai.yaml`: manifest (schema, name, version, engine range, pinned rulesync version, harnesses, profiles, variants).
- `base/`: always applied, at user scope.
- `profiles/<name>/`: flat and combinable, applied at project scope.
- `variants/<name>/`: one per environment, applied at user scope on top of the base.
- Every layer has the same shape: `.rulesync/` (rendered by rulesync) and `dotai/` (handled by the engine: `dotai/settings.yaml`, `dotai/tools/`). The same tool path in two layers of one scope (base and variant are both user scope) is an error.
- Per-harness tuning goes in rulesync per-target frontmatter blocks (`claudecode:`, `opencode:`; for agy, `antigravity-cli:` in subagents and `antigravity:` in rules). No model tiers.
- `dotai/settings.yaml` holds one block per harness, merged as-is into that harness's settings.
- Merge rules: one name, one owner; overrides must be declared; profiles never override each other; only the base provides the root rule.
- Mods are never installed at user scope, so the base and variants carry none.

If the pack needs something the format does not offer, raise it as an engine question; do not work around the format here.

## Docs in this repo

- `docs/decisions/`: what is already decided (pack ADRs, MADR format). Read the index first. Each record has `origin: dotai <old number>`.
- `docs/DESIGN.md`: consolidated design (base, profiles, memory, workflows, delegate).
- `docs/RUNTIME.md`: the pack's runtime architecture (delegate, strict hook, onboarding, review approval, task router).
- `docs/OPEN-QUESTIONS.md`: what is pending.

## v1 scope

From pack 0043 (supersedes 0029): v1 is the complete pack, with no intermediate releases.

1. Base with the cost policy.
2. `delegate` in two variants: `standalone` (own backend tool) and `orca` (Orca launches, the pack adds its contract).
3. The profiles, with their set chosen from the author's usage.

## Rules

- Artifacts (docs, ADRs, code comments, skill text) are in English.
- Conventional commits, signed: a `Co-Authored-By` trailer for the model on commits, the generated-with line on pull requests.
- New decisions: copy `docs/decisions/template.md`, take the next number, update the index.
- Links to engine docs use absolute GitHub URLs (`https://github.com/Lartweib/dotai/blob/main/docs/...`), never sibling relative paths: those break on GitHub.
- `.lab/` is private and never committed. Exclude `.lab/` and `.atl/` (a local tooling cache) through `.git/info/exclude`, not `.gitignore`.
- Never add personal data (project names, local paths, usage numbers, machine details, location). The repo was scrubbed on 2026-11-20, and the privacy guard in `scripts/check.mjs` enforces it (local paths, emails, the local user name, and the terms in `DOTAI_PRIVACY_TERMS`).

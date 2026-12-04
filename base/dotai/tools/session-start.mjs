// SessionStart for every harness. Project onboarding is dotai's own session-start hook and its
// dotai-profiles skill (dotai 0045, pack 0047), so this hook never mentions profiles.
//   1. Memory (0041, 0042): the author's preferences from Engram, through its CLI, read-only and
//      capped at about 300 tokens. Also after a compaction, which drops them from the context;
//      not on resume, which keeps them. Pinned items are not injected: the pinned CLI
//      (v1.20.0) has no command that lists them (checked 2026-11-19: `engram help` names no
//      pin command and no pinned filter on `search` or `context`; pinning is MCP-only,
//      mem_pin/mem_unpin). Revisit after an engram upgrade.
//   2. Continuity (0051): the latest session summaries of this project (memory-compact.mjs saves
//      them), so a new session knows what earlier ones worked on. Read with `engram context
//      <project>`, which lists recent observations newest first (`search` ranks by relevance),
//      capped at RECENT_SESSIONS entries and about 300 tokens. On startup, /clear and fork, and
//      in agy; not on resume or after a compaction, whose context already holds them. Skipped
//      when the working directory is in no project (agy's hook runs from its config folder when
//      the payload names no workspace).
//   3. Memory failures: the newest entry of <pack home>/hook-errors.log (a summary PreCompact
//      could not save, or a preference search that failed here) becomes one line, then the log
//      is cleared (hook-lib takeHookError). A missing engram is not recorded here: it only means
//      memory is not installed.
// Claude Code and OpenCode get plain text; agy only reads injectSteps JSON (hook-lib
// formatSessionStart). Never fails the session. Entry point: `node session-start.mjs <harness>`.
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

import {
  PACK,
  capOutput,
  cliInvocation,
  findOnPath,
  formatSessionStart,
  harnessArg,
  parsePayload,
  projectRootOf,
  readStdin,
  recordHookError,
  runCapped,
  samePath,
  takeHookError,
} from './hook-lib.mjs'
import { engramProject } from './memory-compact.mjs'

export { PACK }
const PREFS_MAX_LINES = 15
const PREFS_MAX_CHARS = 1200 // about 300 tokens (0041)
const PREFS_TIMEOUT_MS = 8000
const RECENT_SESSIONS = 3
const RECENT_MAX_CHARS = 1200 // about 300 tokens
const UPDATE_NOTICE = /^(Update available|To update:|\s+go install|\s+or: https)/

// `engram search` needs a query; "preference" with the type filter asks for the author's typed
// preferences (TODO(trial): check what the FTS query returns on the real store).
export async function preferences(cwd, env = process.env) {
  const bin = findOnPath('engram', env)
  if (!bin) return ''
  const inv = cliInvocation(bin, ['search', 'preference', '--type', 'preference', '--scope', 'personal', '--limit', '10'])
  const r = await runCapped(inv.file, inv.args, { cwd, timeoutMs: PREFS_TIMEOUT_MS, verbatim: inv.verbatim, maxBytes: 64 * 1024 })
  if (r.code !== 0) {
    recordHookError('session-start', `engram search failed (${r.error ?? `exit ${r.code}`})`, env)
    return ''
  }
  const text = r.stdout
    .split(/\r?\n/)
    .filter(l => !UPDATE_NOTICE.test(l))
    .join('\n')
    .trim()
  if (!text || /^no (memories|results|observations)/i.test(text)) return ''
  return `Author preferences (Engram):\n${capOutput(text, PREFS_MAX_LINES, PREFS_MAX_CHARS)}`
}

// The session summaries in `engram context` output, newest first: each starts with
// "- [session_summary] **Title**: " and runs until the next "- [" entry or section.
export function sessionSummaries(text) {
  const out = []
  let cur = null
  for (const line of String(text).split(/\r?\n/)) {
    if (/^- \[[a-z_]+\] /.test(line) || /^#/.test(line)) {
      if (cur) out.push(cur)
      cur = null
      const m = /^- \[session_summary\] \*\*(.*?)\*\*:\s?(.*)$/.exec(line)
      if (m) cur = { title: m[1], body: [m[2]] }
    } else if (cur) cur.body.push(line)
  }
  if (cur) out.push(cur)
  return out.map(({ title, body }) => {
    const date = /\d{4}-\d{2}-\d{2}/.exec(title)?.[0]
    const text = body.join('\n').trim()
    return `- ${date ? `${date}: ` : ''}${text.replace(/\n/g, '\n  ')}`
  })
}

export async function recentSessions(cwd, env = process.env) {
  const root = projectRootOf(cwd, env)
  // The home folder holds ~/.dotai, so it would pass for a project; it is none.
  if (!root || samePath(root, homedir())) return ''
  const bin = findOnPath('engram', env)
  if (!bin) return ''
  const project = engramProject(root)
  const inv = cliInvocation(bin, ['context', project])
  const r = await runCapped(inv.file, inv.args, { cwd: root, timeoutMs: PREFS_TIMEOUT_MS, verbatim: inv.verbatim, maxBytes: 256 * 1024 })
  if (r.code !== 0) return ''
  const items = sessionSummaries(r.stdout.split(/\r?\n/).filter(l => !UPDATE_NOTICE.test(l)).join('\n')).slice(0, RECENT_SESSIONS)
  if (!items.length) return ''
  return `Recent sessions in ${project} (Engram, newest first; read the repo for details):\n${capOutput(items.join('\n'), 40, RECENT_MAX_CHARS)}`
}

// One line for the newest recorded memory failure, or ''. Taking it clears the log.
export function memoryNotice(env = process.env) {
  const e = takeHookError(env)
  if (!e) return ''
  return e.tool === 'session-start' ? `memory: preferences not loaded last session (${e.reason})` : `memory: last summary not saved (${e.reason})`
}

async function main() {
  const parsed = parsePayload(await readStdin())
  const harness = harnessArg() ?? parsed.harness
  const source = String(parsed.payload.source ?? '')
  const parts = []
  try {
    parts.push(memoryNotice())
    if (source !== 'resume') {
      const recent = source === 'compact' ? Promise.resolve('') : recentSessions(parsed.cwd)
      parts.push(...(await Promise.all([preferences(parsed.cwd), recent])))
    }
  } catch (e) {
    process.stderr.write(`session start: ${e.message}\n`)
  }
  const out = formatSessionStart(harness, parts.filter(Boolean).join('\n\n'))
  if (out) process.stdout.write(out)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()

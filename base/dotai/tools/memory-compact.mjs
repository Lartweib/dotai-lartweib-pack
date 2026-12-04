// Session summary to Engram, so a new session knows what earlier ones worked on (pack 0041, 0042,
// 0051). Saved by three Claude Code hooks: PreCompact (before the context is compacted), SessionEnd
// (exit, /clear, /resume) and Stop (after a turn, at most every STOP_EVERY_MS per session: the
// fallback for a session that ends without SessionEnd, such as a closed terminal). The model runs
// no ritual. The summary is built from the transcript, without a model: Claude Code's latest
// session recap (its own one-line "where it stands", written when the user steps away), the first
// prompt (the goal), the latest prompts, the files edited and the last assistant message, capped
// at about 500 tokens. The recap goes first, so a search preview shows it. Saved with `engram save
// --type session_summary`, keyed by `--topic session-summary/<session id>` so every later save of
// the same session updates it in place. session-start.mjs injects the latest ones.
// Claude Code sends { session_id, transcript_path, cwd, hook_event_name, trigger | reason }.
// OpenCode gets no such hook from the pack (base hooks.jsonc): the plugin rulesync renders for it
// registers only the tool guards and session.created (OpenCode 2.0.30, 2026-11-19); a payload
// without a transcript saves nothing. agy has no PreCompact or SessionEnd event, and its
// transcripts are SQLite, not JSONL.
// The project name follows Engram's own detection (engramProject).
// Secrets never reach the store: every text is redacted (redact) before it is saved, and files
// the secrets list denies (deny-paths.*.txt, hook-lib denyMatcher) are left out of the list.
// A summary that cannot be saved is recorded in <pack home>/hook-errors.log, which the next
// session start reports in one line (hook-lib recordHookError).
// Never fails the hook. Entry point: `node memory-compact.mjs <harness>`.
import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

import { cliInvocation, denyMatcher, findOnPath, packHome, parsePayload, projectRootOf, readStdin, recordHookError, runCapped, samePath } from './hook-lib.mjs'

// The project name as Engram detects it (engramProject): Engram 1.20.0's mem_current_project
// took the origin remote's repository name, then the git root's directory name, then the working
// directory's, each lowercased (trial 2026-11-19, scratch data dir). Read from the repository's
// config file, worktrees included, with no git process.
export function engramProject(root) {
  const fallback = basename(root).toLowerCase()
  const url = originUrl(root)
  const name = url?.replace(/[\\/]+$/, '').replace(/\.git$/i, '').split(/[\\/:]/).at(-1)
  return name ? name.toLowerCase() : fallback
}

function originUrl(root) {
  try {
    let gitDir = join(root, '.git')
    if (statSync(gitDir).isFile()) {
      const dir = /^gitdir:\s*(.+)$/m.exec(readFileSync(gitDir, 'utf8'))?.[1]?.trim()
      if (!dir) return null
      gitDir = resolve(root, dir)
      try {
        gitDir = resolve(gitDir, readFileSync(join(gitDir, 'commondir'), 'utf8').trim())
      } catch {}
    }
    let inOrigin = false
    for (const line of readFileSync(join(gitDir, 'config'), 'utf8').split(/\r?\n/)) {
      const section = /^\s*\[\s*([^\]]+?)\s*\]/.exec(line)
      if (section) inOrigin = /^remote\s+"origin"$/i.test(section[1])
      else if (inOrigin) {
        const url = /^\s*url\s*=\s*(.+?)\s*$/i.exec(line)?.[1]
        if (url) return url
      }
    }
  } catch {}
  return null
}

const MAX_TRANSCRIPT_BYTES = 8 << 20 // the tail of a longer transcript is enough
const MAX_SUMMARY = 2000
const RECENT_PROMPTS = 5
const MAX_FILES = 12
const SAVE_TIMEOUT_MS = 20000
const HEAD_BYTES = 1 << 20
const STOP_EVERY_MS = 10 * 60 * 1000
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'edit', 'write'])

const R = '[redacted]'
const entropy = s => {
  const counts = {}
  for (const c of s) counts[c] = (counts[c] ?? 0) + 1
  return Object.values(counts).reduce((h, n) => h - (n / s.length) * Math.log2(n / s.length), 0)
}
// Token shapes first, then assignments, then any long random-looking word: 32 or more letters,
// digits, `+`, `_`, `=` or `-` (no `/` or `.`, so paths and file names stay), with a letter and a
// digit and at least 3.5 bits of entropy per character. Lossy on purpose: a hash or a UUID is
// redacted too.
const SECRET_RULES = [
  [/-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END [A-Z0-9 ]+-----|$)/g, R],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${R}`],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, R],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, R],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, R],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, R],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, R],
  [/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Za-z0-9_]*)=("[^"]*"|'[^']*'|[^\s;&|,]+)/gi, `$1=${R}`],
  [/[A-Za-z0-9+_=-]{32,}/g, w => (/[A-Za-z]/.test(w) && /\d/.test(w) && entropy(w) >= 3.5 ? R : w)],
]
export function redact(text) {
  let out = String(text)
  for (const [re, by] of SECRET_RULES) out = out.replace(re, by)
  return out
}

const clip = (s, n) => {
  const t = String(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
const texts = content =>
  typeof content === 'string' ? [content] : Array.isArray(content) ? content.filter(c => c?.type === 'text').map(c => String(c.text ?? '')) : []

// Builds the summary from transcript JSONL; '' when the session has no prompt worth saving.
// `isDenied(absPath)` leaves a file out of the edited list. Every text is redacted before it is
// clipped, so a cut never leaves half a secret behind.
// A prompt the user typed: not a meta entry, not the compaction summary, not a command or tag.
const isPrompt = e => e?.type === 'user' && !e.isMeta && !e.isCompactSummary
const promptTexts = e => texts(e?.message?.content).filter(t => t.trim() && !t.trim().startsWith('<'))

// The first prompt in a transcript's head: the goal of a session longer than the tail read.
export function firstPrompt(jsonl) {
  for (const raw of String(jsonl).split(/\r?\n/)) {
    let e
    try {
      e = JSON.parse(raw)
    } catch {
      continue
    }
    const t = isPrompt(e) ? promptTexts(e)[0] : ''
    if (t) return t
  }
  return ''
}

export function summarize(jsonl, { root = null, sessionId = '', event = '', goal = '', isDenied = () => false } = {}) {
  const prompts = []
  const files = []
  let last = ''
  let recap = ''
  for (const raw of String(jsonl).split(/\r?\n/)) {
    if (!raw.trim()) continue
    let e
    try {
      e = JSON.parse(raw)
    } catch {
      continue
    }
    const content = e?.message?.content
    // Claude Code's session recap: a system entry, one line, its opt-out hint at the end.
    if (e?.type === 'system' && e.subtype === 'away_summary' && typeof e.content === 'string') {
      const t = e.content.replace(/\s*\(turn off recaps in \/config\)\s*$/i, '').trim()
      if (t) recap = redact(t)
    } else if (isPrompt(e)) {
      for (const t of promptTexts(e)) prompts.push(redact(t))
    } else if (e?.type === 'assistant') {
      const said = texts(content).filter(t => t.trim())
      if (said.length) last = redact(said[said.length - 1])
      for (const c of Array.isArray(content) ? content : []) {
        const f = c?.type === 'tool_use' && EDIT_TOOLS.has(c.name) ? (c.input?.file_path ?? c.input?.filePath ?? c.input?.notebook_path) : null
        if (!f) continue
        const abs = isAbsolute(String(f)) || !root ? String(f) : resolve(root, String(f))
        if (isDenied(abs)) continue
        const rel = root ? relative(root, abs) : String(f)
        if (root && (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`))) continue // outside the project
        const shown = rel.replaceAll('\\', '/')
        const i = files.indexOf(shown)
        if (i >= 0) files.splice(i, 1)
        files.push(shown)
      }
    }
  }
  if (!prompts.length) return ''
  const lines = []
  if (recap) lines.push(`Recap: ${clip(recap, 400)}`)
  lines.push(`Goal: ${clip(goal ? redact(goal) : prompts[0], 300)}`)
  const recent = prompts.slice(1).slice(-RECENT_PROMPTS)
  if (recent.length) lines.push('Recent prompts:', ...recent.map(p => `- ${clip(p, 180)}`))
  if (files.length) lines.push(`Files edited: ${files.slice(-MAX_FILES).join(', ')}`)
  if (last) lines.push(`Last state: ${clip(last, 400)}`)
  lines.push(`Session ${sessionId.slice(0, 8) || '?'}${event ? `, ${event}` : ''}, ${new Date().toISOString().slice(0, 10)}.`)
  const out = redact(lines.join('\n'))
  return out.length > MAX_SUMMARY ? `${out.slice(0, MAX_SUMMARY - 1)}…` : out
}

function readHead(file, len = HEAD_BYTES) {
  const buf = Buffer.alloc(len)
  const fd = openSync(file, 'r')
  try {
    return buf.toString('utf8', 0, readSync(fd, buf, 0, len, 0))
  } finally {
    closeSync(fd)
  }
}

function readTail(file) {
  const size = statSync(file).size
  const len = Math.min(size, MAX_TRANSCRIPT_BYTES)
  const buf = Buffer.alloc(len)
  const fd = openSync(file, 'r')
  try {
    readSync(fd, buf, 0, len, size - len)
  } finally {
    closeSync(fd)
  }
  let text = buf.toString('utf8')
  if (len < size) text = text.slice(text.indexOf('\n') + 1) // drop the partial first line
  return text
}

// How the summary names the moment it was saved.
export function eventLabel(p) {
  const name = String(p.hook_event_name ?? '')
  if (name === 'SessionEnd') return `ended${p.reason ? ` (${p.reason})` : ''}`
  if (name === 'Stop') return 'in progress'
  return `compacted${p.trigger ? ` (${p.trigger})` : ''}`
}

// Stop fires after every turn; its save is throttled per session. The last save times live in
// <pack home>/session-saves.json, pruned after two days.
const savesFile = env => join(packHome(env), 'session-saves.json')
function readSaves(env) {
  try {
    const o = JSON.parse(readFileSync(savesFile(env), 'utf8'))
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}
export function stopIsDue(sessionId, now = Date.now(), env = process.env) {
  const last = Number(readSaves(env)[sessionId])
  return !(last > 0 && now - last < STOP_EVERY_MS)
}
function noteSave(sessionId, now = Date.now(), env = process.env) {
  try {
    const saves = Object.fromEntries(Object.entries(readSaves(env)).filter(([, t]) => now - Number(t) < 2 * 24 * 3600 * 1000))
    saves[sessionId] = now
    const file = savesFile(env)
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(saves))
    renameSync(tmp, file)
  } catch {}
}

async function main() {
  const parsed = parsePayload(await readStdin())
  const p = parsed.payload
  try {
    const transcript = String(p.transcript_path ?? '')
    if (!transcript) return
    const sessionId = String(p.session_id ?? '')
    const isStop = p.hook_event_name === 'Stop'
    if (isStop && (!sessionId || !stopIsDue(sessionId))) return
    let jsonl
    let goal = ''
    try {
      jsonl = readTail(transcript)
      if (statSync(transcript).size > MAX_TRANSCRIPT_BYTES) goal = firstPrompt(readHead(transcript))
    } catch {
      return
    }
    // No project, or the home folder (it holds ~/.dotai, so it would pass for one): nothing to save.
    const root = projectRootOf(parsed.cwd)
    if (!root || samePath(root, homedir())) return
    const deny = denyMatcher(parsed.cwd)
    const summary = summarize(jsonl, { root, sessionId, event: eventLabel(p), goal, isDenied: f => deny.match(f).matched })
    if (!summary) return
    const bin = findOnPath('engram')
    if (!bin) return fail('engram is not on PATH')
    const project = engramProject(root)
    const args = ['save', `Session summary: ${project} ${new Date().toISOString().slice(0, 10)}`, summary, '--type', 'session_summary', '--project', project]
    if (sessionId) args.push('--topic', `session-summary/${sessionId}`)
    const inv = cliInvocation(bin, args)
    const r = await runCapped(inv.file, inv.args, { cwd: root, timeoutMs: SAVE_TIMEOUT_MS, verbatim: inv.verbatim, maxBytes: 64 * 1024 })
    // The attempt is noted even when it failed, so a broken engram costs one try per throttle
    // window, not up to SAVE_TIMEOUT_MS on every turn.
    if (sessionId) noteSave(sessionId)
    if (r.code !== 0) fail(`engram save failed (${r.error ?? `exit ${r.code}`})`)
  } catch (e) {
    fail(e.message)
  }
}

// Stderr goes nowhere visible in these hooks, so the reason is also kept for the next
// session start.
function fail(reason) {
  process.stderr.write(`memory: ${reason}; the session summary was not saved.\n`)
  recordHookError('memory-compact', reason)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()

// Cleanup of what agent sessions leave on disk (pack 0057).
//   node janitor.mjs auto <session-id>   the daily run, started detached by session-start.mjs
//   node janitor.mjs report              what a run would do now, without changing anything
//   node janitor.mjs worktrees [dir]     the linked worktrees of a repository, with their state
//   node janitor.mjs rm <worktree> [--discard-ignored]   remove one linked worktree, safely
//
// The daily run deletes only inside Claude Code's temp directory (<tmp>/claude/<project>/<session>):
//   1. tasks/*.output over 100 MB, idle for a day, of a closed session: cut to its first and last
//      64 KB.
//   2. Session folders idle for 3 days, of a closed session: listed, and deleted only with
//      DOTAI_JANITOR=clean. A folder that holds a git repository or worktree is never deleted.
// Worktrees are never removed by the daily run, only counted for the session-start notice.
//
// A session is closed only when that can be shown. Claude Code writes <config>/sessions/<pid>.json
// while it runs (not documented; seen on 2.1.358), and there can be several config directories, so
// every known one is read. If the session that started the run is not found there, the format has
// changed or a directory is missing, and the run deletes nothing. A process id in use counts as a
// live session even if the system reused it. A transcript changed lately also keeps its folder.
//
// Links are never followed. `git worktree remove` does follow a Windows junction and deletes the
// files behind it, with or without --force (git 2.51.0.windows.1, trial 2026-12-25), so `rm`
// deletes the directory itself and leaves git only its own record.
//
// DOTAI_JANITOR: report (default: cuts outputs, only counts folders), clean (deletes folders too), or
// off. Changes are logged in <pack home>/janitor.log.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync,
  readdirSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { isInside, isObject, packHome, samePath } from './hook-lib.mjs'

const DAY = 864e5
export const LIMITS = Object.freeze({
  outputBytes: 100 * 1024 * 1024,
  outputIdleMs: DAY,
  keepBytes: 64 * 1024,
  folderIdleMs: 3 * DAY,
  worktreeIdleMs: 3 * DAY,
  everyMs: DAY,
  runMs: 10 * 60 * 1000,
})
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const LEFTOVER = /^([0-9a-f-]{36})\.dotai-rm-\d+$/i // a deletion that did not finish
const SESSION_ENTRIES = ['scratchpad', 'tasks', 'started']
// Ignored directories an install or a tool makes again. Left out on purpose: `dist`, `build` and
// `.cache` (generic names), `.wrangler` (local databases) and `.dotai` (specs).
const REGENERABLE = new Set([
  'node_modules', '.godot', 'coverage', '.next', '.astro', '.vite', '.turbo', '.codegraph', '__pycache__', '.pytest_cache', '.venv',
])
const KEPT_INSIDE = ['.godot/export_credentials.cfg']

export const mode = (env = process.env) => (['clean', 'off'].includes(env.DOTAI_JANITOR) ? env.DOTAI_JANITOR : 'report')
export const gb = bytes => `${(bytes / 2 ** 30).toFixed(1)} GB`

const attempt = (fn, fallback = null) => {
  try {
    return fn()
  } catch {
    return fallback
  }
}
const list = dir => attempt(() => readdirSync(dir, { withFileTypes: true }), [])
const readJson = file => attempt(() => JSON.parse(readFileSync(file, 'utf8')))
const isRealDir = p => attempt(() => lstatSync(p).isDirectory(), false)

// ------------------------------------------------------------------ state

const files = env => {
  const dir = packHome(env)
  return {
    dir,
    seen: join(dir, 'janitor-seen.log'),
    report: join(dir, 'janitor.json'),
    shown: join(dir, 'janitor-shown.json'),
    lock: join(dir, 'janitor.lock'),
    log: join(dir, 'janitor.log'),
  }
}

function seen(env) {
  const out = { home: [], repo: [] }
  const text = attempt(() => readFileSync(files(env).seen, 'utf8'), '')
  for (const line of text.split('\n')) {
    const e = attempt(() => JSON.parse(line))
    if (isObject(e) && out[e.kind] && typeof e.path === 'string') out[e.kind].push(e.path)
  }
  return out
}

function remember(kind, path, env) {
  if (!path || seen(env)[kind].some(p => samePath(p, path))) return
  attempt(() => {
    mkdirSync(files(env).dir, { recursive: true })
    appendFileSync(files(env).seen, `${JSON.stringify({ kind, path })}\n`)
  })
}

const log = (env, entry) => attempt(() => appendFileSync(files(env).log, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`))

// ------------------------------------------------------------------ live sessions

// Every known config directory: the current one, the default one, those earlier sessions ran with,
// and the sibling profiles of a `<profiles>/<id>/<name>` layout.
export function configHomes(env = process.env, home = homedir()) {
  const out = []
  const add = p => {
    if (p && !out.some(x => samePath(x, p))) out.push(p)
  }
  add(join(home, '.claude'))
  for (const p of [env.CLAUDE_CONFIG_DIR, ...seen(env).home]) {
    if (!p) continue
    add(resolve(p))
    const profiles = dirname(dirname(resolve(p)))
    for (const e of list(profiles)) if (e.isDirectory() && existsSync(join(profiles, e.name, basename(p), 'sessions'))) add(join(profiles, e.name, basename(p)))
  }
  return out
}

const pidAlive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code !== 'ESRCH'
  }
}

// { ids, cwds, sure }. `sure` is false when a session file cannot be read or understood.
export function liveSessions(homes, alive = pidAlive) {
  const ids = new Set()
  const cwds = []
  let sure = true
  for (const h of homes) {
    const dir = join(h, 'sessions')
    if (!existsSync(dir)) continue
    const names = attempt(() => readdirSync(dir))
    if (!names) sure = false
    for (const name of names ?? []) {
      if (!/^\d+\.json$/.test(name)) continue
      const file = join(dir, name)
      const j = readJson(file)
      const pid = Number(basename(name, '.json'))
      if (!alive(pid)) continue
      if (!isObject(j) || !UUID.test(String(j.sessionId))) {
        if (existsSync(file)) sure = false
        continue
      }
      ids.add(j.sessionId.toLowerCase())
      if (typeof j.cwd === 'string') cwds.push(j.cwd)
    }
  }
  return { ids, cwds, sure }
}

// When each session's transcript last changed, from <config>/projects/<project>/<session>.jsonl.
export function transcriptTimes(homes) {
  const out = new Map()
  for (const h of homes) {
    for (const p of list(join(h, 'projects'))) {
      for (const name of attempt(() => readdirSync(join(h, 'projects', p.name)), [])) {
        const id = basename(name, '.jsonl').toLowerCase()
        if (!name.endsWith('.jsonl') || !UUID.test(id)) continue
        const t = attempt(() => statSync(join(h, 'projects', p.name, name)).mtimeMs, Infinity)
        out.set(id, Math.max(t, out.get(id) ?? 0))
      }
    }
  }
  return out
}

// ------------------------------------------------------------------ walking and deleting

// Size, newest change and whether a git repository is inside (a `.git`, or a bare one), without following links. `complete` is false
// when something could not be read or the time ran out: the caller must not delete then.
export function measure(root, deadline = Infinity) {
  const out = { bytes: 0, newest: 0, git: false, complete: true }
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()
    if (Date.now() > deadline) return { ...out, complete: false }
    try {
      out.newest = Math.max(out.newest, lstatSync(dir).mtimeMs)
      const entries = readdirSync(dir, { withFileTypes: true })
      if (['HEAD', 'objects', 'refs'].every(n => entries.some(e => e.name === n))) out.git = true
      for (const e of entries) {
        const p = join(dir, e.name)
        if (e.name.toLowerCase() === '.git') out.git = true
        const st = lstatSync(p)
        if (st.isDirectory()) stack.push(p)
        else {
          out.bytes += st.size
          if (!st.isSymbolicLink()) out.newest = Math.max(out.newest, st.mtimeMs)
        }
      }
    } catch {
      out.complete = false
    }
  }
  return out
}

// Deletes a directory without following links. It is renamed first: on Windows that fails while a
// process works in it or holds one of its files open, so nothing is half deleted. Other systems
// rename it anyway.
export function removeDir(dir) {
  if (!isRealDir(dir)) return { ok: false, reason: 'not a directory' }
  const gone = `${dir}.dotai-rm-${process.pid}`
  try {
    renameSync(dir, gone)
  } catch (e) {
    return { ok: false, reason: `in use (${e.code})` }
  }
  try {
    rmSync(gone, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  } catch (e) {
    return { ok: false, reason: `partly deleted, the rest is in ${gone} (${e.code})` }
  }
  return { ok: true }
}

// Keeps the first and last `keep` bytes of a file.
export function trimFile(file, keep = LIMITS.keepBytes) {
  const tmp = `${file}.dotai-trim-${process.pid}`
  let fd = null
  let out = null
  try {
    fd = openSync(file, 'r')
    const { size } = fstatSync(fd)
    if (size <= keep * 2) return { ok: false, reason: 'small' }
    const buf = Buffer.alloc(keep)
    out = openSync(tmp, 'w')
    const put = b => {
      if (writeSync(out, b) !== b.length) throw new Error('short write')
    }
    put(buf.subarray(0, readSync(fd, buf, 0, keep, 0)))
    put(Buffer.from(`\n\n[dotai janitor: ${size - keep * 2} bytes removed]\n\n`))
    put(buf.subarray(0, readSync(fd, buf, 0, keep, size - keep)))
    closeSync(out)
    out = null
    closeSync(fd)
    fd = null
    renameSync(tmp, file)
    return { ok: true, freed: size - keep * 2 }
  } catch (e) {
    for (const f of [fd, out]) if (f !== null) attempt(() => closeSync(f))
    attempt(() => rmSync(tmp, { force: true }))
    return { ok: false, reason: `in use (${e.code ?? e.message})` }
  }
}

// ------------------------------------------------------------------ session folders

export function tempRoots(env = process.env) {
  const names = ['claude', ...(process.getuid ? [`claude-${process.getuid()}`] : [])]
  return [env.CLAUDE_CODE_TMPDIR, tmpdir(), process.platform !== 'win32' && '/tmp'].filter(Boolean).flatMap(b => names.map(n => join(b, n))).filter((p, i, a) => isRealDir(p) && a.findIndex(x => samePath(x, p)) === i)
}

export function sessionFolders(root) {
  const out = []
  for (const project of list(root)) {
    if (!project.isDirectory()) continue
    for (const s of list(join(root, project.name))) {
      const dir = join(root, project.name, s.name)
      const left = LEFTOVER.exec(s.name)?.[1]
      if (s.isDirectory() && left && UUID.test(left)) out.push({ id: left.toLowerCase(), dir })
      else if (s.isDirectory() && UUID.test(s.name) && SESSION_ENTRIES.some(n => existsSync(join(dir, n)))) out.push({ id: s.name.toLowerCase(), dir })
    }
  }
  return out
}

// One run over the temp directory. `apply` false only lists. `isLive(id)` is asked again right
// before each change.
export function cleanSessions({ roots, isLive, transcripts = new Map(), apply = false, folders = false, now = Date.now(), limits = LIMITS, deadline = Infinity, onChange = () => {} }) {
  const r = { trimmed: 0, trimmedBytes: 0, idle: 0, idleBytes: 0, removed: 0, removedBytes: 0, withGit: 0, withGitBytes: 0, skipped: 0, finished: true, folders: [] }
  for (const root of roots) {
    for (const { id, dir } of sessionFolders(root)) {
      if (Date.now() > deadline) return { ...r, finished: false }
      const said = transcripts.get(id) ?? 0
      if (isLive(id) || now - said < limits.outputIdleMs) continue
      const tasks = join(dir, 'tasks')
      for (const e of isRealDir(tasks) ? list(tasks) : []) {
        const file = join(tasks, e.name)
        const st = attempt(() => lstatSync(file))
        if (!e.name.endsWith('.output') || !st?.isFile() || st.nlink > 1 || st.size < limits.outputBytes || now - st.mtimeMs < limits.outputIdleMs) continue
        if (!apply) {
          r.trimmed++
          r.trimmedBytes += st.size
          continue
        }
        if (isLive(id)) break
        const folder = attempt(() => lstatSync(tasks))
        const t = trimFile(file, limits.keepBytes)
        if (!t.ok) {
          r.skipped++
          continue
        }
        // The cut must not make an idle folder look used.
        attempt(() => utimesSync(file, st.atime, st.mtime))
        attempt(() => utimesSync(tasks, folder.atime, folder.mtime))
        r.trimmed++
        r.trimmedBytes += t.freed
        onChange({ action: 'trim', path: file, bytes: t.freed, why: `closed session, over ${limits.outputBytes} bytes` })
      }
      const m = measure(dir, deadline)
      if (!m.complete || now - Math.max(m.newest, said) < limits.folderIdleMs) continue
      if (m.git) {
        r.withGit++
        r.withGitBytes += m.bytes
        continue
      }
      if (!apply || !folders) {
        r.idle++
        r.idleBytes += m.bytes
        r.folders.push({ dir, bytes: m.bytes, days: Math.floor((now - m.newest) / DAY) })
        r.folders = r.folders.sort((a, b) => b.bytes - a.bytes).slice(0, 20)
        continue
      }
      if (isLive(id)) continue
      const d = removeDir(dir)
      if (!d.ok) {
        r.skipped++
        onChange({ action: 'skip', path: dir, why: d.reason })
        continue
      }
      r.removed++
      r.removedBytes += m.bytes
      onChange({ action: 'remove', path: dir, bytes: m.bytes, why: `closed session, idle ${Math.floor((now - m.newest) / DAY)} days` })
    }
  }
  return r
}

// ------------------------------------------------------------------ worktrees

export function git(cwd, args, { timeout = 60000, strict = false } = {}) {
  const r = spawnSync('git', ['--no-optional-locks', '-C', cwd, ...args], { encoding: 'utf8', timeout, maxBuffer: 1 << 26, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } })
  // A warning such as "could not open directory" means the answer is not complete.
  const warned = (r.stderr ?? '').split('\n').some(l => l.trim() && !/(LF|CRLF) will be replaced by/.test(l))
  return r.status === 0 && !(strict && warned) ? r.stdout : null
}

// The linked worktrees of a repository, without the main one.
export function linkedWorktrees(dir) {
  const out = []
  for (const block of (git(dir, ['worktree', 'list', '--porcelain', '-z']) ?? '').split('\0\0')) {
    const w = { path: null, branch: null, locked: null }
    for (const line of block.split('\0')) {
      if (line.startsWith('worktree ')) w.path = resolve(line.slice(9))
      else if (line.startsWith('branch ')) w.branch = line.slice(7).replace(/^refs\/heads\//, '')
      else if (line === 'locked' || line.startsWith('locked ')) w.locked = line.slice(7) || 'no reason given'
    }
    if (w.path) out.push(w)
  }
  return out.slice(1)
}

// Otea makes, uses and removes the worktrees under `.otea/` itself.
export const isOtea = path => resolve(path).split(/[\\/]/).some(c => c.toLowerCase() === '.otea')

function lastUse(path) {
  const gitDir = git(path, ['rev-parse', '--absolute-git-dir'])?.trim()
  if (!gitDir) return null
  return Math.max(0, ...['index', 'HEAD', 'logs/HEAD'].map(f => attempt(() => statSync(join(gitDir, f)).mtimeMs, 0)))
}

const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const SAME_MAX_BYTES = 64 * 1024 * 1024

// Whether every file under `rel` also exists, with the same content, in the main checkout.
function sameInMain(worktree, main, rel) {
  const stack = [rel]
  let left = 5000
  while (stack.length) {
    const r = stack.pop()
    const a = join(worktree, r)
    const st = attempt(() => lstatSync(a))
    if (!st || --left < 0) return false
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) {
      const names = attempt(() => readdirSync(a))
      if (!names) return false
      stack.push(...names.map(n => join(r, n)))
      continue
    }
    const other = attempt(() => lstatSync(join(main, r)))
    // Reached through a link, the copy in the main checkout could be this very file.
    if (attempt(() => isInside(realpathSync(join(main, r)), realpathSync(worktree)), true)) return false
    if (!other?.isFile() || other.size !== st.size || st.size > SAME_MAX_BYTES) return false
    if (attempt(() => digest(a) !== digest(join(main, r)), true)) return false
  }
  return true
}

// Whether `rel` is reached through a link: git lists the files behind a junction as if they were in
// the worktree, but removing it takes only the link.
const behindLink = (worktree, rel) => rel.split('/').some((_, i, c) => attempt(() => lstatSync(join(worktree, ...c.slice(0, i + 1))).isSymbolicLink(), false))

// Another repository or worktree inside this one, or a directory that cannot be read: the first path.
function foreignInside(worktree) {
  const stack = readdirSync(worktree, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => join(worktree, e.name))
  while (stack.length) {
    const dir = stack.pop()
    const entries = attempt(() => readdirSync(dir, { withFileTypes: true }))
    if (!entries || entries.some(e => e.name.toLowerCase() === '.git') || ['HEAD', 'objects', 'refs'].every(n => entries.some(e => e.name === n))) return dir
    for (const e of entries) if (e.isDirectory()) stack.push(join(dir, e.name))
  }
  return null
}

function regenerable(worktree, rel) {
  const parts = rel.split('/')
  const i = parts.findIndex(c => REGENERABLE.has(c))
  if (i < 0) return false
  const dir = parts.slice(0, i + 1)
  if (!attempt(() => statSync(join(worktree, ...dir)).isDirectory(), false)) return false
  return !KEPT_INSIDE.some(k => k.startsWith(`${parts[i]}/`) && existsSync(join(worktree, ...dir.slice(0, -1), k)))
}

// The real path, also when the last parts do not exist: the nearest parent that does is resolved.
function real(p) {
  const full = resolve(p)
  const found = attempt(() => realpathSync.native(full))
  if (found) return found
  return dirname(full) === full ? full : join(real(dirname(full)), basename(full))
}

// Why a worktree must stay: { problems, ignored }. `ignored` are the git-ignored paths that a build
// does not make again and the main checkout does not have.
export function inspectWorktree(path, { live = { cwds: [], sure: true } } = {}) {
  const problems = []
  const common = git(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'])?.trim()
  const top = git(path, ['rev-parse', '--show-toplevel'])?.trim()
  const w = common && top && samePath(real(top), real(path)) ? linkedWorktrees(path).find(x => samePath(real(x.path), real(path))) : null
  if (!w) return { problems: ['not a linked worktree'], ignored: [], branch: null }
  if (isOtea(path)) problems.push('Otea manages it')
  if (w.locked) problems.push(`locked: ${w.locked}`)
  if (live.sure === false) problems.push('the list of open sessions cannot be read')
  if ([process.cwd(), ...live.cwds].some(c => isInside(real(c), real(path)))) problems.push('a session or this command runs in it')
  const foreign = attempt(() => foreignInside(path), path)
  if (foreign) problems.push(`it holds another repository, or a directory that cannot be read: ${foreign}`)
  const status = git(path, ['status', '--porcelain', '-z', '--ignored=traditional', '--untracked-files=all', '--ignore-submodules=none'], { strict: true })
  if (status === null) return { problems: [...problems, 'git status failed'], ignored: [], branch: w.branch }
  const entries = status.split('\0').filter(Boolean)
  const dirty = entries.filter(e => !e.startsWith('!! ')).length
  if (dirty) problems.push(`${dirty} uncommitted changes`)
  // Files marked assume-unchanged (lower case) or skip-worktree (S) never show as changed.
  const files = git(path, ['ls-files', '-v', '-z'])
  if (files === null || files.split('\0').some(l => /^[a-zS] /.test(l) && existsSync(join(path, l.slice(2))))) problems.push('some tracked files are hidden from git status (assume-unchanged or skip-worktree)')
  const gitDir = git(path, ['rev-parse', '--absolute-git-dir'])?.trim()
  if (!gitDir || ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD'].some(f => existsSync(join(gitDir, f)))) problems.push('a rebase, merge or cherry-pick is in progress')
  if (!gitDir || existsSync(join(gitDir, 'modules'))) problems.push('it has submodules, whose commits would go with it')
  if (!w.branch && !git(path, ['for-each-ref', '--count=1', '--contains', 'HEAD', 'refs/heads', 'refs/remotes', 'refs/tags'])?.trim()) problems.push('its commits are on no branch: create one first')
  const main = git(path, ['worktree', 'list', '--porcelain', '-z'])?.split('\0')[0].slice(9)
  const ignored = entries.filter(e => e.startsWith('!! ')).map(e => e.slice(3).replace(/\/$/, ''))
    .filter(p => !regenerable(path, p) && !behindLink(path, p) && !(main && sameInMain(path, main, p)))
  return { problems, ignored, branch: w.branch, main, common }
}

export function removeWorktree(path, { discardIgnored = false, live } = {}) {
  const dir = resolve(path)
  const w = inspectWorktree(dir, { live })
  if (w.problems.length) return { ok: false, reason: w.problems.join('; ') }
  if (w.ignored.length && !discardIgnored) {
    const more = w.ignored.length > 20 ? `\n  ... ${w.ignored.length - 20} more` : ''
    return { ok: false, reason: `git ignores these files and they exist nowhere else; copy what is worth keeping, then add --discard-ignored:\n  ${w.ignored.slice(0, 20).join('\n  ')}${more}` }
  }
  const d = removeDir(dir)
  if (!d.ok) return d
  if (git(w.common, ['worktree', 'remove', dir]) === null) return { ok: false, reason: 'the directory is deleted, but git still lists it: run `git worktree prune`' }
  return { ok: true, branch: w.branch }
}

// Per repository: how many linked worktrees look unused, and their size.
function idleWorktrees(repos, deadline, now = Date.now()) {
  const out = {}
  for (const repo of repos) {
    if (Date.now() > deadline || !existsSync(repo)) continue
    const idle = linkedWorktrees(repo).filter(w => !isOtea(w.path) && !w.locked && isRealDir(w.path)).filter(w => {
      const t = lastUse(w.path)
      return t && now - t > LIMITS.worktreeIdleMs
    })
    if (idle.length) out[repo] = { count: idle.length, bytes: idle.reduce((a, w) => a + measure(w.path, deadline).bytes, 0) }
  }
  return out
}

// ------------------------------------------------------------------ the daily run and its notice

const liveNow = env => liveSessions(configHomes(env))

export function daily(sessionId, env = process.env, waitMs = 30000) {
  const f = files(env)
  mkdirSync(f.dir, { recursive: true })
  if (Date.now() - attempt(() => statSync(f.lock).mtimeMs, Date.now()) > 6 * LIMITS.runMs) {
    // Renamed first, so two runs cannot both take over the same stale lock.
    const stale = `${f.lock}.${process.pid}`
    attempt(() => renameSync(f.lock, stale))
    attempt(() => rmSync(stale, { force: true }))
  }
  if (attempt(() => writeFileSync(f.lock, String(process.pid), { flag: 'wx' }), false) === false) return null
  try {
    const deadline = Date.now() + LIMITS.runMs
    // Finding the session that started this run proves that the registry is where and how we think.
    // Claude Code may write its file after the hook runs, so give it time.
    const known = () => {
      const l = liveNow(env)
      return l.sure && l.ids.has(String(sessionId).toLowerCase())
    }
    let sure = known()
    for (const end = Date.now() + waitMs; !sure && Date.now() < end; sure = known()) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500)
    const isLive = id => {
      const l = liveNow(env)
      return !l.sure || l.ids.has(id)
    }
    const sessions = cleanSessions({ roots: tempRoots(env), isLive, transcripts: transcriptTimes(configHomes(env)), apply: sure, folders: mode(env) === 'clean', deadline, onChange: e => log(env, e) })
    const report = { ts: Date.now(), mode: mode(env), sure, misses: sure ? 0 : (readJson(f.report)?.misses ?? 0) + 1, sessions, worktrees: idleWorktrees(seen(env).repo, deadline) }
    writeFileSync(f.report, `${JSON.stringify(report, null, 2)}\n`)
    return report
  } finally {
    attempt(() => rmSync(f.lock, { force: true }))
  }
}

// Called by session-start.mjs: remembers where this session runs, starts the daily run when due,
// and returns the lines of the last report this repository has not shown yet.
export function atSessionStart({ sessionId, root, notify = true }, env = process.env, start = startDaily) {
  // Also with the janitor off or in a delegated job: another session's run must know this directory.
  if (env.CLAUDE_CONFIG_DIR) remember('home', resolve(env.CLAUDE_CONFIG_DIR), env)
  if (mode(env) === 'off' || env.DOTAI_DELEGATE_CALLER !== undefined) return ''
  const f = files(env)
  // A linked worktree has a `.git` file; only main checkouts are remembered and get the notice.
  if (root && isRealDir(join(root, '.git'))) remember('repo', resolve(root), env)
  const report = readJson(f.report)
  // A run that could not find its session (one that ended at once) is tried again after an hour.
  if (sessionId && !(Date.now() - (report?.ts ?? 0) < (report?.sure === false ? LIMITS.everyMs / 24 : LIMITS.everyMs))) start(sessionId, env)
  if (!notify || !isObject(report)) return ''
  const old = readJson(f.shown)
  const shown = isObject(old) ? old : {}
  const lines = []
  const once = (key, line) => {
    if (shown[key] === report.ts) return
    shown[key] = report.ts
    lines.push(line)
  }
  const tool = `node "${fileURLToPath(import.meta.url)}"`
  const s = report.sessions ?? {}
  if (report.sure === false) {
    if (report.misses >= 3) once('sessions', 'janitor: it could not tell which sessions are open, so it deleted nothing. Tell the user.')
  } else if (report.mode === 'report' && s.idle) once('sessions', `janitor: ${s.idle} temp folders of closed sessions are idle for 3 days (${gb(s.idleBytes)}). It deleted none; ${tool} report lists the largest, and the user turns deletion on with DOTAI_JANITOR=clean.`)
  const w = Object.entries(report.worktrees ?? {}).find(([p]) => root && samePath(p, root))
  if (w) once(`worktrees ${w[0]}`, `janitor: ${w[1].count} worktrees of this repository look unused for 3 days (${gb(w[1].bytes)}). Tell the user; remove only those they confirm. List: ${tool} worktrees. Remove: ${tool} rm <path>.`)
  if (lines.length) attempt(() => writeFileSync(f.shown, JSON.stringify(shown)))
  return lines.join('\n')
}

function startDaily(sessionId, env) {
  attempt(() => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), 'auto', sessionId], { cwd: homedir(), env, detached: true, stdio: 'ignore', windowsHide: true })
    p.on('error', () => {})
    p.unref()
  })
}

// ------------------------------------------------------------------ command line

function main([cmd, ...rest], env = process.env) {
  const flags = rest.filter(a => a.startsWith('--'))
  const [arg] = rest.filter(a => !a.startsWith('--'))
  const say = s => process.stdout.write(`${s}\n`)
  if (cmd === 'auto' && arg) {
    if (mode(env) !== 'off') daily(arg, env)
    return 0
  }
  if (cmd === 'report') {
    const live = liveNow(env)
    const s = cleanSessions({ roots: tempRoots(env), isLive: id => live.ids.has(id), transcripts: transcriptTimes(configHomes(env)), deadline: Date.now() + 50000 })
    say(`open sessions: ${live.ids.size}${live.sure ? '' : ' (some could not be read: a run would delete nothing)'}`)
    say(`output files to cut: ${s.trimmed} (${gb(s.trimmedBytes)})`)
    say(`idle session folders: ${s.idle} (${gb(s.idleBytes)}), deleted only with DOTAI_JANITOR=clean; mode now: ${mode(env)}`)
    for (const x of s.folders) if (x.bytes > 2 ** 20) say(`  ${gb(x.bytes)}  ${x.days}d  ${x.dir}`)
    say(`idle session folders with a git repository, never deleted: ${s.withGit} (${gb(s.withGitBytes)})`)
    if (!s.finished) say('time limit reached: the totals are partial')
    return 0
  }
  if (cmd === 'worktrees') {
    const live = liveNow(env)
    const all = linkedWorktrees(resolve(arg ?? '.'))
    for (const w of all) {
      const i = isRealDir(w.path) ? inspectWorktree(w.path, { live }) : { problems: ['its directory is gone'], ignored: [] }
      const t = lastUse(w.path)
      const state = i.problems.length ? `keep: ${i.problems.join('; ')}` : i.ignored.length ? `check ${i.ignored.length} ignored paths first` : 'can be removed'
      say(`${w.path}  ${w.branch ?? '(detached)'}  ${t ? `${Math.floor((Date.now() - t) / DAY)}d` : '?'}  ${state}`)
    }
    say(all.length ? 'Nothing here says whether the user still wants one: ask before removing.' : 'no linked worktrees')
    return 0
  }
  if (cmd === 'rm' && arg && flags.every(x => x === '--discard-ignored')) {
    const r = removeWorktree(arg, { discardIgnored: flags.length > 0, live: liveNow(env) })
    if (r.ok) {
      log(env, { action: 'worktree', path: resolve(arg), branch: r.branch })
      say(`removed ${arg}${r.branch ? `; branch ${r.branch} is kept` : ''}`)
      return 0
    }
    process.stderr.write(`janitor: ${arg} was not removed: ${r.reason}\n`)
    return 1
  }
  process.stderr.write('usage: janitor.mjs report | worktrees [dir] | rm <worktree> [--discard-ignored]\n')
  return 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))

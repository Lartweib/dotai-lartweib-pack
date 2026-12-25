// Run: node --test base/tests/
// The janitor (pack 0057) deletes files, so these tests are about what it must keep. Everything
// runs in a scratch directory: its own temp root, config homes and pack home.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { atSessionStart, cleanSessions, configHomes, daily, liveSessions, removeWorktree } from '../dotai/tools/janitor.mjs'

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..', 'dotai', 'tools', 'janitor.mjs')
const DAY = 864e5
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`
const LIMITS = { outputBytes: 4000, outputIdleMs: DAY, keepBytes: 100, folderIdleMs: 3 * DAY }

function scratch(fn) {
  return async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'janitor test ')))
    try {
      await fn(dir)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

// Sets every file and directory below `dir` (links aside) to `days` ago, children first.
function age(dir, days) {
  const t = new Date(Date.now() - days * DAY)
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink()) continue
    if (e.isDirectory()) age(join(dir, e.name), days)
    else utimesSync(join(dir, e.name), t, t)
  }
  utimesSync(dir, t, t)
}

function session(root, n, { days = 5, output = 0, name = id(n) } = {}) {
  const dir = join(root, 'aaaabbbbccccdddd', name)
  mkdirSync(join(dir, 'scratchpad', 'deep'), { recursive: true })
  mkdirSync(join(dir, 'tasks'))
  writeFileSync(join(dir, 'scratchpad', 'deep', 'a.txt'), 'x')
  if (output) writeFileSync(join(dir, 'tasks', 'b1.output'), `HEAD${'e'.repeat(output)}TAIL`)
  age(dir, days)
  return dir
}

const register = (home, pid, sessionId, extra = {}) => {
  mkdirSync(join(home, 'sessions'), { recursive: true })
  writeFileSync(join(home, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, ...extra }))
}

const clean = (root, opts = {}) => cleanSessions({ roots: [root], isLive: () => false, apply: true, folders: true, limits: LIMITS, ...opts })

test('deletes only session folders that are closed, idle and hold no repository', scratch(dir => {
  const idle = session(dir, 1)
  const live = session(dir, 2)
  const recent = session(dir, 3, { days: 2 })
  const touched = session(dir, 4)
  writeFileSync(join(touched, 'scratchpad', 'deep', 'a.txt'), 'new')
  const repo = session(dir, 5)
  mkdirSync(join(repo, 'scratchpad', 'deep', '.git'))
  age(repo, 5)
  const worktree = session(dir, 6)
  writeFileSync(join(worktree, 'scratchpad', '.git'), 'gitdir: elsewhere')
  age(worktree, 5)
  const notSession = session(dir, 7, { name: 'my-work' })
  const noShape = join(dir, 'aaaabbbbccccdddd', id(8))
  mkdirSync(noShape)
  age(noShape, 5)
  const r = clean(dir, { isLive: x => x === id(2) })
  assert.equal(existsSync(idle), false)
  for (const kept of [live, recent, touched, repo, worktree, notSession, noShape]) assert.ok(existsSync(kept), kept)
  assert.equal(r.removed, 1)
  assert.equal(r.withGit, 2)
}))

test('a transcript changed lately, a bare repository and an unfinished deletion', scratch(dir => {
  const resumed = session(dir, 1, { output: 9000 })
  const bare = session(dir, 2)
  for (const n of ['objects', 'refs']) mkdirSync(join(bare, 'scratchpad', 'deep', n))
  writeFileSync(join(bare, 'scratchpad', 'deep', 'HEAD'), 'ref: refs/heads/main')
  age(bare, 5)
  const left = session(dir, 3, { name: `${id(3)}.dotai-rm-99` })
  const r = clean(dir, { transcripts: new Map([[id(1), Date.now() - DAY / 2]]) })
  assert.ok(statSync(join(resumed, 'tasks', 'b1.output')).size > 9000, 'not even its output is cut')
  assert.ok(existsSync(bare))
  assert.equal(existsSync(left), false)
  assert.equal(r.removed, 1)
}))

test('without folders it only counts them, and without apply it changes nothing', scratch(dir => {
  const a = session(dir, 1, { output: 9000 })
  const before = statSync(join(a, 'tasks', 'b1.output')).size
  const dry = clean(dir, { apply: false })
  assert.equal(statSync(join(a, 'tasks', 'b1.output')).size, before)
  assert.deepEqual([dry.trimmed, dry.idle, dry.removed], [1, 1, 0])
  const r = clean(dir, { folders: false })
  assert.ok(existsSync(join(a, 'scratchpad', 'deep', 'a.txt')))
  assert.deepEqual([r.trimmed, r.idle, r.removed], [1, 1, 0])
}))

test('a huge output keeps its start and end; a live, recent or small one is untouched', scratch(dir => {
  const size = d => statSync(join(d, 'tasks', 'b1.output')).size
  const big = session(dir, 1, { days: 2, output: 9000 })
  const kept = [session(dir, 2, { days: 2, output: 9000 }), session(dir, 3, { days: 0.5, output: 9000 }), session(dir, 4, { days: 2, output: 3000 })]
  const sizes = kept.map(size)
  clean(dir, { isLive: x => x === id(2) })
  const text = readFileSync(join(big, 'tasks', 'b1.output'), 'utf8')
  assert.match(text, /^HEADe+\n\n\[dotai janitor: \d+ bytes removed\]\n\ne+TAIL$/)
  assert.ok(text.length < 300)
  assert.deepEqual(kept.map(size), sizes)
}))

test('a link inside a deleted folder never takes the files behind it', scratch(dir => {
  const real = join(dir, 'real')
  mkdirSync(real)
  writeFileSync(join(real, 'keep.txt'), 'x')
  const root = join(dir, 'tmp')
  const s = session(root, 1)
  symlinkSync(real, join(s, 'scratchpad', 'deep', 'node_modules'), 'junction')
  age(s, 5)
  assert.equal(clean(root).removed, 1)
  assert.equal(existsSync(s), false)
  assert.ok(existsSync(join(real, 'keep.txt')))
}))

test('open sessions are read from every config home; an unreadable entry is not taken as closed', scratch(dir => {
  const profile = n => join(dir, 'profiles', n, 'home')
  register(profile('a'), 100, id(1))
  register(profile('b'), 200, id(2))
  register(profile('b'), 300, id(3))
  const homes = configHomes({ CLAUDE_CONFIG_DIR: profile('a'), DOTAI_DELEGATE_HOME: join(dir, 'pack') }, join(dir, 'user'))
  let live = liveSessions(homes, pid => pid !== 300)
  assert.deepEqual([...live.ids].sort(), [id(1), id(2)], 'the sibling profile counts, the dead process does not')
  assert.equal(live.sure, true)
  writeFileSync(join(profile('b'), 'sessions', '400.json'), '{ broken')
  live = liveSessions(homes, () => true)
  assert.equal(live.sure, false)
}))

const world = dir => {
  const config = join(dir, 'config')
  const temp = join(dir, 'temp')
  mkdirSync(join(temp, 'claude'), { recursive: true })
  return { config, temp: join(temp, 'claude'), env: { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_TMPDIR: temp, DOTAI_DELEGATE_HOME: join(dir, 'pack'), DOTAI_JANITOR: 'clean' } }
}

// daily() also reads the system temp directory, so these run it in a child whose temp is scratch.
const dailyIn = (w, sessionId) => {
  const code = `import { daily } from ${JSON.stringify(new URL('../dotai/tools/janitor.mjs', import.meta.url).href)}; console.log(JSON.stringify(daily(${JSON.stringify(sessionId)}, process.env, 0)))`
  const base = dirname(w.temp)
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, ...w.env, TEMP: base, TMP: base, TMPDIR: base, HOME: base, USERPROFILE: base } })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}

test('the daily run deletes nothing when it cannot find its own session among the open ones', scratch(dir => {
  const w = world(dir)
  const s = session(w.temp, 1)
  const open = session(w.temp, 2)
  assert.equal(dailyIn(w, id(9)).sure, false)
  assert.ok(existsSync(s), 'no registry at all')
  register(w.config, process.pid, id(9))
  register(w.config, process.ppid, id(2))
  w.env.DOTAI_JANITOR = 'report'
  assert.equal(dailyIn(w, id(9)).sure, true)
  assert.ok(existsSync(s), 'report mode')
  w.env.DOTAI_JANITOR = 'clean'
  assert.equal(dailyIn(w, id(9)).sessions.removed, 1)
  assert.equal(existsSync(s), false)
  assert.ok(existsSync(open), 'another open session')
  assert.match(readFileSync(join(dir, 'pack', 'janitor.log'), 'utf8'), /"action":"remove"/)
  assert.equal(existsSync(join(dir, 'pack', 'janitor.lock')), false)
}))

test('session start runs it once a day, shows a report once, and does nothing when off or delegated', scratch(dir => {
  const w = world(dir)
  w.env.DOTAI_JANITOR = 'report'
  const root = join(dir, 'repo')
  mkdirSync(join(root, '.git'), { recursive: true })
  const starts = []
  const at = (extra = {}, env = w.env) => atSessionStart({ sessionId: id(1), root, ...extra }, env, s => starts.push(s))
  assert.equal(at(), '')
  assert.equal(starts.length, 1)
  const report = { ts: Date.now(), mode: 'report', sure: true, sessions: { idle: 4, idleBytes: 2 ** 31 }, worktrees: { [root]: { count: 3, bytes: 2 ** 30 } } }
  writeFileSync(join(dir, 'pack', 'janitor.json'), JSON.stringify(report))
  assert.equal(at({}, { ...w.env, DOTAI_JANITOR: 'off' }), '')
  assert.equal(at({}, { ...w.env, DOTAI_DELEGATE_CALLER: 'x' }), '')
  assert.equal(at({ notify: false }), '')
  const text = at()
  assert.match(text, /4 temp folders.*2\.0 GB/)
  assert.match(text, /3 worktrees.*1\.0 GB/)
  assert.equal(at(), '', 'shown once')
  assert.equal(starts.length, 1, 'the report is fresh')
  const lost = misses => writeFileSync(join(dir, 'pack', 'janitor.json'), JSON.stringify({ ts: Date.now() - DAY / 12 + misses, sure: false, misses }))
  lost(1)
  assert.equal(at(), '', 'one short session is no news')
  assert.equal(starts.length, 2, 'tried again before a day')
  lost(3)
  assert.match(at(), /could not tell which sessions are open/)
}))

// ------------------------------------------------------------------ worktrees

const git = (cwd, ...a) => {
  const r = spawnSync('git', a, { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

function repo(dir) {
  const main = join(dir, 'main')
  mkdirSync(main)
  git(main, 'init', '-q', '-b', 'main')
  for (const [k, v] of [['user.email', 't@example.com'], ['user.name', 'T'], ['commit.gpgsign', 'false']]) git(main, 'config', k, v)
  writeFileSync(join(main, '.gitignore'), 'node_modules\nshots/\nfonts/\n')
  git(main, 'add', '.')
  git(main, 'commit', '-q', '-m', 'init')
  return { main, add: (name, ...args) => {
    const p = join(dir, name)
    git(main, 'worktree', 'add', '-q', ...(args.length ? args : ['-b', name]), p)
    return p
  } }
}

test('rm removes a clean worktree, keeps its branch and the files behind its links', scratch(dir => {
  const { main, add } = repo(dir)
  mkdirSync(join(main, 'node_modules'))
  writeFileSync(join(main, 'node_modules', 'a.js'), '1')
  const w = add('done')
  symlinkSync(join(main, 'node_modules'), join(w, 'node_modules'), 'junction')
  mkdirSync(join(w, 'shots'))
  symlinkSync(join(main, 'node_modules'), join(w, 'shots', 'linked'), 'junction')
  const r = removeWorktree(w)
  assert.deepEqual([r.ok, r.branch], [true, 'done'], r.reason)
  assert.equal(existsSync(w), false)
  assert.equal(readFileSync(join(main, 'node_modules', 'a.js'), 'utf8'), '1')
  assert.equal(git(main, 'branch', '--list', 'done').trim(), 'done')
  assert.doesNotMatch(git(main, 'worktree', 'list'), /done/)
}))

test('rm refuses while there is something to lose, and says what', scratch(dir => {
  const { main, add } = repo(dir)
  const refused = (w, re, opts) => {
    const r = removeWorktree(w, opts)
    assert.equal(r.ok, false, w)
    assert.match(r.reason, re)
    assert.ok(existsSync(w), w)
  }
  refused(main, /not a linked worktree/)
  const dirty = add('dirty')
  writeFileSync(join(dirty, 'new.txt'), 'x')
  refused(dirty, /1 uncommitted/, { discardIgnored: true })
  const loose = add('loose', '--detach')
  git(loose, 'commit', '-q', '--allow-empty', '-m', 'only here')
  refused(loose, /on no branch/)
  const locked = add('locked')
  git(main, 'worktree', 'lock', '--reason', 'otea:7', locked)
  refused(locked, /otea:7/)
  mkdirSync(join(dir, '.otea'))
  refused(add(join('.otea', 'task'), '-b', 'task'), /Otea/)
  const used = add('used')
  refused(used, /runs in it/, { live: { cwds: [join(used, 'src')] } })
  // Another spelling of the path, as a link or a Windows short name gives, with a folder now gone.
  const alias = join(dir, 'alias')
  symlinkSync(dir, alias, 'junction')
  refused(used, /runs in it/, { live: { cwds: [join(alias, 'used', 'gone')] } })
  const shots = add('shots-only')
  mkdirSync(join(shots, 'shots'))
  writeFileSync(join(shots, 'shots', 'a.png'), 'pixels')
  refused(shots, /shots/)
  assert.equal(removeWorktree(shots, { discardIgnored: true }).ok, true)
}))

test('ignored files the main checkout also has do not block; changed ones do', scratch(dir => {
  const { main, add } = repo(dir)
  const w = add('fonts-copy')
  for (const p of [main, w]) {
    mkdirSync(join(p, 'fonts'))
    writeFileSync(join(p, 'fonts', 'a.ttf'), 'same')
  }
  writeFileSync(join(w, 'fonts', 'a.ttf'), 'diff')
  assert.match(removeWorktree(w).reason, /fonts/)
  writeFileSync(join(w, 'fonts', 'a.ttf'), 'same')
  assert.equal(removeWorktree(w).ok, true)
}))

test('the command line lists worktrees and exits 1 on a refused removal', scratch(dir => {
  const { main, add } = repo(dir)
  const w = add('one')
  writeFileSync(join(w, 'x'), 'x')
  const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd: main, encoding: 'utf8', env: { ...process.env, DOTAI_DELEGATE_HOME: join(dir, 'pack') } })
  assert.match(run('worktrees').stdout, /one.*keep: 1 uncommitted changes/)
  const r = run('rm', w)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /was not removed/)
  assert.ok(existsSync(w))
}))

test('rm refuses what git status does not show', scratch(dir => {
  const { main, add } = repo(dir)
  const refused = (w, re, live) => {
    const r = removeWorktree(w, { discardIgnored: true, live })
    assert.equal(r.ok, false, w)
    assert.match(r.reason, re)
    assert.ok(existsSync(join(w, '.gitignore')), w)
  }
  const hidden = add('hidden')
  git(hidden, 'update-index', '--assume-unchanged', '.gitignore')
  writeFileSync(join(hidden, '.gitignore'), 'edited')
  refused(hidden, /hidden from git status/)
  const outer = add('outer')
  add(join('outer', 'shots', 'inner'), '-b', 'inner')
  refused(outer, /another repository/)
  const sub = add('sub')
  mkdirSync(join(main, '.git', 'worktrees', 'sub', 'modules'))
  refused(sub, /submodules/)
  const broken = add('broken')
  writeFileSync(join(main, '.git', 'worktrees', 'broken', 'index'), 'garbage')
  refused(broken, /git status failed/)
  refused(add('unsure'), /open sessions cannot be read/, { cwds: [], sure: false })
}))

test('what only looks like build output is listed before it is lost', scratch(dir => {
  const { main, add } = repo(dir)
  writeFileSync(join(main, '.git', 'info', 'exclude'), '.wrangler\nbuild\n.godot\n')
  const w = add('out')
  for (const p of ['.wrangler', 'build', '.godot']) mkdirSync(join(w, p))
  writeFileSync(join(w, '.wrangler', 'db.sqlite'), 'rows')
  writeFileSync(join(w, 'build', 'source.psd'), 'art')
  writeFileSync(join(w, '.godot', 'cache.bin'), 'x')
  let r = removeWorktree(w)
  assert.match(r.reason, /\.wrangler/)
  assert.match(r.reason, /build/)
  assert.doesNotMatch(r.reason, /\.godot/)
  rmSync(join(w, '.wrangler'), { recursive: true })
  rmSync(join(w, 'build'), { recursive: true })
  writeFileSync(join(w, '.godot', 'export_credentials.cfg'), 'key')
  r = removeWorktree(w)
  assert.match(r.reason, /\.godot/)
}))

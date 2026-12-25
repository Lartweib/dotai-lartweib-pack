// Run: node --test base/tests/
// SessionStart (pack 0041, 0042, 0047): inject the author's Engram preferences, capped. Project
// onboarding is dotai's own hook and its dotai-profiles skill, so this hook never mentions it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { fakeEngram } from './fake-engram.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const TOOL = join(HERE, '..', 'dotai', 'tools', 'session-start.mjs')

function project() {
  const base = mkdtempSync(join(tmpdir(), 'session start '))
  const root = join(base, 'my game')
  mkdirSync(join(root, '.git'), { recursive: true })
  mkdirSync(join(root, 'src'), { recursive: true })
  return { base, root, home: join(base, 'home') }
}

// The pack home (hook-errors.log) is a scratch directory: the tests never touch the real one.
const PACK_HOME = mkdtempSync(join(tmpdir(), 'pack home '))
process.on('exit', () => rmSync(PACK_HOME, { recursive: true, force: true }))
function runHook(payload, harness, env) {
  return spawnSync(process.execPath, [TOOL, harness], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: '', DOTAI_DELEGATE_HOME: PACK_HOME, DOTAI_JANITOR: 'off', ...env },
  })
}

test('Claude Code gets plain text with the preferences only, read-only and capped', () => {
  const p = project()
  const fake = fakeEngram({ out: `${'pref line\n'.repeat(60)}` })
  try {
    const r = runHook({ hook_event_name: 'SessionStart', source: 'startup', cwd: p.root }, 'claudecode', { ...fake.env, USERPROFILE: p.home, HOME: p.home })
    assert.equal(r.status, 0)
    assert.doesNotMatch(r.stdout, /dotai-analyze|dotai-profiles|onboard|applied profiles/i, 'no onboarding line in a project without profiles')
    assert.match(r.stdout, /pref line/)
    assert.ok(r.stdout.length < 1600, `capped: ${r.stdout.length}`)
    const calls = fake.calls().filter(c => c[0] !== 'context' && !c.includes('session_summary'))
    assert.equal(calls.length, 1)
    assert.equal(calls[0][0], 'search')
    assert.ok(calls[0].includes('--type') && calls[0].includes('preference'))
    assert.ok(calls[0].includes('--scope') && calls[0].includes('personal'))
    assert.ok(!calls.some(c => c[0] === 'save'), 'never writes')
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(fake.dir, { recursive: true, force: true })
  }
})

test('agy gets injectSteps JSON; a resumed session gets nothing new', () => {
  const p = project()
  const fake = fakeEngram({ out: 'prefers brief answers\n' })
  try {
    const env = { ...fake.env, USERPROFILE: p.home, HOME: p.home }
    const agy = runHook({ conversationId: 'c', workspacePaths: [p.root] }, 'antigravity', env)
    const step = JSON.parse(agy.stdout).injectSteps[0].systemMessage.systemMessage
    assert.doesNotMatch(step, /dotai-analyze|dotai-profiles|onboard|applied profiles/i)
    assert.match(step, /prefers brief answers/)
    const resumed = runHook({ source: 'resume', cwd: p.root }, 'claudecode', env)
    assert.equal(resumed.stdout, '')
    const compacted = runHook({ source: 'compact', cwd: p.root }, 'claudecode', env)
    assert.match(compacted.stdout, /prefers brief answers/, 'preferences come back after compaction')
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(fake.dir, { recursive: true, force: true })
  }
})

// `engram context` (v1.20.0 shape, copied from a real run with synthetic content): update notice,
// sections, then "- [type] **Title**: body" entries, each cut at about 300 characters with "...",
// a body running over several lines, in creation order (newest first).
const cut = t => (t.length > 300 ? `${t.slice(0, 297)}...` : t)
const filler = 'The shop screen now lists every item with its price and a short description for the player. '
const entry = (type, title, body) => `- [${type}] **${title}**: ${cut(body)}`
const NOTICE = 'Update available: 1.20.0 -> 3.7.2\nTo update:\n  go install example.invalid/engram/cmd/engram@latest\n  or: https://example.invalid/releases/latest\n\n'
const CONTEXT =
  NOTICE +
  [
    '## Memory from Previous Sessions',
    '',
    '### Recent Sessions',
    '- **my game** (2026-12-01 10:00:00) [3 observations]',
    '',
    '### Recent Observations',
    entry('session_summary', 'Session summary: my game 2026-12-03', `Recap: Inventory save fix merged; next is the release.\nGoal: fix the save bug\n- [todo] write the release notes\n${filler.repeat(4)}`),
    entry('decision', 'Use Godot 4.5', 'not a session'),
    entry('session_summary', 'Session summary: my game 2026-12-02', `Goal: add the shop. ${filler.repeat(4)}`),
    entry('session_summary', 'Session summary: my game 2026-12-01', 'Goal: set up CI'),
    entry('session_summary', 'Session summary: my game 2026-11-30', 'Goal: the oldest one'),
    '',
  ].join('\n')

// `engram search` (v1.20.0 shape): "[n] #id (type) \u2014 Title", the body (first line indented 4
// spaces), then "    date | project: X | scope: Y".
const hit = (n, title, body, at) => `[${n}] #${100 + n} (session_summary) \u2014 ${title}\n    ${cut(body)}\n    ${at} | project: my game | scope: project\n`
const SEARCH = `Found 4 memories:\n\n${[
  hit(1, 'Session summary: my game', 'Goal: an old session without a date in its title', '2026-10-05 09:00:00'),
  hit(2, 'Session summary: my game 2026-12-02', `Goal: add the shop. ${filler.repeat(4)}`, '2026-12-02 18:00:00'),
  hit(3, 'Session summary: my game', 'Goal: the newest one, pushed out of context', '2026-11-28 12:30:00'),
  hit(4, 'Session summary: my game', 'Goal: the middle one\nsecond line of it', '2026-11-15 08:00:00'),
].join('\n')}`

const recentOf = r => r.stdout.slice(r.stdout.indexOf('Recent sessions in my game'))
const inOrder = (text, parts) => {
  const at = parts.map(t => text.indexOf(t))
  return at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1]))
}

test('a new session gets the latest session summaries of its project, newest first; resume, compaction and no project get none', () => {
  const p = project()
  const fake = fakeEngram({ out: 'prefers brief answers\n', context: CONTEXT })
  try {
    const env = { ...fake.env, USERPROFILE: p.home, HOME: p.home }
    const r = runHook({ source: 'startup', cwd: join(p.root, 'src') }, 'claudecode', env)
    assert.equal(r.status, 0)
    const recent = recentOf(r)
    assert.match(recent, /^Recent sessions in my game/)
    assert.ok(inOrder(recent, ['2026-12-03: Recap: Inventory save fix merged', 'Goal: fix the save bug', '2026-12-02: Goal: add the shop', '2026-12-01: Goal: set up CI']), `newest first, bodies kept: ${recent}`)
    assert.match(recent, /- \[todo\] write the release notes/, 'a body line that looks like an entry does not cut the summary')
    assert.doesNotMatch(recent, /Godot|the oldest one|Update available/, 'only session summaries, at most three')
    assert.ok(recent.length < 1400, `capped: ${recent.length}`)
    assert.match(r.stdout, /prefers brief answers/, 'the preferences still come')
    assert.deepEqual(fake.calls().find(c => c[0] === 'context'), ['context', 'my game'], 'the project as Engram names it')
    assert.ok(!fake.calls().some(c => c.includes('session_summary')), 'three summaries in the context: no search')
    const agy = runHook({ conversationId: 'c', workspacePaths: [p.root] }, 'antigravity', env)
    assert.match(JSON.parse(agy.stdout).injectSteps[0].systemMessage.systemMessage, /2026-12-03: Recap/)
    for (const source of ['resume', 'compact']) {
      assert.doesNotMatch(runHook({ source, cwd: p.root }, 'claudecode', env).stdout, /Recent sessions/, source)
    }
    // Under the (scratch) home, so the walk up stops there; the home itself holds .dotai.
    const outside = join(p.home, 'not a project')
    mkdirSync(outside, { recursive: true })
    mkdirSync(join(p.home, '.dotai'))
    for (const cwd of [outside, p.home]) {
      assert.doesNotMatch(runHook({ source: 'startup', cwd }, 'claudecode', env).stdout, /Recent sessions/, cwd)
    }
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(fake.dir, { recursive: true, force: true })
  }
})

test('summaries pushed out of the context are found by a search, sorted by date, without repeating the ones the context has', () => {
  const p = project()
  const context =
    NOTICE +
    ['### Recent Observations', entry('decision', 'Use Godot 4.5', 'not a session'), entry('session_summary', 'Session summary: my game 2026-12-02', `Goal: add the shop. ${filler.repeat(4)}`), entry('bugfix', 'Fix', 'x'), ''].join('\n')
  const fake = fakeEngram({ out: 'prefers brief answers\n', context, search: NOTICE + SEARCH })
  try {
    const r = runHook({ source: 'startup', cwd: p.root }, 'claudecode', { ...fake.env, USERPROFILE: p.home, HOME: p.home })
    const recent = recentOf(r)
    assert.ok(inOrder(recent, ['2026-12-02: Goal: add the shop', '2026-11-28: Goal: the newest one, pushed out of context', '2026-11-15: Goal: the middle one']), `context first, then search by date: ${recent}`)
    assert.equal(recent.match(/add the shop/g).length, 1, 'the summary seen in both is listed once, though one copy is cut with "..."')
    assert.doesNotMatch(recent, /old session without a date/, 'at most three')
    assert.match(recent, /second line of it/)
    const search = fake.calls().find(c => c.includes('session_summary'))
    assert.deepEqual(search, ['search', 'Session summary', '--type', 'session_summary', '--project', 'my game', '--limit', '20'])
    // An empty context and a failing search still leave a working hook.
    const lone = fakeEngram({ out: 'prefers brief answers\n', context: '', search: 'No memories found.\n' })
    try {
      const r2 = runHook({ source: 'startup', cwd: p.root }, 'claudecode', { ...lone.env, USERPROFILE: p.home, HOME: p.home })
      assert.equal(r2.status, 0)
      assert.doesNotMatch(r2.stdout, /Recent sessions/)
    } finally {
      rmSync(lone.dir, { recursive: true, force: true })
    }
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(fake.dir, { recursive: true, force: true })
  }
})

test('a missing or failing engram, or no results, prints no preferences', () => {
  const p = project()
  const failing = fakeEngram({ out: 'boom', exit: 3 })
  const empty = fakeEngram({ out: 'No memories found.\n' })
  try {
    for (const env of [{ PATH: join(p.base, 'nothing'), Path: join(p.base, 'nothing') }, failing.env, empty.env]) {
      const r = runHook({ source: 'startup', cwd: p.root }, 'claudecode', { ...env, USERPROFILE: p.home, HOME: p.home })
      assert.equal(r.status, 0)
      assert.doesNotMatch(r.stdout, /boom|No memories|dotai-analyze|dotai-profiles|onboard/i)
    }
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(failing.dir, { recursive: true, force: true })
    rmSync(empty.dir, { recursive: true, force: true })
  }
})

test('the last unsaved summary is reported once, in one line, then cleared', () => {
  const p = project()
  const fake = fakeEngram({ out: 'prefers brief answers\n' })
  try {
    const env = { ...fake.env, USERPROFILE: p.home, HOME: p.home }
    writeFileSync(
      join(PACK_HOME, 'hook-errors.log'),
      [{ ts: 1, tool: 'memory-compact', reason: 'old' }, { ts: 2, tool: 'memory-compact', reason: 'engram save failed (exit 2)' }].map(e => JSON.stringify(e)).join('\n') + '\n',
    )
    const first = runHook({ source: 'startup', cwd: p.root }, 'claudecode', env)
    const lines = first.stdout.split('\n').filter(l => l.startsWith('memory:'))
    assert.deepEqual(lines, ['memory: last summary not saved (engram save failed (exit 2))'])
    assert.ok(!existsSync(join(PACK_HOME, 'hook-errors.log')))
    const second = runHook({ source: 'startup', cwd: p.root }, 'claudecode', env)
    assert.doesNotMatch(second.stdout, /^memory:/m)
    writeFileSync(join(PACK_HOME, 'hook-errors.log'), JSON.stringify({ ts: 3, tool: 'memory-compact', reason: 'timeout' }) + '\n')
    const agy = runHook({ conversationId: 'c', workspacePaths: [p.root] }, 'antigravity', env)
    assert.match(JSON.parse(agy.stdout).injectSteps[0].systemMessage.systemMessage, /memory: last summary not saved \(timeout\)/)
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(fake.dir, { recursive: true, force: true })
  }
})

test('an engram that fails the preference search is recorded; a missing engram is not', () => {
  const p = project()
  const failing = fakeEngram({ out: 'boom', exit: 3 })
  try {
    rmSync(join(PACK_HOME, 'hook-errors.log'), { force: true })
    const nowhere = { PATH: join(p.base, 'nothing'), Path: join(p.base, 'nothing'), USERPROFILE: p.home, HOME: p.home }
    runHook({ source: 'startup', cwd: p.root }, 'claudecode', nowhere)
    assert.ok(!existsSync(join(PACK_HOME, 'hook-errors.log')))
    runHook({ source: 'startup', cwd: p.root }, 'claudecode', { ...failing.env, USERPROFILE: p.home, HOME: p.home })
    const next = runHook({ source: 'resume', cwd: p.root }, 'claudecode', nowhere)
    assert.match(next.stdout, /^memory: preferences not loaded last session \(engram search failed \(exit 3\)\)$/m)
  } finally {
    rmSync(p.base, { recursive: true, force: true })
    rmSync(failing.dir, { recursive: true, force: true })
  }
})

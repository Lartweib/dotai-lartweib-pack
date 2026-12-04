// Run: node --test base/tests/
// Orchestrator guard (pack 0052): the main session may not edit or read project files; a
// subagent (payload agent_id), a delegated child and the owner's escape hatch pass.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { decide } from '../dotai/tools/orchestrator-guard.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const GUARD = join(HERE, '..', 'dotai', 'tools', 'orchestrator-guard.mjs')

const home = mkdtempSync(join(tmpdir(), 'orch home '))
const proj = mkdtempSync(join(tmpdir(), 'orch proj '))
mkdirSync(join(proj, '.git'))
const ENV = { DOTAI_DELEGATE_HOME: join(home, 'pack'), CLAUDE_CODE_TMPDIR: join(home, 'tmp') }
const scratch = join(home, 'tmp', 'claude', 'x', 'y', 'scratchpad')

const call = (tool_name, tool_input, extra = {}) => ({ tool_name, tool_input, cwd: proj, ...extra })
const run = (payload, env = ENV) => decide(payload, { env, home })
const denied = r => r?.decision === 'deny'

test('the main session cannot edit or write a project file', () => {
  for (const [tool, input] of [
    ['Edit', { file_path: join(proj, 'README.md'), old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: join(proj, 'src', 'a.js'), content: 'x' }],
    ['MultiEdit', { file_path: join(proj, 'a.js'), edits: [] }],
    ['NotebookEdit', { notebook_path: join(proj, 'n.ipynb'), new_source: 'x' }],
    ['Edit', { file_path: 'relative.js' }],
  ]) {
    const r = run(call(tool, input))
    assert.ok(denied(r), tool)
    assert.match(r.reason, /worker/, tool)
  }
})

test('a subagent call passes: agent_id marks it, agent_type alone does not', () => {
  const edit = { file_path: join(proj, 'README.md') }
  assert.equal(run(call('Edit', edit, { agent_id: 'a0b2650dfc3fbd03d', agent_type: 'worker' })), null)
  assert.equal(run(call('Read', edit, { agent_id: 'a0b2650dfc3fbd03d', agent_type: 'explorer' })), null)
  // `claude --agent x` sets agent_type in the main session: still the orchestrator.
  assert.ok(denied(run(call('Edit', edit, { agent_type: 'worker' }))))
})

test('the main session still writes its coordination files', () => {
  const ok = [
    join(proj, 'HANDOFF.md'),
    join(proj, 'STATUS.md'),
    join(proj, 'docs', 'SPEC.md'),
    join(proj, 'task-spec.md'),
    join(proj, '.dotai', 'jobs', '20261204-101010-ab12', 'spec.md'),
    join(scratch, 'notes.txt'),
    join(home, '.claude', 'projects', 'D--some-project', 'memory', 'MEMORY.md'),
    join(home, 'pack', 'specs', 'task.md'),
  ]
  for (const f of ok) assert.equal(run(call('Write', { file_path: f })), null, f)
  assert.equal(run(call('Write', { file_path: join(home, 'other', 'x.txt') }, { scratchpad_dir: join(home, 'other') })), null, 'payload scratchpad_dir')
  // Not a coordination file: a source file named like a doc, a path that only mentions memory.
  assert.ok(denied(run(call('Write', { file_path: join(proj, 'src', 'spec.js') }))))
  assert.ok(denied(run(call('Write', { file_path: join(proj, 'memory', 'x.md') }))))
  assert.ok(denied(run(call('Write', { file_path: join(home, '.claude', 'settings.json') }))))
})

test('the main session cannot read or search project files, but reads results and coordination files', () => {
  const r = run(call('Read', { file_path: join(proj, 'util.js') }))
  assert.ok(denied(r))
  assert.match(r.reason, /explorer/)
  assert.ok(denied(run(call('Grep', { pattern: 'foo' }))), 'Grep with no path searches the project')
  assert.ok(denied(run(call('Grep', { pattern: 'foo', path: join(proj, 'src') }))))
  assert.ok(denied(run(call('Glob', { pattern: '**/*.js' }))))
  const ok = [
    join(proj, '.dotai', 'jobs', '20261204-101010-ab12', 'result.md'),
    join(home, 'pack', 'jobs', '20261204-101010-ab12', 'result.md'),
    join(proj, 'HANDOFF.md'),
    join(scratch, 'spec.md'),
    join(home, '.claude', 'projects', 'p', 'tool-results', 'out.txt'),
    join(proj, '.claude', 'skills', 'x', 'SKILL.md'),
  ]
  for (const f of ok) assert.equal(run(call('Read', { file_path: f })), null, f)
  assert.equal(run(call('Grep', { pattern: 'x', path: join(proj, '.dotai', 'jobs') })), null)
})

test('other tools pass untouched', () => {
  assert.equal(run(call('Bash', { command: 'git status' })), null)
  assert.equal(run(call('Agent', { subagent_type: 'worker' })), null)
})

test('the escape hatch and a delegated child switch the guard off', () => {
  const edit = call('Edit', { file_path: join(proj, 'README.md') })
  assert.ok(denied(run(edit)))
  assert.equal(run(edit, { ...ENV, DOTAI_ORCHESTRATOR: 'off' }), null)
  assert.equal(run(edit, { ...ENV, DOTAI_ORCHESTRATOR: 'OFF' }), null)
  assert.ok(denied(run(edit, { ...ENV, DOTAI_ORCHESTRATOR: 'on' })))
  assert.equal(run(edit, { ...ENV, DOTAI_DELEGATE_CALLER: 'claudecode' }), null)
  assert.equal(run(edit, { ...ENV, DOTAI_DELEGATE_CALLER: '' }), null)
})

test('the hook process: deny output in Claude Code form, allow prints nothing, bad payloads fail open', () => {
  const env = { ...process.env, ...ENV }
  delete env.DOTAI_ORCHESTRATOR
  delete env.DOTAI_DELEGATE_CALLER
  const spawn = (input, e = env) => spawnSync(process.execPath, [GUARD, 'claudecode'], { input, env: e, encoding: 'utf8', timeout: 20000 })
  const payload = o => JSON.stringify({ cwd: proj, hook_event_name: 'PreToolUse', ...o })

  const d = spawn(payload({ tool_name: 'Edit', tool_input: { file_path: join(proj, 'README.md') } }))
  assert.equal(JSON.parse(d.stdout).hookSpecificOutput.permissionDecision, 'deny')

  const sub = spawn(payload({ tool_name: 'Edit', tool_input: { file_path: join(proj, 'README.md') }, agent_id: 'a1', agent_type: 'worker' }))
  assert.equal(sub.stdout, '')

  const off = spawn(payload({ tool_name: 'Edit', tool_input: { file_path: join(proj, 'README.md') } }), { ...env, DOTAI_ORCHESTRATOR: 'off' })
  assert.equal(off.stdout, '')

  for (const bad of ['', 'not json', '[]', '{"tool_name":"Edit"}', '{"tool_name":7,"tool_input":"x"}']) {
    const r = spawn(bad)
    assert.equal(r.status, 0, bad)
    // An Edit with no path is denied (nothing to allow); anything unparseable prints nothing.
    if (bad !== '{"tool_name":"Edit"}') assert.equal(r.stdout, '', bad)
  }
})

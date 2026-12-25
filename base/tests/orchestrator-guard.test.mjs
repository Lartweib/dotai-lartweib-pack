// Run: node --test base/tests/
// Orchestrator guard (packs 0052, 0053). Strict mode (DOTAI_ORCHESTRATOR=strict) is the 0052 rule:
// the main session may not edit or read project files. The default is advisory (0053): the call
// runs, and a call that signals broad reading or long output gets a one-line note. A subagent
// (payload agent_id), a delegated child and the owner's `off` pass in every mode.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { decide } from '../dotai/tools/orchestrator-guard.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const GUARD = join(HERE, '..', 'dotai', 'tools', 'orchestrator-guard.mjs')

const home = mkdtempSync(join(tmpdir(), 'orch home '))
const proj = mkdtempSync(join(tmpdir(), 'orch proj '))
process.on('exit', () => [home, proj].forEach(d => rmSync(d, { recursive: true, force: true })))
mkdirSync(join(proj, '.git'))
const BASE_ENV = { DOTAI_DELEGATE_HOME: join(home, 'pack'), CLAUDE_CODE_TMPDIR: join(home, 'tmp') }
// The tests below that name the 0052 rule run in strict mode, the opt-in that keeps it.
const ENV = { ...BASE_ENV, DOTAI_ORCHESTRATOR: 'strict' }
const ADVISORY = BASE_ENV
const scratch = join(home, 'tmp', 'claude', 'x', 'sess1', 'scratchpad')
const otherScratch = join(home, 'tmp', 'claude', 'x', 'sess2', 'scratchpad')

const call = (tool_name, tool_input, extra = {}) => ({ tool_name, tool_input, cwd: proj, session_id: 'sess1', ...extra })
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

test('only this session\'s scratchpad is a coordination path; a project under another one is guarded', () => {
  for (const tool of ['Edit', 'Read']) {
    const other = join(otherScratch, 'proj', 'src', 'a.js')
    assert.ok(denied(run(call(tool, { file_path: other }))), `${tool} under another session's scratchpad`)
    assert.ok(denied(run(call(tool, { file_path: other }, { scratchpad_dir: scratch }))), `${tool} with scratchpad_dir naming this session`)
    assert.equal(run(call(tool, { file_path: join(otherScratch, 'a.js') }, { scratchpad_dir: otherScratch })), null, `${tool} under the payload scratchpad_dir`)
    assert.equal(run(call(tool, { file_path: join(scratch, 'a.js') })), null, `${tool} under this session's derived scratchpad`)
  }
  // No session id and no scratchpad_dir: no scratchpad is allowed.
  assert.ok(denied(run({ tool_name: 'Edit', tool_input: { file_path: join(scratch, 'a.js') }, cwd: proj })))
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
    join(proj, '.dotai', 'specs', 'task-spec.md'),
    join(scratch, 'task-spec.md'),
    join(proj, '.dotai', 'jobs', '20261204-101010-ab12', 'spec.md'),
    join(scratch, 'notes.txt'),
    join(home, '.claude', 'projects', 'D--some-project', 'memory', 'MEMORY.md'),
    join(home, 'pack', 'specs', 'task.md'),
  ]
  for (const f of ok) assert.equal(run(call('Write', { file_path: f })), null, f)
  assert.equal(run(call('Write', { file_path: join(home, 'other', 'x.txt') }, { scratchpad_dir: join(home, 'other') })), null, 'payload scratchpad_dir')
  // Not a coordination file: a source file named like a doc, a path that only mentions memory.
  assert.ok(denied(run(call('Write', { file_path: join(proj, 'src', 'spec.js') }))))
  // A spec file outside the scratchpad and .dotai/ is project content now.
  assert.ok(denied(run(call('Write', { file_path: join(proj, 'docs', 'SPEC.md') }))))
  assert.ok(denied(run(call('Write', { file_path: join(proj, 'task-spec.md') }))))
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

test('strict mode: the main session reads its own background task output, and nothing else under temp', () => {
  const tasks = join(home, 'tmp', 'claude', 'x', 'sess1', 'tasks')
  const out = join(tasks, 'bq3k9z.output')
  // A background task's output file is what the model is told to read.
  assert.equal(run(call('Read', { file_path: out })), null)
  assert.equal(run(call('Bash', { command: `cat "${out}"` })), null)
  assert.equal(run(call('Bash', { command: `tail -n 20 "${out}"` })), null)
  // Narrow: reads only, own session only, one level, .output only; no traversal, no writes.
  const sep = process.platform === 'win32' ? '\\' : '/'
  const refused = [
    join(home, 'tmp', 'claude', 'x', 'sess2', 'tasks', 'bq3k9z.output'),
    join(tasks, 'bq3k9z.txt'),
    join(tasks, 'sub', 'bq3k9z.output'),
    join(home, 'tmp', 'claude', 'x', 'sess1', 'notes.output'),
    join(home, 'tmp', 'other.output'),
    `${tasks}${sep}..${sep}..${sep}secret.output`,
    `${tasks}${sep}..${sep}..${sep}..${sep}..${sep}proj${sep}a.output`,
    join(proj, 'tasks', 'bq3k9z.output'),
  ]
  for (const f of refused) {
    assert.ok(denied(run(call('Read', { file_path: f }))), `Read ${f}`)
    assert.ok(denied(run(call('Bash', { command: `cat "${f}"` }))), `cat ${f}`)
  }
  assert.ok(denied(run(call('Grep', { pattern: 'x', path: join(home, 'tmp', 'claude') }))), 'the whole temp folder')
  assert.ok(denied(run(call('Edit', { file_path: out }))), 'Edit')
  assert.ok(denied(run(call('Write', { file_path: out }))), 'Write')
  assert.ok(denied(run(call('Bash', { command: `echo x > "${out}"` }))), 'redirect into it')
  assert.ok(denied(run(call('Bash', { command: `rm "${out}"` }))), 'rm')
  // A variable the guard cannot resolve stays denied.
  assert.ok(denied(run(call('Bash', { command: 'cat "$TASK_OUTPUT"' }))), 'unresolvable variable')
})

test('strict mode: task output needs the payload session_id; DOTAI_ORCHESTRATOR=STRICT is strict', () => {
  const out = join(home, 'tmp', 'claude', 'x', 'sess1', 'tasks', 'bq3k9z.output')
  const noSession = { tool_name: 'Read', tool_input: { file_path: out }, cwd: proj }
  assert.ok(denied(run(noSession)), 'no session_id: denied')
  assert.ok(denied(run({ ...noSession, tool_name: 'Bash', tool_input: { command: `cat "${out}"` } })), 'no session_id, cat: denied')
  assert.ok(denied(run(call('Edit', { file_path: join(proj, 'README.md') }), { ...BASE_ENV, DOTAI_ORCHESTRATOR: 'STRICT' })), 'upper case is strict')
})

test('task output also under claude-<uid> (Linux/macOS layout, unverified), still narrow', () => {
  const base = join(home, 'tmp', 'claude-1000', 'x')
  assert.equal(run(call('Read', { file_path: join(base, 'sess1', 'tasks', 'bq3k9z.output') })), null)
  for (const f of [
    join(base, 'sess2', 'tasks', 'bq3k9z.output'),
    join(base, 'sess1', 'tasks', 'bq3k9z.txt'),
    join(base, 'sess1', 'tasks', 'sub', 'bq3k9z.output'),
    join(home, 'tmp', 'claude-abc', 'x', 'sess1', 'tasks', 'bq3k9z.output'),
    join(home, 'tmp', 'claude-', 'x', 'sess1', 'tasks', 'bq3k9z.output'),
    join(home, 'tmp', 'claude-1000x', 'x', 'sess1', 'tasks', 'bq3k9z.output'),
  ]) assert.ok(denied(run(call('Read', { file_path: f }))), f)
  assert.ok(denied(run(call('Edit', { file_path: join(base, 'sess1', 'tasks', 'bq3k9z.output') }))), 'Edit')
})

test('other tools pass untouched', () => {
  assert.equal(run(call('Agent', { subagent_type: 'worker' })), null)
})

const WORK = [
  'cat README.md', 'head -n 5 src/a.js', 'tail util.js', 'type util.js', 'bat util.js', 'less util.js',
  'sed -i s/a/b/ README.md', 'perl -pi -e s/a/b/ README.md', 'sed -n 1,5p util.js', 'awk {print} util.js',
  'grep foo util.js', 'rg foo', 'rg foo src', 'grep -r foo', 'findstr foo util.js', 'Get-Content util.js',
  'Select-String foo util.js', 'echo x > f.txt', 'echo x >> src/f.txt', 'git log | tee out.txt',
  'mv a b', 'cp a b', 'rm -rf src', 'mkdir src', 'Remove-Item a.js', 'Set-Content a.js x',
  'git add .', 'git commit -m x', 'git checkout main', 'git restore a', 'git merge x', 'git rebase main', 'git stash', 'git -C . reset --hard',
  'npm install', 'npm test', 'npm run build', 'pnpm add x', 'yarn test', 'bun run x', 'npx vitest', 'pip install x',
  'node script.mjs', 'node -e 1', 'python a.py', 'python -c 1', 'go test ./...', 'cargo build', 'pytest', 'make', 'dotnet build', 'godot --headless',
  'git status && cat util.js', 'git log; rm a', 'echo $(cat util.js)', 'bash -c "cat util.js"',
]
const FREE = [
  'git status', 'git log --oneline -5', 'git diff --stat', 'git fetch', 'git branch', 'git worktree list', 'git rev-parse HEAD', 'git stash list',
  'gh pr view 21', 'gh pr checks', 'gh run list', 'gh issue view 3', 'dotai doctor', 'engram search x', 'engram context',
  'ls -la', 'pwd', 'cd src', 'node "$DOTAI_TOOLS/delegate-backend.mjs" run --spec s.md', 'node --version', 'npm --version', 'python --version',
  'git log | grep fix', 'git log | head -n 5', 'git diff --stat | tail -1', 'npm view x version',
  'git status > /dev/null 2>&1', 'git status 2>&1', 'git status && gh pr list', 'cd src && git status',
  'cat HANDOFF.md', 'cat .dotai/jobs/20261204-101010-ab12/result.md', `cat "${join(scratch, 'x.txt')}"`, `echo x > "${join(scratch, 'spec.md')}"`,
  'echo x > .dotai/specs/s.md', 'sed -n 1,5p STATUS.md', 'mkdir .dotai/specs',
]

test('shell: work patterns are denied in the main session and name a disposable subagent', () => {
  for (const command of WORK) {
    for (const tool of ['Bash', 'PowerShell']) {
      const r = run(call(tool, { command }))
      assert.ok(denied(r), `${tool}: ${command}`)
      assert.match(r.reason, /disposable `(worker|explorer)`/, command)
    }
  }
  assert.match(run(call('Bash', { command: 'cat util.js' })).reason, /explorer/)
  assert.match(run(call('Bash', { command: 'npm test' })).reason, /worker/)
})

test('shell: orchestration and coordination commands pass in the main session', () => {
  for (const command of FREE) assert.equal(run(call('Bash', { command })), null, command)
})

test('shell: every work pattern passes in a subagent, a delegated child and with the escape hatch', () => {
  for (const command of WORK) {
    assert.equal(run(call('Bash', { command }, { agent_id: 'a1', agent_type: 'worker' })), null, command)
    assert.equal(run(call('Bash', { command }), { ...ENV, DOTAI_ORCHESTRATOR: 'off' }), null, command)
    assert.equal(run(call('Bash', { command }), { ...ENV, DOTAI_DELEGATE_CALLER: 'claudecode' }), null, command)
  }
})

test('the escape hatch and a delegated child switch the guard off', () => {
  const edit = call('Edit', { file_path: join(proj, 'README.md') })
  assert.ok(denied(run(edit)))
  assert.equal(run(edit, { ...ENV, DOTAI_ORCHESTRATOR: 'off' }), null)
  assert.equal(run(edit, { ...ENV, DOTAI_ORCHESTRATOR: 'OFF' }), null)
  assert.equal(run(edit, { ...ENV, DOTAI_DELEGATE_CALLER: 'claudecode' }), null)
  assert.equal(run(edit, { ...ENV, DOTAI_DELEGATE_CALLER: '' }), null)
})

test('advisory mode (the default) never denies: it runs the call and advises only on broad or long-output calls', () => {
  const noted = [
    ['Grep', { pattern: 'foo' }],
    ['Grep', { pattern: 'foo', path: join(proj, 'src') }],
    ['Glob', { pattern: '**/*.js' }],
    ['Bash', { command: 'rg foo' }],
    ['Bash', { command: 'rg foo src' }],
    ['Bash', { command: 'grep -r foo .' }],
    ['PowerShell', { command: 'Select-String foo util.js' }],
    ['Bash', { command: 'npm test' }],
    ['Bash', { command: 'node script.mjs' }],
    ['Bash', { command: 'pytest' }],
    ['Bash', { command: 'cargo build' }],
    ['Bash', { command: 'git status && npm run build' }],
    // An earlier flagged but not broad command must not hide a later broad one.
    ['Bash', { command: 'mkdir build && npm run build' }],
    ['Bash', { command: 'git add . && npm test' }],
    ['Bash', { command: 'echo x > f.txt; rg foo' }],
  ]
  for (const [tool, input] of noted) {
    for (const env of [ADVISORY, { ...ADVISORY, DOTAI_ORCHESTRATOR: 'on' }]) {
      const r = run(call(tool, input), env)
      assert.equal(r?.decision, 'advise', `${tool} ${JSON.stringify(input)}`)
      assert.ok(!r.reason.includes('\n'), 'one line')
      assert.match(r.reason, /worker|explorer/)
    }
  }
  // Small work passes without a word: single-file reads and edits, file and git changes.
  const quiet = [
    ['Read', { file_path: join(proj, 'util.js') }],
    ['Edit', { file_path: join(proj, 'README.md') }],
    ['Write', { file_path: join(proj, 'src', 'a.js') }],
    ['MultiEdit', { file_path: join(proj, 'a.js') }],
    ['Bash', { command: 'cat util.js' }],
    ['Bash', { command: 'head -n 5 src/a.js' }],
    ['Bash', { command: 'sed -n 1,5p util.js' }],
    ['Bash', { command: 'echo x > f.txt' }],
    ['Bash', { command: 'mv a b && cp a c' }],
    ['Bash', { command: 'sed -i s/a/b/ README.md' }],
    ['Bash', { command: 'git add . && git commit -m x' }],
    ['PowerShell', { command: 'Set-Content a.js x' }],
    ['Bash', { command: 'git status' }],
    ['Agent', { subagent_type: 'worker' }],
  ]
  for (const [tool, input] of quiet) assert.equal(run(call(tool, input), ADVISORY), null, `${tool} ${JSON.stringify(input)}`)
  // Coordination and result paths never get a note, in either mode.
  assert.equal(run(call('Grep', { pattern: 'x', path: join(proj, '.dotai', 'jobs') }), ADVISORY), null)
})

test('advisory mode: a subagent, a delegated child and `off` get nothing', () => {
  for (const [tool, input] of [['Grep', { pattern: 'foo' }], ['Bash', { command: 'npm test' }]]) {
    assert.equal(run(call(tool, input, { agent_id: 'a1', agent_type: 'worker' }), ADVISORY), null, tool)
    assert.equal(run(call(tool, input), { ...ADVISORY, DOTAI_DELEGATE_CALLER: 'claudecode' }), null, tool)
    assert.equal(run(call(tool, input), { ...ADVISORY, DOTAI_ORCHESTRATOR: 'off' }), null, tool)
  }
})

test('advisory mode reads a background task output without a note', () => {
  const out = join(home, 'tmp', 'claude', 'x', 'sess1', 'tasks', 'bq3k9z.output')
  assert.equal(run(call('Bash', { command: `rg error "${out}"` }), ADVISORY), null)
})

test('the hook process, strict: deny output in Claude Code form, allow prints nothing, bad payloads fail open', () => {
  const env = { ...process.env, ...ENV }
  delete env.DOTAI_DELEGATE_CALLER
  const spawn = (input, e = env) => spawnSync(process.execPath, [GUARD, 'claudecode'], { input, env: e, encoding: 'utf8', timeout: 20000 })
  const payload = o => JSON.stringify({ cwd: proj, hook_event_name: 'PreToolUse', ...o })

  const d = spawn(payload({ tool_name: 'Edit', tool_input: { file_path: join(proj, 'README.md') } }))
  assert.equal(d.status, 0)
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

test('the hook process, advisory: exit 0 with an additionalContext note in Claude Code form, nothing for small calls, nothing elsewhere', () => {
  const env = { ...process.env, ...ADVISORY }
  delete env.DOTAI_ORCHESTRATOR
  delete env.DOTAI_DELEGATE_CALLER
  const spawn = (harness, input, e = env) => spawnSync(process.execPath, [GUARD, harness], { input, env: e, encoding: 'utf8', timeout: 20000 })
  const payload = o => JSON.stringify({ cwd: proj, hook_event_name: 'PreToolUse', ...o })
  const big = payload({ tool_name: 'Bash', tool_input: { command: 'npm test' } })

  const r = spawn('claudecode', big)
  assert.equal(r.status, 0)
  const out = JSON.parse(r.stdout)
  assert.deepEqual(Object.keys(out), ['hookSpecificOutput'])
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse')
  assert.equal(typeof out.hookSpecificOutput.additionalContext, 'string')
  assert.equal(out.hookSpecificOutput.permissionDecision, undefined, 'the call is not denied')

  for (const small of [
    payload({ tool_name: 'Edit', tool_input: { file_path: join(proj, 'README.md') } }),
    payload({ tool_name: 'Read', tool_input: { file_path: join(proj, 'util.js') } }),
    payload({ tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }),
    payload({ tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_id: 'a1', agent_type: 'worker' }),
  ]) {
    const s = spawn('claudecode', small)
    assert.equal(s.status, 0)
    assert.equal(s.stdout, '')
  }
  assert.equal(spawn('claudecode', big, { ...env, DOTAI_ORCHESTRATOR: 'off' }).stdout, '')
  assert.equal(JSON.parse(spawn('claudecode', big, { ...env, DOTAI_ORCHESTRATOR: 'strict' }).stdout).hookSpecificOutput.permissionDecision, 'deny')
  // agy and OpenCode have no verified way to show a note on an allowed call: allowed silently.
  for (const h of ['antigravity', 'opencode']) {
    const x = spawn(h, big)
    assert.equal(x.status, 0, h)
    assert.equal(x.stdout, '', h)
  }
  for (const bad of ['', 'not json', '[]']) assert.equal(spawn('claudecode', bad).stdout, '', bad)
})

// Run: node --test base/tests/
// core.md is the root rule of every harness and is also loaded by subagents and delegated jobs
// (0052). The orchestrator paragraph must stay scoped to the main session, or a subagent that
// reads it would try to hand its work on and never do it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const core = readFileSync(join(HERE, '..', '.rulesync', 'rules', 'core.md'), 'utf8')
const worker = readFileSync(join(HERE, '..', '.rulesync', 'subagents', 'worker.md'), 'utf8')

test('the orchestrator role is scoped to the main session and subagents do their own work', () => {
  assert.match(core, /In the main session you are the orchestrator/)
  assert.match(core, /subagent or a delegated job[^.]*does not apply[^.]*do the task you were given yourself[^.]*never hand it on/i)
  assert.match(core, /You write `HANDOFF\.md`, `STATUS\.md`[^.]*yourself/)
})

test('the boundary: small work in the main session, large, long-output, broad or independent-review work delegated (0053)', () => {
  assert.match(core, /Do small work yourself/)
  assert.match(core, /Delegate work that is large[^.]*long output[^.]*research or broad reading[^.]*independent review/)
  assert.match(core, /Several independent parts are not by themselves a reason to delegate/)
  // Not the 0052 absolutes, and no table header that says everything is delegated.
  assert.doesNotMatch(core, /never edit project files|whatever the size|all delegated/i)
  assert.match(core, /a `reviewer`, from a fresh context/)
})

test('routing and handoff duties are scoped to the main session', () => {
  assert.match(core, /Routing \(main session only[^)]*\)/)
  assert.match(core, /Main session only:[^.]*HANDOFF\.md/)
  assert.match(core, /Subagents never write `HANDOFF\.md` or `STATUS\.md`/)
})

test('the worker subagent is told it does the work itself', () => {
  assert.match(worker, /subagent that does the work[^.]*yourself[^.]*do not hand it to another agent/i)
})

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
})

test('the boundary: small work in the main session, large, long-output, broad or independent-review work delegated (0053)', () => {
  assert.match(core, /Do small work yourself/)
  assert.match(core, /Delegate work that is large[^.]*long output[^.]*research or broad reading[^.]*independent review/)
  assert.match(core, /Several independent parts are not by themselves a reason to delegate/)
  // Not the 0052 absolutes, and no table header that says everything is delegated.
  assert.doesNotMatch(core, /never edit project files|whatever the size|all delegated/i)
  assert.match(core, /a `reviewer`, from a fresh context/)
})

const sentences = core.replace(/\|[^\n]*\n/g, '').split(/(?<=[.!?])\s+|\n+/)

test('who writes the coordination files is stated once: the main session, never a subagent', () => {
  assert.match(core, /Routing \(main session only[^)]*\)/)
  const owners = sentences.filter(s => /\b(write|writes|save|saves)\b/i.test(s) && /HANDOFF\.md|STATUS\.md|memory entries/.test(s))
  assert.equal(owners.length, 1, owners.join(' | '))
  assert.match(owners[0], /Main session only/)
  assert.match(owners[0], /HANDOFF\.md/)
  assert.match(owners[0], /STATUS\.md/)
  assert.match(owners[0], /memory entries/)
  assert.match(core, /a subagent never writes them/)
})

test('a cap never tells the model to run /clear, which only the user can: it stops, reports and suggests it', () => {
  const caps = core.split('\n').filter(l => l.startsWith('|') && /\/clear/.test(l))
  assert.ok(caps.length >= 2)
  for (const row of caps) assert.match(row, /stop, report, suggest `\/clear`/)
  assert.doesNotMatch(core, /(then|and) `\/clear`/)
})

test('review: Medium and High risk, with the skips of 0036', () => {
  const review = core.split('\n').find(l => /^- Review/.test(l))
  assert.ok(review, 'a review routing bullet')
  assert.match(review, /Medium and High risk/)
  for (const skip of [/docs/, /comment or formatting/, /exploratory/, /reproducing test now passes/, /already reviewed/]) assert.match(review, skip)
})

test('research has one route: delegate first; researcher for short lookups, DEFER, or session context', () => {
  const lines = core.split('\n').filter(l => /`researcher`/.test(l) && !l.startsWith('|') && !/Roster/.test(l))
  assert.equal(lines.length, 1, lines.join(' | '))
  assert.match(lines[0], /`delegate` skill first/)
  assert.match(lines[0], /short lookup/)
  assert.match(lines[0], /DEFER/)
  assert.match(lines[0], /this session's context/)
})

test('cost: model on every launch, effort unless the definition declares it (0054)', () => {
  assert.match(core, /Every `Agent` launch sets `model`, and `effort` unless the agent's definition declares it/)
})

test('the worker subagent is told it does the work itself', () => {
  assert.match(worker, /subagent that does the work[^.]*yourself[^.]*do not hand it to another agent/i)
})

// Run: node --test scripts/tests/
// The pull request commit check (.github/workflows/commits.yml).
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { commitsIn, problemWith, TYPES } from '../../.github/scripts/check-commits.mjs'

test('merge commits are not checked, other commits are', () => {
  const dir = mkdtempSync(join(tmpdir(), 'commits-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
  try {
    git('init', '-q', '-b', 'main')
    writeFileSync(join(dir, 'a'), '1')
    git('add', '.')
    git('commit', '-q', '-m', 'chore: base')
    git('checkout', '-q', '-b', 'topic')
    writeFileSync(join(dir, 'b'), '1')
    git('add', '.')
    git('commit', '-q', '-m', 'feat: on topic')
    git('checkout', '-q', 'main')
    writeFileSync(join(dir, 'c'), '1')
    git('add', '.')
    git('commit', '-q', '-m', 'fix: on main')
    git('checkout', '-q', 'topic')
    git('merge', '--no-ff', '-q', '-m', 'Merge origin/main into topic', 'main')
    const subjects = commitsIn('main~1', 'HEAD', dir).map(c => c.subject)
    assert.deepEqual(subjects.sort(), ['feat: on topic', 'fix: on main'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('conventional subjects pass, with scope, breaking mark and the squash PR number', () => {
  for (const type of TYPES) assert.equal(problemWith(`${type}: do a thing`), undefined, type)
  for (const s of ['fix(delegate): route first (#6)', 'feat(statusline)!: one line', 'chore(deps): bump node']) assert.equal(problemWith(s), undefined, s)
})

test('subjects GitHub writes pass', () => {
  for (const s of ['Revert "fix: something"', 'Merge pull request #12 from a/b', 'Merge branch main into x']) assert.equal(problemWith(s), undefined, s)
})

test('everything else is rejected', () => {
  for (const s of ['fixup! fix: x', 'wip: stuff', 'Fix: capitalised', 'fix:x', 'fix: ', 'feat(): empty scope', 'update readme', '']) {
    assert.match(problemWith(s) ?? '', /not a conventional commit/, JSON.stringify(s))
  }
})

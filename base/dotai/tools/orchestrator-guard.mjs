// PreToolUse guard that keeps the main session an orchestrator (pack 0052). Claude Code only.
//   The aim is context hygiene, not lockdown: the main session should not do work itself, even
//   small work, and fill its context; a disposable subagent does it. So:
//   - file edits (Edit, Write, MultiEdit, NotebookEdit) and project reads and searches (Read,
//     Grep, Glob) are denied, with the subagent to use;
//   - shell commands (Bash, PowerShell) pass by default; only the WORK patterns in SHELL_WORK
//     below are denied (file changes, content dumps of project files, tests, builds and scripts).
//   A subagent's calls pass. The lists are a nudge for a cooperative model, not a security
//   boundary: a determined command gets around them.
// The signal: Claude Code adds `agent_id` (and `agent_type`) to a hook payload only when the
//   hook fires inside a subagent (hooks reference, "agent_id and agent_type"; real payloads,
//   Claude Code 2.1.336: a main-session Read has neither, an `explorer` subagent's Read carries
//   both). `agent_type` alone is not used: `--agent` sets it in the main session too.
// A delegated child (DOTAI_DELEGATE_CALLER set, even empty) is a main session of its own that
//   is the worker, so it is never guarded.
// Allowed in the main session (coordination files it writes or must read):
//   HANDOFF.md and STATUS.md; anything under the project's `.dotai/` (delegate specs); the session
//   scratchpad (specs too); Claude Code's memory directories; the delegate job folders and pack home.
//   Reads also pass anywhere under a `.claude` or `.dotai` directory (skills, plans, persisted
//   tool results, config) and under the user's `~/.claude` and `~/.dotai`.
//   The same sets decide a shell command's file arguments and redirection targets.
// Escape hatch, the owner's: DOTAI_ORCHESTRATOR=off in the environment Claude Code starts with.
//   The hook inherits Claude Code's environment, so a command the model runs cannot change it.
// Never blocks on its own failure. Entry point: `node orchestrator-guard.mjs claudecode`.
import { homedir, tmpdir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { expandHome, formatPreToolUse, harnessArg, isInside, isObject, packHome, parsePayload, projectRootOf, readStdin, simpleCommands, wordBase } from './hook-lib.mjs'

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob'])
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])

const WORKER = 'a disposable `worker` subagent (Agent, subagent_type worker, model sonnet)'
const EXPLORER = 'a disposable `explorer` subagent (Agent, subagent_type explorer, model haiku)'

// THE SHELL WORK PATTERNS (pack 0052): the one place to edit. In the main session a shell line is
// denied if ANY simple command of it (hook-lib simpleCommands looks through wrappers, `sh -c` and
// command substitutions) matches one of these; everything else passes (git status/log/diff,
// gh views, dotai, engram, ls, pwd, cd, the delegate backend...). Names are lower case.
//   change:  commands that change files (they pass when every path is a coordination path),
//            git commands that change the tree, package managers, in-place editors
//   read:    commands that dump files (they pass with no file argument, i.e. on a pipe, or when
//            every file is a coordination path)
//   run:     programs that run project work; a program with subcommands denies only those
export const SHELL_WORK = {
  change: ['mv', 'cp', 'rm', 'mkdir', 'rmdir', 'touch', 'tee', 'del', 'copy', 'move', 'ren', 'rename', 'xcopy', 'robocopy', 'ln',
    'remove-item', 'ri', 'rd', 'md', 'new-item', 'ni', 'move-item', 'mi', 'copy-item', 'cpi', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'rename-item', 'rni'],
  inPlace: ['sed', 'perl'], // with -i / --in-place
  git: ['add', 'commit', 'checkout', 'restore', 'merge', 'rebase', 'stash', 'reset', 'switch', 'cherry-pick', 'revert', 'pull', 'apply', 'am', 'rm', 'mv', 'clean'],
  packages: {
    npm: ['install', 'i', 'add', 'ci', 'remove', 'rm', 'uninstall', 'update', 'upgrade', 'run', 'run-script', 'test', 't', 'start', 'build', 'exec', 'x', 'dlx', 'publish', 'link'],
    pip: ['install', 'uninstall'],
    cargo: ['build', 'test', 'run', 'check', 'clippy', 'install', 'add', 'remove', 'fmt', 'bench', 'publish'],
    go: ['test', 'build', 'run', 'vet', 'install', 'get', 'generate', 'fmt', 'mod'],
    dotnet: ['build', 'test', 'run', 'publish', 'restore', 'add', 'new', 'format'],
  },
  read: ['cat', 'head', 'tail', 'less', 'more', 'type', 'bat', 'nl', 'tac', 'strings', 'xxd', 'od', 'get-content', 'gc',
    'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'findstr', 'select-string', 'sls', 'sed', 'awk', 'gawk'],
  run: ['npx', 'pytest', 'make', 'tsc', 'vitest', 'jest', 'mvn', 'gradle', 'gradlew', 'cmake', 'ninja', 'godot', 'ruby', 'php', 'deno', 'lua',
    'node', 'python', 'python3', 'py', 'perl', 'sh', 'bash', 'zsh'], // scripts and -e/-c code; `node delegate-backend.mjs` and --version pass
}
const NPM_FAMILY = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const PIP_FAMILY = new Set(['pip', 'pip3', 'uv', 'poetry', 'gem', 'composer', 'brew', 'apt', 'apt-get', 'winget', 'choco', 'scoop'])
const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'findstr', 'select-string', 'sls', 'sed', 'awk', 'gawk'])
const SEARCHES = new Set(['rg', 'ag', 'ack'])

const segs = p => p.split(/[\\/]+/)
const hasSeg = (p, name) => segs(p).some(s => s.toLowerCase() === name)

export const isOff = (env = process.env) => String(env.DOTAI_ORCHESTRATOR ?? '').trim().toLowerCase() === 'off'
export const isDelegatedChild = (env = process.env) => env.DOTAI_DELEGATE_CALLER !== undefined

function claudeDir(env, home) {
  return env.CLAUDE_CONFIG_DIR || join(home, '.claude')
}

// Whether the main session may touch `file` (absolute). `reading` widens the set.
export function allowedPath(file, { cwd, root, scratch = '', sessionId = '', env = process.env, home = homedir(), reading = false }) {
  const name = basename(file).toLowerCase()
  if (name === 'handoff.md' || name === 'status.md') return true
  if (scratch && isInside(file, scratch)) return true
  // The scratchpad when the payload does not name it: this session's own folder,
  // <temp>/claude/<project>/<session_id>/scratchpad/... Another session's scratchpad is project content.
  if (!scratch && sessionId) {
    const tmpClaude = join(env.CLAUDE_CODE_TMPDIR || tmpdir(), 'claude')
    if (isInside(file, tmpClaude)) {
      const parts = segs(relative(tmpClaude, file))
      if (parts.length >= 3 && parts[1] === sessionId && parts[2].toLowerCase() === 'scratchpad') return true
    }
  }
  // Claude Code's memory: <config>/projects/<project>/memory/...
  const projects = join(claudeDir(env, home), 'projects')
  if (isInside(file, projects) && hasSeg(file, 'memory')) return true
  // Delegate specs and results: the project's .dotai/ and the pack home.
  if (root && isInside(file, join(root, '.dotai'))) return true
  if (isInside(file, packHome(env, home))) return true
  if (reading) {
    // This session's background task output, <temp>/claude/<id>/<session_id>/tasks/<task>.output:
    // what Claude Code tells the model to read. Reads only, one file level, `.output` only; the
    // path is already resolved, so a `..` that leaves that folder no longer matches.
    if (sessionId) {
      const tmpClaude = join(env.CLAUDE_CODE_TMPDIR || tmpdir(), 'claude')
      if (isInside(file, tmpClaude)) {
        const parts = segs(relative(tmpClaude, file))
        if (parts.length === 4 && parts[1] === sessionId && parts[2].toLowerCase() === 'tasks' && /^[\w.-]+\.output$/i.test(parts[3])) return true
      }
    }
    if (isInside(file, claudeDir(env, home)) || isInside(file, join(home, '.dotai'))) return true
    if (hasSeg(file, '.claude') || hasSeg(file, '.dotai')) return true
  }
  return false
}

// The output redirection targets of a command line (`> f`, `>> f`, `2> f`; `2>&1` has none).
// Single-quoted text is skipped; text inside "$(...)" counts as code.
function redirectTargets(text) {
  const out = []
  let q = ''
  let sub = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q === "'") { if (c === "'") q = ''; continue }
    if (q === '"' && !sub) {
      if (c === '"') q = ''
      else if (c === '\\') i++
      else if (c === '$' && text[i + 1] === '(') { sub = 1; i++ }
      continue
    }
    if (c === "'") q = "'"
    else if (c === '"') q = '"'
    else if (c === '\\') i++
    else if (c === '$' && text[i + 1] === '(') { if (q === '"') sub++; i++ }
    else if (c === ')' && sub) sub--
    else if (c === '>') {
      let j = i + 1
      while (text[j] === '>' || text[j] === '|') j++
      if (text[j] === '&') { i = j; continue }
      while (text[j] === ' ' || text[j] === '\t') j++
      const m = /^(?:"([^"]*)"|'([^']*)'|[^\s;&|)<>]+)/.exec(text.slice(j))
      out.push(m ? (m[1] ?? m[2] ?? m[0]) : '')
      i = j + (m ? m[0].length : 0) - 1
    }
  }
  return out
}

// Returns null (allow) or { decision: 'deny', reason }. ctx: { cwd, root, scratch, env, home }.
export function shellDecision(command, ctx) {
  const { cwd } = ctx
  const abs = p => {
    const e = expandHome(p, ctx.home)
    return isAbsolute(e) ? resolve(e) : resolve(cwd, e)
  }
  const okPath = (p, reading) => allowedPath(abs(p), { ...ctx, reading })
  const nullish = p => /^(\/dev\/null|\$null|nul|\$env:nul)$/i.test(p)
  const deny = (what, who) => ({
    decision: 'deny',
    reason: `orchestrator guard: the main session does not do work itself, even small work (${what}). Give it to ${who === 'read' ? EXPLORER : WORKER} so this context stays clean. A coordination file (HANDOFF.md, STATUS.md, .dotai/, the scratchpad) is fine.`,
  })

  for (const t of redirectTargets(command)) {
    if (!t || (!nullish(t) && !okPath(t, false))) return deny(`output redirected to ${t || 'a file'}`, 'work')
  }
  const cmds = simpleCommands(command)
  for (const cmd of cmds) {
    const { name } = cmd
    const words = cmd.args.map(t => t.u)
    const flags = words.filter(w => w.startsWith('-'))
    const pos = words.filter(w => !w.startsWith('-') && !/^[+-]?\d+$/.test(w))
    const what = String(cmd.text || name).slice(0, 60)
    if (!name) continue
    if (SHELL_WORK.change.includes(name)) {
      if (!pos.length || pos.some(p => !nullish(p) && !okPath(p, false))) return deny(what, 'work')
      continue
    }
    if (SHELL_WORK.inPlace.includes(name) && flags.some(f => f === '--in-place' || /^--in-place=/.test(f) || /^-[A-Za-z]*i/.test(f))) {
      if (pos.slice(1).some(p => !okPath(p, false))) return deny(what, 'work')
      continue
    }
    if (name === 'git') {
      let j = 0
      while (j < words.length && words[j].startsWith('-')) j += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(words[j]) ? 2 : 1
      const sub = words[j] ?? ''
      if (SHELL_WORK.git.includes(sub) && !(sub === 'stash' && ['list', 'show'].includes(words[j + 1]))) return deny(what, 'work')
      continue
    }
    const family = NPM_FAMILY.has(name) ? 'npm' : PIP_FAMILY.has(name) ? 'pip' : name
    if (Object.hasOwn(SHELL_WORK.packages, family)) {
      const sub = words.find(w => !w.startsWith('-')) ?? ''
      // bun and yarn run a bare script name too (`yarn test`); npm and pnpm need a known verb.
      const bare = (name === 'yarn' || name === 'bun') && sub && !['view', 'info', 'list', 'ls', 'why', 'outdated', 'config', 'help', 'pm', 'audit'].includes(sub)
      if (SHELL_WORK.packages[family].includes(sub) || bare) return deny(what, 'work')
      continue
    }
    if (SHELL_WORK.run.includes(name)) {
      const script = words.find(w => !w.startsWith('-')) ?? ''
      if (name === 'node' && /^delegate-backend\.mjs$/i.test(wordBase(script))) continue
      if (!script && flags.length && flags.every(f => /^(-v|--version|-V|-h|--help)$/.test(f))) continue
      return deny(what, 'work')
    }
    if (SHELL_WORK.read.includes(name)) {
      const files = PATTERN_FIRST.has(name) ? pos.slice(1) : pos
      if (!files.length) {
        // A pipe feeds it; but a recursive search with no path reads the working directory.
        const before = command.slice(0, Math.max(0, command.indexOf(cmd.text)))
        const piped = /(^|[^|])\|(?!\|)/.test(before)
        const recursive = (SEARCHES.has(name) && !piped) || (['grep', 'egrep', 'fgrep'].includes(name) && flags.some(f => /^-[A-Za-z]*[rR]/.test(f) || f === '--recursive'))
        if (recursive) return deny(what, 'read')
        continue
      }
      if (files.some(p => !okPath(p, true))) return deny(what, 'read')
    }
  }
  return null
}

// payload: the parsed hook payload. Returns null (allow) or { decision: 'deny', reason }.
export function decide(payload, { env = process.env, home = homedir() } = {}) {
  if (!isObject(payload)) return null
  if (isOff(env) || isDelegatedChild(env)) return null
  if (payload.agent_id) return null
  const tool = String(payload.tool_name ?? '')
  const edit = EDIT_TOOLS.has(tool)
  const shell = SHELL_TOOLS.has(tool)
  if (!edit && !shell && !READ_TOOLS.has(tool)) return null
  const input = isObject(payload.tool_input) ? payload.tool_input : {}
  const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()
  const root = projectRootOf(cwd, env, home)
  const scratch = typeof payload.scratchpad_dir === 'string' ? payload.scratchpad_dir : ''
  const sessionId = typeof payload.session_id === 'string' && /^[\w-]+$/.test(payload.session_id) ? payload.session_id : ''
  if (shell) return shellDecision(String(input.command ?? ''), { cwd, root, scratch, sessionId, env, home })
  const raw = String(input.file_path ?? input.notebook_path ?? input.path ?? '')
  // Grep and Glob without a path search the working directory.
  const target = raw || (edit ? '' : cwd)
  const deny = edit
    ? `orchestrator guard: the main session does not edit project files. Give the change to ${WORKER}; HANDOFF.md, STATUS.md, spec files under .dotai/ or the scratchpad, and memory are the only files it writes itself.`
    : `orchestrator guard: the main session does not read or search project files. Give the question to ${EXPLORER}; it reads only coordination files, delegate results and its own scratchpad.`
  if (!target) return { decision: 'deny', reason: deny }
  const file = isAbsolute(target) ? resolve(target) : resolve(cwd, target)
  if (allowedPath(file, { cwd, root, scratch, sessionId, env, home, reading: !edit })) return null
  return { decision: 'deny', reason: deny }
}

async function main() {
  const raw = await readStdin()
  const parsed = parsePayload(raw)
  const harness = harnessArg() ?? parsed.harness
  let decision = null
  try {
    decision = decide(parsed.payload)
  } catch (e) {
    process.stderr.write(`orchestrator guard: skipped (${e.message})\n`)
  }
  const out = formatPreToolUse(harness, decision?.decision ?? null, decision?.reason ?? '')
  if (out) process.stdout.write(out)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()

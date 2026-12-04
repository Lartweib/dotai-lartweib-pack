// PreToolUse guard that keeps the main session an orchestrator (pack 0052). Claude Code only.
//   In the main session, file edits (Edit, Write, MultiEdit, NotebookEdit) and project reads and
//   searches (Read, Grep, Glob) are denied, with the subagent to use. A subagent's calls pass.
//   Bash is not classified (a known gap, 0052).
// The signal: Claude Code adds `agent_id` (and `agent_type`) to a hook payload only when the
//   hook fires inside a subagent (hooks reference, "agent_id and agent_type"; real payloads,
//   Claude Code 2.1.336: a main-session Read has neither, an `explorer` subagent's Read carries
//   both). `agent_type` alone is not used: `--agent` sets it in the main session too.
// A delegated child (DOTAI_DELEGATE_CALLER set, even empty) is a main session of its own that
//   is the worker, so it is never guarded.
// Allowed in the main session (coordination files it writes or must read):
//   HANDOFF.md and STATUS.md; spec files (`*spec*.md`, anything under `.dotai/`); the session
//   scratchpad; Claude Code's memory directories; the delegate job folders and pack home.
//   Reads also pass anywhere under a `.claude` or `.dotai` directory (skills, plans, persisted
//   tool results, config) and under the user's `~/.claude` and `~/.dotai`.
// Escape hatch, the owner's: DOTAI_ORCHESTRATOR=off in the environment Claude Code starts with.
//   The hook inherits Claude Code's environment, so a command the model runs cannot change it.
// Never blocks on its own failure. Entry point: `node orchestrator-guard.mjs claudecode`.
import { homedir, tmpdir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { formatPreToolUse, harnessArg, isInside, isObject, packHome, parsePayload, projectRootOf, readStdin } from './hook-lib.mjs'

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob'])

const WORKER = 'a `worker` subagent (Agent, subagent_type worker, model sonnet)'
const EXPLORER = 'an `explorer` subagent (Agent, subagent_type explorer, model haiku)'

const segs = p => p.split(/[\\/]+/)
const hasSeg = (p, name) => segs(p).some(s => s.toLowerCase() === name)

export const isOff = (env = process.env) => String(env.DOTAI_ORCHESTRATOR ?? '').trim().toLowerCase() === 'off'
export const isDelegatedChild = (env = process.env) => env.DOTAI_DELEGATE_CALLER !== undefined

function claudeDir(env, home) {
  return env.CLAUDE_CONFIG_DIR || join(home, '.claude')
}

// Whether the main session may touch `file` (absolute). `reading` widens the set.
export function allowedPath(file, { cwd, root, scratch = '', env = process.env, home = homedir(), reading = false }) {
  const name = basename(file).toLowerCase()
  if (name === 'handoff.md' || name === 'status.md') return true
  if (/spec/.test(name) && name.endsWith('.md')) return true
  if (scratch && isInside(file, scratch)) return true
  // The scratchpad when the payload does not name it: <temp>/claude/.../scratchpad/...
  const tmpClaude = join(env.CLAUDE_CODE_TMPDIR || tmpdir(), 'claude')
  if (isInside(file, tmpClaude) && hasSeg(file, 'scratchpad')) return true
  // Claude Code's memory: <config>/projects/<project>/memory/...
  const projects = join(claudeDir(env, home), 'projects')
  if (isInside(file, projects) && hasSeg(file, 'memory')) return true
  // Delegate specs and results: the project's .dotai/ and the pack home.
  if (root && isInside(file, join(root, '.dotai'))) return true
  if (isInside(file, packHome(env, home))) return true
  if (reading) {
    if (isInside(file, claudeDir(env, home)) || isInside(file, join(home, '.dotai'))) return true
    if (hasSeg(file, '.claude') || hasSeg(file, '.dotai')) return true
  }
  return false
}

// payload: the parsed hook payload. Returns null (allow) or { decision: 'deny', reason }.
export function decide(payload, { env = process.env, home = homedir() } = {}) {
  if (!isObject(payload)) return null
  if (isOff(env) || isDelegatedChild(env)) return null
  if (payload.agent_id) return null
  const tool = String(payload.tool_name ?? '')
  const edit = EDIT_TOOLS.has(tool)
  if (!edit && !READ_TOOLS.has(tool)) return null
  const input = isObject(payload.tool_input) ? payload.tool_input : {}
  const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()
  const raw = String(input.file_path ?? input.notebook_path ?? input.path ?? '')
  // Grep and Glob without a path search the working directory.
  const target = raw || (edit ? '' : cwd)
  const deny = edit
    ? `orchestrator guard: the main session does not edit project files. Give the change to ${WORKER}; HANDOFF.md, STATUS.md, spec files and memory are the only files it writes itself.`
    : `orchestrator guard: the main session does not read or search project files. Give the question to ${EXPLORER}; it reads only coordination files, delegate results and its own scratchpad.`
  if (!target) return { decision: 'deny', reason: deny }
  const file = isAbsolute(target) ? resolve(target) : resolve(cwd, target)
  const root = projectRootOf(cwd, env, home)
  const scratch = typeof payload.scratchpad_dir === 'string' ? payload.scratchpad_dir : ''
  if (allowedPath(file, { cwd, root, scratch, env, home, reading: !edit })) return null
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

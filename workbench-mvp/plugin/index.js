/**
 * Host half of the Personal list bundle.
 *
 * One JSON file holds the whole list: `~/.dsh/todo/todo.json`. Two consumers
 * share it, and the file — not either consumer — is the source of truth:
 *
 *  - the 「清单」 page, a Client surface that speaks to the routes below;
 *  - the `todo_list` tool, so the agent can read and change the same list
 *    while a conversation runs.
 *
 * Because both go through the file, an entry added in a conversation shows up
 * on the page after its next load, and the reverse. Nothing leaves the machine.
 *
 * An entry carries the order the page draws it in: `pinned` lifts it into the
 * 置顶 group, `order` sorts within its group, and `due` (`YYYY-MM-DD` or null)
 * decides which date group it lands in.
 *
 * Routes (prefix `/dsh-todo`):
 *   GET  /dsh-todo/state  → the whole list
 *   POST /dsh-todo/op     → one mutation, answered with the whole list
 *   GET  /dsh-todo/export → the list as Markdown, as a download
 */
import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { applyWorkbench, normalizeAutomation, normalizeProgress, normalizeRuns, reconcileRuns } from './workbench.js'

/** Row name, matching the package name. */
export const name = '@local/dsh-todo-panel'

/** The webserver serves the routes; the tool registry takes the agent-facing tool. */
export const inject = ['webServer', 'tools', 'schedule']

/** Prefix route; the webserver matches this path and its subpaths. */
const ROUTE = '/dsh-todo'

/** The two entry kinds. Anything else read from the file is normalized to `todo`. */
const KINDS = ['todo', 'idea']

/** Bounds that keep one hand-edited JSON file from becoming an unbounded document. */
const MAX_TEXT = 500
const MAX_ITEMS = 2000

/** Largest accepted mutation body: one operation. */
const MAX_BODY = 64 * 1024

/** Operations the page and the tool may ask for. */
const OPS = ['add', 'toggle', 'edit', 'remove', 'clearDone', 'move', 'pin', 'due']

/** Operations the agent tool exposes, named the way a model reads them. */
const ACTIONS = ['list', 'add', 'complete', 'reopen', 'edit', 'delete', 'pin', 'unpin']

/**
 * Where the list lives. A fixed path, not a setting: the page and the tool must
 * agree, and a file a user can find, back up, and edit by hand is the point.
 * @returns absolute path of the JSON document.
 */
function storePath() {
  return join(homedir(), '.dsh', 'todo', 'todo.json')
}

/** Serialized writes: one rename per mutation, in call order. */
let writeChain = Promise.resolve()

/** Last structural problem found while reading, surfaced by the page once. */
let lastError = null

/**
 * Replace the home prefix with `~` so the page footer stays one short line.
 * @param path - absolute path.
 * @returns the path as shown to the user.
 */
function displayPath(path) {
  const home = homedir()
  if (path === home) return '~'
  const prefix = home.endsWith(sep) ? home : home + sep
  return path.startsWith(prefix) ? `~${sep}${path.slice(prefix.length)}` : path
}

/**
 * Today on this machine, as the page groups dates by local calendar day.
 * @param now - instant to format; defaults to the current time.
 * @returns `YYYY-MM-DD` in local time.
 */
function localDate(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/**
 * Whether a value is a real calendar date in the one accepted form.
 * @param value - candidate from the page, the tool, or the file.
 * @returns true for `YYYY-MM-DD` that names an existing day.
 */
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00`)
  return !Number.isNaN(parsed.getTime()) && localDate(parsed) === value
}

/**
 * Coerce one stored row into the canonical entry, or reject it.
 * @param raw - parsed JSON row of unknown quality.
 * @returns the canonical entry, or null when the row carries no usable text.
 */
function normalizeItem(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, MAX_TEXT) : ''
  if (text === '') return null
  const kind = KINDS.includes(raw.kind) ? raw.kind : 'todo'
  const done = raw.done === true
  const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now()
  return {
    id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : randomUUID(),
    text,
    kind,
    done,
    createdAt,
    doneAt: done ? (Number.isFinite(raw.doneAt) ? raw.doneAt : createdAt) : null,
    due: isDate(raw.due) ? raw.due : null,
    pinned: raw.pinned === true,
    order: Number.isFinite(raw.order) ? raw.order : 0,
    ...(kind === 'idea' ? normalizeProgress(raw) : {}),
  }
}

/**
 * Order entries the way the page draws them — the 置顶 group first, then by
 * `order` — and renumber that order contiguously, so a hand-edited or moved
 * list always ends up with a compact sequence.
 * @param items - entries in any order.
 * @returns a new array in display order with `order` equal to its index.
 */
function sortItems(items) {
  const sorted = items.slice().sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
    return left.order - right.order
  })
  return sorted.map((item, index) => (item.order === index ? item : { ...item, order: index }))
}

/**
 * Read the complete v3 document. A v2/array document is migrated in memory;
 * its existing rows keep working and progress fields receive safe defaults.
 */
async function readDocument() {
  const path = storePath()
  let text
  try {
    text = await fsp.readFile(path, 'utf8')
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return { items: [], runs: [], automation: normalizeAutomation(null) }
    throw error
  }
  try {
    const parsed = JSON.parse(text)
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : []
    return {
      items: sortItems(rows.map(normalizeItem).filter(row => row !== null).slice(0, MAX_ITEMS)),
      runs: normalizeRuns(Array.isArray(parsed) ? [] : parsed?.runs),
      automation: normalizeAutomation(Array.isArray(parsed) ? null : parsed?.automation),
    }
  } catch {
    const backup = `${path}.broken-${Date.now()}`
    await fsp.rename(path, backup).catch(() => {})
    lastError = `清单文件无法解析，已保留为 ${displayPath(backup)}`
    return { items: [], runs: [], automation: normalizeAutomation(null) }
  }
}

async function readItems() {
  return (await readDocument()).items
}

/** Write one canonical document; callers serialize read-modify-write below. */
async function writeDocumentNow(document) {
  const path = storePath()
  const items = sortItems(document.items)
  const stored = { items, runs: reconcileRuns(items, normalizeRuns(document.runs)), automation: normalizeAutomation(document.automation) }
  await fsp.mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await fsp.writeFile(temporary, `${JSON.stringify({ version: 3, updatedAt: Date.now(), ...stored }, null, 2)}\n`, 'utf8')
  await fsp.rename(temporary, path)
  return stored
}

/** One queue for both pages and both agent tools, preventing lost updates. */
function mutateDocument(mutator) {
  const run = async () => {
    const current = await readDocument()
    const next = await mutator(current)
    return writeDocumentNow(next)
  }
  const next = writeChain.then(run, run)
  writeChain = next.catch(() => {})
  return next
}

function mutateItems(mutator) {
  return mutateDocument(document => ({ ...document, items: mutator(document.items) })).then(document => document.items)
}

/**
 * Count the list by state.
 * @param items - canonical entries.
 * @returns open todos, open ideas, and finished entries.
 */
function countItems(items) {
  let todo = 0
  let idea = 0
  let done = 0
  for (const item of items) {
    if (item.done) done += 1
    else if (item.kind === 'idea') idea += 1
    else todo += 1
  }
  return { todo, idea, done }
}

/**
 * Apply one page operation to a copy of the list.
 * @param items - current entries; not mutated.
 * @param op - operation name and its arguments.
 * @returns the next entries, or an error message for a rejected operation.
 */
function applyOp(items, op) {
  const ordered = sortItems(items)
  const index = typeof op.id === 'string' ? ordered.findIndex(item => item.id === op.id) : -1
  const requireEntry = () => {
    if (index < 0) throw new Error(`没有找到条目 ${String(op.id)}`)
    return ordered[index]
  }
  switch (op.op) {
    case 'add': {
      const text = typeof op.text === 'string' ? op.text.trim() : ''
      if (text === '') throw new Error('内容不能为空')
      if (ordered.length >= MAX_ITEMS) throw new Error(`清单已达上限 ${MAX_ITEMS} 条`)
      const kind = KINDS.includes(op.kind) ? op.kind : 'todo'
      /* -1 puts a new entry above the other unpinned ones without renumbering first. */
      const entry = {
        id: randomUUID(),
        text: text.slice(0, MAX_TEXT),
        kind,
        done: false,
        createdAt: Date.now(),
        doneAt: null,
        due: isDate(op.due) ? op.due : null,
        pinned: false,
        order: -1,
      }
      return [entry, ...ordered]
    }
    case 'toggle': {
      const entry = requireEntry()
      const done = !entry.done
      const next = ordered.slice()
      next[index] = {
        ...entry,
        done,
        doneAt: done ? Date.now() : null,
        ...(entry.kind === 'idea' ? { status: done ? 'archived' : 'inbox', archiveReason: done ? '在清单中标记完成' : '' } : {}),
      }
      return next
    }
    case 'edit': {
      const entry = requireEntry()
      const text = typeof op.text === 'string' ? op.text.trim() : ''
      if (text === '') throw new Error('内容不能为空')
      const next = ordered.slice()
      const due = op.due === undefined ? entry.due : (isDate(op.due) ? op.due : null)
      next[index] = { ...entry, text: text.slice(0, MAX_TEXT), due }
      return next
    }
    case 'remove': {
      requireEntry()
      return ordered.filter((_, at) => at !== index)
    }
    case 'clearDone':
      return ordered.filter(item => !item.done)
    case 'move': {
      const entry = requireEntry()
      if (op.beforeId === entry.id || op.afterId === entry.id) throw new Error('不能移动到自身之上')
      const without = ordered.filter((_, at) => at !== index)
      let target
      let neighbour
      if (typeof op.afterId === 'string' && op.afterId !== '') {
        const at = without.findIndex(item => item.id === op.afterId)
        if (at < 0) throw new Error(`没有找到条目 ${op.afterId}`)
        target = at + 1
        neighbour = without[at]
      } else {
        target = op.beforeId === null || op.beforeId === undefined
          ? without.length
          : without.findIndex(item => item.id === op.beforeId)
        if (target < 0) throw new Error(`没有找到条目 ${String(op.beforeId)}`)
        neighbour = without[target]
      }
      /* Dropping across the 置顶 boundary adopts the group it was dropped into. */
      const moved = neighbour !== undefined ? { ...entry, pinned: neighbour.pinned } : entry
      without.splice(target, 0, moved)
      return without.map((item, at) => ({ ...item, order: at }))
    }
    case 'pin': {
      const entry = requireEntry()
      const pinned = op.pinned === true
      const next = ordered.slice()
      next[index] = { ...entry, pinned, order: pinned ? -1 : ordered.length }
      return next
    }
    case 'due': {
      const entry = requireEntry()
      const due = isDate(op.due) ? op.due : null
      const next = ordered.slice()
      next[index] = { ...entry, due }
      return next
    }
    default:
      throw new Error(`未知操作 ${String(op.op)}`)
  }
}

/**
 * Reply with JSON no browser may cache.
 * @param res - outgoing response.
 * @param status - HTTP status code.
 * @param payload - JSON-safe body.
 */
function sendJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

/**
 * Read and parse a small JSON object body.
 * @param req - incoming request.
 * @returns the parsed object, or undefined when the body is oversized or not an object.
 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    let body = ''
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > MAX_BODY) {
        finish(undefined)
        req.destroy()
      }
    })
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body)
        finish(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined)
      } catch {
        finish(undefined)
      }
    })
    req.on('error', () => finish(undefined))
  })
}

/**
 * Build the page's view of the list.
 * @param items - canonical entries.
 * @returns the wire payload both routes answer with.
 */
function stateOf(items) {
  return {
    ok: true,
    items,
    counts: countItems(items),
    today: localDate(),
    filePath: displayPath(storePath()),
    error: lastError,
  }
}

/**
 * Answer one read of the list.
 * @param req - incoming request.
 * @param res - outgoing response.
 */
async function handleState(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'GET required' })
    return
  }
  try {
    sendJson(res, 200, stateOf(await readItems()))
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : '读取清单失败' })
  }
}

/**
 * Answer one mutation and return the resulting list.
 * @param req - POST with a JSON operation body.
 * @param res - outgoing response.
 */
async function handleOp(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'POST required' })
    return
  }
  const payload = await readJsonBody(req)
  if (payload === undefined || !OPS.includes(payload.op)) {
    sendJson(res, 400, { ok: false, error: '需要一个合法的 op' })
    return
  }
  try {
    const items = await mutateItems(current => applyOp(current, payload))
    lastError = null
    sendJson(res, 200, stateOf(items))
  } catch (error) {
    sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : '操作失败' })
  }
}

/**
 * Group entries the way the page and the export both read them.
 * @param items - canonical entries in display order.
 * @param today - `YYYY-MM-DD` deciding the overdue boundary.
 * @returns titled groups, empty ones included so callers can skip them.
 */
function groupItems(items, today) {
  const open = items.filter(item => !item.done)
  const others = open.filter(item => !item.pinned)
  return [
    { key: 'pinned', title: '置顶', items: open.filter(item => item.pinned) },
    { key: 'overdue', title: '逾期', items: others.filter(item => item.due !== null && item.due < today) },
    { key: 'today', title: '今天', items: others.filter(item => item.due === today) },
    { key: 'later', title: '以后', items: others.filter(item => item.due !== null && item.due > today) },
    { key: 'none', title: '无日期', items: others.filter(item => item.due === null) },
    { key: 'done', title: '已完成', items: items.filter(item => item.done) },
  ]
}

/**
 * Render the list as Markdown, grouped the way the page shows it.
 * @param items - canonical entries in display order.
 * @returns the document text.
 */
function exportMarkdown(items) {
  const today = localDate()
  const lines = [`# 清单 · ${today}`, '']
  const groups = groupItems(items, today)
  if (groups.every(group => group.items.length === 0)) lines.push('（空）', '')
  for (const group of groups) {
    if (group.items.length === 0) continue
    lines.push(`## ${group.title}（${group.items.length}）`, '')
    for (const item of group.items) {
      const mark = item.done ? 'x' : ' '
      const kind = item.kind === 'idea' ? ' · 想法' : ''
      const due = item.due === null ? '' : ` · ${item.due}`
      lines.push(`- [${mark}] ${item.text}${kind}${due}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

/**
 * Answer one export request with a Markdown download.
 * @param req - incoming request.
 * @param res - outgoing response.
 */
async function handleExport(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'GET required' })
    return
  }
  try {
    const text = exportMarkdown(await readItems())
    res.writeHead(200, {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="list-${localDate()}.md"`,
      'cache-control': 'no-store',
    })
    res.end(text)
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : '导出失败' })
  }
}

/**
 * One entry as the agent sees it.
 * @param item - canonical entry.
 * @returns the wire row of the tool result.
 */
function toolRow(item) {
  return {
    id: item.id,
    text: item.text,
    kind: item.kind,
    done: item.done,
    due: item.due === null ? '' : item.due,
    pinned: item.pinned,
  }
}

/** Object schema of one tool result row. */
const toolRowSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    text: { type: 'string' },
    kind: { type: 'string', enum: KINDS },
    done: { type: 'boolean' },
    due: { type: 'string' },
    pinned: { type: 'boolean' },
  },
  required: ['id', 'text', 'kind', 'done', 'due', 'pinned'],
}

/**
 * Build the `todo_list` tool definition registered on the global registry.
 * @returns the definition, closed over nothing but the storage helpers above.
 */
function todoTool() {
  return {
    name: 'todo_list',
    description:
      'Read and change the user\'s own list — the 「清单」 page in the left sidebar: open todos and ideas to remember. '
      + 'The list lives on this machine at ~/.dsh/todo/todo.json and is shared with that page, so an entry recorded here '
      + 'appears there. Use `list` to read it, `add` to record one short entry, `complete`/`reopen` to toggle one, '
      + '`edit` to reword one or change its due date, `pin`/`unpin` to lift one to the top of the page, and `delete` to '
      + 'drop one. Entry ids come from `list` or from the result of the call that created them.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ACTIONS,
          description: 'list (read) | add (record) | complete / reopen (toggle done) | edit (reword or re-date) | pin / unpin | delete.',
        },
        text: {
          type: 'string',
          description: 'One short line: the entry for `add`, the replacement wording for `edit`.',
        },
        kind: {
          type: 'string',
          enum: KINDS,
          description: 'For `add`: `todo` (something to do) or `idea` (something to remember). Defaults to `todo`.',
        },
        due: {
          type: 'string',
          description: 'For `add` and `edit`: the due date as `YYYY-MM-DD`, or an empty string to clear it.',
        },
        id: {
          type: 'string',
          description: 'Entry id for `complete`, `reopen`, `edit`, `pin`, `unpin`, and `delete`.',
        },
        includeDone: {
          type: 'boolean',
          description: 'For `list`: also return entries already marked done. Defaults to false.',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ACTIONS },
          items: { type: 'array', items: toolRowSchema },
          counts: {
            type: 'object',
            additionalProperties: false,
            properties: {
              todo: { type: 'integer' },
              idea: { type: 'integer' },
              done: { type: 'integer' },
            },
            required: ['todo', 'idea', 'done'],
          },
          message: { type: 'string' },
        },
        required: ['action', 'items', 'counts', 'message'],
      },
      render(_args, value) {
        const lines = [value.message]
        for (const item of value.items) {
          const marks = `${item.done ? '[x]' : '[ ]'}${item.pinned ? ' [置顶]' : ''}${item.due === '' ? '' : ` [${item.due}]`}`
          lines.push(`- ${marks} ${item.kind} ${item.id} ${item.text}`)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const action = args !== null && typeof args === 'object' ? args.action : undefined
      const items = await readItems()
      const counts = countItems(items)
      if (action === 'list') {
        const kindFilter = KINDS.includes(args.kind) ? args.kind : null
        const includeDone = args.includeDone === true
        const rows = items
          .filter(item => (includeDone || !item.done) && (kindFilter === null || item.kind === kindFilter))
          .slice(0, 100)
          .map(toolRow)
        return {
          action,
          items: rows,
          counts,
          message: `${counts.todo} 项待办 · ${counts.idea} 个想法 · ${counts.done} 项已完成`,
        }
      }
      const op = {
        add: 'add',
        complete: 'toggle',
        reopen: 'toggle',
        edit: 'edit',
        delete: 'remove',
        pin: 'pin',
        unpin: 'pin',
      }[action]
      if (op === undefined) throw new Error(`未知 action ${String(action)}；可用 ${ACTIONS.join('/')}`)
      if (op === 'add') {
        const before = new Set(items.map(item => item.id))
        const next = await mutateItems(current => applyOp(current, { op, text: args.text, kind: args.kind, due: args.due }))
        lastError = null
        const created = sortItems(next).find(item => !before.has(item.id))
        return {
          action,
          items: [toolRow(created)],
          counts: countItems(next),
          message: `已记下${created.kind === 'idea' ? '想法' : '待办'}：「${created.text}」`,
        }
      }
      if (typeof args.id !== 'string' || args.id === '') throw new Error('这个 action 需要 id')
      const target = items.find(item => item.id === args.id)
      if (target === undefined) throw new Error(`没有找到条目 ${String(args.id)}`)
      if (op === 'toggle') {
        if (action === 'complete' && target.done) {
          return { action, items: [toolRow(target)], counts, message: `「${target.text}」已经是完成状态` }
        }
        if (action === 'reopen' && !target.done) {
          return { action, items: [toolRow(target)], counts, message: `「${target.text}」还没有完成` }
        }
      }
      const next = await mutateItems(current => applyOp(current, {
        op,
        id: args.id,
        text: args.text,
        due: args.due,
        pinned: action === 'pin',
      }))
      lastError = null
      const updated = sortItems(next).find(item => item.id === args.id)
      const message = op === 'remove'
        ? `已删除条目 ${String(args.id)}`
        : op === 'pin'
          ? (action === 'pin' ? `已置顶：「${updated.text}」` : `已取消置顶：「${updated.text}」`)
          : op === 'edit'
            ? `已更新：「${updated.text}」${updated.due === null ? '' : `，到期 ${updated.due}`}`
            : action === 'complete'
              ? `已完成：「${updated.text}」`
              : `已恢复：「${updated.text}」`
      return {
        action,
        items: op === 'remove' ? [] : [toolRow(updated)],
        counts: countItems(next),
        message,
      }
    },
  }
}

/**
 * Mount the list routes and the agent tool for exactly the owning plugin lifetime.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  const handler = (req, res) => {
    const pathname = (typeof req.url === 'string' ? req.url : '').split('?', 1)[0]
    if (pathname === `${ROUTE}/state`) {
      void handleState(req, res)
      return
    }
    if (pathname === `${ROUTE}/op`) {
      void handleOp(req, res)
      return
    }
    if (pathname === `${ROUTE}/export`) {
      void handleExport(req, res)
      return
    }
    sendJson(res, 404, { ok: false, error: 'not found' })
  }
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE, handler }), 'todo-panel: list routes')
  ctx.effect(() => ctx.tools.register(todoTool()), 'todo-panel: todo_list tool')
  applyWorkbench(ctx, { readDocument, mutateDocument, localDate })
}

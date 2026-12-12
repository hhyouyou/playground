/**
 * Idea incubation workbench. The same JSON document owns lightweight list items,
 * idea progress fields, and immutable-ish run history. User-only stage gates are
 * exposed to the page; the agent tool can claim work and report evidence but
 * cannot approve incubation, productization, or launch.
 */
import { randomUUID } from 'node:crypto'

const ROUTE = '/dsh-workbench'
const MAX_BODY = 64 * 1024
const MAX_SHORT = 500
const MAX_LONG = 12000
const MAX_RUNS = 500
const STAGES = ['idea', 'incubation', 'product']
const STATUSES = ['inbox', 'active', 'waiting', 'paused', 'blocked', 'archived']
const PRIORITIES = ['high', 'normal', 'low']
const AUTONOMY = ['research', 'prototype', 'manual']
const USER_OPS = ['update', 'start', 'pause', 'resume', 'resolve', 'archive', 'restore', 'product', 'note']
const RUN_TYPES = ['assessment', 'research', 'prototype', 'validation', 'decision', 'note']

function short(value) {
  return typeof value === 'string' ? value.trim().slice(0, MAX_SHORT) : ''
}

function long(value) {
  return typeof value === 'string' ? value.trim().slice(0, MAX_LONG) : ''
}

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return false
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  return `${parsed.getFullYear()}-${month}-${day}` === value
}

/** Preserve v2 list rows while adding defaults only to ideas. */
export function normalizeProgress(raw) {
  return {
    stage: STAGES.includes(raw.stage) ? raw.stage : 'idea',
    status: raw.done === true ? 'archived' : STATUSES.includes(raw.status) ? raw.status : 'inbox',
    hypothesis: long(raw.hypothesis),
    uncertainty: long(raw.uncertainty),
    analysis: long(raw.analysis),
    lastResult: long(raw.lastResult),
    nextAction: short(raw.nextAction),
    decisionRequest: long(raw.decisionRequest),
    reviewAt: isDate(raw.reviewAt) ? raw.reviewAt : null,
    priority: PRIORITIES.includes(raw.priority) ? raw.priority : 'normal',
    autonomy: AUTONOMY.includes(raw.autonomy) ? raw.autonomy : 'research',
    archiveReason: short(raw.archiveReason),
    progressAt: Number.isFinite(raw.progressAt) ? raw.progressAt : null,
  }
}

function normalizeArtifact(raw) {
  if (typeof raw === 'string') {
    const value = short(raw)
    return value === '' ? null : { label: value, path: value }
  }
  if (raw === null || typeof raw !== 'object') return null
  const path = short(raw.path)
  const label = short(raw.label) || path
  return label === '' ? null : { label, path }
}

export function normalizeAutomation(raw) {
  const everyMinutes = Number.isFinite(raw?.everyMinutes) ? Math.max(30, Math.min(10080, Math.round(raw.everyMinutes))) : 1440
  return {
    enabled: raw?.enabled === true,
    scheduleId: typeof raw?.scheduleId === 'string' ? raw.scheduleId : '',
    everyMinutes,
  }
}

export function normalizeRuns(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, MAX_RUNS).map(raw => {
    if (raw === null || typeof raw !== 'object') return null
    const startedAt = Number.isFinite(raw.startedAt) ? raw.startedAt : Date.now()
    return {
      id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : randomUUID(),
      ideaId: typeof raw.ideaId === 'string' ? raw.ideaId : '',
      type: RUN_TYPES.includes(raw.type) ? raw.type : 'note',
      status: ['running', 'completed', 'failed'].includes(raw.status) ? raw.status : 'completed',
      summary: short(raw.summary) || '推进记录',
      result: long(raw.result),
      startedAt,
      endedAt: Number.isFinite(raw.endedAt) ? raw.endedAt : null,
      actor: raw.actor === 'agent' ? 'agent' : 'user',
      artifacts: Array.isArray(raw.artifacts) ? raw.artifacts.map(normalizeArtifact).filter(Boolean).slice(0, 12) : [],
    }
  }).filter(Boolean)
}

/** A running badge must never survive a user pause/archive/manual decision. */
export function reconcileRuns(items, runs) {
  const unavailable = new Set(items.filter(item => item.kind === 'idea' && (item.done === true || item.status !== 'active' || item.autonomy === 'manual')).map(item => item.id))
  return runs.map(run => run.status === 'running' && unavailable.has(run.ideaId)
    ? { ...run, status: 'failed', endedAt: Date.now(), result: 'Idea 已暂停、归档、等待决策或改为不自动领取，本次运行失效。' }
    : run)
}

function countsOf(items) {
  const counts = { inbox: 0, active: 0, waiting: 0, paused: 0, blocked: 0, archived: 0, product: 0 }
  for (const item of items) {
    if (item.status in counts) counts[item.status] += 1
    if (item.stage === 'product' && item.status !== 'archived') counts.product += 1
  }
  return counts
}

function queueItems(items) {
  const rank = { high: 0, normal: 1, low: 2 }
  return items.filter(item => item.status === 'active' || item.status === 'inbox').sort((left, right) => {
    if (left.status !== right.status) return left.status === 'active' ? -1 : 1
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
    if (left.priority !== right.priority) return rank[left.priority] - rank[right.priority]
    const leftReview = left.reviewAt || '9999-12-31'
    const rightReview = right.reviewAt || '9999-12-31'
    if (leftReview !== rightReview) return leftReview < rightReview ? -1 : 1
    return left.order - right.order
  })
}

function makeRun(ideaId, type, summary, actor, status = 'completed') {
  const now = Date.now()
  return {
    id: randomUUID(), ideaId, type, status, summary: short(summary) || '推进记录', result: '',
    startedAt: now, endedAt: status === 'running' ? null : now, actor, artifacts: [],
  }
}

function withRun(document, run) {
  return { ...document, runs: [run, ...document.runs].slice(0, MAX_RUNS) }
}

function replaceIdea(document, id, update) {
  const items = document.items.slice()
  const index = items.findIndex(item => item.id === id && item.kind === 'idea')
  if (index < 0) throw new Error(`没有找到 Idea ${String(id)}`)
  const current = items[index]
  const next = { ...current, ...update, progressAt: Date.now() }
  items[index] = next
  return { document: { ...document, items }, current, next }
}

/** Page-only operations. Agent tools intentionally do not expose these gates. */
function applyUserOp(document, op) {
  if (op.action === 'update') {
    if (op.expectedVersion !== undefined) {
      const current = document.items.find(item => item.id === op.id && item.kind === 'idea')
      const actualVersion = current?.progressAt ?? null
      const expectedVersion = op.expectedVersion ?? null
      if (!current || actualVersion !== expectedVersion) {
        const error = new Error('Idea 已被其他推进更新，请载入最新内容后再保存')
        error.code = 'IDEA_CONFLICT'
        throw error
      }
    }
    const update = {}
    if (op.text !== undefined) {
      const text = short(op.text)
      if (text === '') throw new Error('Idea 标题不能为空')
      update.text = text
    }
    for (const key of ['hypothesis', 'uncertainty', 'analysis']) {
      if (op[key] !== undefined) update[key] = long(op[key])
    }
    for (const key of ['nextAction', 'decisionRequest']) {
      if (op[key] !== undefined) update[key] = key === 'nextAction' ? short(op[key]) : long(op[key])
    }
    if (op.reviewAt !== undefined) update.reviewAt = isDate(op.reviewAt) ? op.reviewAt : null
    if (op.priority !== undefined && PRIORITIES.includes(op.priority)) update.priority = op.priority
    if (op.autonomy !== undefined && AUTONOMY.includes(op.autonomy)) update.autonomy = op.autonomy
    return replaceIdea(document, op.id, update).document
  }
  if (op.action === 'note') {
    const summary = short(op.summary)
    if (summary === '') throw new Error('推进摘要不能为空')
    const changed = replaceIdea(document, op.id, { lastResult: long(op.result) || summary })
    const run = { ...makeRun(op.id, 'note', summary, 'user'), result: long(op.result) }
    return withRun(changed.document, run)
  }
  const transitions = {
    start: { stage: 'incubation', status: 'active', done: false, doneAt: null, decisionRequest: '', archiveReason: '' },
    pause: { status: 'paused' },
    resume: { status: 'active', done: false, doneAt: null, archiveReason: '' },
    resolve: { status: 'active', decisionRequest: '', archiveReason: '' },
    archive: { status: 'archived', done: true, doneAt: Date.now(), archiveReason: short(op.reason) || '用户归档' },
    restore: { status: 'inbox', done: false, doneAt: null, archiveReason: '' },
    product: { stage: 'product', status: 'active', decisionRequest: '', archiveReason: '' },
  }
  const update = transitions[op.action]
  if (update === undefined) throw new Error(`未知操作 ${String(op.action)}`)
  if (op.action === 'resolve' && op.nextAction !== undefined) update.nextAction = short(op.nextAction)
  const changed = replaceIdea(document, op.id, update)
  const labels = {
    start: '批准进入孵化', pause: '暂停推进', resume: '恢复推进', resolve: '处理决策并继续',
    archive: '归档 Idea', restore: '恢复到收集箱', product: '批准进入产品化',
  }
  const result = short(op.note || op.reason)
  const run = { ...makeRun(op.id, 'decision', labels[op.action], 'user'), result }
  return withRun(changed.document, run)
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(payload))
}

function readJsonBody(req) {
  return new Promise(resolve => {
    let body = ''
    let settled = false
    const finish = value => { if (!settled) { settled = true; resolve(value) } }
    req.setEncoding('utf8')
    req.on('data', chunk => {
      body += chunk
      if (body.length > MAX_BODY) { finish(undefined); req.destroy() }
    })
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body)
        finish(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined)
      } catch { finish(undefined) }
    })
    req.on('error', () => finish(undefined))
  })
}

function publicIdea(item) {
  return {
    id: item.id, text: item.text, stage: item.stage, status: item.status,
    hypothesis: item.hypothesis, uncertainty: item.uncertainty, analysis: item.analysis,
    lastResult: item.lastResult, nextAction: item.nextAction, decisionRequest: item.decisionRequest,
    reviewAt: item.reviewAt, priority: item.priority, autonomy: item.autonomy,
    archiveReason: item.archiveReason, progressAt: item.progressAt, createdAt: item.createdAt,
    pinned: item.pinned, order: item.order,
  }
}

function stateOf(document, today) {
  const items = document.items.filter(item => item.kind === 'idea').map(publicIdea)
  return {
    ok: true, items, runs: document.runs, counts: countsOf(items), queue: queueItems(items).map(item => item.id),
    automation: normalizeAutomation(document.automation), today,
  }
}

function toolIdea(item) {
  if (item == null) return null
  return {
    id: item.id, text: item.text, stage: item.stage, status: item.status,
    hypothesis: item.hypothesis, uncertainty: item.uncertainty, analysis: item.analysis,
    lastResult: item.lastResult, nextAction: item.nextAction, decisionRequest: item.decisionRequest,
    reviewAt: item.reviewAt, priority: item.priority, autonomy: item.autonomy,
  }
}

function createTool(adapters) {
  const { readDocument, mutateDocument } = adapters
  return {
    name: 'idea_workbench',
    description:
      'Advance the user\'s ideas in the 「推进台」. Use list to inspect the portfolio, next to atomically claim the highest-priority next action, get for full evidence and run history, and report to write back findings, artifacts, the next action, or a decision request. '
      + 'Research and local prototypes may proceed within the idea autonomy field. Never approve productization, publishing, payment, external communication, or launch: set status waiting and decisionRequest instead. Paused and archived ideas are not queued.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'get', 'next', 'report'] },
        id: { type: 'string', description: 'Idea id for get/report.' },
        runId: { type: 'string', description: 'Running run id returned by next.' },
        includeArchived: { type: 'boolean' },
        summary: { type: 'string', description: 'Short description of work performed.' },
        result: { type: 'string', description: 'Evidence, conclusions, limitations, and what changed.' },
        hypothesis: { type: 'string' }, uncertainty: { type: 'string' }, analysis: { type: 'string' },
        nextAction: { type: 'string' }, decisionRequest: { type: 'string' },
        reviewAt: { type: 'string', description: 'YYYY-MM-DD or empty to clear.' },
        status: { type: 'string', enum: ['inbox', 'active', 'waiting', 'blocked'] },
        type: { type: 'string', enum: RUN_TYPES },
        artifacts: { type: 'array', items: { type: 'string' }, description: 'Relevant local paths or URLs.' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render(_args, value) {
        const lines = [value.message]
        for (const item of value.items || []) {
          lines.push(`- ${item.id} [${item.stage}/${item.status}] ${item.text}`)
          if (item.nextAction) lines.push(`  下一动作：${item.nextAction}`)
          if (item.decisionRequest) lines.push(`  待决策：${item.decisionRequest}`)
        }
        if (value.item) {
          lines.push(`Idea ${value.item.id}: ${value.item.text}`, `阶段：${value.item.stage} / ${value.item.status}`)
          if (value.item.hypothesis) lines.push(`价值假设：${value.item.hypothesis}`)
          if (value.item.uncertainty) lines.push(`关键不确定性：${value.item.uncertainty}`)
          if (value.item.nextAction) lines.push(`下一动作：${value.item.nextAction}`)
          if (value.item.decisionRequest) lines.push(`待我决策：${value.item.decisionRequest}`)
        }
        if (value.run) lines.push(`Run ${value.run.id} [${value.run.status}] ${value.run.summary}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const action = args.action
      if (action === 'list' || action === 'get') {
        const document = await readDocument()
        const ideas = document.items.filter(item => item.kind === 'idea')
        if (action === 'get') {
          const item = ideas.find(item => item.id === args.id)
          if (!item) throw new Error('get 需要有效的 Idea id')
          const runs = document.runs.filter(run => run.ideaId === item.id).slice(0, 50)
          return { action, message: `已读取 Idea：${item.text}`, item: toolIdea(item), items: [], runs, run: null, counts: countsOf(ideas) }
        }
        const items = (args.includeArchived === true ? ideas : ideas.filter(item => item.status !== 'archived'))
          .slice(0, 100).map(toolIdea)
        return { action, message: `${items.length} 个 Idea`, items, item: null, run: null, runs: [], counts: countsOf(ideas) }
      }
      if (action === 'next') {
        let selected = null
        let run = null
        await mutateDocument(document => {
          const ideas = document.items.filter(item => item.kind === 'idea')
          const running = document.runs.find(candidate => candidate.status === 'running' && ideas.some(item => item.id === candidate.ideaId))
          if (running) {
            const owner = ideas.find(item => item.id === running.ideaId)
            if (owner.status === 'active' && owner.autonomy !== 'manual') {
              run = running
              selected = owner
              return document
            }
            /* A user pause/archive/manual decision invalidates the outstanding run. */
            document = { ...document, runs: document.runs.map(candidate => candidate.id === running.id ? { ...candidate, status: 'failed', endedAt: Date.now(), result: 'Idea 已暂停、归档、等待决策或改为不自动领取，本次运行失效。' } : candidate) }
          }
          const candidates = queueItems(ideas.filter(item => item.autonomy !== 'manual'))
          if (candidates.length === 0) return document
          const activeCount = ideas.filter(item => item.status === 'active').length
          const idea = candidates.find(item => item.status === 'active') || (activeCount < 2 ? candidates[0] : null)
          if (!idea) return document
          selected = idea
          const type = idea.stage === 'idea' ? 'assessment' : idea.stage === 'incubation' ? 'prototype' : 'validation'
          const summary = idea.nextAction || (type === 'assessment' ? '完成 Idea 评估并给出是否孵化的建议' : '执行当前下一动作并记录证据')
          run = makeRun(idea.id, type, summary, 'agent', 'running')
          const changed = replaceIdea(document, idea.id, { status: 'active' })
          selected = changed.next
          return withRun(changed.document, run)
        })
        if (!selected) return { action, message: '当前没有可自动领取的 Idea；可能都在等待决策、暂停或已有任务运行。', items: [], item: null, run: null, runs: [], counts: {} }
        return { action, message: `已领取：${run.summary}`, items: [], item: toolIdea(selected), run, runs: [], counts: {} }
      }
      if (action !== 'report') throw new Error(`未知 action ${String(action)}`)
      let item = null
      let completedRun = null
      await mutateDocument(document => {
        const found = document.items.find(candidate => candidate.id === args.id && candidate.kind === 'idea')
        if (!found) throw new Error('report 需要有效的 Idea id')
        if (found.status === 'paused' || found.status === 'archived') throw new Error('Idea 已暂停或归档，Agent 不能覆盖用户决定')
        if (found.status === 'waiting' && args.status !== undefined && args.status !== 'waiting') throw new Error('待我决策只能由用户处理，Agent 不能自行恢复或改为受阻')
        if (args.runId && (found.status !== 'active' || found.autonomy === 'manual')) throw new Error('当前运行已因 Idea 状态或自动工作范围变化而失效')
        const update = {}
        for (const key of ['hypothesis', 'uncertainty', 'analysis']) {
          if (args[key] !== undefined) update[key] = long(args[key])
        }
        if (args.nextAction !== undefined) update.nextAction = short(args.nextAction)
        if (args.decisionRequest !== undefined) update.decisionRequest = long(args.decisionRequest)
        if (args.reviewAt !== undefined) update.reviewAt = isDate(args.reviewAt) ? args.reviewAt : null
        if (args.status !== undefined) {
          if (!['inbox', 'active', 'waiting', 'blocked'].includes(args.status)) throw new Error('Agent 不能修改为该状态')
          update.status = args.status
        }
        const result = long(args.result)
        const summary = short(args.summary) || '记录一次推进'
        update.lastResult = result || summary
        if (update.status === 'waiting' && !update.decisionRequest && !found.decisionRequest) {
          update.decisionRequest = '请审阅最近结论，决定继续、调整方向还是停止。'
        }
        if (update.status === 'active' || update.status === 'inbox') update.decisionRequest = ''
        const changed = replaceIdea(document, found.id, update)
        let nextDocument = changed.document
        const runIndex = args.runId ? nextDocument.runs.findIndex(run => run.id === args.runId && run.ideaId === found.id && run.status === 'running') : -1
        if (args.runId && runIndex < 0) throw new Error('Run 已结束或失效，请重新读取 Idea 后再写回')
        const artifacts = Array.isArray(args.artifacts) ? args.artifacts.map(normalizeArtifact).filter(Boolean).slice(0, 12) : []
        if (runIndex >= 0) {
          const runs = nextDocument.runs.slice()
          completedRun = { ...runs[runIndex], status: args.status === 'blocked' ? 'failed' : 'completed', summary, result, endedAt: Date.now(), artifacts }
          runs[runIndex] = completedRun
          nextDocument = { ...nextDocument, runs }
        } else {
          completedRun = { ...makeRun(found.id, RUN_TYPES.includes(args.type) ? args.type : 'note', summary, 'agent'), status: args.status === 'blocked' ? 'failed' : 'completed', result, artifacts }
          nextDocument = withRun(nextDocument, completedRun)
        }
        item = nextDocument.items.find(candidate => candidate.id === found.id)
        return nextDocument
      })
      return { action, message: `已写回推进结果：${item.text}`, items: [], item: toolIdea(item), run: completedRun, runs: [], counts: {} }
    },
  }
}

const AUTOMATION_PROMPT = `你是个人 Idea 推进 Worker。每轮最多推进一项，不处理其他工作。
1. 调用 idea_workbench 的 next，领取系统选择的 Idea 与运行中的 Run；若返回没有可领取项，简短说明后结束。
2. 只执行该 Idea 的下一动作。autonomy=research 时仅做调研、分析和小型文档；autonomy=prototype 时还可在工作区制作和测试本地 Demo。不得修改其他 Idea。
3. 完成后调用 idea_workbench 的 report，使用原 runId 写回 summary、result、analysis、nextAction、reviewAt 和 artifacts。结论必须区分事实、推测与限制。
4. 需要用户选择方向、进入产品化、付费、对外沟通、发布或上线时，保持 report.status=waiting 并写清 decisionRequest；普通可继续工作使用 active，受阻使用 blocked。
5. 不得自行批准阶段升级，不得创建或修改任何计划任务。`

export function applyWorkbench(ctx, adapters) {
  const { readDocument, mutateDocument, localDate } = adapters
  async function configureAutomation(payload) {
    const current = await readDocument()
    const previous = normalizeAutomation(current.automation)
    const runNow = payload.action === 'runNow'
    /* A one-off run never changes the user's recurring-automation choice. */
    const enabled = runNow ? previous.enabled : payload.enabled === true
    const requested = Number(payload.everyMinutes)
    const everyMinutes = Number.isFinite(requested) ? Math.max(30, Math.min(10080, Math.round(requested))) : previous.everyMinutes
    const timing = { kind: 'every', every_seconds: everyMinutes * 60 }
    let scheduleId = previous.scheduleId
    if (enabled || runNow) {
      if (scheduleId !== '') {
        const result = await ctx.schedule.edit({ id: scheduleId, action: 'update', patch: { active: true, timing, prompt: AUTOMATION_PROMPT } })
        if (result.code === 'schedule_not_found') scheduleId = ''
      }
      if (scheduleId === '') {
        const task = await ctx.schedule.create({ title: '自动推进个人 Idea', prompt: AUTOMATION_PROMPT, timing, target: { kind: 'new_once' } })
        scheduleId = task.id
      }
    } else if (scheduleId !== '') {
      await ctx.schedule.edit({ id: scheduleId, action: 'update', patch: { active: false } })
    }
    const document = await mutateDocument(latest => ({ ...latest, automation: { enabled, scheduleId, everyMinutes } }))
    if (runNow && scheduleId !== '') {
      try {
        const result = await ctx.schedule.run({ id: scheduleId })
        if (result.code === 'schedule_not_found') throw new Error('本轮推进未能投递：schedule_not_found')
      } finally {
        if (!enabled) await ctx.schedule.edit({ id: scheduleId, action: 'update', patch: { active: false } })
      }
    }
    return document
  }
  const handler = (req, res) => {
    const pathname = (typeof req.url === 'string' ? req.url : '').split('?', 1)[0]
    if (pathname === `${ROUTE}/state`) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { sendJson(res, 405, { ok: false, error: 'GET required' }); return }
      void readDocument().then(document => sendJson(res, 200, stateOf(document, localDate()))).catch(error => sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : '读取推进台失败' }))
      return
    }
    if (pathname === `${ROUTE}/op`) {
      if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST required' }); return }
      void readJsonBody(req).then(async payload => {
        const automatic = payload?.action === 'automation' || payload?.action === 'runNow'
        if (payload === undefined || (!automatic && !USER_OPS.includes(payload.action))) { sendJson(res, 400, { ok: false, error: '需要一个合法的推进操作' }); return }
        try {
          const document = automatic ? await configureAutomation(payload) : await mutateDocument(current => applyUserOp(current, payload))
          sendJson(res, 200, stateOf(document, localDate()))
        } catch (error) {
          const conflict = error?.code === 'IDEA_CONFLICT'
          sendJson(res, conflict ? 409 : 400, { ok: false, error: error instanceof Error ? error.message : '操作失败', conflict })
        }
      })
      return
    }
    sendJson(res, 404, { ok: false, error: 'not found' })
  }
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE, handler }), 'todo-panel: workbench routes')
  ctx.effect(() => ctx.tools.register(createTool(adapters)), 'todo-panel: idea_workbench tool')
  ctx.effect(() => {
    void readDocument().then(document => {
      const automation = normalizeAutomation(document.automation)
      if (automation.enabled && automation.scheduleId) {
        return ctx.schedule.edit({ id: automation.scheduleId, action: 'update', patch: { active: true } })
      }
      return undefined
    }).catch(() => {})
    return () => {
      void readDocument().then(document => {
        const automation = normalizeAutomation(document.automation)
        if (automation.scheduleId) return ctx.schedule.edit({ id: automation.scheduleId, action: 'update', patch: { active: false } })
        return undefined
      }).catch(() => {})
    }
  }, 'todo-panel: pause owned automation on unload')
}

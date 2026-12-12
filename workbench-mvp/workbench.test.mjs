import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { applyWorkbench, normalizeAutomation, normalizeProgress, reconcileRuns } from './plugin/workbench.js'

function idea(id, status, extra = {}) {
  return {
    id, text: `Idea ${id}`, kind: 'idea', done: status === 'archived', doneAt: null,
    createdAt: 1, due: null, pinned: false, order: Number(id) || 0,
    stage: 'idea', status, hypothesis: '', uncertainty: '', analysis: '', lastResult: '',
    nextAction: '', decisionRequest: '', reviewAt: null, priority: 'normal', autonomy: 'research',
    archiveReason: '', progressAt: null, ...extra,
  }
}

function setup(initialItems = [idea('1', 'inbox')]) {
  let document = { items: initialItems, runs: [], automation: normalizeAutomation(null) }
  let handler
  let tool
  const schedules = []
  const ctx = {
    webServer: { register(registration) { handler = registration.handler; return () => {} } },
    tools: { register(registration) { tool = registration; return () => {} } },
    effect(owner) { return owner() },
    schedule: {
      async create(request) { const task = { id: `schedule-${schedules.length + 1}`, ...request, status: 'active' }; schedules.push(task); return task },
      async edit(request) {
        const task = schedules.find(item => item.id === request.id)
        if (!task) return { id: request.id, code: 'schedule_not_found' }
        Object.assign(task, request.patch)
        if (request.patch.active !== undefined) task.status = request.patch.active ? 'active' : 'paused'
        return task
      },
      async run(request) { const task = schedules.find(item => item.id === request.id); if (!task) return { id: request.id, code: 'schedule_not_found' }; task.runs = (task.runs || 0) + 1; return task },
    },
  }
  const adapters = {
    async readDocument() { return structuredClone(document) },
    async mutateDocument(mutator) {
      document = await mutator(structuredClone(document))
      document = { ...document, runs: reconcileRuns(document.items, document.runs) }
      return structuredClone(document)
    },
    localDate() { return '2026-11-29' },
  }
  applyWorkbench(ctx, adapters)
  async function request(path, payload) {
    const req = new EventEmitter()
    req.method = payload === undefined ? 'GET' : 'POST'
    req.url = path
    req.setEncoding = () => {}
    req.destroy = () => {}
    return new Promise((resolve, reject) => {
      const res = {
        writeHead(status) { this.status = status },
        end(body) { try { resolve({ status: this.status, body: JSON.parse(body) }) } catch (error) { reject(error) } },
      }
      handler(req, res)
      if (payload !== undefined) queueMicrotask(() => { req.emit('data', JSON.stringify(payload)); req.emit('end') })
    })
  }
  return { tool, request, schedules, document: () => document }
}

test('v2 ideas receive safe workbench defaults', () => {
  const value = normalizeProgress({ done: false })
  assert.equal(value.stage, 'idea')
  assert.equal(value.status, 'inbox')
  assert.equal(value.autonomy, 'research')
  assert.equal(normalizeProgress({ done: true }).status, 'archived')
  assert.equal(normalizeProgress({ done: true, status: 'active' }).status, 'archived')
})

test('agent atomically claims one idea and writes evidence back', async () => {
  const app = setup([
    idea('1', 'inbox'), idea('2', 'active', { priority: 'high', nextAction: '验证关键交互' }),
    idea('3', 'paused'), idea('4', 'waiting'), idea('5', 'archived'), idea('6', 'inbox', { autonomy: 'manual' }),
  ])
  const claimed = await app.tool.execute({ action: 'next' })
  assert.equal(claimed.item.id, '2')
  assert.equal(claimed.run.status, 'running')
  const again = await app.tool.execute({ action: 'next' })
  assert.equal(again.run.id, claimed.run.id)
  const reported = await app.tool.execute({
    action: 'report', id: '2', runId: claimed.run.id, summary: '完成交互验证', result: '本地流程通过',
    analysis: '证据：已完成一次实际操作。', nextAction: '等待用户试用', status: 'waiting', decisionRequest: '是否进入产品化？',
  })
  assert.equal(reported.item.status, 'waiting')
  assert.equal(reported.run.status, 'completed')
  assert.equal(app.document().runs.length, 1)
  const next = await app.tool.execute({ action: 'next' })
  assert.equal(next.item.id, '1')
})

test('page-only gates control incubation, pause, archive and productization', async () => {
  const app = setup()
  let response = await app.request('/dsh-workbench/op', { action: 'start', id: '1', note: '批准 MVP' })
  assert.equal(response.body.items[0].stage, 'incubation')
  assert.equal(response.body.items[0].status, 'active')
  response = await app.request('/dsh-workbench/op', { action: 'pause', id: '1' })
  assert.equal(response.body.items[0].status, 'paused')
  response = await app.request('/dsh-workbench/op', { action: 'product', id: '1' })
  assert.equal(response.body.items[0].stage, 'product')
  response = await app.request('/dsh-workbench/op', { action: 'archive', id: '1', reason: '证据不足' })
  assert.equal(response.body.items[0].status, 'archived')
  assert.equal(app.document().items[0].done, true)
  assert.equal(app.document().runs.length, 4)
})

test('automation is opt-in and runNow reuses one owned schedule', async () => {
  const app = setup()
  let response = await app.request('/dsh-workbench/op', { action: 'automation', enabled: true, everyMinutes: 60 })
  assert.equal(response.body.automation.enabled, true)
  assert.equal(app.schedules.length, 1)
  assert.equal(app.schedules[0].target.kind, 'new_once')
  response = await app.request('/dsh-workbench/op', { action: 'runNow', everyMinutes: 60 })
  assert.equal(app.schedules.length, 1)
  assert.equal(app.schedules[0].runs, 1)
  assert.equal(app.schedules[0].status, 'active')
  response = await app.request('/dsh-workbench/op', { action: 'automation', enabled: false })
  assert.equal(response.body.automation.enabled, false)
  assert.equal(app.schedules[0].status, 'paused')
})

test('one-off advance does not enable recurring automation', async () => {
  const app = setup()
  const response = await app.request('/dsh-workbench/op', { action: 'runNow', everyMinutes: 1440 })
  assert.equal(response.body.automation.enabled, false)
  assert.equal(app.schedules.length, 1)
  assert.equal(app.schedules[0].runs, 1)
  assert.equal(app.schedules[0].status, 'paused')
})

test('user pause invalidates a running claim and agent cannot overwrite the decision', async () => {
  const app = setup([idea('1', 'active', { nextAction: '调研' })])
  const claimed = await app.tool.execute({ action: 'next' })
  await app.request('/dsh-workbench/op', { action: 'pause', id: '1' })
  assert.equal(app.document().runs.find(run => run.id === claimed.run.id).status, 'failed')
  await assert.rejects(() => app.tool.execute({ action: 'report', id: '1', runId: claimed.run.id, status: 'active', summary: '迟到写回' }), /暂停或归档/)
  assert.equal(app.document().items[0].status, 'paused')
  const next = await app.tool.execute({ action: 'next' })
  assert.equal(next.item, null)
  assert.equal(app.document().runs.find(run => run.id === claimed.run.id).status, 'failed')
})

test('only the user can resolve a waiting decision', async () => {
  const app = setup([idea('1', 'waiting', { decisionRequest: '选择方向' })])
  await assert.rejects(() => app.tool.execute({ action: 'report', id: '1', status: 'active', summary: '自行恢复' }), /只能由用户处理/)
  await assert.rejects(() => app.tool.execute({ action: 'report', id: '1', status: 'blocked', summary: '绕过决策' }), /只能由用户处理/)
  assert.equal(app.document().items[0].status, 'waiting')
})

test('Host rejects a stale form save even before the client reloads', async () => {
  const app = setup()
  let response = await app.request('/dsh-workbench/op', { action: 'update', id: '1', expectedVersion: null, analysis: '本地初始版本' })
  const staleVersion = response.body.items[0].progressAt
  await new Promise(resolve => setTimeout(resolve, 5))
  response = await app.request('/dsh-workbench/op', { action: 'update', id: '1', analysis: 'AI 新证据' })
  const freshVersion = response.body.items[0].progressAt
  assert.notEqual(staleVersion, freshVersion)
  response = await app.request('/dsh-workbench/op', { action: 'update', id: '1', expectedVersion: staleVersion, analysis: '过期表单覆盖' })
  assert.equal(response.status, 409)
  assert.equal(response.body.conflict, true)
  assert.equal(app.document().items[0].analysis, 'AI 新证据')
})

test('409 recovery reloads the fresh version and allows the next save', async () => {
  const app = setup()
  let response = await app.request('/dsh-workbench/op', { action: 'update', id: '1', expectedVersion: null, analysis: '本地初始版本' })
  const staleVersion = response.body.items[0].progressAt
  await new Promise(resolve => setTimeout(resolve, 5))
  await app.request('/dsh-workbench/op', { action: 'update', id: '1', analysis: 'AI 新证据' })
  response = await app.request('/dsh-workbench/op', { action: 'update', id: '1', expectedVersion: staleVersion, analysis: '过期覆盖' })
  assert.equal(response.status, 409)
  const latest = await app.request('/dsh-workbench/state')
  const freshVersion = latest.body.items[0].progressAt
  assert.notEqual(freshVersion, staleVersion)
  response = await app.request('/dsh-workbench/op', { action: 'update', id: '1', expectedVersion: freshVersion, analysis: '基于最新内容重新编辑' })
  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.equal(app.document().items[0].analysis, '基于最新内容重新编辑')
})

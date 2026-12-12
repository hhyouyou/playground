import test from 'node:test'
import assert from 'node:assert/strict'

let moduleDefinition
globalThis.window = {
  __ModuleLoader__: {
    load(definition) { moduleDefinition = definition },
  },
}
await import('./plugin/client.js')

test('client registers localized list and workbench sidebar pages', () => {
  assert.equal(moduleDefinition.id, '@local/dsh-todo-panel')
  const React = { createElement() { return null } }
  const plugin = moduleDefinition.factory(name => name === 'react' ? React : (() => { throw new Error(`Unexpected module ${name}`) })())
  const locales = []
  const registrations = []
  const ctx = {
    locale: {
      register(namespace, dictionaries) { locales.push({ namespace, dictionaries }); return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(_owner, register) { return register() },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
    effect(owner) { return owner() },
  }
  plugin.apply(ctx)
  assert.deepEqual(locales.map(item => item.namespace), ['todo.panel', 'todo.workbench'])
  for (const { dictionaries } of locales) {
    assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  }
  const sidebar = registrations.filter(item => item.options.name === 'sidebar.panellist')
  const main = registrations.filter(item => item.options.name === 'main')
  assert.deepEqual(sidebar.map(item => item.options.id), ['todo', 'idea-workbench'])
  assert.deepEqual(main.map(item => item.options.key), ['todo', 'idea-workbench'])
})

test('ocean workbench renders loaded decision, menus, automation and settings branches', () => {
  const item = {
    id: 'idea1', text: '产品推进工作台', stage: 'incubation', status: 'waiting', hypothesis: '价值假设',
    uncertainty: '关键不确定性', analysis: '评估证据', lastResult: '最近结论', nextAction: '体验并确认',
    decisionRequest: '是否继续验证？', reviewAt: '2026-12-02', priority: 'high', autonomy: 'prototype', progressAt: 1,
  }
  const data = {
    items: [item], runs: [{ id: 'run1', ideaId: 'idea1', status: 'completed', summary: '完成验证', result: '证据', startedAt: 1,
      artifacts: [{ label: '实验记录', path: 'C:/experiment.md' }, { label: '报告', path: 'https://example.com/report' }] }],
    counts: { waiting: 1 }, queue: [], automation: { enabled: true, everyMinutes: 1440 },
  }
  const overrides = {
    0: data, 1: 'ready', 3: 'waiting', 4: 'settings', 5: 'idea1',
    6: { text: item.text, hypothesis: item.hypothesis, uncertainty: item.uncertainty, analysis: item.analysis,
      nextAction: item.nextAction, reviewAt: item.reviewAt, priority: item.priority, autonomy: item.autonomy },
    7: true, 8: true, 9: true, 10: true, 11: '新 Idea', 12: '调整后的动作', 14: true, 15: 1, 16: true, 17: '已保存',
  }
  let hook = 0
  const mutations = []
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: { ...(props || {}), children } } },
    useState(initial) { const index = hook++; return [Object.hasOwn(overrides, index) ? overrides[index] : initial, value => mutations.push([index, value])] },
    useEffect() {}, useCallback(fn) { return fn }, useMemo(fn) { return fn() }, useRef() { return { current: 'idea1' } },
  }
  const plugin = moduleDefinition.factory(name => name === 'react' ? React : (() => { throw new Error(`Unexpected module ${name}`) })())
  let Workbench
  const ctx = {
    locale: { register() { return () => {} }, bind() { return key => key } },
    slots: {
      inject(_owner, register) { return register() },
      register(options, component) { if (options.name === 'main' && options.key === 'idea-workbench') Workbench = component; return () => {} },
    },
    effect(owner) { return owner() },
  }
  plugin.apply(ctx)
  const tree = Workbench({ t: key => key })
  const classes = new Set()
  let nodes = 0
  function visit(value) {
    if (Array.isArray(value)) { value.forEach(visit); return }
    if (value === null || value === undefined || typeof value !== 'object') return
    nodes += 1
    if (value.props?.className) classes.add(value.props.className)
    visit(value.props?.children)
  }
  visit(tree)
  assert.ok(nodes > 80)
  for (const name of ['iw-decision', 'iw-menu', 'iw-auto-panel', 'iw-capture-row', 'iw-form', 'iw-conflict']) {
    assert.ok(classes.has(name), `Expected ${name} to render`)
  }
  let inboxButton
  function findInbox(value) {
    if (Array.isArray(value)) { value.forEach(findInbox); return }
    if (value === null || value === undefined || typeof value !== 'object') return
    if (value.props?.className === 'iw-nav-btn' && value.props.children.includes('nav.inbox')) inboxButton = value
    findInbox(value.props?.children)
  }
  findInbox(tree)
  assert.ok(inboxButton)
  globalThis.window.confirm = () => true
  inboxButton.props.onClick()
  for (const expected of [[3, 'inbox'], [5, null], [6, null], [10, false], [12, ''], [14, false], [16, false]]) {
    assert.deepEqual(mutations.find(([index]) => index === expected[0]), expected)
  }
})

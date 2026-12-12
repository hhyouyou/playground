/**
 * Client half of the Personal list bundle.
 *
 * One sidebar entry (the `sidebar.panellist` list slot) and one page (the
 * layout's `main` slot, addressed by the same id). The page is a single quiet
 * column: capture on top, the list below, finished entries folded away. Both
 * halves of the plugin read and write the same Host-side JSON file, so the page
 * and the agent never disagree about what is on the list.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-todo-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Client locale namespace owning this plugin's copy. */
    const NS = 'todo.panel'
    /** Panel id shared by the sidebar entry and the main-panel occupant. */
    const PANEL_ID = 'todo'
    const WORKBENCH_PANEL_ID = 'idea-workbench'
    const WB_NS = 'todo.workbench'
    const WB_STATE_URL = '/dsh-workbench/state'
    const WB_OP_URL = '/dsh-workbench/op'
    /** Host route serving the whole list. */
    const STATE_URL = '/dsh-todo/state'
    /** Host route applying one mutation. */
    const OP_URL = '/dsh-todo/op'
    /** Host route serving the list as a Markdown download. */
    const EXPORT_URL = '/dsh-todo/export'
    /** Longest accepted line, matching the Host's own bound. */
    const MAX_TEXT = 500

    /** Simplified Chinese dictionary (the key-set source of truth). */
    const ZH = {
      'panel.title': '清单',
      'title': '清单',
      'subtitle': '待办 {todo} · 想法 {idea}',
      'subtitle.done': '待办 {todo} · 想法 {idea} · 已完成 {done}',
      'capture.todo': '待办',
      'capture.idea': '想法',
      'capture.label': '记为',
      'capture.placeholder': '记一条，回车保存',
      'capture.submit': '添加',
      'filter.all': '全部',
      'filter.todo': '待办',
      'filter.idea': '想法',
      'filter.withCount': '{name} {count}',
      'search.placeholder': '搜索',
      'row.check': '标记为完成',
      'row.uncheck': '取消完成',
      'row.delete': '删除',
      'row.edit': '编辑',
      'row.editLabel': '编辑内容',
      'row.idea': '想法',
      'row.pin': '置顶',
      'row.unpin': '取消置顶',
      'row.due': '到期日',
      'group.pinned': '置顶',
      'group.overdue': '逾期',
      'group.today': '今天',
      'group.later': '以后',
      'group.none': '无日期',
      'due.today': '今天',
      'due.tomorrow': '明天',
      'due.overdue': '逾期',
      'due.date': '{month}月{day}日',
      'head.export': '导出',
      'head.exportHint': '下载为 Markdown，只导出、不回写',
      'export.failed': '导出失败',
      'done.toggle': '已完成 {count}',
      'done.hide': '收起已完成',
      'done.clear': '清除已完成',
      'empty.title': '还没有条目',
      'empty.hint': '在上面写一句，回车就记下了 —— 待办或想法都行。',
      'empty.allDone': '都做完了 —— 想起什么就写在上面。',
      'empty.search': '没有匹配的条目',
      'empty.filter': '这一栏还没有条目',
      'state.loading': '正在读取清单…',
      'state.retry': '重新读取',
      'banner.close': '关闭',
      'foot.storage': '保存在 {path} · 只在本机，可以直接编辑这个文件',
    }

    /** English dictionary, key-identical to the Chinese source of truth. */
    const EN = {
      'panel.title': 'List',
      'title': 'List',
      'subtitle': '{todo} to do · {idea} ideas',
      'subtitle.done': '{todo} to do · {idea} ideas · {done} done',
      'capture.todo': 'Todo',
      'capture.idea': 'Idea',
      'capture.label': 'Save as',
      'capture.placeholder': 'One line, press Enter to keep it',
      'capture.submit': 'Add',
      'filter.all': 'All',
      'filter.todo': 'Todo',
      'filter.idea': 'Ideas',
      'filter.withCount': '{name} {count}',
      'search.placeholder': 'Search',
      'row.check': 'Mark as done',
      'row.uncheck': 'Mark as not done',
      'row.delete': 'Delete',
      'row.edit': 'Edit',
      'row.editLabel': 'Edit the entry',
      'row.idea': 'Idea',
      'row.pin': 'Pin',
      'row.unpin': 'Unpin',
      'row.due': 'Due date',
      'group.pinned': 'Pinned',
      'group.overdue': 'Overdue',
      'group.today': 'Today',
      'group.later': 'Later',
      'group.none': 'No date',
      'due.today': 'Today',
      'due.tomorrow': 'Tomorrow',
      'due.overdue': 'Overdue',
      'due.date': '{month}/{day}',
      'head.export': 'Export',
      'head.exportHint': 'Download as Markdown — export only, nothing is written back',
      'export.failed': 'Export failed',
      'done.toggle': 'Done · {count}',
      'done.hide': 'Hide done',
      'done.clear': 'Clear done',
      'empty.title': 'Nothing here yet',
      'empty.hint': 'Write one line above and press Enter — a todo or an idea, either works.',
      'empty.allDone': 'All done — add one above when something comes up.',
      'empty.search': 'Nothing matches that search',
      'empty.filter': 'Nothing in this tab yet',
      'state.loading': 'Reading the list…',
      'state.retry': 'Read again',
      'banner.close': 'Close',
      'foot.storage': 'Stored at {path} · this machine only, and the file is plain JSON',
    }

    /** Page styles: host theme tokens only, one accent, tabular numbers. */
    const CSS = `
.tp-page{display:block;width:100%;height:100%;min-height:0;box-sizing:border-box;overflow:auto;scrollbar-gutter:stable;--dsh-scrollbar-width:9px;--dsh-scrollbar-thumb-border:2px;--tp-line:color-mix(in srgb,var(--dsw-alias-label-primary) 12%,transparent);--tp-hair:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);padding:calc(var(--dsh-frame-top-clearance,0px) + 28px) 32px 56px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.tp-page :where(.tp-add,.tp-seg button,.tp-tab,.tp-check,.tp-act,.tp-due,.tp-date,.tp-export,.tp-done-toggle,.tp-clear):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.tp-inner{max-width:720px;margin:0 auto}
.tp-title{margin:0;font-size:20px;font-weight:500;letter-spacing:-.01em;line-height:28px}
.tp-sub{margin:4px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.tp-capture{display:flex;align-items:center;gap:8px;padding:6px;border:1px solid var(--tp-line);border-radius:14px;background:var(--dsw-alias-bg-layer-1);transition:border-color .15s ease}
.tp-capture:focus-within{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 60%,var(--tp-line))}
.tp-cap-label{flex:none;padding:0 2px 0 6px;font-size:12px;line-height:1;color:var(--dsw-alias-label-tertiary)}
.tp-seg{display:flex;flex:none;gap:2px;padding:2px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent)}
.tp-seg button{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;line-height:1;padding:6px 10px;border-radius:8px;cursor:pointer;transition:background .12s ease,color .12s ease}
.tp-seg button[aria-pressed="true"]{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:inset 0 0 0 1px var(--tp-line)}
.tp-input{flex:1;min-width:0;height:34px;border:0;outline:none;background:transparent;color:inherit;font:inherit;font-size:14px;padding:0 6px}
.tp-input::placeholder{color:var(--dsw-alias-label-tertiary)}
.tp-add{flex:none;border:0;border-radius:9px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);font:inherit;font-size:12.5px;line-height:1;padding:8px 12px;cursor:pointer}
.tp-add:disabled{background:color-mix(in srgb,var(--dsw-alias-label-primary) 12%,transparent);color:var(--dsw-alias-label-tertiary);cursor:default}
.tp-tools{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:18px 2px 8px}
.tp-tabs{display:flex;gap:16px}
.tp-tab{position:relative;white-space:nowrap;border:0;background:none;padding:0 0 7px;font:inherit;font-size:12.5px;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:color .12s ease}
.tp-tab:hover{color:var(--dsw-alias-label-secondary)}
.tp-tab[aria-current="true"]{color:var(--dsw-alias-label-primary)}
.tp-tab[aria-current="true"]::after{content:"";position:absolute;left:0;right:0;bottom:0;height:1.5px;border-radius:1px;background:var(--dsw-alias-brand-primary)}
.tp-search{flex:none;width:168px;height:28px;border:0;border-bottom:1px solid var(--tp-line);background:transparent;color:inherit;font:inherit;font-size:12.5px;padding:0 2px;outline:none;transition:border-color .15s ease}
.tp-search:focus{border-bottom-color:var(--dsw-alias-brand-primary)}
.tp-search::placeholder{color:var(--dsw-alias-label-tertiary)}
.tp-list{list-style:none;margin:0;padding:0}
.tp-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tp-check{flex:none;margin-top:1px;width:18px;height:18px;padding:0;border:1.5px solid var(--dsw-alias-border-l3);border-radius:50%;background:transparent;color:var(--dsw-alias-label-primary-foreground);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:border-color .12s ease,background .12s ease}
.tp-check:hover{border-color:var(--dsw-alias-brand-primary)}
.tp-check[aria-checked="true"]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary)}
.tp-text{flex:1;min-width:0;font-size:14px;line-height:1.55;word-break:break-word;cursor:text}
.tp-row[data-done="true"] .tp-text{color:var(--dsw-alias-label-tertiary);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--dsw-alias-label-primary) 30%,transparent)}
.tp-kind{flex:none;margin-top:2px;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-tertiary);border:1px solid var(--tp-line);border-radius:999px;padding:0 7px}
.tp-edit{flex:1;min-width:0;border:0;border-bottom:1px solid var(--dsw-alias-brand-primary);background:transparent;color:inherit;font:inherit;font-size:14px;line-height:1.55;padding:0 0 1px;outline:none}
.tp-done-wrap{margin-top:16px;border-top:1px solid var(--tp-hair);padding-top:6px}
.tp-done-bar{display:flex;align-items:center;justify-content:space-between;gap:12px}
.tp-done-toggle{border:0;background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:7px 8px;border-radius:8px;cursor:pointer;font-variant-numeric:tabular-nums}
.tp-done-toggle:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tp-clear{border:0;background:none;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;padding:7px 8px;border-radius:8px;cursor:pointer}
.tp-clear:hover{color:var(--dsw-alias-state-error-primary)}
.tp-empty{padding:38px 8px;font-size:13px;line-height:1.75;color:var(--dsw-alias-label-tertiary)}
.tp-empty b{display:block;font-weight:500;color:var(--dsw-alias-label-secondary);margin-bottom:3px}
.tp-banner{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:16px 0 0;padding:8px 10px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12.5px;line-height:1.5}
.tp-banner button{flex:none;border:0;background:none;color:inherit;font:inherit;font-size:12px;cursor:pointer;text-decoration:underline}
.tp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin:0 0 20px}
.tp-export{flex:none;border:1px solid var(--tp-line);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;line-height:1;padding:7px 11px;border-radius:8px;cursor:pointer;transition:background .12s ease,color .12s ease}
.tp-export:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tp-group{display:flex;align-items:baseline;gap:8px;margin:20px 8px 4px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}
.tp-group-block:first-child .tp-group{margin-top:6px}
.tp-group-count{font-variant-numeric:tabular-nums;opacity:.7}
.tp-row{position:relative;display:flex;align-items:flex-start;gap:6px;padding:8px;border-radius:10px;transition:background .12s ease}
.tp-grip{flex:none;width:11px;margin-top:3px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.3;text-align:center;cursor:grab;opacity:0;user-select:none;transition:opacity .12s ease}
.tp-row:hover .tp-grip{opacity:.75}
.tp-row-dragging{opacity:.4}
.tp-row-drop-before::before{content:"";position:absolute;left:6px;right:6px;top:-1px;height:2px;border-radius:2px;background:var(--dsw-alias-brand-primary)}
.tp-row-drop-after::after{content:"";position:absolute;left:6px;right:6px;bottom:-1px;height:2px;border-radius:2px;background:var(--dsw-alias-brand-primary)}
.tp-actions{flex:none;display:flex;align-items:center;gap:1px;margin-top:-1px;opacity:0;transition:opacity .12s ease}
.tp-row:hover .tp-actions,.tp-actions:focus-within{opacity:1}
.tp-act{border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11.5px;line-height:1;padding:5px 6px;border-radius:6px;cursor:pointer;white-space:nowrap;transition:background .12s ease,color .12s ease}
.tp-act:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.tp-act-danger:hover{color:var(--dsw-alias-state-error-primary)}
.tp-act[aria-pressed="true"]{color:var(--dsw-alias-brand-primary)}
.tp-due{flex:none;margin-top:1px;border:1px solid var(--tp-line);border-radius:999px;padding:1px 8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1.6;cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums;transition:border-color .12s ease,color .12s ease}
.tp-due:hover{color:var(--dsw-alias-label-primary);border-color:color-mix(in srgb,var(--dsw-alias-label-primary) 28%,transparent)}
.tp-due[data-tone="today"]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--tp-line));color:var(--dsw-alias-brand-primary)}
.tp-due[data-tone="overdue"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--tp-line));color:var(--dsw-alias-state-error-primary)}
.tp-date{flex:none;width:136px;margin-top:-1px;border:1px solid var(--tp-line);border-radius:7px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;font-size:12px;padding:2px 4px}
.tp-foot{margin:34px 2px 0;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}
@media (max-width:700px){.tp-page{padding-left:20px;padding-right:20px}.tp-search{width:120px}}
@media (max-width:520px){.tp-add{display:none}}
@media (hover:none){.tp-actions{opacity:1}.tp-grip{display:none}}
`

    /**
     * Sidebar glyph: a checkbox with its tick, drawn in `currentColor` so it
     * follows the row's hover and selected colours.
     * @param props - panel icon owner props (`size`, `active`).
     * @returns the icon element.
     */
    function PanelIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      return h(
        'svg',
        {
          viewBox: '0 0 16 16',
          width: size,
          height: size,
          'aria-hidden': true,
          focusable: 'false',
          style: { display: 'block', flex: 'none' },
        },
        h('rect', {
          x: 1.8, y: 1.8, width: 12.4, height: 12.4, rx: 3.4,
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.4,
        }),
        h('path', {
          d: 'M4.9 8.15l2.1 2.1 4.15-4.4',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
          strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    /** The tick inside a checked row. */
    function CheckGlyph() {
      return h(
        'svg',
        { viewBox: '0 0 12 12', width: 10, height: 10, 'aria-hidden': true, focusable: 'false', style: { display: 'block' } },
        h('path', {
          d: 'M2.1 6.2l2.5 2.5 5.3-5.5',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.9,
          strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    /**
     * Count fetched entries the way the page describes them.
     * @param items - entries from the Host.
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
     * Today on this machine, in the same `YYYY-MM-DD` form the Host uses.
     * @returns the local calendar date.
     */
    function localToday() {
      const now = new Date()
      const month = String(now.getMonth() + 1).padStart(2, '0')
      const day = String(now.getDate()).padStart(2, '0')
      return `${now.getFullYear()}-${month}-${day}`
    }

    /**
     * Move one `YYYY-MM-DD` date by whole days.
     * @param iso - starting date.
     * @param days - days to add.
     * @returns the shifted date in the same form.
     */
    function shiftDate(iso, days) {
      const date = new Date(`${iso}T00:00:00`)
      date.setDate(date.getDate() + days)
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${date.getFullYear()}-${month}-${day}`
    }

    /**
     * The short label a due chip shows: today, tomorrow, overdue, or a date.
     * @param due - the entry's `YYYY-MM-DD`.
     * @param today - today's `YYYY-MM-DD`.
     * @param t - bound translator.
     * @returns the chip text.
     */
    function dueText(due, today, t) {
      if (due === today) return t('due.today')
      if (due === shiftDate(today, 1)) return t('due.tomorrow')
      if (due < today) return t('due.overdue')
      const parts = due.split('-')
      return t('due.date', { month: Number(parts[1]), day: Number(parts[2]) })
    }

    /**
     * Load the list once on mount and expose one mutation call.
     * @returns entries, today's date, load status, the last error, and the mutators.
     */
    function useList() {
      const [items, setItems] = React.useState([])
      const [today, setToday] = React.useState(localToday())
      const [status, setStatus] = React.useState('loading')
      const [error, setError] = React.useState(null)
      const [filePath, setFilePath] = React.useState('~/.dsh/todo/todo.json')

      const accept = (data) => {
        /* An older Host knows nothing about dates, pinning, or order: read a
           missing field as its default so the page still renders that list. */
        const normalize = item => ({
          ...item,
          due: typeof item.due === 'string' && item.due !== '' ? item.due : null,
          pinned: item.pinned === true,
          order: Number.isFinite(item.order) ? item.order : 0,
        })
        setItems(Array.isArray(data.items) ? data.items.map(normalize) : [])
        if (typeof data.today === 'string' && data.today !== '') setToday(data.today)
        if (typeof data.filePath === 'string' && data.filePath !== '') setFilePath(data.filePath)
        setError(typeof data.error === 'string' && data.error !== '' ? data.error : null)
      }

      const load = React.useCallback(async () => {
        try {
          const response = await fetch(STATE_URL, { cache: 'no-store' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          accept(await response.json())
          setStatus('ready')
        } catch (cause) {
          setStatus('error')
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [])

      React.useEffect(() => {
        void load()
      }, [load])

      /**
       * Send one operation and adopt the list it answers with.
       * @param op - operation name and its arguments.
       * @returns whether the Host accepted it.
       */
      const run = React.useCallback(async (op) => {
        try {
          const response = await fetch(OP_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(op),
          })
          const data = await response.json().catch(() => null)
          if (data === null || data.ok !== true) {
            throw new Error(data !== null && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`)
          }
          accept(data)
          setStatus('ready')
          return true
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
          return false
        }
      }, [])

      return {
        items,
        today,
        status,
        error,
        filePath,
        reload: load,
        run,
        report: message => setError(message),
        dismiss: () => setError(null),
      }
    }

    /**
     * One row: drag grip, checkbox, text (double-click to reword), an idea tag,
     * the due chip, and the hover actions that date, pin, or delete it.
     * @param props - entry, translator, today, group, and the row callbacks.
     * @returns the row element.
     */
    function Row(props) {
      const {
        item, t, today, group, checkRef, dragging, dropBefore, dropAfter, draggable,
        onToggle, onRemove, onEdit, onPin, onDue, onDragStart, onDragOver, onDragLeaveItem, onDrop, onDragEnd,
      } = props
      const [editing, setEditing] = React.useState(false)
      const [draft, setDraft] = React.useState(item.text)
      const [busy, setBusy] = React.useState(false)
      const [dateOpen, setDateOpen] = React.useState(false)
      const [dateDraft, setDateDraft] = React.useState('')
      const [armed, setArmed] = React.useState(false)
      const settled = React.useRef(false)
      const inputRef = React.useRef(null)

      React.useEffect(() => {
        if (!editing || inputRef.current === null) return
        inputRef.current.focus()
        inputRef.current.select()
      }, [editing])

      const begin = () => {
        settled.current = false
        setDraft(item.text)
        setEditing(true)
      }

      const close = (save) => {
        if (settled.current) return
        settled.current = true
        const text = draft.trim()
        setEditing(false)
        if (save && text !== '' && text !== item.text) void onEdit(item.id, text)
      }

      /* One mutation per row at a time: two in flight would net-cancel a toggle and
         turn a double-clicked delete into a "not found" error over a successful one. */
      const once = (action) => {
        if (busy) return
        setBusy(true)
        void action().then(() => { setBusy(false) })
      }

      const tone = item.due === null ? 'later' : item.due < today ? 'overdue' : item.due === today ? 'today' : 'later'
      /* Inside 逾期 the group name is already on screen; the chip then carries the day. */
      const after = event => {
        const rect = event.currentTarget.getBoundingClientRect()
        return event.clientY > rect.top + rect.height / 2
      }
      const dueChip = item.due !== null && group === 'overdue'
        ? t('due.date', { month: Number(item.due.slice(5, 7)), day: Number(item.due.slice(8, 10)) })
        : item.due === null ? '' : dueText(item.due, today, t)

      /**
       * Close the date editor and keep whatever it holds.
       * @param save - false cancels without writing.
       */
      const closeDate = (save) => {
        setDateOpen(false)
        if (!save) return
        const next = dateDraft === '' ? null : dateDraft
        if (next === item.due) return
        void onDue(item.id, next)
      }
      const openDate = () => {
        setDateDraft(item.due === null ? '' : item.due)
        setDateOpen(true)
      }

      return h(
        'li',
        {
          className: `tp-row${dragging ? ' tp-row-dragging' : ''}${dropBefore ? ' tp-row-drop-before' : ''}${dropAfter ? ' tp-row-drop-after' : ''}`,
          'data-done': item.done ? 'true' : 'false',
          draggable: draggable === true && armed,
          onDragStart: (event) => {
            onDragStart(event, item.id, group)
            setArmed(false)
          },
          onDragOver: event => onDragOver(event, item.id, group, after(event)),
          onDragLeave: (event) => {
            const next = event.relatedTarget
            if (next !== null && next instanceof Node && event.currentTarget.contains(next)) return
            onDragLeaveItem(item.id)
          },
          onDrop: event => onDrop(event, item.id, group, after(event)),
          onDragEnd: () => {
            setArmed(false)
            onDragEnd()
          },
        },
        h('span', {
          className: 'tp-grip',
          'aria-hidden': true,
          onMouseDown: () => setArmed(true),
          onMouseUp: () => setArmed(false),
        }, '\u28ff'),
        h('button', {
          type: 'button',
          ref: checkRef,
          className: 'tp-check',
          role: 'checkbox',
          'aria-checked': item.done ? 'true' : 'false',
          'aria-label': item.done ? t('row.uncheck') : t('row.check'),
          disabled: busy,
          onClick: () => once(() => onToggle(item.id)),
        }, item.done ? h(CheckGlyph) : null),
        editing
          ? h('input', {
            ref: inputRef,
            className: 'tp-edit',
            value: draft,
            maxLength: MAX_TEXT,
            'aria-label': t('row.editLabel'),
            onChange: event => setDraft(event.target.value),
            onBlur: () => close(true),
            onKeyDown: (event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                close(true)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                close(false)
              }
            },
          })
          : h('span', {
            className: 'tp-text',
            title: t('row.edit'),
            role: 'button',
            tabIndex: 0,
            onDoubleClick: begin,
            onKeyDown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              begin()
            },
          }, item.text),
        item.kind === 'idea' ? h('span', { className: 'tp-kind' }, t('row.idea')) : null,
        item.due === null || dateOpen
          ? null
          : h('button', {
            type: 'button',
            className: 'tp-due',
            'data-tone': tone,
            title: t('row.due'),
            onClick: openDate,
          }, dueChip),
        dateOpen
          ? h('input', {
            type: 'date',
            className: 'tp-date',
            value: dateDraft,
            autoFocus: true,
            'aria-label': t('row.due'),
            onChange: event => setDateDraft(event.target.value),
            onBlur: () => closeDate(true),
            onKeyDown: (event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                closeDate(true)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                closeDate(false)
              }
            },
          })
          : null,
        h(
          'span',
          { className: 'tp-actions' },
          item.due === null && !dateOpen
            ? h('button', { type: 'button', className: 'tp-act', onClick: openDate }, t('row.due'))
            : null,
          h('button', {
            type: 'button',
            className: 'tp-act',
            'aria-pressed': item.pinned ? 'true' : 'false',
            onClick: () => once(() => onPin(item.id, !item.pinned)),
          }, item.pinned ? t('row.unpin') : t('row.pin')),
          h('button', {
            type: 'button',
            className: 'tp-act tp-act-danger',
            'aria-label': t('row.delete'),
            title: t('row.delete'),
            disabled: busy,
            onClick: () => once(() => onRemove(item.id)),
          }, '\u00d7'),
        ),
      )
    }

    /**
     * The page: capture, filters, the open list, and the folded finished list.
     * @param props - framework props (including the bound translator) for `main`.
     * @returns the page element tree.
     */
    function TodoPanel(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const { items, today, status, error, filePath, reload, run, report, dismiss } = useList()
      const [draft, setDraft] = React.useState('')
      const [kind, setKind] = React.useState('todo')
      const [filter, setFilter] = React.useState('all')
      const [query, setQuery] = React.useState('')
      const [showDone, setShowDone] = React.useState(false)
      const [saving, setSaving] = React.useState(false)
      const [exporting, setExporting] = React.useState(false)
      const [drag, setDrag] = React.useState(null)
      const [over, setOver] = React.useState(null)
      const captureRef = React.useRef(null)
      const checkRefs = React.useRef(new Map())

      React.useEffect(() => {
        if (captureRef.current !== null) captureRef.current.focus()
      }, [])

      /* The agent writes to the same file while the page may already be open:
         coming back to the window re-reads it, so both views agree. */
      React.useEffect(() => {
        const onFocus = () => { void reload() }
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
      }, [reload])

      const counts = countItems(items)
      const submit = () => {
        const text = draft.trim()
        if (text === '' || saving) return
        setSaving(true)
        void run({ op: 'add', text, kind }).then((ok) => {
          setSaving(false)
          /* Keep whatever the user typed while the request ran; clear only the line that was sent. */
          if (ok) {
            setDraft(current => (current === text ? '' : current))
            if (captureRef.current !== null) captureRef.current.focus()
          }
        })
      }

      const needle = query.trim().toLowerCase()
      const shown = items.filter(item => (filter === 'all' || item.kind === filter)
        && (needle === '' || item.text.toLowerCase().includes(needle)))
      const open = shown.filter(item => !item.done)
      const finished = shown.filter(item => item.done)

      /* A finished row unmounts and takes its focus with it: hand the focus to the
         next open row so batch-completing keeps its place, and fall back to capture. */
      const focusNextOpen = (goneId) => {
        const ids = open.map(item => item.id)
        const at = ids.indexOf(goneId)
        const nextId = at < 0 ? ids[0] : ids[at + 1]
        const next = nextId === undefined ? undefined : checkRefs.current.get(nextId)
        if (next !== undefined) {
          next.focus()
          return
        }
        if (captureRef.current !== null) captureRef.current.focus()
      }
      const bindCheck = id => (element) => {
        if (element === null) checkRefs.current.delete(id)
        else checkRefs.current.set(id, element)
      }

      /* Grouping only holds while the whole list is on screen: a filtered or
         searched view is one flat list, and dragging it would be meaningless. */
      const canDrag = filter === 'all' && needle === ''

      const startDrag = (event, id, group) => {
        if (event.dataTransfer !== null) {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', id)
        }
        setDrag({ id, group })
      }
      const hoverDrag = (event, id, group, afterSide) => {
        if (drag === null || drag.group !== group || drag.id === id) return
        event.preventDefault()
        if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'move'
        setOver(current => (current !== null && current.id === id && current.after === afterSide ? current : { id, after: afterSide }))
      }
      const dropDrag = (event, id, group, afterSide) => {
        event.preventDefault()
        const source = drag
        setDrag(null)
        setOver(null)
        if (source === null || source.id === id || source.group !== group) return
        void run({
          op: 'move',
          id: source.id,
          ...(afterSide ? { afterId: id } : { beforeId: id }),
        })
      }
      const endDrag = () => {
        setDrag(null)
        setOver(null)
      }
      const clearOver = id => setOver(current => (current !== null && current.id === id ? null : current))

      const rowCallbacks = {
        t,
        today,
        onToggle: id => run({ op: 'toggle', id }).then(ok => { if (ok) focusNextOpen(id) }),
        onRemove: id => run({ op: 'remove', id }).then(ok => { if (ok) focusNextOpen(id) }),
        onEdit: (id, text) => run({ op: 'edit', id, text }).then((ok) => {
          if (ok && captureRef.current !== null) captureRef.current.focus()
        }),
        onPin: (id, pinned) => run({ op: 'pin', id, pinned }),
        onDue: (id, due) => run({ op: 'due', id, due }),
        onDragStart: startDrag,
        onDragOver: hoverDrag,
        onDragLeaveItem: clearOver,
        onDrop: dropDrag,
        onDragEnd: endDrag,
      }

      /**
       * Render one entry with the row callbacks already bound.
       * @param item - entry to draw.
       * @param group - the group whose drag boundary it belongs to.
       * @param draggable - whether this row may be picked up.
       * @returns the row element.
       */
      const renderRow = (item, group, draggable) => h(Row, {
        key: item.id,
        item,
        group,
        checkRef: bindCheck(item.id),
        draggable,
        dragging: drag !== null && drag.id === item.id,
        dropBefore: drag !== null && drag.id !== item.id && over !== null && over.id === item.id && !over.after,
        dropAfter: drag !== null && drag.id !== item.id && over !== null && over.id === item.id && over.after,
        ...rowCallbacks,
      })

      const groups = canDrag
        ? [
          { key: 'pinned', title: t('group.pinned'), items: open.filter(item => item.pinned) },
          { key: 'overdue', title: t('group.overdue'), items: open.filter(item => !item.pinned && item.due !== null && item.due < today) },
          { key: 'today', title: t('group.today'), items: open.filter(item => !item.pinned && item.due === today) },
          { key: 'later', title: t('group.later'), items: open.filter(item => !item.pinned && item.due !== null && item.due > today) },
          { key: 'none', title: t('group.none'), items: open.filter(item => !item.pinned && item.due === null) },
        ].filter(group => group.items.length > 0)
        : [{ key: 'flat', title: null, items: open }]

      /** Save the list as Markdown through the Host's export route. */
      const exportList = async () => {
        if (exporting) return
        setExporting(true)
        try {
          const response = await fetch(EXPORT_URL, { cache: 'no-store' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const disposition = response.headers.get('content-disposition')
          const named = disposition === null ? null : /filename="([^"]+)"/.exec(disposition)
          const url = URL.createObjectURL(await response.blob())
          const link = document.createElement('a')
          link.href = url
          link.download = named === null ? `list-${today}.md` : named[1]
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 4000)
        } catch (cause) {
          report(`${t('export.failed')}${cause instanceof Error ? `：${cause.message}` : ''}`)
        } finally {
          setExporting(false)
        }
      }

      const tabCounts = { all: counts.todo + counts.idea, todo: counts.todo, idea: counts.idea }
      const tabs = ['all', 'todo', 'idea'].map(tab => h('button', {
        key: tab,
        type: 'button',
        className: 'tp-tab',
        'aria-current': filter === tab ? 'true' : 'false',
        onClick: () => setFilter(tab),
      }, tabCounts[tab] > 0
        ? t('filter.withCount', { name: t(`filter.${tab}`), count: tabCounts[tab] })
        : t(`filter.${tab}`)))

      let body
      if (status === 'loading') {
        body = h('p', { className: 'tp-empty' }, t('state.loading'))
      } else if (status === 'error') {
        /* The banner above already explains the failure; an empty-state hint would lie about the list. */
        body = null
      } else if (open.length > 0) {
        body = h('div', null, groups.map(group => h(
          'div',
          { key: group.key, className: 'tp-group-block' },
          group.title === null
            ? null
            : h('div', { className: 'tp-group' }, group.title, h('span', { className: 'tp-group-count' }, group.items.length)),
          h('ul', { className: 'tp-list' }, group.items.map(item => renderRow(item, group.key, canDrag))),
        )))
      } else if (needle !== '') {
        body = h('p', { className: 'tp-empty' }, t('empty.search'))
      } else if (items.length === 0) {
        body = h('div', { className: 'tp-empty' }, h('b', null, t('empty.title')), t('empty.hint'))
      } else if (finished.length > 0) {
        /* Everything this view holds is already finished: say so instead of showing an empty page. */
        body = h('p', { className: 'tp-empty' }, t('empty.allDone'))
      } else {
        body = h('p', { className: 'tp-empty' }, t('empty.filter'))
      }

      return h(
        'section',
        { className: 'tp-page' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'tp-inner' },
          h(
            'header',
            { className: 'tp-head' },
            h(
              'div',
              null,
              h('h1', { className: 'tp-title' }, t('title')),
              h('p', { className: 'tp-sub' }, counts.done > 0
                ? t('subtitle.done', { todo: counts.todo, idea: counts.idea, done: counts.done })
                : t('subtitle', { todo: counts.todo, idea: counts.idea })),
            ),
            h('button', {
              type: 'button',
              className: 'tp-export',
              title: t('head.exportHint'),
              disabled: exporting,
              onClick: () => { void exportList() },
            }, t('head.export')),
          ),
          h(
            'div',
            { className: 'tp-capture' },
            h('span', { className: 'tp-cap-label' }, t('capture.label')),
            h(
              'div',
              { className: 'tp-seg', role: 'group' },
              h('button', { type: 'button', 'aria-pressed': kind === 'todo' ? 'true' : 'false', onClick: () => setKind('todo') }, t('capture.todo')),
              h('button', { type: 'button', 'aria-pressed': kind === 'idea' ? 'true' : 'false', onClick: () => setKind('idea') }, t('capture.idea')),
            ),
            h('input', {
              ref: captureRef,
              className: 'tp-input',
              value: draft,
              maxLength: MAX_TEXT,
              placeholder: t('capture.placeholder'),
              'aria-label': t('capture.placeholder'),
              onChange: event => setDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  submit()
                } else if (event.key === 'Escape') {
                  setDraft('')
                }
              },
            }),
            h('button', {
              type: 'button',
              className: 'tp-add',
              disabled: draft.trim() === '' || saving,
              onClick: submit,
            }, t('capture.submit')),
          ),
          error === null
            ? null
            : h(
              'div',
              { className: 'tp-banner', role: 'status' },
              h('span', null, error),
              h('button', {
                type: 'button',
                onClick: status === 'error'
                  ? () => { dismiss(); void reload() }
                  : dismiss,
              }, status === 'error' ? t('state.retry') : t('banner.close')),
            ),
          h(
            'div',
            { className: 'tp-tools' },
            h('div', { className: 'tp-tabs', role: 'tablist' }, tabs),
            h('input', {
              className: 'tp-search',
              value: query,
              placeholder: t('search.placeholder'),
              'aria-label': t('search.placeholder'),
              onChange: event => setQuery(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Escape') setQuery('')
              },
            }),
          ),
          body,
          finished.length === 0
            ? null
            : h(
              'div',
              { className: 'tp-done-wrap' },
              h(
                'div',
                { className: 'tp-done-bar' },
                h('button', {
                  type: 'button',
                  className: 'tp-done-toggle',
                  'aria-expanded': showDone ? 'true' : 'false',
                  onClick: () => setShowDone(!showDone),
                }, showDone ? t('done.hide') : t('done.toggle', { count: finished.length })),
                h('button', {
                  type: 'button',
                  className: 'tp-clear',
                  onClick: () => { void run({ op: 'clearDone' }) },
                }, t('done.clear')),
              ),
              showDone
                ? h('ul', { className: 'tp-list' }, finished.map(item => renderRow(item, 'done', false)))
                : null,
            ),
          h('p', { className: 'tp-foot' }, t('foot.storage', { path: filePath.replace(/\\/g, '/') })),
        ),
      )
    }

    const WB_ZH = {
      'panel.title': '推进台', 'title': 'Idea 推进台',
      'subtitle': '{active} 个进行中 · {waiting} 个待我决策',
      'capture.placeholder': '记下新 Idea，回车保存', 'capture.off': '记下新 Idea；开启自动推进或点「立即推进一次」开始评估', 'capture.add': '记录 Idea',
      'view.focus': '焦点 {count}', 'view.all': '全部 {count}', 'view.archived': '归档 {count}',
      'empty.title': '还没有需要推进的 Idea', 'empty.hint': '记录后会进入自动评估队列；只有值得继续的 Idea 才需要孵化。',
      'empty.off': '记录后会先保存到收集箱；开启自动推进或点「立即推进一次」开始评估。',
      'stage.idea': 'Idea', 'stage.incubation': '孵化', 'stage.product': '产品',
      'status.inbox': '待评估', 'status.active': '进行中', 'status.waiting': '待我决策',
      'status.paused': '已暂停', 'status.blocked': '受阻', 'status.archived': '已归档',
      'next': '下一动作', 'next.empty': '等待 AI 评估后生成下一动作', 'last': '最近结论',
      'hypothesis': '价值假设', 'uncertainty': '当前最重要的不确定性', 'analysis': '评估与证据',
      'reviewAt': '下次复盘', 'priority': '优先级', 'priority.high': '高', 'priority.normal': '普通', 'priority.low': '低',
      'autonomy': '自动工作范围', 'autonomy.research': '约定自动调研', 'autonomy.prototype': '约定可做本地 Demo', 'autonomy.manual': '不自动领取',
      'ideaTitle': 'Idea 标题', 'save': '保存 Idea', 'saved': 'Idea 已保存', 'start': '批准进入孵化', 'product': '批准产品化',
      'conflict': 'AI 已写入新进展。为避免覆盖，请先载入最新内容，再重新编辑。', 'loadLatest': '载入最新内容',
      'discardConfirm': '当前 Idea 有未保存修改，切换后会丢失。仍要切换吗？',
      'pause': '暂停', 'resume': '恢复', 'resolve': '已决定，继续推进', 'restore': '恢复到收集箱', 'archive': '归档',
      'archiveConfirm': '归档后不会再被自动领取。确定归档这个 Idea 吗？',
      'productConfirm': '产品化会扩大投入。确认已有试用证据，并批准进入产品阶段吗？',
      'decision': '需要你的决策', 'decisionNext': '决定后的下一动作（可选）',
      'timeline': '推进时间线', 'timeline.empty': '还没有推进记录。',
      'run.running': '执行中', 'run.completed': '已完成', 'run.failed': '未完成', 'artifacts': '产物',
      'automation.on': '关闭自动推进', 'automation.off': '开启自动推进', 'runNow': '立即推进一次',
      'runQueued': '本轮推进已投递，等待 Worker 执行；不会改变周期自动推进设置。',
      'automation.enabled': '周期自动推进已开启', 'automation.disabled': '周期自动推进已关闭',
      'decision.saved': '决策已记录，Idea 已回到推进队列', 'notice.close': '关闭提示',
      'copyPath': '复制路径', 'copied': '路径已复制',
      'frequency': '自动推进频率', 'every.30': '每 30 分钟', 'every.60': '每小时', 'every.360': '每 6 小时', 'every.1440': '每天',
      'automation.hint': 'Worker 约定每轮只领取一个 Idea，并跳过暂停、归档和待决策项；Agent 工具不能修改产品化阶段，其他系统权限仍由 DSH 授权与审批控制。',
      'loading': '正在读取推进台…', 'retry': '重新读取',
    }
    const WB_EN = {
      'panel.title': 'Incubator', 'title': 'Idea workbench',
      'subtitle': '{active} active · {waiting} awaiting your decision',
      'capture.placeholder': 'Capture an idea; Enter saves it', 'capture.off': 'Capture an idea; enable auto-advance or use Advance once now to assess it', 'capture.add': 'Capture idea',
      'view.focus': 'Focus {count}', 'view.all': 'All {count}', 'view.archived': 'Archived {count}',
      'empty.title': 'No ideas to advance yet', 'empty.hint': 'Captured ideas enter the automatic assessment queue; only promising ideas need incubation.',
      'empty.off': 'Ideas are saved to the inbox first. Enable auto-advance or use Advance once now to assess them.',
      'stage.idea': 'Idea', 'stage.incubation': 'Incubation', 'stage.product': 'Product',
      'status.inbox': 'To assess', 'status.active': 'Active', 'status.waiting': 'Your decision',
      'status.paused': 'Paused', 'status.blocked': 'Blocked', 'status.archived': 'Archived',
      'next': 'Next action', 'next.empty': 'AI will propose the next action after assessment', 'last': 'Latest conclusion',
      'hypothesis': 'Value hypothesis', 'uncertainty': 'Most important uncertainty', 'analysis': 'Assessment and evidence',
      'reviewAt': 'Next review', 'priority': 'Priority', 'priority.high': 'High', 'priority.normal': 'Normal', 'priority.low': 'Low',
      'autonomy': 'Automatic work scope', 'autonomy.research': 'Research instruction', 'autonomy.prototype': 'Local demo instruction', 'autonomy.manual': 'Do not auto-claim',
      'ideaTitle': 'Idea title', 'save': 'Save idea', 'saved': 'Idea saved', 'start': 'Approve incubation', 'product': 'Approve productization',
      'conflict': 'AI has written new progress. Load the latest version before editing to avoid overwriting it.', 'loadLatest': 'Load latest',
      'discardConfirm': 'This idea has unsaved edits that will be lost when switching. Continue?',
      'pause': 'Pause', 'resume': 'Resume', 'resolve': 'Decided — continue', 'restore': 'Restore to inbox', 'archive': 'Archive',
      'archiveConfirm': 'Archived ideas are never auto-claimed. Archive this idea?',
      'productConfirm': 'Productization increases investment. Approve only if trial evidence supports it. Continue?',
      'decision': 'Your decision is needed', 'decisionNext': 'Next action after this decision (optional)',
      'timeline': 'Progress timeline', 'timeline.empty': 'No progress runs yet.',
      'run.running': 'Running', 'run.completed': 'Completed', 'run.failed': 'Unfinished', 'artifacts': 'Artifacts',
      'automation.on': 'Disable auto-advance', 'automation.off': 'Enable auto-advance', 'runNow': 'Advance once now',
      'runQueued': 'This run was delivered to the Worker; your recurring automation setting is unchanged.',
      'automation.enabled': 'Recurring auto-advance enabled', 'automation.disabled': 'Recurring auto-advance disabled',
      'decision.saved': 'Decision recorded; the idea is back in the queue', 'notice.close': 'Dismiss',
      'copyPath': 'Copy path', 'copied': 'Path copied',
      'frequency': 'Auto-advance frequency', 'every.30': 'Every 30 minutes', 'every.60': 'Hourly', 'every.360': 'Every 6 hours', 'every.1440': 'Daily',
      'automation.hint': 'The Worker is instructed to claim one idea and skip paused, archived, and decision-blocked items. The Agent tool cannot change the product stage; other permissions remain governed by DSH authorization and approvals.',
      'loading': 'Reading the workbench…', 'retry': 'Reload',
    }
    const WB_CSS = `
.iw-page{width:100%;height:100%;min-height:0;box-sizing:border-box;overflow:auto;padding:calc(var(--dsh-frame-top-clearance,0px) + 26px) 30px 48px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.iw-page :where(button,input,textarea,select):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.iw-inner{max-width:1180px;margin:0 auto}.iw-head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:18px}
.iw-title{margin:0;font-size:21px;font-weight:500;line-height:30px}.iw-sub{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px}
.iw-capture{display:flex;gap:8px;margin-bottom:14px}.iw-input,.iw-select,.iw-textarea,.iw-title-input{box-sizing:border-box;border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 13%,transparent);border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:13px;padding:9px 11px}
.iw-input{width:100%;height:38px}.iw-title-input{width:100%;font-size:17px;font-weight:500}.iw-textarea{width:100%;resize:vertical;min-height:74px;line-height:1.6}.iw-textarea.iw-analysis{min-height:150px;white-space:pre-wrap}
.iw-btn{border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 13%,transparent);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:8px 11px;cursor:pointer;white-space:nowrap}
.iw-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.iw-btn:disabled{opacity:.5;cursor:default}
.iw-btn-primary{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}.iw-btn-danger:hover{color:var(--dsw-alias-state-error-primary)}
.iw-auto{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 12px;margin-bottom:16px;border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:11px;background:var(--dsw-alias-bg-layer-1)}
.iw-auto-hint{flex:1;min-width:260px;color:var(--dsw-alias-label-tertiary);font-size:11.5px;line-height:1.5}.iw-select{width:auto;padding:7px 9px;background:var(--dsw-alias-bg-base)}
.iw-tabs{display:flex;gap:18px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);margin-bottom:14px}
.iw-tab{border:0;background:none;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12.5px;padding:0 0 9px;cursor:pointer}.iw-tab[aria-current=true]{color:var(--dsw-alias-label-primary);box-shadow:0 1px 0 var(--dsw-alias-brand-primary)}
.iw-layout{display:grid;grid-template-columns:340px minmax(0,1fr);gap:18px;align-items:start}.iw-list{display:flex;flex-direction:column;gap:7px}
.iw-card{display:block;width:100%;text-align:left;border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:11px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;padding:12px;cursor:pointer}
.iw-card:hover{background:var(--dsw-alias-interactive-bg-hover)}.iw-card[data-selected=true]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 5%,var(--dsw-alias-bg-layer-1))}
.iw-card-title{margin:7px 0 6px;font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}.iw-card-next{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.iw-meta{display:flex;align-items:center;flex-wrap:wrap;gap:5px}.iw-badge{display:inline-flex;align-items:center;border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent);border-radius:999px;padding:1px 7px;color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:1.6}
.iw-badge[data-tone=waiting]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent)}.iw-badge[data-tone=active]{color:var(--dsw-alias-brand-primary)}
.iw-detail{min-width:0;border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:18px}
.iw-detail-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.iw-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}.iw-form{display:grid;gap:13px;margin-top:16px}
.iw-field{display:block;min-width:0}.iw-field>span{display:block;margin-bottom:5px;color:var(--dsw-alias-label-secondary);font-size:11.5px}.iw-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}.iw-grid .iw-select{width:100%}
.iw-decision{margin-top:14px;padding:12px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 25%,transparent)}
.iw-decision-title{font-size:12.5px;font-weight:500;margin-bottom:5px}.iw-decision-text{font-size:13px;line-height:1.6;white-space:pre-wrap}.iw-decision-actions{display:flex;gap:8px;margin-top:9px}.iw-decision-actions .iw-input{flex:1;background:var(--dsw-alias-bg-base)}
.iw-result{margin-top:14px;padding:12px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);font-size:12.5px;line-height:1.65;white-space:pre-wrap;color:var(--dsw-alias-label-secondary)}
.iw-section-title{margin:19px 0 8px;font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}.iw-runs{display:flex;flex-direction:column;gap:0}
.iw-run{position:relative;padding:10px 0 10px 16px;border-left:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent)}.iw-run:before{content:"";position:absolute;left:-3px;top:16px;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-label-tertiary)}
.iw-run-head{display:flex;justify-content:space-between;gap:10px;font-size:12px}.iw-run-time{color:var(--dsw-alias-label-tertiary);font-size:10.5px;white-space:nowrap}.iw-run-result{margin-top:5px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55;white-space:pre-wrap}.iw-artifact{display:block;margin-top:4px;color:var(--dsw-alias-label-tertiary);font-size:11px;word-break:break-all}
.iw-empty{padding:44px 12px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.7}.iw-empty b{display:block;color:var(--dsw-alias-label-secondary);font-weight:500}.iw-error{padding:10px;margin-bottom:12px;color:var(--dsw-alias-state-error-primary);font-size:12.5px}
.iw-notice{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;margin-bottom:12px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent);color:var(--dsw-alias-label-secondary);font-size:12px}.iw-conflict{margin-bottom:12px;padding:10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px}
.iw-run-result,.iw-result,.iw-decision-text{overflow-wrap:anywhere}.iw-run-head>span:first-child{min-width:0;overflow-wrap:anywhere}.iw-artifact-link{color:var(--dsw-alias-brand-primary);text-decoration:none}.iw-artifact-link:hover{text-decoration:underline}
@media(max-width:900px){.iw-layout{grid-template-columns:1fr}.iw-grid{grid-template-columns:1fr}.iw-detail-head{flex-direction:column}.iw-actions{justify-content:flex-start}}
`

    function WorkbenchIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      return h('svg', { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, 'aria-hidden': true },
        h('path', { d: 'M3 12.5h10M4 9.5l3-3 2 2 3-4' }),
        h('circle', { cx: 4, cy: 9.5, r: 1.2 }), h('circle', { cx: 9, cy: 8.5, r: 1.2 }), h('circle', { cx: 12, cy: 4.5, r: 1.2 }))
    }

    function useWorkbench() {
      const [data, setData] = React.useState({ items: [], runs: [], counts: {}, queue: [], automation: { enabled: false, everyMinutes: 1440 } })
      const [status, setStatus] = React.useState('loading')
      const [error, setError] = React.useState(null)
      const accept = value => {
        setData({ items: value.items || [], runs: value.runs || [], counts: value.counts || {}, queue: value.queue || [], automation: value.automation || { enabled: false, everyMinutes: 1440 } })
        setError(null)
      }
      const load = React.useCallback(async () => {
        try {
          const response = await fetch(WB_STATE_URL, { cache: 'no-store' })
          const value = await response.json()
          if (!response.ok || value.ok !== true) throw new Error(value.error || `HTTP ${response.status}`)
          accept(value); setStatus('ready')
        } catch (cause) { setStatus('error'); setError(cause instanceof Error ? cause.message : String(cause)) }
      }, [])
      React.useEffect(() => { void load() }, [load])
      React.useEffect(() => { const focus = () => { void load() }; window.addEventListener('focus', focus); return () => window.removeEventListener('focus', focus) }, [load])
      const run = React.useCallback(async op => {
        try {
          const response = await fetch(WB_OP_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) })
          const value = await response.json()
          if (value.conflict === true) { setError(value.error || 'Idea 版本冲突'); return 'conflict' }
          if (!response.ok || value.ok !== true) throw new Error(value.error || `HTTP ${response.status}`)
          accept(value); setStatus('ready'); return true
        } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return false }
      }, [])
      return { ...data, status, error, reload: load, run, report: message => setError(message) }
    }

    function Workbench(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const { items, runs, counts, queue, automation, status, error, reload, run, report } = useWorkbench()
      const [view, setView] = React.useState('focus')
      const [selectedId, setSelectedId] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [draft, setDraft] = React.useState('')
      const [decisionNext, setDecisionNext] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [dirty, setDirty] = React.useState(false)
      const [baseVersion, setBaseVersion] = React.useState(null)
      const [conflict, setConflict] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const formIdentity = React.useRef(null)
      const byId = React.useMemo(() => new Map(items.map(item => [item.id, item])), [items])
      const focusIds = [...items.filter(item => item.status === 'waiting').map(item => item.id), ...queue, ...items.filter(item => item.status === 'blocked').map(item => item.id)]
      const focus = [...new Set(focusIds)].map(id => byId.get(id)).filter(Boolean)
      const all = items.filter(item => item.status !== 'archived')
      const archived = items.filter(item => item.status === 'archived')
      const shown = view === 'focus' ? focus : view === 'all' ? all : archived
      const selected = byId.get(selectedId) || null
      const makeForm = item => item ? {
        text: item.text, hypothesis: item.hypothesis || '', uncertainty: item.uncertainty || '',
        analysis: item.analysis || '', nextAction: item.nextAction || '', reviewAt: item.reviewAt || '',
        priority: item.priority || 'normal', autonomy: item.autonomy || 'research',
      } : null
      React.useEffect(() => {
        if (!shown.some(item => item.id === selectedId)) setSelectedId(shown[0]?.id || null)
      }, [view, items, selectedId])
      React.useEffect(() => {
        setDecisionNext('')
        if (!selected) { formIdentity.current = null; setForm(null); setDirty(false); setConflict(false); return }
        const identityChanged = formIdentity.current !== selected.id
        if (identityChanged || !dirty) {
          formIdentity.current = selected.id
          setForm(makeForm(selected)); setBaseVersion(selected.progressAt); setDirty(false); setConflict(false)
        } else if (selected.progressAt !== baseVersion) setConflict(true)
      }, [selectedId, selected?.progressAt])
      const editForm = patch => { setForm(current => ({ ...current, ...patch })); setDirty(true) }
      const selectIdea = id => {
        if (id !== selectedId && dirty && !window.confirm(t('discardConfirm'))) return
        setSelectedId(id)
      }
      const changeView = next => {
        if (next !== view && dirty && !window.confirm(t('discardConfirm'))) return
        setView(next)
      }
      const perform = async op => {
        setBusy(true); const outcome = await run(op); setBusy(false)
        const ok = outcome === true
        if (ok && op.action === 'runNow') setNotice(t('runQueued'))
        if (ok && op.action === 'automation') setNotice(t(op.enabled ? 'automation.enabled' : 'automation.disabled'))
        if (ok && op.action === 'resolve') setNotice(t('decision.saved'))
        return outcome
      }
      const addIdea = async () => {
        const text = draft.trim(); if (!text || busy) return
        setBusy(true)
        try {
          const response = await fetch(OP_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'add', text, kind: 'idea' }) })
          const value = await response.json()
          if (!response.ok || value.ok !== true) throw new Error(value.error || `HTTP ${response.status}`)
          setDraft(''); await reload()
        } catch (cause) { report(cause instanceof Error ? cause.message : String(cause)) }
        setBusy(false)
      }
      const save = async () => {
        if (!form || !selected || conflict) return
        setDirty(false)
        const outcome = await perform({ action: 'update', id: selected.id, ...form, reviewAt: form.reviewAt || null, expectedVersion: baseVersion })
        if (outcome === true) { setConflict(false); setNotice(t('saved')) } else {
          setDirty(true)
          if (outcome === 'conflict') setConflict(true)
        }
      }
      const loadLatest = () => {
        if (!selected) return
        setForm(makeForm(selected)); setBaseVersion(selected.progressAt); setDirty(false); setConflict(false)
      }
      const copyPath = async path => {
        try { await navigator.clipboard.writeText(path); setNotice(t('copied')) } catch (cause) { report(cause instanceof Error ? cause.message : String(cause)) }
      }
      const field = (key, label, control) => h('label', { className: 'iw-field', key }, h('span', null, label), control)
      const badge = item => h('span', { className: 'iw-meta' },
        h('span', { className: 'iw-badge' }, t(`stage.${item.stage}`)),
        h('span', { className: 'iw-badge', 'data-tone': item.status }, t(`status.${item.status}`)))
      const selectedRuns = selected ? runs.filter(run => run.ideaId === selected.id) : []
      const interval = [30, 60, 360, 1440].includes(automation.everyMinutes) ? automation.everyMinutes : 1440
      return h('section', { className: 'iw-page' }, h('style', null, WB_CSS), h('div', { className: 'iw-inner' },
        h('header', { className: 'iw-head' }, h('div', null,
          h('h1', { className: 'iw-title' }, t('title')),
          h('p', { className: 'iw-sub' }, t('subtitle', { active: counts.active || 0, waiting: counts.waiting || 0 })))),
        h('div', { className: 'iw-capture' },
          h('input', { className: 'iw-input', value: draft, maxLength: MAX_TEXT, placeholder: t(automation.enabled ? 'capture.placeholder' : 'capture.off'), 'aria-label': t(automation.enabled ? 'capture.placeholder' : 'capture.off'), onChange: event => setDraft(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); void addIdea() } } }),
          h('button', { className: 'iw-btn iw-btn-primary', disabled: busy || !draft.trim(), onClick: addIdea }, t('capture.add'))),
        h('div', { className: 'iw-auto' },
          h('button', { className: 'iw-btn', 'aria-pressed': automation.enabled, disabled: busy, onClick: () => perform({ action: 'automation', enabled: !automation.enabled, everyMinutes: interval }) }, t(automation.enabled ? 'automation.on' : 'automation.off')),
          h('select', { className: 'iw-select', 'aria-label': t('frequency'), value: interval, disabled: busy, onChange: event => perform({ action: 'automation', enabled: automation.enabled, everyMinutes: Number(event.target.value) }) }, [30, 60, 360, 1440].map(value => h('option', { key: value, value }, t(`every.${value}`)))),
          h('button', { className: 'iw-btn', disabled: busy, onClick: () => perform({ action: 'runNow', everyMinutes: interval }) }, t('runNow')),
          h('span', { className: 'iw-auto-hint' }, t('automation.hint'))),
        error ? h('div', { className: 'iw-error', role: 'status' }, error, ' ', h('button', { className: 'iw-btn', onClick: reload }, t('retry'))) : null,
        notice ? h('div', { className: 'iw-notice', role: 'status' }, h('span', null, notice), h('button', { className: 'iw-btn', onClick: () => setNotice(null) }, t('notice.close'))) : null,
        h('div', { className: 'iw-tabs', role: 'tablist' }, [['focus', focus], ['all', all], ['archived', archived]].map(([key, rows]) => h('button', { key, className: 'iw-tab', role: 'tab', 'aria-selected': view === key, 'aria-current': view === key, onClick: () => changeView(key) }, t(`view.${key}`, { count: rows.length })))),
        status === 'loading' ? h('div', { className: 'iw-empty' }, t('loading')) : status === 'error' ? null : h('div', { className: 'iw-layout' },
          h('div', { className: 'iw-list' }, shown.length === 0 ? h('div', { className: 'iw-empty' }, h('b', null, t('empty.title')), t(automation.enabled ? 'empty.hint' : 'empty.off')) : shown.map(item => h('button', {
            key: item.id, className: 'iw-card', 'data-selected': item.id === selectedId, onClick: () => selectIdea(item.id),
          }, badge(item), h('div', { className: 'iw-card-title' }, item.text), h('div', { className: 'iw-card-next' }, item.nextAction || item.lastResult || t('next.empty'))))),
          !selected || !form ? h('div', { className: 'iw-detail iw-empty' }, t('empty.title')) : h('article', { className: 'iw-detail' },
            h('div', { className: 'iw-detail-head' }, h('div', null, badge(selected), h('div', { style: { marginTop: '9px' } },
              h('input', { className: 'iw-title-input', 'aria-label': t('ideaTitle'), value: form.text, maxLength: MAX_TEXT, onChange: event => editForm({ text: event.target.value }) }))),
              h('div', { className: 'iw-actions' },
                selected.status === 'archived' ? h('button', { className: 'iw-btn', disabled: busy, onClick: () => perform({ action: 'restore', id: selected.id }) }, t('restore')) : null,
                selected.stage === 'idea' && selected.status !== 'archived' ? h('button', { className: 'iw-btn iw-btn-primary', disabled: busy, onClick: () => perform({ action: 'start', id: selected.id }) }, t('start')) : null,
                selected.stage === 'incubation' && selected.status !== 'archived' ? h('button', { className: 'iw-btn iw-btn-primary', disabled: busy, onClick: () => { if (window.confirm(t('productConfirm'))) void perform({ action: 'product', id: selected.id }) } }, t('product')) : null,
                ['paused', 'blocked'].includes(selected.status) ? h('button', { className: 'iw-btn', disabled: busy, onClick: () => perform({ action: 'resume', id: selected.id }) }, t('resume')) : null,
                ['inbox', 'active', 'blocked', 'waiting'].includes(selected.status) ? h('button', { className: 'iw-btn', disabled: busy, onClick: () => perform({ action: 'pause', id: selected.id }) }, t('pause')) : null,
                selected.status !== 'archived' ? h('button', { className: 'iw-btn iw-btn-danger', disabled: busy, onClick: () => { if (window.confirm(t('archiveConfirm'))) void perform({ action: 'archive', id: selected.id }) } }, t('archive')) : null)),
            selected.status === 'waiting' ? h('div', { className: 'iw-decision' }, h('div', { className: 'iw-decision-title' }, t('decision')), h('div', { className: 'iw-decision-text' }, selected.decisionRequest), h('div', { className: 'iw-decision-actions' },
              h('input', { className: 'iw-input', value: decisionNext, placeholder: t('decisionNext'), 'aria-label': t('decisionNext'), onChange: event => setDecisionNext(event.target.value) }),
              h('button', { className: 'iw-btn iw-btn-primary', disabled: busy, onClick: () => perform({ action: 'resolve', id: selected.id, nextAction: decisionNext || selected.nextAction }) }, t('resolve')))) : null,
            conflict ? h('div', { className: 'iw-conflict', role: 'status' }, t('conflict'), ' ', h('button', { className: 'iw-btn', onClick: loadLatest }, t('loadLatest'))) : null,
            h('div', { className: 'iw-form' },
              field('hypothesis', t('hypothesis'), h('textarea', { className: 'iw-textarea', value: form.hypothesis, onChange: event => editForm({ hypothesis: event.target.value }) })),
              field('uncertainty', t('uncertainty'), h('textarea', { className: 'iw-textarea', value: form.uncertainty, onChange: event => editForm({ uncertainty: event.target.value }) })),
              field('next', t('next'), h('input', { className: 'iw-input', value: form.nextAction, maxLength: MAX_TEXT, onChange: event => editForm({ nextAction: event.target.value }) })),
              field('analysis', t('analysis'), h('textarea', { className: 'iw-textarea iw-analysis', value: form.analysis, onChange: event => editForm({ analysis: event.target.value }) })),
              h('div', { className: 'iw-grid' },
                field('priority', t('priority'), h('select', { className: 'iw-select', value: form.priority, onChange: event => editForm({ priority: event.target.value }) }, ['high', 'normal', 'low'].map(value => h('option', { key: value, value }, t(`priority.${value}`))))),
                field('autonomy', t('autonomy'), h('select', { className: 'iw-select', value: form.autonomy, onChange: event => editForm({ autonomy: event.target.value }) }, ['research', 'prototype', 'manual'].map(value => h('option', { key: value, value }, t(`autonomy.${value}`))))),
                field('reviewAt', t('reviewAt'), h('input', { className: 'iw-input', type: 'date', value: form.reviewAt, onChange: event => editForm({ reviewAt: event.target.value }) }))),
              h('button', { className: 'iw-btn iw-btn-primary', disabled: busy || conflict || !form.text.trim(), onClick: save }, t('save'))),
            selected.lastResult ? h('div', null, h('h2', { className: 'iw-section-title' }, t('last')), h('div', { className: 'iw-result' }, selected.lastResult)) : null,
            h('h2', { className: 'iw-section-title' }, t('timeline')),
            selectedRuns.length === 0 ? h('div', { className: 'iw-empty' }, t('timeline.empty')) : h('div', { className: 'iw-runs' }, selectedRuns.slice(0, 20).map(run => h('div', { className: 'iw-run', key: run.id },
              h('div', { className: 'iw-run-head' }, h('span', null, run.summary, ' · ', t(`run.${run.status}`)), h('span', { className: 'iw-run-time' }, new Date(run.startedAt).toLocaleString())),
              run.result ? h('div', { className: 'iw-run-result' }, run.result) : null,
              run.artifacts?.length ? h('div', null, h('span', { className: 'iw-run-time' }, t('artifacts')), run.artifacts.map((artifact, index) => h('span', { className: 'iw-artifact', key: index },
                /^https?:\/\//.test(artifact.path) ? h('a', { className: 'iw-artifact-link', href: artifact.path, target: '_blank', rel: 'noreferrer' }, artifact.label) : artifact.label,
                artifact.path !== artifact.label ? ` · ${artifact.path}` : '', ' ',
                /^https?:\/\//.test(artifact.path) ? null : h('button', { className: 'iw-btn', onClick: () => copyPath(artifact.path) }, t('copyPath'))))) : null)))))
      ))
    }

    /**
     * Client plugin body: register the dictionaries, the sidebar entry, and the page.
     * @param ctx - Client plugin context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'todo-panel: dictionaries')
      ctx.effect(() => ctx.locale.register(WB_NS, { zh: WB_ZH, en: WB_EN }), 'todo-panel: workbench dictionaries')
      const t = key => ctx.locale.bind(NS)(key)
      const wt = key => ctx.locale.bind(WB_NS)(key)
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 30,
            label: () => t('panel.title'),
          },
          PanelIcon,
        ),
      )
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: WORKBENCH_PANEL_ID,
            order: 29,
            label: () => wt('panel.title'),
          },
          WorkbenchIcon,
        ),
      )
      ctx.slots.inject('main', () =>
        ctx.slots.register(
          {
            name: 'main',
            key: PANEL_ID,
            locale: NS,
          },
          TodoPanel,
        ),
      )
      ctx.slots.inject('main', () =>
        ctx.slots.register(
          {
            name: 'main',
            key: WORKBENCH_PANEL_ID,
            locale: WB_NS,
          },
          Workbench,
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    }
  },
})

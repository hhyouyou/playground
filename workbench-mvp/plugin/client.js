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
      'panel.title': '推进台', 'title': 'Idea 推进台', 'subtitle': '让有价值的想法，持续获得下一步进展',
      'capture.open': '＋ 记录 Idea', 'capture.placeholder': '用一句话记录新 Idea', 'capture.add': '记录', 'capture.close': '取消',
      'nav.waiting': '待我决策 {count}', 'nav.active': '推进中 {count}', 'nav.inbox': '收集箱 {count}', 'nav.archived': '已归档 {count}',
      'list.title': '我的 Idea', 'list.sort': '动态排序', 'list.waiting': '等待 AI 完成低成本评估', 'list.queue': '进入队列 · 自动调研',
      'empty.title': '这里还没有 Idea', 'empty.hint': '切换到其他分组，或记录一个新的想法。',
      'stage.idea': 'Idea', 'stage.incubation': '孵化', 'stage.product': '产品',
      'status.inbox': '待评估', 'status.active': '进行中', 'status.waiting': '待我决策', 'status.paused': '已暂停', 'status.blocked': '受阻', 'status.archived': '已归档',
      'automation.active': '自动推进中 · {frequency}', 'automation.inactive': '自动推进已关闭', 'automation.run': '立即运行', 'automation.settings': '设置',
      'automation.on': '开启自动推进', 'automation.off': '关闭自动推进', 'automation.enabled': '周期自动推进已开启', 'automation.disabled': '周期自动推进已关闭',
      'automation.hint': 'Worker 每轮只领取一个 Idea，并跳过暂停、归档和待决策项。系统权限仍由 DSH 授权与审批控制。',
      'frequency': '自动推进频率', 'every.30': '每 30 分钟', 'every.60': '每小时', 'every.360': '每 6 小时', 'every.1440': '每天 1 次',
      'runQueued': '本轮推进已投递，周期自动推进设置未改变', 'notice.close': '关闭',
      'detail.more': '更多操作', 'decision.title': '需要你的决定', 'decision.continue': '继续验证', 'decision.adjust': '调整方向', 'decision.report': '查看验证报告',
      'decision.next': '写下调整后的下一动作', 'decision.save': '保存并继续', 'decision.saved': '决策已记录，Idea 已回到推进队列',
      'tabs.overview': '概览', 'tabs.evidence': '证据与产物', 'tabs.runs': '推进记录', 'tabs.settings': '设置',
      'next': '下一动作', 'next.empty': '等待 AI 评估后生成下一动作', 'edit': '编辑', 'review': '下次复盘：{date}', 'review.empty': '尚未设置复盘日期',
      'hypothesis': '价值假设', 'uncertainty': '关键不确定性', 'last': '最近进展', 'emptyText': '尚未填写',
      'artifacts': '相关产物', 'artifacts.all': '全部证据与产物', 'artifacts.empty': '还没有关联产物。', 'copyPath': '复制路径', 'copied': '路径已复制', 'open': '打开',
      'runs.empty': '还没有推进记录。', 'run.running': '执行中', 'run.completed': '已完成', 'run.failed': '未完成',
      'analysis': '评估与证据', 'evidence.empty': '还没有评估报告。AI 完成推进后会在这里留下证据。',
      'ideaTitle': 'Idea 标题', 'save': '保存修改', 'saved': 'Idea 已保存', 'reviewAt': '下次复盘', 'priority': '优先级', 'autonomy': '自动工作范围',
      'priority.high': '高', 'priority.normal': '普通', 'priority.low': '低',
      'autonomy.research': '约定自动调研', 'autonomy.prototype': '约定可做本地 Demo', 'autonomy.manual': '不自动领取',
      'conflict': 'AI 已写入新进展。为避免覆盖，请先载入最新内容，再重新编辑。', 'loadLatest': '载入最新内容',
      'discardConfirm': '当前 Idea 有未保存修改，切换后会丢失。仍要切换吗？',
      'start': '批准进入孵化', 'product': '批准产品化', 'pause': '暂停推进', 'resume': '恢复推进', 'archive': '归档 Idea', 'restore': '恢复到收集箱',
      'archiveConfirm': '归档后不会再被自动领取。确定归档这个 Idea 吗？',
      'productConfirm': '产品化会扩大投入。确认已有试用证据，并批准进入产品阶段吗？',
      'queue.note': '队列按优先级与复盘时间动态排序', 'loading': '正在读取推进台…', 'retry': '重新读取',
    }
    const WB_EN = {
      'panel.title': 'Incubator', 'title': 'Idea workbench', 'subtitle': 'Keep valuable ideas moving with a clear next step',
      'capture.open': '＋ Capture idea', 'capture.placeholder': 'Capture an idea in one line', 'capture.add': 'Capture', 'capture.close': 'Cancel',
      'nav.waiting': 'Decisions {count}', 'nav.active': 'In progress {count}', 'nav.inbox': 'Inbox {count}', 'nav.archived': 'Archived {count}',
      'list.title': 'My ideas', 'list.sort': 'Dynamic order', 'list.waiting': 'Waiting for a lightweight AI assessment', 'list.queue': 'Queued · automatic research',
      'empty.title': 'No ideas here yet', 'empty.hint': 'Switch groups or capture a new idea.',
      'stage.idea': 'Idea', 'stage.incubation': 'Incubation', 'stage.product': 'Product',
      'status.inbox': 'To assess', 'status.active': 'Active', 'status.waiting': 'Your decision', 'status.paused': 'Paused', 'status.blocked': 'Blocked', 'status.archived': 'Archived',
      'automation.active': 'Auto-advance · {frequency}', 'automation.inactive': 'Auto-advance is off', 'automation.run': 'Run now', 'automation.settings': 'Settings',
      'automation.on': 'Enable auto-advance', 'automation.off': 'Disable auto-advance', 'automation.enabled': 'Recurring auto-advance enabled', 'automation.disabled': 'Recurring auto-advance disabled',
      'automation.hint': 'The Worker claims one idea per run and skips paused, archived, and decision-blocked items. DSH authorization and approvals still govern system permissions.',
      'frequency': 'Auto-advance frequency', 'every.30': 'Every 30 minutes', 'every.60': 'Hourly', 'every.360': 'Every 6 hours', 'every.1440': 'Once a day',
      'runQueued': 'Run delivered; recurring automation is unchanged', 'notice.close': 'Dismiss',
      'detail.more': 'More actions', 'decision.title': 'Your decision is needed', 'decision.continue': 'Continue validation', 'decision.adjust': 'Adjust direction', 'decision.report': 'View validation report',
      'decision.next': 'Write the adjusted next action', 'decision.save': 'Save and continue', 'decision.saved': 'Decision recorded; the idea is back in the queue',
      'tabs.overview': 'Overview', 'tabs.evidence': 'Evidence & artifacts', 'tabs.runs': 'Progress runs', 'tabs.settings': 'Settings',
      'next': 'Next action', 'next.empty': 'AI will propose the next action after assessment', 'edit': 'Edit', 'review': 'Next review: {date}', 'review.empty': 'No review date set',
      'hypothesis': 'Value hypothesis', 'uncertainty': 'Key uncertainty', 'last': 'Latest progress', 'emptyText': 'Not provided yet',
      'artifacts': 'Artifacts', 'artifacts.all': 'All evidence and artifacts', 'artifacts.empty': 'No artifacts linked yet.', 'copyPath': 'Copy path', 'copied': 'Path copied', 'open': 'Open',
      'runs.empty': 'No progress runs yet.', 'run.running': 'Running', 'run.completed': 'Completed', 'run.failed': 'Unfinished',
      'analysis': 'Assessment and evidence', 'evidence.empty': 'No assessment yet. AI will leave evidence here after a run.',
      'ideaTitle': 'Idea title', 'save': 'Save changes', 'saved': 'Idea saved', 'reviewAt': 'Next review', 'priority': 'Priority', 'autonomy': 'Automatic work scope',
      'priority.high': 'High', 'priority.normal': 'Normal', 'priority.low': 'Low',
      'autonomy.research': 'Research instruction', 'autonomy.prototype': 'Local demo instruction', 'autonomy.manual': 'Do not auto-claim',
      'conflict': 'AI has written new progress. Load the latest version before editing to avoid overwriting it.', 'loadLatest': 'Load latest',
      'discardConfirm': 'This idea has unsaved edits that will be lost when switching. Continue?',
      'start': 'Approve incubation', 'product': 'Approve productization', 'pause': 'Pause', 'resume': 'Resume', 'archive': 'Archive idea', 'restore': 'Restore to inbox',
      'archiveConfirm': 'Archived ideas are never auto-claimed. Archive this idea?',
      'productConfirm': 'Productization increases investment. Approve only if trial evidence supports it. Continue?',
      'queue.note': 'Ordered dynamically by priority and review date', 'loading': 'Reading the workbench…', 'retry': 'Reload',
    }
    const WB_CSS = `
.iw-page{--iw-accent:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));--iw-accent-soft:color-mix(in srgb,var(--iw-accent) 7%,var(--dsw-alias-bg-base));--iw-accent-border:color-mix(in srgb,var(--iw-accent) 24%,transparent);--iw-border:color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent);--iw-muted:var(--dsw-alias-label-tertiary);width:100%;height:100%;min-height:0;box-sizing:border-box;overflow:auto;padding:calc(var(--dsh-frame-top-clearance,0px) + 30px) 40px 52px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.iw-page :where(button,input,textarea,select,a):focus-visible{outline:2px solid var(--iw-accent);outline-offset:2px}.iw-inner{max-width:1500px;margin:0 auto}.iw-head{display:flex;align-items:center;justify-content:space-between;gap:20px}.iw-brand{display:flex;align-items:center;gap:14px}.iw-logo{display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:11px;background:var(--iw-accent-soft);color:var(--iw-accent)}
.iw-title{margin:0;font-size:26px;font-weight:600;line-height:34px;letter-spacing:-.02em}.iw-sub{margin:2px 0 0;color:var(--iw-muted);font-size:13px}.iw-btn{border:1px solid var(--iw-border);border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:9px 14px;cursor:pointer;white-space:nowrap}.iw-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.iw-btn:disabled{opacity:.5;cursor:default}.iw-btn-primary{background:var(--iw-accent);border-color:transparent;color:var(--dsw-alias-label-on-color,var(--dsw-alias-label-primary-foreground))}.iw-btn-primary:hover{background:var(--iw-accent);color:var(--dsw-alias-label-on-color,var(--dsw-alias-label-primary-foreground));opacity:.9}.iw-btn-quiet{border-color:transparent;background:transparent}
.iw-topline{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:24px}.iw-nav{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.iw-nav-btn{border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;padding:8px 13px;cursor:pointer}.iw-nav-btn[aria-selected=true]{background:var(--iw-accent-soft);color:var(--iw-accent);font-weight:500}.iw-automation{display:flex;align-items:center;gap:8px}.iw-auto-status{display:flex;align-items:center;gap:7px;margin-right:8px;color:var(--dsw-alias-label-secondary);font-size:12px}.iw-auto-dot{width:7px;height:7px;border-radius:50%;background:var(--iw-muted)}.iw-auto-dot[data-on=true]{background:var(--dsw-alias-state-success-primary,var(--dsw-alias-state-done-primary))}
.iw-auto-panel{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;padding:12px 14px;border:1px solid var(--iw-border);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}.iw-auto-hint{flex:1;min-width:280px;color:var(--iw-muted);font-size:12px;line-height:1.55}.iw-select,.iw-input,.iw-textarea{box-sizing:border-box;border:1px solid var(--iw-border);border-radius:9px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;font-size:13px;padding:9px 11px}.iw-select{width:auto}.iw-input{width:100%}.iw-textarea{width:100%;min-height:80px;resize:vertical;line-height:1.6}.iw-textarea.iw-analysis{min-height:190px}.iw-capture-row{display:flex;gap:8px;margin-top:16px;padding:12px;border-radius:12px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--iw-border)}
.iw-notice,.iw-error{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;padding:10px 12px;border-radius:10px;font-size:12.5px}.iw-notice{background:var(--iw-accent-soft);color:var(--dsw-alias-label-secondary)}.iw-error{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent)}
.iw-layout{display:grid;grid-template-columns:minmax(280px,340px) minmax(0,1fr);gap:28px;align-items:start;margin-top:30px}.iw-list-head{display:flex;justify-content:space-between;align-items:center;margin:0 4px 14px}.iw-list-title{font-size:14px;font-weight:600}.iw-list-sort{font-size:11px;color:var(--iw-muted)}.iw-list{display:flex;flex-direction:column;gap:12px}.iw-card{position:relative;display:block;width:100%;box-sizing:border-box;text-align:left;border:1px solid var(--iw-border);border-radius:14px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;padding:17px;cursor:pointer;overflow:hidden}.iw-card:hover{background:var(--dsw-alias-interactive-bg-hover)}.iw-card[data-selected=true]{background:var(--iw-accent-soft);border-color:var(--iw-accent-border)}.iw-card[data-selected=true]:before{content:"";position:absolute;left:0;top:16px;bottom:16px;width:3px;border-radius:3px;background:var(--iw-accent)}
.iw-card-title{margin:14px 0 12px;font-size:14.5px;font-weight:600;line-height:1.55;overflow-wrap:anywhere}.iw-card-next{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55}.iw-card-label{margin-bottom:4px;color:var(--iw-muted);font-size:10.5px}.iw-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px}.iw-badge{display:inline-flex;align-items:center;border-radius:999px;padding:2px 8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:1.6}.iw-badge[data-tone=waiting],.iw-badge[data-tone=active]{color:var(--iw-accent)}.iw-queue-note{display:flex;align-items:center;gap:8px;margin:20px 6px;color:var(--iw-muted);font-size:11px}.iw-queue-note:before{content:"";width:5px;height:5px;border-radius:50%;background:var(--iw-muted)}
.iw-detail{min-width:0;box-sizing:border-box;border:1px solid var(--iw-border);border-radius:18px;background:var(--dsw-alias-bg-layer-1);padding:28px 30px 30px;box-shadow:var(--dsw-elevation-soft)}.iw-detail-head{position:relative}.iw-detail-title-row{display:flex;align-items:flex-start;justify-content:space-between;gap:18px}.iw-detail-title{margin:0;font-size:21px;font-weight:600;line-height:1.45;letter-spacing:-.01em;overflow-wrap:anywhere}.iw-more{border:0;background:transparent;color:var(--iw-muted);font:inherit;font-size:20px;padding:0 4px;cursor:pointer}.iw-menu{position:absolute;right:0;top:36px;z-index:5;display:flex;flex-direction:column;min-width:168px;padding:6px;border-radius:10px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));box-shadow:var(--dsw-elevation-prominent)}.iw-menu button{border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;text-align:left;padding:9px 10px;cursor:pointer}.iw-menu button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.iw-menu button:disabled{opacity:.45;cursor:default}.iw-menu .iw-danger:hover{color:var(--dsw-alias-state-error-primary)}
.iw-stages{display:flex;align-items:center;gap:8px;margin-top:20px}.iw-stage{display:flex;align-items:center;gap:7px;color:var(--iw-muted);font-size:11.5px}.iw-stage-dot{display:flex;align-items:center;justify-content:center;width:18px;height:18px;border:1px solid var(--iw-border);border-radius:50%;font-size:10px}.iw-stage[data-state=done]{color:var(--dsw-alias-label-secondary)}.iw-stage[data-state=done] .iw-stage-dot{border-color:var(--iw-accent-border);color:var(--iw-accent)}.iw-stage[data-state=current]{color:var(--iw-accent);font-weight:500}.iw-stage[data-state=current] .iw-stage-dot{border:5px solid var(--iw-accent)}.iw-stage-line{width:48px;height:1px;background:var(--iw-border);margin:0 4px}
.iw-decision{position:relative;margin-top:26px;padding:20px 22px;border:1px solid var(--iw-accent-border);border-radius:14px;background:var(--iw-accent-soft);overflow:hidden}.iw-decision:before{content:"";position:absolute;left:0;top:20px;bottom:20px;width:3px;background:var(--iw-accent)}.iw-decision-title{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600}.iw-decision-icon{display:flex;align-items:center;justify-content:center;width:25px;height:25px;border-radius:50%;background:var(--dsw-alias-bg-layer-1);color:var(--iw-accent)}.iw-decision-text{margin:10px 0 16px 35px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.65;white-space:pre-wrap}.iw-decision-actions{display:flex;align-items:center;flex-wrap:wrap;gap:9px;margin-left:35px}.iw-decision-link{margin-left:auto;border:0;background:transparent;color:var(--iw-accent);font:inherit;font-size:12px;cursor:pointer}.iw-decision-edit{display:flex;gap:8px;flex:1 1 320px;min-width:0}.iw-decision-edit .iw-input{background:var(--dsw-alias-bg-layer-1);min-width:0}
.iw-tabs{display:flex;gap:30px;margin-top:26px;border-bottom:1px solid var(--iw-border)}.iw-tab{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:0 0 12px;cursor:pointer}.iw-tab[aria-selected=true]{color:var(--iw-accent);font-weight:500;box-shadow:0 2px 0 var(--iw-accent)}.iw-body{padding-top:26px}.iw-section-label{color:var(--iw-muted);font-size:11.5px;margin-bottom:10px}.iw-next-head{display:flex;justify-content:space-between;gap:20px;align-items:flex-start}.iw-next{margin:0;font-size:17px;font-weight:600;line-height:1.55}.iw-edit{border:0;background:transparent;color:var(--iw-accent);font:inherit;font-size:12px;cursor:pointer}.iw-review{margin-top:8px;color:var(--dsw-alias-label-secondary);font-size:12px}.iw-divider{height:1px;background:var(--iw-border);margin:26px 0}.iw-two-col{display:grid;grid-template-columns:1fr 1fr;gap:36px}.iw-two-col>div+div{border-left:1px solid var(--iw-border);padding-left:36px}.iw-section-title{display:flex;align-items:center;gap:8px;margin:0 0 12px;font-size:13px;font-weight:600}.iw-section-title:before{content:"";width:6px;height:6px;border-radius:50%;background:var(--iw-accent)}.iw-prose{margin:0;color:var(--dsw-alias-label-secondary);font-size:13.5px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}.iw-latest{display:flex;gap:10px;align-items:flex-start}.iw-check{display:flex;align-items:center;justify-content:center;flex:none;width:20px;height:20px;border-radius:50%;background:var(--iw-accent-soft);color:var(--iw-accent);font-size:11px}.iw-artifact-list{display:flex;flex-wrap:wrap;gap:9px}.iw-artifact{display:inline-flex;align-items:center;gap:8px;max-width:100%;box-sizing:border-box;border:1px solid var(--iw-border);border-radius:9px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;padding:9px 12px;text-decoration:none;cursor:pointer;overflow-wrap:anywhere}.iw-artifact:hover{border-color:var(--iw-accent-border);color:var(--iw-accent)}.iw-empty{padding:48px 12px;text-align:center;color:var(--iw-muted);font-size:13px;line-height:1.7}.iw-empty b{display:block;color:var(--dsw-alias-label-secondary);font-weight:500}.iw-runs{display:flex;flex-direction:column}.iw-run{padding:0 0 24px 18px;border-left:1px solid var(--iw-border)}.iw-run-head{display:flex;justify-content:space-between;gap:14px;font-size:13px;font-weight:500}.iw-run-time{color:var(--iw-muted);font-size:11px;font-weight:400;white-space:nowrap}.iw-run-result{margin-top:7px;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.65;white-space:pre-wrap}.iw-run-artifacts{margin-top:9px}
.iw-form{display:grid;gap:16px}.iw-field{display:block;min-width:0}.iw-field>span{display:block;margin-bottom:6px;color:var(--dsw-alias-label-secondary);font-size:11.5px}.iw-form-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.iw-form-grid .iw-select{width:100%}.iw-form-actions{display:flex;align-items:center;gap:10px}.iw-conflict{margin-bottom:16px;padding:12px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px}.iw-title-input{font-size:16px;font-weight:500}
@media(max-width:1000px){.iw-page{padding-left:24px;padding-right:24px}.iw-layout{grid-template-columns:1fr}.iw-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.iw-list-head,.iw-queue-note{grid-column:1/-1}.iw-topline{align-items:flex-start;flex-direction:column}.iw-automation{width:100%;flex-wrap:wrap}}
@media(max-width:640px){.iw-page{padding-left:16px;padding-right:16px}.iw-head{align-items:flex-start}.iw-title{font-size:22px}.iw-sub{display:none}.iw-list{grid-template-columns:1fr}.iw-detail{padding:22px 18px}.iw-two-col,.iw-form-grid{grid-template-columns:1fr}.iw-two-col>div+div{border-left:0;border-top:1px solid var(--iw-border);padding:24px 0 0}.iw-tabs{gap:18px;overflow-x:auto}.iw-decision-link{margin-left:0}.iw-auto-status{width:100%}.iw-stage-line{width:22px}}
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
          accept(value); setStatus('ready'); return value
        } catch (cause) { setStatus('error'); setError(cause instanceof Error ? cause.message : String(cause)); return null }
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
      const { items, runs, automation, status, error, reload, run, report } = useWorkbench()
      const [view, setView] = React.useState('waiting')
      const [detailTab, setDetailTab] = React.useState('overview')
      const [selectedId, setSelectedId] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [captureOpen, setCaptureOpen] = React.useState(false)
      const [autoOpen, setAutoOpen] = React.useState(false)
      const [menuOpen, setMenuOpen] = React.useState(false)
      const [decisionEdit, setDecisionEdit] = React.useState(false)
      const [draft, setDraft] = React.useState('')
      const [decisionNext, setDecisionNext] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [dirty, setDirty] = React.useState(false)
      const [baseVersion, setBaseVersion] = React.useState(null)
      const [conflict, setConflict] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const formIdentity = React.useRef(null)
      const busyRef = React.useRef(false)
      const hasUnsaved = dirty || (decisionEdit && decisionNext.trim() !== '')
      const byId = React.useMemo(() => new Map(items.map(item => [item.id, item])), [items])
      const groups = {
        waiting: items.filter(item => item.status === 'waiting'),
        active: items.filter(item => ['active', 'blocked', 'paused'].includes(item.status)),
        inbox: items.filter(item => item.status === 'inbox'),
        archived: items.filter(item => item.status === 'archived'),
      }
      const shown = groups[view]
      const selected = byId.get(selectedId) || null
      const makeForm = item => item ? {
        text: item.text, hypothesis: item.hypothesis || '', uncertainty: item.uncertainty || '', analysis: item.analysis || '',
        nextAction: item.nextAction || '', reviewAt: item.reviewAt || '', priority: item.priority || 'normal', autonomy: item.autonomy || 'research',
      } : null
      React.useEffect(() => {
        if (shown.some(item => item.id === selectedId)) return
        /* Background status changes must not silently discard an edited form or decision draft. */
        if (selectedId && hasUnsaved) return
        setSelectedId(shown[0]?.id || null)
      }, [view, items, selectedId, hasUnsaved])
      React.useEffect(() => {
        setDecisionNext(''); setDecisionEdit(false); setMenuOpen(false); setDetailTab('overview')
      }, [selectedId])
      React.useEffect(() => {
        if (!selected) { formIdentity.current = null; setForm(null); setDirty(false); setConflict(false); return }
        const identityChanged = formIdentity.current !== selected.id
        if (identityChanged || !dirty) {
          formIdentity.current = selected.id; setForm(makeForm(selected)); setBaseVersion(selected.progressAt); setDirty(false); setConflict(false)
        } else if (selected.progressAt !== baseVersion) setConflict(true)
      }, [selectedId, selected?.progressAt])
      const editForm = patch => { setForm(current => ({ ...current, ...patch })); setDirty(true) }
      const discardDrafts = () => {
        formIdentity.current = null
        setForm(null); setDirty(false); setConflict(false); setDecisionNext(''); setDecisionEdit(false)
      }
      const approveDiscard = () => {
        if (!hasUnsaved) return true
        if (!window.confirm(t('discardConfirm'))) return false
        discardDrafts()
        return true
      }
      const selectIdea = id => {
        if (id === selectedId) return
        if (!approveDiscard()) return
        setSelectedId(id)
      }
      const changeView = next => {
        if (next === view) return
        if (!approveDiscard()) return
        setView(next)
        setSelectedId(groups[next][0]?.id || null)
      }
      const perform = async op => {
        if (busyRef.current) return false
        const changesView = ['start', 'product', 'pause', 'resume', 'archive', 'restore', 'resolve'].includes(op.action)
        const consumesDecisionDraft = op.action === 'resolve' && decisionEdit
        if (changesView && (dirty || (hasUnsaved && !consumesDecisionDraft)) && !approveDiscard()) return false
        if (changesView) setSelectedId(op.id)
        busyRef.current = true; setBusy(true)
        try {
          const outcome = await run(op); const ok = outcome === true
          if (ok) {
            setMenuOpen(false)
            if (op.action === 'runNow') setNotice(t('runQueued'))
            if (op.action === 'automation') setNotice(t(op.enabled ? 'automation.enabled' : 'automation.disabled'))
            if (op.action === 'resolve') { setNotice(t('decision.saved')); setDecisionEdit(false); setDecisionNext('') }
            if (['start', 'product', 'pause', 'resume', 'resolve'].includes(op.action)) setView('active')
            if (op.action === 'archive') setView('archived')
            if (op.action === 'restore') setView('inbox')
          }
          return outcome
        } finally { busyRef.current = false; setBusy(false) }
      }
      const addIdea = async () => {
        const text = draft.trim()
        if (!text || busyRef.current) return
        if (view !== 'inbox' && !approveDiscard()) return
        busyRef.current = true; setBusy(true)
        try {
          const response = await fetch(OP_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'add', text, kind: 'idea' }) })
          const value = await response.json()
          if (!response.ok || value.ok !== true) throw new Error(value.error || `HTTP ${response.status}`)
          const created = value.items.find(item => item.kind === 'idea' && item.text === text)
          setDraft(''); setCaptureOpen(false); setView('inbox'); setSelectedId(created?.id || null); await reload()
        } catch (cause) { report(cause instanceof Error ? cause.message : String(cause)) }
        finally { busyRef.current = false; setBusy(false) }
      }
      const save = async () => {
        if (!form || !selected || conflict) return
        setDirty(false)
        const outcome = await perform({ action: 'update', id: selected.id, ...form, reviewAt: form.reviewAt || null, expectedVersion: baseVersion })
        if (outcome === true) { setConflict(false); setNotice(t('saved')) } else { setDirty(true); if (outcome === 'conflict') setConflict(true) }
      }
      const loadLatest = async () => {
        if (!selected || busyRef.current) return
        const id = selected.id
        busyRef.current = true; setBusy(true)
        try {
          const latest = await reload()
          const fresh = latest?.items.find(item => item.id === id)
          if (!fresh) return
          setForm(makeForm(fresh)); setBaseVersion(fresh.progressAt); setDirty(false); setConflict(false)
        } finally { busyRef.current = false; setBusy(false) }
      }
      const copyPath = async path => { try { await navigator.clipboard.writeText(path); setNotice(t('copied')) } catch (cause) { report(cause instanceof Error ? cause.message : String(cause)) } }
      const field = (key, label, control) => h('label', { className: 'iw-field', key }, h('span', null, label), control)
      const badge = item => h('span', { className: 'iw-meta' },
        h('span', { className: 'iw-badge' }, t(`stage.${item.stage}`)),
        h('span', { className: 'iw-badge', 'data-tone': item.status }, t(`status.${item.status}`)))
      const selectedRuns = selected ? runs.filter(run => run.ideaId === selected.id) : []
      const artifacts = []
      const artifactKeys = new Set()
      for (const run of selectedRuns) for (const artifact of run.artifacts || []) {
        const key = `${artifact.label}\n${artifact.path}`
        if (!artifactKeys.has(key)) { artifactKeys.add(key); artifacts.push(artifact) }
      }
      const artifactLink = (artifact, index) => /^https?:\/\//.test(artifact.path)
        ? h('a', { className: 'iw-artifact', key: `${index}-${artifact.path}`, href: artifact.path, target: '_blank', rel: 'noreferrer', title: artifact.path }, artifact.label, ' ↗')
        : h('button', { className: 'iw-artifact', key: `${index}-${artifact.path}`, onClick: () => copyPath(artifact.path), title: `${artifact.path} · ${t('copyPath')}` }, artifact.label)
      const interval = [30, 60, 360, 1440].includes(automation.everyMinutes) ? automation.everyMinutes : 1440
      const stageSteps = selected ? h('div', { className: 'iw-stages' }, ['idea', 'incubation', 'product'].map((stage, index, stages) => {
        const current = stages.indexOf(selected.stage)
        const state = index < current ? 'done' : index === current ? 'current' : 'later'
        return h(React.Fragment, { key: stage },
          index > 0 ? h('span', { className: 'iw-stage-line' }) : null,
          h('span', { className: 'iw-stage', 'data-state': state }, h('span', { className: 'iw-stage-dot' }, state === 'done' ? '✓' : ''), t(`stage.${stage}`)))
      })) : null
      const menuAction = (action, label, danger = false) => h('button', { className: danger ? 'iw-danger' : '', disabled: busy, onClick: () => {
        if (action === 'archive' && !window.confirm(t('archiveConfirm'))) return
        if (action === 'product' && !window.confirm(t('productConfirm'))) return
        void perform({ action, id: selected.id })
      } }, label)
      const overview = selected ? h('div', null,
        h('div', { className: 'iw-section-label' }, t('next')),
        h('div', { className: 'iw-next-head' }, h('p', { className: 'iw-next' }, selected.nextAction || t('next.empty')), h('button', { className: 'iw-edit', onClick: () => setDetailTab('settings') }, `${t('edit')} →`)),
        h('div', { className: 'iw-review' }, selected.reviewAt ? t('review', { date: selected.reviewAt }) : t('review.empty')),
        h('div', { className: 'iw-divider' }),
        h('div', { className: 'iw-two-col' },
          h('div', null, h('h3', { className: 'iw-section-title' }, t('hypothesis')), h('p', { className: 'iw-prose' }, selected.hypothesis || t('emptyText'))),
          h('div', null, h('h3', { className: 'iw-section-title' }, t('uncertainty')), h('p', { className: 'iw-prose' }, selected.uncertainty || t('emptyText')))),
        selected.lastResult ? h('div', null, h('div', { className: 'iw-divider' }), h('h3', { className: 'iw-section-title' }, t('last')),
          h('div', { className: 'iw-latest' }, h('span', { className: 'iw-check' }, '✓'), h('p', { className: 'iw-prose' }, selected.lastResult))) : null,
        artifacts.length ? h('div', null, h('div', { className: 'iw-divider' }), h('div', { className: 'iw-section-label' }, t('artifacts')),
          h('div', { className: 'iw-artifact-list' }, artifacts.slice(0, 4).map(artifactLink))) : null) : null
      const evidence = selected ? h('div', null,
        h('h3', { className: 'iw-section-title' }, t('analysis')),
        selected.analysis ? h('p', { className: 'iw-prose' }, selected.analysis) : h('div', { className: 'iw-empty' }, t('evidence.empty')),
        h('div', { className: 'iw-divider' }), h('h3', { className: 'iw-section-title' }, t('artifacts.all')),
        artifacts.length ? h('div', { className: 'iw-artifact-list' }, artifacts.map(artifactLink)) : h('div', { className: 'iw-empty' }, t('artifacts.empty'))) : null
      const runHistory = selected ? (selectedRuns.length ? h('div', { className: 'iw-runs' }, selectedRuns.slice(0, 30).map(run => h('div', { className: 'iw-run', key: run.id },
        h('div', { className: 'iw-run-head' }, h('span', null, run.summary, ' · ', t(`run.${run.status}`)), h('span', { className: 'iw-run-time' }, new Date(run.startedAt).toLocaleString())),
        run.result ? h('div', { className: 'iw-run-result' }, run.result) : null,
        run.artifacts?.length ? h('div', { className: 'iw-artifact-list iw-run-artifacts' }, run.artifacts.map(artifactLink)) : null))) : h('div', { className: 'iw-empty' }, t('runs.empty'))) : null
      const settings = selected && form ? h('div', null,
        h('div', { className: 'iw-form' },
          field('title', t('ideaTitle'), h('input', { className: 'iw-input iw-title-input', value: form.text, maxLength: MAX_TEXT, onChange: event => editForm({ text: event.target.value }) })),
          field('next', t('next'), h('input', { className: 'iw-input', value: form.nextAction, maxLength: MAX_TEXT, onChange: event => editForm({ nextAction: event.target.value }) })),
          field('hypothesis', t('hypothesis'), h('textarea', { className: 'iw-textarea', value: form.hypothesis, onChange: event => editForm({ hypothesis: event.target.value }) })),
          field('uncertainty', t('uncertainty'), h('textarea', { className: 'iw-textarea', value: form.uncertainty, onChange: event => editForm({ uncertainty: event.target.value }) })),
          field('analysis', t('analysis'), h('textarea', { className: 'iw-textarea iw-analysis', value: form.analysis, onChange: event => editForm({ analysis: event.target.value }) })),
          h('div', { className: 'iw-form-grid' },
            field('priority', t('priority'), h('select', { className: 'iw-select', value: form.priority, onChange: event => editForm({ priority: event.target.value }) }, ['high', 'normal', 'low'].map(value => h('option', { key: value, value }, t(`priority.${value}`))))),
            field('autonomy', t('autonomy'), h('select', { className: 'iw-select', value: form.autonomy, onChange: event => editForm({ autonomy: event.target.value }) }, ['research', 'prototype', 'manual'].map(value => h('option', { key: value, value }, t(`autonomy.${value}`))))),
            field('reviewAt', t('reviewAt'), h('input', { className: 'iw-input', type: 'date', value: form.reviewAt, onChange: event => editForm({ reviewAt: event.target.value }) }))),
          h('div', { className: 'iw-form-actions' }, h('button', { className: 'iw-btn iw-btn-primary', disabled: busy || conflict || !form.text.trim(), onClick: save }, t('save'))))) : null

      return h('section', { className: 'iw-page' }, h('style', null, WB_CSS), h('div', { className: 'iw-inner' },
        h('header', { className: 'iw-head' }, h('div', { className: 'iw-brand' }, h('span', { className: 'iw-logo' }, h(WorkbenchIcon, { size: 19 })),
          h('div', null, h('h1', { className: 'iw-title' }, t('title')), h('p', { className: 'iw-sub' }, t('subtitle')))),
          h('button', { className: 'iw-btn iw-btn-primary', onClick: () => setCaptureOpen(!captureOpen), 'aria-expanded': captureOpen }, t('capture.open'))),
        captureOpen ? h('div', { className: 'iw-capture-row' },
          h('input', { className: 'iw-input', autoFocus: true, value: draft, maxLength: MAX_TEXT, placeholder: t('capture.placeholder'), 'aria-label': t('capture.placeholder'), onChange: event => setDraft(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); void addIdea() } if (event.key === 'Escape') setCaptureOpen(false) } }),
          h('button', { className: 'iw-btn iw-btn-primary', disabled: busy || !draft.trim(), onClick: addIdea }, t('capture.add')),
          h('button', { className: 'iw-btn', onClick: () => setCaptureOpen(false) }, t('capture.close'))) : null,
        h('div', { className: 'iw-topline' }, h('nav', { className: 'iw-nav', 'aria-label': t('title') }, ['waiting', 'active', 'inbox', 'archived'].map(key => h('button', {
          key, className: 'iw-nav-btn', 'aria-selected': view === key, onClick: () => changeView(key),
        }, t(`nav.${key}`, { count: groups[key].length })))),
          h('div', { className: 'iw-automation' }, h('span', { className: 'iw-auto-status' }, h('span', { className: 'iw-auto-dot', 'data-on': automation.enabled }),
            t(automation.enabled ? 'automation.active' : 'automation.inactive', { frequency: t(`every.${interval}`) })),
            h('button', { className: 'iw-btn', disabled: busy, onClick: () => perform({ action: 'runNow', everyMinutes: interval }) }, t('automation.run')),
            h('button', { className: 'iw-btn', 'aria-expanded': autoOpen, onClick: () => setAutoOpen(!autoOpen) }, t('automation.settings')))),
        autoOpen ? h('div', { className: 'iw-auto-panel' },
          h('button', { className: 'iw-btn', disabled: busy, onClick: () => perform({ action: 'automation', enabled: !automation.enabled, everyMinutes: interval }) }, t(automation.enabled ? 'automation.off' : 'automation.on')),
          h('select', { className: 'iw-select', 'aria-label': t('frequency'), value: interval, disabled: busy, onChange: event => perform({ action: 'automation', enabled: automation.enabled, everyMinutes: Number(event.target.value) }) }, [30, 60, 360, 1440].map(value => h('option', { key: value, value }, t(`every.${value}`)))),
          h('span', { className: 'iw-auto-hint' }, t('automation.hint'))) : null,
        error ? h('div', { className: 'iw-error', role: 'status' }, h('span', null, error), h('button', { className: 'iw-btn', onClick: reload }, t('retry'))) : null,
        notice ? h('div', { className: 'iw-notice', role: 'status' }, h('span', null, notice), h('button', { className: 'iw-btn iw-btn-quiet', onClick: () => setNotice(null) }, t('notice.close'))) : null,
        status === 'loading' ? h('div', { className: 'iw-empty' }, t('loading')) : status === 'error' ? null : h('div', { className: 'iw-layout' },
          h('aside', null, h('div', { className: 'iw-list-head' }, h('span', { className: 'iw-list-title' }, t('list.title')), h('span', { className: 'iw-list-sort' }, t('list.sort'))),
            h('div', { className: 'iw-list' }, shown.length ? shown.map(item => h('button', { key: item.id, className: 'iw-card', 'data-selected': item.id === selectedId, onClick: () => selectIdea(item.id) },
              badge(item), h('div', { className: 'iw-card-title' }, item.text),
              item.status === 'inbox' ? h('div', { className: 'iw-card-next' }, t('list.waiting'), h('div', null, t('list.queue'))) : h('div', null, h('div', { className: 'iw-card-label' }, t('next')), h('div', { className: 'iw-card-next' }, item.nextAction || item.lastResult || t('next.empty')))))
              : h('div', { className: 'iw-empty' }, h('b', null, t('empty.title')), t('empty.hint'))),
            h('div', { className: 'iw-queue-note' }, t('queue.note'))),
          !selected ? h('div', { className: 'iw-detail iw-empty' }, h('b', null, t('empty.title')), t('empty.hint')) : h('article', { className: 'iw-detail' },
            h('div', { className: 'iw-detail-head' }, h('div', { className: 'iw-detail-title-row' }, h('h2', { className: 'iw-detail-title' }, selected.text),
              h('button', { className: 'iw-more', 'aria-label': t('detail.more'), 'aria-expanded': menuOpen, onClick: () => setMenuOpen(!menuOpen) }, '···')),
              menuOpen ? h('div', { className: 'iw-menu' },
                selected.stage === 'idea' && selected.status !== 'archived' ? menuAction('start', t('start')) : null,
                selected.stage === 'incubation' && selected.status !== 'archived' ? menuAction('product', t('product')) : null,
                ['paused', 'blocked'].includes(selected.status) ? menuAction('resume', t('resume')) : null,
                ['inbox', 'active', 'waiting'].includes(selected.status) ? menuAction('pause', t('pause')) : null,
                selected.status === 'archived' ? menuAction('restore', t('restore')) : menuAction('archive', t('archive'), true)) : null,
              stageSteps),
            selected.status === 'waiting' ? h('div', { className: 'iw-decision' },
              h('div', { className: 'iw-decision-title' }, h('span', { className: 'iw-decision-icon' }, '!'), t('decision.title')),
              h('div', { className: 'iw-decision-text' }, selected.decisionRequest),
              h('div', { className: 'iw-decision-actions' }, decisionEdit ? h('div', { className: 'iw-decision-edit' },
                h('input', { className: 'iw-input', value: decisionNext, placeholder: t('decision.next'), 'aria-label': t('decision.next'), onChange: event => setDecisionNext(event.target.value) }),
                h('button', { className: 'iw-btn iw-btn-primary', disabled: busy || !decisionNext.trim(), onClick: () => perform({ action: 'resolve', id: selected.id, nextAction: decisionNext }) }, t('decision.save')))
                : h(React.Fragment, null,
                  h('button', { className: 'iw-btn iw-btn-primary', disabled: busy, onClick: () => perform({ action: 'resolve', id: selected.id, nextAction: selected.nextAction }) }, t('decision.continue')),
                  h('button', { className: 'iw-btn', onClick: () => setDecisionEdit(true) }, t('decision.adjust')),
                  h('button', { className: 'iw-decision-link', onClick: () => setDetailTab('evidence') }, `${t('decision.report')} →`)))) : null,
            conflict ? h('div', { className: 'iw-conflict', role: 'status' }, t('conflict'), ' ', h('button', { className: 'iw-btn', disabled: busy, onClick: loadLatest }, t('loadLatest'))) : null,
            h('div', { className: 'iw-tabs', role: 'tablist' }, ['overview', 'evidence', 'runs', 'settings'].map(key => h('button', { key, className: 'iw-tab', role: 'tab', 'aria-selected': detailTab === key, onClick: () => setDetailTab(key) }, t(`tabs.${key}`)))),
            h('div', { className: 'iw-body' }, detailTab === 'overview' ? overview : detailTab === 'evidence' ? evidence : detailTab === 'runs' ? runHistory : settings)))))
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

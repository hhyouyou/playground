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

    /**
     * Client plugin body: register the dictionaries, the sidebar entry, and the page.
     * @param ctx - Client plugin context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'todo-panel: dictionaries')
      const t = key => ctx.locale.bind(NS)(key)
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
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    }
  },
})

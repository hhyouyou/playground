window.__ModuleLoader__.load({
  id: '@local/dsh-home-maintenance',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React
    const NS = 'homeMaintenance'
    const PANEL_ID = 'home-maintenance'
    const VERSION = 2
    const STORAGE_KEY = '@local/dsh-home-maintenance:v2'
    const LEGACY_KEY = '@local/dsh-home-maintenance:v1'

    const CATEGORY_IDS = ['work', 'health', 'home', 'study', 'other']
    const ICON_IDS = new Set(['drop', 'tank', 'pump', 'filter', 'home', 'leaf', 'sun', 'spark', 'wind', 'washer'])
    const SENSOR_IDS = ['humidity', 'aqi', 'presence', 'washer']
    const PRESENCE_IDS = ['home', 'away']
    const WASHER_IDS = ['idle', 'running']
    const LIMIT = { events: 400, tasks: 400, routines: 120, automations: 40, log: 40 }
    const DAY_START = 7
    const DAY_END = 23
    const HOUR_HEIGHT = 46
    const AUTOMATION_COOLDOWN = 30 * 60 * 1000

    const DEFAULT_ROUTINES = [
      { id: 'humidifier-filter-clean', titleKey: 'taskFilterClean', rule: { type: 'interval', days: 7 }, kind: 'clean', icon: 'filter', builtIn: true, estimate: 10, category: 'home' },
      { id: 'humidifier-tank-clean', titleKey: 'taskTankClean', rule: { type: 'interval', days: 7 }, kind: 'clean', icon: 'tank', builtIn: true, estimate: 15, category: 'home' },
      { id: 'humidifier-pump-descale', titleKey: 'taskPump', rule: { type: 'interval', days: 30 }, kind: 'clean', icon: 'pump', builtIn: true, estimate: 30, category: 'home' },
      { id: 'humidifier-filter-replace', titleKey: 'taskFilterReplace', rule: { type: 'interval', days: 180 }, kind: 'replace', icon: 'drop', builtIn: true, estimate: 5, category: 'home' },
    ]

    function pad2(value) {
      return String(value).padStart(2, '0')
    }

    function parseDate(value) {
      const [year, month, day] = String(value).split('-').map(Number)
      return new Date(year, month - 1, day, 12)
    }

    function dateString(date) {
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }

    function todayString() {
      return dateString(new Date())
    }

    function addDays(value, days) {
      const date = parseDate(value)
      date.setDate(date.getDate() + days)
      return dateString(date)
    }

    function daysBetween(from, to) {
      return Math.round((parseDate(to) - parseDate(from)) / 86400000)
    }

    function dayOfWeek(value) {
      return parseDate(value).getDay()
    }

    function startOfWeek(value) {
      const offset = (dayOfWeek(value) + 6) % 7
      return addDays(value, -offset)
    }

    function weekDates(value) {
      const start = startOfWeek(value)
      return Array.from({ length: 7 }, (_, index) => addDays(start, index))
    }

    function validDate(value) {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
      const date = parseDate(value)
      return !Number.isNaN(date.getTime()) && dateString(date) === value
    }

    function validDays(value) {
      const number = Number(value)
      return Number.isInteger(number) && number >= 1 && number <= 730
    }

    function clampInt(value, min, max, fallback) {
      const number = Number(value)
      if (!Number.isFinite(number)) return fallback
      return Math.min(max, Math.max(min, Math.round(number)))
    }

    function oneOf(value, list, fallback) {
      return list.includes(value) ? value : fallback
    }

    function clean(value, max) {
      return typeof value === 'string' ? value.slice(0, max) : ''
    }

    function newId(prefix) {
      return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    }

    function minutesOf(value) {
      const match = /^(\d{1,2}):(\d{2})$/.exec(String(value))
      if (!match) return null
      const hours = Number(match[1])
      const minutes = Number(match[2])
      if (hours > 23 || minutes > 59) return null
      return hours * 60 + minutes
    }

    function timeString(minutes) {
      const safe = clampInt(minutes, 0, 1439, 540)
      return `${pad2(Math.floor(safe / 60))}:${pad2(safe % 60)}`
    }

    function formatDate(value, language, options = {}) {
      return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
        year: 'numeric', month: 'short', day: 'numeric', ...options,
      }).format(parseDate(value))
    }

    function formatMonth(value, language) {
      return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
        year: 'numeric', month: 'long',
      }).format(parseDate(value))
    }

    function monthShort(value, language) {
      return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', { month: 'short' }).format(parseDate(value))
    }

    function formatDateTime(epoch, language) {
      if (!epoch) return ''
      return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      }).format(new Date(epoch))
    }

    function formatDuration(minutes, t) {
      const safe = Math.max(1, Math.round(minutes))
      if (safe < 60) return t('minutesShort', { n: String(safe) })
      const hours = Math.floor(safe / 60)
      const rest = safe % 60
      return rest ? t('hoursMinutes', { h: String(hours), m: String(rest) }) : t('hoursShort', { n: String(hours) })
    }

    function relativeDay(value, today, t) {
      const offset = daysBetween(today, value)
      if (offset === 0) return t('today')
      if (offset === 1) return t('tomorrow')
      if (offset === -1) return t('yesterday')
      return t(`weekday${dayOfWeek(value)}`)
    }

    function itemTitle(item, t) {
      return item.titleKey ? t(item.titleKey) : item.title
    }

    function ruleLabel(rule, t, language) {
      if (rule.type === 'weekly') {
        const days = rule.weekdays.map(index => t(`weekdayShort${index}`)).join(language === 'zh' ? '、' : ', ')
        return t('weeklyOn', { days })
      }
      return t('everyDays', { days: String(rule.days) })
    }

    function dedupe(list, prefix) {
      const seen = new Set()
      return list.filter(item => {
        const key = `${prefix}:${item.id}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }

    function sanitizeEvent(raw) {
      if (!raw || typeof raw !== 'object') return null
      const titleKey = clean(raw.titleKey, 48)
      const title = clean(raw.title, 60).trim()
      if (!titleKey && !title) return null
      if (!validDate(raw.date)) return null
      const start = clampInt(raw.start, 0, 1439, 540)
      return {
        id: clean(raw.id, 100) || newId('event'),
        title,
        titleKey,
        date: raw.date,
        start,
        duration: clampInt(raw.duration, 5, 720, 60),
        category: oneOf(raw.category, CATEGORY_IDS, 'other'),
        note: clean(raw.note, 200),
        sample: raw.sample === true,
      }
    }

    function sanitizeTask(raw) {
      if (!raw || typeof raw !== 'object') return null
      const titleKey = clean(raw.titleKey, 48)
      const title = clean(raw.title, 60).trim()
      if (!titleKey && !title) return null
      const startRaw = raw.start
      return {
        id: clean(raw.id, 100) || newId('task'),
        title,
        titleKey,
        due: validDate(raw.due) ? raw.due : '',
        start: startRaw === null || startRaw === undefined || startRaw === '' ? null : clampInt(startRaw, 0, 1439, 540),
        duration: clampInt(raw.duration, 5, 480, 30),
        priority: oneOf(raw.priority, ['normal', 'high'], 'normal'),
        done: raw.done === true,
        doneAt: validDate(raw.doneAt) ? raw.doneAt : '',
        category: oneOf(raw.category, CATEGORY_IDS, 'home'),
        note: clean(raw.note, 200),
        sample: raw.sample === true,
      }
    }

    function sanitizeRoutine(raw) {
      if (!raw || typeof raw !== 'object') return null
      const titleKey = clean(raw.titleKey, 48)
      const title = clean(raw.title, 60).trim()
      if (!titleKey && !title) return null
      let rule
      if (raw.rule && raw.rule.type === 'weekly' && Array.isArray(raw.rule.weekdays)) {
        const days = [...new Set(raw.rule.weekdays
          .map(Number)
          .filter(number => Number.isInteger(number) && number >= 0 && number <= 6))].sort()
        rule = days.length ? { type: 'weekly', weekdays: days } : { type: 'interval', days: 7 }
      } else {
        rule = { type: 'interval', days: clampInt(raw.rule && raw.rule.days, 1, 730, 7) }
      }
      const history = Array.isArray(raw.history)
        ? [...new Set(raw.history.filter(validDate))].sort().slice(-200) : []
      return {
        id: clean(raw.id, 100) || newId('routine'),
        title,
        titleKey,
        rule,
        kind: raw.kind === 'replace' ? 'replace' : 'clean',
        icon: ICON_IDS.has(raw.icon) ? raw.icon : 'home',
        builtIn: raw.builtIn === true,
        estimate: clampInt(raw.estimate, 5, 480, 15),
        category: oneOf(raw.category, CATEGORY_IDS, 'home'),
        lastDone: validDate(raw.lastDone) ? raw.lastDone : '',
        history,
        sample: raw.sample === true,
      }
    }

    function sanitizeAutomation(raw) {
      if (!raw || typeof raw !== 'object') return null
      const titleKey = clean(raw.titleKey, 48)
      const title = clean(raw.title, 60).trim()
      if (!titleKey && !title) return null
      const sensor = oneOf(raw.sensor, SENSOR_IDS, 'humidity')
      let op
      let value
      if (sensor === 'presence' || sensor === 'washer') {
        op = 'is'
        value = sensor === 'presence'
          ? oneOf(String(raw.value || ''), PRESENCE_IDS, 'home')
          : oneOf(String(raw.value || ''), WASHER_IDS, 'running')
      } else {
        op = oneOf(raw.op, ['above', 'below'], 'above')
        value = clampInt(raw.value, 0, sensor === 'humidity' ? 100 : 500, sensor === 'humidity' ? 65 : 80)
      }
      const action = oneOf(raw.action, ['task', 'reminder'], 'task')
      return {
        id: clean(raw.id, 100) || newId('rule'),
        title,
        titleKey,
        enabled: raw.enabled === true,
        sensor,
        op,
        value,
        presence: oneOf(raw.presence, ['any', ...PRESENCE_IDS], 'any'),
        action,
        taskTitle: clean(raw.taskTitle, 60),
        taskTitleKey: clean(raw.taskTitleKey, 48),
        taskDuration: clampInt(raw.taskDuration, 5, 240, 15),
        lastTriggeredAt: Number(raw.lastTriggeredAt) || 0,
        sample: raw.sample === true,
      }
    }

    function sanitizeSensors(raw) {
      const base = { humidity: 68, aqi: 42, presence: 'home', washer: 'idle', updatedAt: 0 }
      if (!raw || typeof raw !== 'object') return base
      return {
        humidity: clampInt(raw.humidity, 0, 100, 68),
        aqi: clampInt(raw.aqi, 0, 500, 42),
        presence: oneOf(raw.presence, PRESENCE_IDS, 'home'),
        washer: oneOf(raw.washer, WASHER_IDS, 'idle'),
        updatedAt: Number(raw.updatedAt) || 0,
      }
    }

    function sanitizeState(raw) {
      if (!raw || typeof raw !== 'object' || raw.version !== VERSION) return null
      return {
        events: dedupe((Array.isArray(raw.events) ? raw.events : []).map(sanitizeEvent).filter(Boolean), 'e').slice(0, LIMIT.events),
        tasks: dedupe((Array.isArray(raw.tasks) ? raw.tasks : []).map(sanitizeTask).filter(Boolean), 't').slice(0, LIMIT.tasks),
        routines: dedupe((Array.isArray(raw.routines) ? raw.routines : []).map(sanitizeRoutine).filter(Boolean), 'r').slice(0, LIMIT.routines),
        automations: dedupe((Array.isArray(raw.automations) ? raw.automations : []).map(sanitizeAutomation).filter(Boolean), 'a').slice(0, LIMIT.automations),
        sensors: sanitizeSensors(raw.sensors),
        log: (Array.isArray(raw.log) ? raw.log : []).filter(entry => entry && typeof entry === 'object')
          .map(entry => ({
            id: clean(entry.id, 100) || newId('log'),
            at: Number(entry.at) || 0,
            ruleId: clean(entry.ruleId, 100),
            message: clean(entry.message, 200),
          }))
          .filter(entry => entry.message)
          .slice(0, LIMIT.log),
      }
    }

    function seedSensors() {
      return { humidity: 68, aqi: 42, presence: 'home', washer: 'idle', updatedAt: 0 }
    }

    function seedState() {
      const today = todayString()
      return {
        events: [
          { id: 'sample-event-sync', title: '', titleKey: 'sampleTeamSync', date: today, start: 600, duration: 30, category: 'work', note: '', sample: true },
          { id: 'sample-event-focus', title: '', titleKey: 'sampleFocus', date: today, start: 900, duration: 90, category: 'work', note: '', sample: true },
        ],
        tasks: [
          { id: 'sample-task-desk', title: '', titleKey: 'sampleDesk', due: today, start: 1170, duration: 20, priority: 'normal', done: false, doneAt: '', category: 'home', note: '', sample: true },
          { id: 'sample-task-parcel', title: '', titleKey: 'sampleParcel', due: today, start: null, duration: 15, priority: 'normal', done: false, doneAt: '', category: 'other', note: '', sample: true },
          { id: 'sample-task-checkup', title: '', titleKey: 'sampleCheckup', due: '', start: null, duration: 10, priority: 'normal', done: false, doneAt: '', category: 'health', note: '', sample: true },
        ],
        routines: [
          ...DEFAULT_ROUTINES.map(routine => ({ ...routine, lastDone: '', history: [], sample: false })),
          { id: 'sample-routine-plant', title: '', titleKey: 'samplePlant', rule: { type: 'weekly', weekdays: [1, 4] }, kind: 'clean', icon: 'leaf', builtIn: false, estimate: 10, category: 'home', lastDone: '', history: [], sample: true },
        ],
        automations: [
          { id: 'sample-rule-humidity', title: '', titleKey: 'sampleRuleTitle', enabled: false, sensor: 'humidity', op: 'above', value: 65, presence: 'any', action: 'task', taskTitle: '', taskTitleKey: 'sampleRuleTask', taskDuration: 15, lastTriggeredAt: 0, sample: true },
        ],
        sensors: seedSensors(),
        log: [],
      }
    }

    function migrateV1(saved) {
      const routines = DEFAULT_ROUTINES.map(base => {
        const old = (Array.isArray(saved.tasks) ? saved.tasks : []).find(task => task.id === base.id)
        return {
          ...base,
          lastDone: old && validDate(old.lastDone) ? old.lastDone : '',
          history: old && Array.isArray(old.history)
            ? [...new Set(old.history.filter(validDate))].sort().slice(-200) : [],
          sample: false,
        }
      })
      const builtInIds = new Set(DEFAULT_ROUTINES.map(routine => routine.id))
      ;(Array.isArray(saved.tasks) ? saved.tasks : []).forEach(old => {
        if (!old || typeof old.id !== 'string' || builtInIds.has(old.id)) return
        const name = clean(old.name, 60).trim()
        if (!name) return
        routines.push({
          id: clean(old.id, 100),
          title: name,
          titleKey: '',
          rule: { type: 'interval', days: validDays(old.days) ? Number(old.days) : 7 },
          kind: old.kind === 'replace' ? 'replace' : 'clean',
          icon: ICON_IDS.has(old.icon) ? old.icon : 'home',
          builtIn: false,
          estimate: 15,
          category: 'home',
          lastDone: validDate(old.lastDone) ? old.lastDone : '',
          history: Array.isArray(old.history) ? [...new Set(old.history.filter(validDate))].sort().slice(-200) : [],
          sample: false,
        })
      })
      return {
        events: [],
        tasks: [],
        routines,
        automations: seedState().automations,
        sensors: seedSensors(),
        log: [],
      }
    }

    function readStore() {
      let failed = false
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const state = sanitizeState(JSON.parse(raw))
          if (state) return { state, error: false }
        }
      } catch (error) {
        failed = true
      }
      try {
        const legacyRaw = window.localStorage.getItem(LEGACY_KEY)
        if (legacyRaw) {
          const legacy = JSON.parse(legacyRaw)
          if (legacy && legacy.version === 1 && Array.isArray(legacy.tasks)) {
            return { state: migrateV1(legacy), error: false }
          }
        }
      } catch (error) {
        failed = true
      }
      return { state: seedState(), error: failed }
    }

    function persist(state) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, version: VERSION, updatedAt: Date.now() }))
        return true
      } catch (error) {
        return false
      }
    }

    function hasSamples(state) {
      return state.events.some(item => item.sample)
        || state.tasks.some(item => item.sample)
        || state.routines.some(item => item.sample)
        || state.automations.some(item => item.sample)
    }

    function weekdayLabel(value, language) {
      return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', { weekday: 'short' }).format(parseDate(value))
    }

    function nextRoutineDate(routine, from) {
      if (routine.rule.type === 'weekly') {
        for (let offset = 0; offset < 8; offset += 1) {
          const date = addDays(from, offset)
          if (routine.rule.weekdays.includes(dayOfWeek(date)) && !routine.history.includes(date)) return date
        }
        return addDays(from, 7)
      }
      if (!routine.lastDone) return from
      let next = addDays(routine.lastDone, routine.rule.days)
      let guard = 0
      while (next < from && guard < 1000) {
        next = addDays(next, routine.rule.days)
        guard += 1
      }
      return next
    }

    function routineDueToday(routine, today) {
      if (routine.history.includes(today)) return false
      if (routine.rule.type === 'weekly') return routine.rule.weekdays.includes(dayOfWeek(today))
      if (!routine.lastDone) return true
      return addDays(routine.lastDone, routine.rule.days) <= today
    }

    function routineScheduledOn(routine, date) {
      if (routine.rule.type === 'weekly') return routine.rule.weekdays.includes(dayOfWeek(date))
      if (!routine.lastDone) return false
      let next = addDays(routine.lastDone, routine.rule.days)
      let guard = 0
      while (next < date && guard < 1000) {
        next = addDays(next, routine.rule.days)
        guard += 1
      }
      return next === date
    }

    function routineActiveOn(routine, date, today) {
      if (routine.history.includes(date)) return false
      if (date === today) return routineDueToday(routine, today)
      return routineScheduledOn(routine, date)
    }

    function routineMarker(routine, date, today) {
      if (routine.history.includes(date)) return 'done'
      if (date === today) return routineDueToday(routine, today) ? 'due' : ''
      if (!routineScheduledOn(routine, date)) return ''
      return date < today ? 'overdue' : 'planned'
    }

    function routineStatus(routine, today) {
      const doneToday = routine.history.includes(today)
      if (routine.rule.type === 'weekly') {
        const next = nextRoutineDate(routine, today)
        const remaining = daysBetween(today, next)
        if (doneToday) return { kind: 'done', remaining: 0, next }
        if (routine.rule.weekdays.includes(dayOfWeek(today))) return { kind: 'due', remaining: 0, next: today }
        return { kind: remaining <= 1 ? 'soon' : 'normal', remaining, next }
      }
      if (!routine.lastDone) return { kind: 'empty', remaining: null, next: today }
      const next = addDays(routine.lastDone, routine.rule.days)
      const remaining = daysBetween(today, next)
      if (doneToday) return { kind: 'done', remaining: 0, next }
      if (remaining <= 0) return { kind: 'due', remaining, next }
      if (remaining === 1) return { kind: 'soon', remaining, next }
      return { kind: 'normal', remaining, next }
    }

    function timelineLayout(items) {
      const sorted = items.map(item => ({ ...item })).sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
      const result = []
      let cluster = []
      let clusterEnd = -1
      function flush() {
        if (!cluster.length) return
        const laneEnds = []
        cluster.forEach(item => {
          let lane = laneEnds.findIndex(end => end <= item.startMin)
          if (lane === -1) {
            lane = laneEnds.length
            laneEnds.push(item.endMin)
          } else {
            laneEnds[lane] = item.endMin
          }
          item.lane = lane
          item.lanes = laneEnds.length
        })
        const lanes = laneEnds.length
        cluster.forEach(item => {
          item.lanes = lanes
          result.push(item)
        })
        cluster = []
        clusterEnd = -1
      }
      sorted.forEach(item => {
        if (cluster.length && item.startMin >= clusterEnd) flush()
        cluster.push(item)
        clusterEnd = Math.max(clusterEnd, item.endMin)
      })
      flush()
      return result
    }

    function timedItemsOnDate(state, date) {
      const items = []
      state.events.forEach(event => {
        if (event.date !== date) return
        items.push({ type: 'event', id: event.id, titleKey: event.titleKey, title: event.title, start: event.start, duration: event.duration, category: event.category, item: event })
      })
      state.tasks.forEach(task => {
        if (task.done || task.due !== date || task.start === null) return
        items.push({ type: 'task', id: task.id, titleKey: task.titleKey, title: task.title, start: task.start, duration: task.duration, category: task.category, item: task })
      })
      return items.map(item => {
        const startMin = item.start
        return { ...item, startMin, endMin: startMin + item.duration }
      })
    }

    function itemsOnDate(state, date, today) {
      const items = []
      state.events.forEach(event => {
        if (event.date === date) {
          items.push({ type: 'event', id: event.id, titleKey: event.titleKey, title: event.title, start: event.start, duration: event.duration, category: event.category, status: 'event', item: event })
        }
      })
      state.tasks.forEach(task => {
        if (task.done) {
          if (task.doneAt === date) items.push({ type: 'task', id: task.id, titleKey: task.titleKey, title: task.title, start: task.start, duration: task.duration, category: task.category, status: 'done', item: task })
          return
        }
        if (task.due === date) {
          items.push({ type: 'task', id: task.id, titleKey: task.titleKey, title: task.title, start: task.start, duration: task.duration, category: task.category, status: task.due < today ? 'overdue' : 'task', item: task })
        }
      })
      state.routines.forEach(routine => {
        const marker = routineMarker(routine, date, today)
        if (!marker) return
        items.push({ type: 'routine', id: routine.id, titleKey: routine.titleKey, title: routine.title, start: null, duration: routine.estimate, category: routine.category, status: marker, item: routine })
      })
      return items.sort((a, b) => (a.start === null ? 1440 : a.start) - (b.start === null ? 1440 : b.start))
    }

    function upcomingItems(state, today, limit, nowMinutes) {
      const result = []
      for (let offset = 0; offset < 15 && result.length < limit * 3; offset += 1) {
        const date = addDays(today, offset)
        state.events.forEach(event => {
          if (event.date !== date) return
          if (offset === 0 && event.start + event.duration <= nowMinutes) return
          result.push({ type: 'event', id: event.id, titleKey: event.titleKey, title: event.title, date, start: event.start, duration: event.duration, category: event.category, item: event })
        })
        state.tasks.forEach(task => {
          if (task.done || task.due !== date) return
          result.push({ type: 'task', id: task.id, titleKey: task.titleKey, title: task.title, date, start: task.start, duration: task.duration, category: task.category, item: task })
        })
        state.routines.forEach(routine => {
          if (!routineActiveOn(routine, date, today)) return
          result.push({ type: 'routine', id: routine.id, titleKey: routine.titleKey, title: routine.title, date, start: null, duration: routine.estimate, category: routine.category, item: routine })
        })
      }
      return result
        .sort((a, b) => a.date.localeCompare(b.date) || (a.start === null ? 1440 : a.start) - (b.start === null ? 1440 : b.start))
        .slice(0, limit)
    }

    function dayLoadMinutes(state, date) {
      let total = 0
      state.events.forEach(event => {
        if (event.date === date) total += event.duration
      })
      state.tasks.forEach(task => {
        if (!task.done && task.due === date && task.start !== null) total += task.duration
      })
      return total
    }

    const CN_WEEKDAY = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 }
    const EN_WEEKDAY = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 }

    function parseQuickText(text, today, t) {
      const raw = clean(text, 240).trim()
      if (!raw) return { ok: false, error: 'empty' }
      let rest = raw
      let date = today
      let dateMatched = false
      let night = false
      const hints = []
      let match = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(rest)
      if (match) {
        const candidate = `${match[1]}-${pad2(match[2])}-${pad2(match[3])}`
        if (validDate(candidate)) {
          date = candidate
          dateMatched = true
          rest = rest.replace(match[0], ' ')
        }
      }
      if (!dateMatched) {
        match = /(\d{1,2})月(\d{1,2})[日号]?/.exec(rest)
        if (match) {
          const year = parseDate(today).getFullYear()
          let candidate = `${year}-${pad2(match[1])}-${pad2(match[2])}`
          if (validDate(candidate)) {
            if (daysBetween(today, candidate) < -180) candidate = `${year + 1}-${pad2(match[1])}-${pad2(match[2])}`
            if (validDate(candidate)) {
              date = candidate
              dateMatched = true
              rest = rest.replace(match[0], ' ')
            }
          }
        }
      }
      if (!dateMatched) {
        match = /(大后天|后天|明天|明日|今天|今日|今晚|明晚)/.exec(rest)
        if (match) {
          const offsets = { '大后天': 3, '后天': 2, '明天': 1, '明日': 1, '今天': 0, '今日': 0, '今晚': 0, '明晚': 1 }
          date = addDays(today, offsets[match[1]])
          night = match[1] === '今晚' || match[1] === '明晚'
          dateMatched = true
          rest = rest.replace(match[0], ' ')
        }
      }
      if (!dateMatched) {
        match = /\b(today|tomorrow|tonight)\b/i.exec(rest)
        if (match) {
          const word = match[1].toLowerCase()
          date = addDays(today, word === 'tomorrow' ? 1 : 0)
          night = word === 'tonight'
          dateMatched = true
          rest = rest.replace(match[0], ' ')
        }
      }
      if (!dateMatched) {
        match = /(下下周|下周|下个星期|下星期|周|星期)([一二三四五六日天])/.exec(rest)
        if (match) {
          const target = CN_WEEKDAY[match[2]]
          const prefix = match[1]
          const monday = startOfWeek(today)
          const targetOffset = target === 0 ? 6 : target - 1
          if (prefix === '下下周') {
            date = addDays(monday, 14 + targetOffset)
          } else if (prefix === '下周' || prefix === '下星期' || prefix === '下个星期') {
            date = addDays(monday, 7 + targetOffset)
          } else {
            let candidate = addDays(monday, targetOffset)
            if (candidate < today) candidate = addDays(candidate, 7)
            date = candidate
          }
          dateMatched = true
          rest = rest.replace(match[0], ' ')
        }
      }
      if (!dateMatched) {
        match = /\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(rest)
        if (match) {
          const target = EN_WEEKDAY[match[2].toLowerCase()]
          const monday = startOfWeek(today)
          const targetOffset = target === 0 ? 6 : target - 1
          if (match[1]) {
            date = addDays(monday, 7 + targetOffset)
          } else {
            let candidate = addDays(monday, targetOffset)
            if (candidate < today) candidate = addDays(candidate, 7)
            date = candidate
          }
          dateMatched = true
          rest = rest.replace(match[0], ' ')
        }
      }
      let start = null
      match = /(上午|早上|早晨|中午|下午|傍晚|晚上|夜里)?\s*(\d{1,2})\s*(?:点|时|[:：])\s*(\d{1,2})?\s*(半)?/.exec(rest)
      if (match) {
        let hours = Number(match[2])
        const minutes = match[4] ? 30 : Number(match[3] || 0)
        const period = match[1] || ''
        if (period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里') {
          if (hours < 12) hours += 12
        } else if (period === '中午') {
          if (hours < 11) hours += 12
        } else if (period === '上午' || period === '早上' || period === '早晨') {
          if (hours === 12) hours = 0
        }
        if (night && !period && hours < 12) hours += 12
        if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
          start = hours * 60 + minutes
          rest = rest.replace(match[0], ' ')
        }
      }
      if (start === null) {
        match = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(rest)
        if (match) {
          let hours = Number(match[1]) % 12
          const minutes = Number(match[2] || 0)
          if (match[3].toLowerCase() === 'pm') hours += 12
          if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
            start = hours * 60 + minutes
            rest = rest.replace(match[0], ' ')
          }
        }
      }
      let duration = 30
      let durationMatched = false
      match = /一个半小时/.exec(rest)
      if (match) {
        duration = 90
        durationMatched = true
        rest = rest.replace(match[0], ' ')
      } else {
        match = /半小时/.exec(rest)
        if (match) {
          duration = 30
          durationMatched = true
          rest = rest.replace(match[0], ' ')
        } else {
          match = /(\d+(?:\.\d+)?)\s*个?\s*(小时|hours?|hrs?|h|H)/.exec(rest)
          if (match) {
            duration = Math.round(Number(match[1]) * 60)
            durationMatched = true
            rest = rest.replace(match[0], ' ')
          } else {
            match = /(\d+)\s*(分钟|minutes?|mins?|min)/.exec(rest)
            if (match) {
              duration = Number(match[1])
              durationMatched = true
              rest = rest.replace(match[0], ' ')
            }
          }
        }
      }
      const eventWords = /(会|约|诊|面试|聚餐|饭|生日|电影|课|航班|车|见面|拜访|婚礼|演出|旅行|出差|体检)|\b(dentist|doctor|meeting|lunch|dinner|appointment|class|flight|interview|party|movie)\b/i
      const taskWords = /(洗|清理|打扫|整理|浇|换|买|取|交|写|做|修|擦|拖|收|缴|运动|跑步|读书|学习|复盘|报销|预约)|\b(wash|clean|tidy|water|buy|pick|submit|write|fix|scrub|mop|laundry|gym|run|read|study)\b/i
      let type = 'task'
      if (eventWords.test(rest)) type = 'event'
      else if (taskWords.test(rest)) type = 'task'
      else if (start !== null) type = 'event'
      if (type === 'event' && start === null) {
        start = 540
        hints.push('hintDefaultMorning')
      }
      if (!dateMatched) hints.push('hintToday')
      if (!durationMatched) duration = type === 'event' ? 60 : 30
      duration = clampInt(duration, 5, 720, type === 'event' ? 60 : 30)
      let title = rest
        .replace(/^(帮我|请|麻烦|提醒我|记得|安排|添加|新增|加一个|一个|我要|我想|please|remind me to|remind me|schedule|add)\s*/i, '')
        .replace(/[，,。；;、!！?？\s]+/g, ' ')
        .trim()
      if (!title) title = t('newItemTitle')
      return { ok: true, title: title.slice(0, 60), date, start, duration, type, hints }
    }

    function conditionMet(rule, sensors) {
      if (rule.presence !== 'any' && sensors.presence !== rule.presence) return false
      const raw = sensors[rule.sensor]
      if (rule.op === 'is') return String(raw) === String(rule.value)
      const value = Number(raw)
      const threshold = Number(rule.value)
      if (!Number.isFinite(value) || !Number.isFinite(threshold)) return false
      return rule.op === 'above' ? value > threshold : value < threshold
    }

    function evaluateAutomations(state, now, today, t) {
      const tasks = []
      const entries = []
      const triggered = []
      const updates = new Map()
      state.automations.forEach(rule => {
        if (!rule.enabled) return
        if (!conditionMet(rule, state.sensors)) return
        if (rule.lastTriggeredAt && now - rule.lastTriggeredAt < AUTOMATION_COOLDOWN) return
        const taskTitle = rule.taskTitleKey ? t(rule.taskTitleKey) : rule.taskTitle
        let message
        if (rule.action === 'task') {
          tasks.push({
            id: newId('task'), title: rule.taskTitleKey ? '' : taskTitle, titleKey: rule.taskTitleKey,
            due: today, start: null, duration: rule.taskDuration, priority: 'high',
            done: false, doneAt: '', category: 'home', note: '', sample: false,
          })
          message = t('autoCreatedTask', { rule: itemTitle(rule, t), task: taskTitle })
        } else {
          message = t('autoReminder', { rule: itemTitle(rule, t) })
        }
        entries.push({ id: newId('log'), at: now, ruleId: rule.id, message })
        updates.set(rule.id, now)
        triggered.push({ rule, message })
      })
      if (!triggered.length) return null
      return {
        tasks,
        entries,
        triggered,
        automations: state.automations.map(rule => updates.has(rule.id) ? { ...rule, lastTriggeredAt: updates.get(rule.id) } : rule),
      }
    }

    const CATEGORY_KEY = { work: 'catWork', health: 'catHealth', home: 'catHome', study: 'catStudy', other: 'catOther' }

    function categoryLabel(id, t) {
      return t(CATEGORY_KEY[id] || 'catOther')
    }

    function Icon({ name, size = 20 }) {
      const props = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
      if (name === 'sun') return h('svg', props, h('circle', { cx: 12, cy: 12, r: 4 }), h('path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }))
      if (name === 'grid') return h('svg', props, h('rect', { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }), h('rect', { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }), h('rect', { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }), h('rect', { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }))
      if (name === 'bolt') return h('svg', props, h('path', { d: 'M13 2 4 14h6l-1 8 9-12h-6l1-8Z' }))
      if (name === 'home') return h('svg', props, h('path', { d: 'm3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7' }))
      if (name === 'calendar') return h('svg', props, h('rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }), h('path', { d: 'M7 3v4M17 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01' }))
      if (name === 'check') return h('svg', props, h('path', { d: 'm5 12 4.2 4.2L19 6.8' }))
      if (name === 'plus') return h('svg', props, h('path', { d: 'M12 5v14M5 12h14' }))
      if (name === 'left') return h('svg', props, h('path', { d: 'm14 6-6 6 6 6' }))
      if (name === 'right') return h('svg', props, h('path', { d: 'm10 6 6 6-6 6' }))
      if (name === 'clock') return h('svg', props, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 7v5l3 2' }))
      if (name === 'x') return h('svg', props, h('path', { d: 'M6 6l12 12M18 6 6 18' }))
      if (name === 'trash') return h('svg', props, h('path', { d: 'M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6' }))
      if (name === 'edit') return h('svg', props, h('path', { d: 'M4 20h4L19 9l-4-4L4 16v4ZM14 5l4 4' }))
      if (name === 'alert') return h('svg', props, h('path', { d: 'M12 3 2 21h20L12 3ZM12 9v5M12 17.5v.5' }))
      if (name === 'drop') return h('svg', props, h('path', { d: 'M12 3.2S5.5 10.1 5.5 14.8a6.5 6.5 0 0 0 13 0C18.5 10.1 12 3.2 12 3.2ZM9 15.3a3.2 3.2 0 0 0 3 3.1' }))
      if (name === 'filter') return h('svg', props, h('path', { d: 'M4 5h16l-6 7v6l-4 2v-8L4 5ZM8 8h8' }))
      if (name === 'tank') return h('svg', props, h('path', { d: 'M5 9h14v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9ZM8 9V5h8v4M8 14h8M9 3h6' }))
      if (name === 'pump') return h('svg', props, h('path', { d: 'M4 8h11v11H4zM15 11h3a2 2 0 0 1 2 2v3M7 5h5M8 12h3M8 15h5M18 18.5c1.2 0 2-.8 2-1.8 0-.9-2-3.2-2-3.2s-2 2.3-2 3.2c0 1 .8 1.8 2 1.8Z' }))
      if (name === 'leaf') return h('svg', props, h('path', { d: 'M5 19c0-8 6-14 14-14 0 8-6 14-14 14Z' }), h('path', { d: 'M5 19c2-5 5-8 9-10' }))
      if (name === 'wind') return h('svg', props, h('path', { d: 'M3 8h9a3 3 0 1 0-3-3M3 12h14a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5' }))
      if (name === 'washer') return h('svg', props, h('rect', { x: 4, y: 3, width: 16, height: 18, rx: 2 }), h('circle', { cx: 12, cy: 14, r: 4 }), h('path', { d: 'M8 6h.01M12 6h.01' }))
      if (name === 'spark') return h('svg', props, h('path', { d: 'm12 3 2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2L12 3Z' }))
      if (name === 'arrow') return h('svg', props, h('path', { d: 'M5 12h14M13 6l6 6-6 6' }))
      if (name === 'user') return h('svg', props, h('circle', { cx: 12, cy: 8, r: 4 }), h('path', { d: 'M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6' }))
      return h('svg', props, h('path', { d: 'M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z' }), h('circle', { cx: 12, cy: 10, r: 2.5 }))
    }

    function SidebarIcon({ size = 20 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 3, y: 5, width: 18, height: 16, rx: 3 }),
        h('path', { d: 'M3 10h18M7 3v4M17 3v4' }),
        h('circle', { cx: 12, cy: 15.5, r: 2.6 }),
        h('path', { d: 'M12 12v1M12 18v1M8.5 15.5h1M14.5 15.5h1' }))
    }

    function BrandMark() {
      return h('div', { className: 'hm-logo' }, h(Icon, { name: 'sun', size: 22 }))
    }

    function CheckButton({ checked, onClick, label }) {
      return h('button', {
        type: 'button', className: `hm-check${checked ? ' checked' : ''}`, role: 'checkbox',
        'aria-checked': checked, 'aria-label': label, onClick,
      }, checked ? h(Icon, { name: 'check', size: 13 }) : null)
    }

    function CategoryPill({ category, t, small }) {
      return h('span', { className: `hm-pill hm-cat-${category}${small ? ' small' : ''}` }, categoryLabel(category, t))
    }

    function EmptyState({ title, hint, action }) {
      return h('div', { className: 'hm-empty-state' },
        h('span', { className: 'hm-empty-icon' }, h(Icon, { name: 'spark', size: 20 })),
        h('strong', null, title),
        hint ? h('span', null, hint) : null,
        action || null)
    }

    function Toast({ toast, t, onUndo }) {
      return h('div', {
        className: `hm-toast${toast ? ' show' : ''}`, role: 'status', 'aria-live': 'polite',
      }, h('span', null, toast ? toast.message : ''),
      toast && toast.undoable ? h('button', { className: 'hm-undo', type: 'button', onClick: onUndo }, t('undo')) : null)
    }

    function MiniCalendar({ state, cursor, onCursor, selected, onSelect, today, t, language }) {
      const month = parseDate(cursor)
      const cells = useMemo(() => {
        const year = month.getFullYear()
        const monthIndex = month.getMonth()
        const first = new Date(year, monthIndex, 1, 12)
        const start = new Date(year, monthIndex, 1 - ((first.getDay() + 6) % 7), 12)
        return Array.from({ length: 42 }, (_, index) => {
          const date = new Date(start)
          date.setDate(start.getDate() + index)
          const value = dateString(date)
          const count = itemsOnDate(state, value, today).length
          return { value, day: date.getDate(), outside: date.getMonth() !== monthIndex, count }
        })
      }, [cursor, state, today])
      const head = [1, 2, 3, 4, 5, 6, 0]
      return h('section', { className: 'hm-panel hm-mini' },
        h('div', { className: 'hm-panel-head' },
          h('div', null, h('strong', null, formatMonth(cursor, language)), h('small', null, t('calendarHint'))),
          h('div', { className: 'hm-icon-row' },
            h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('previousMonth'), onClick: () => onCursor(dateString(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12))) }, h(Icon, { name: 'left', size: 16 })),
            h('button', { className: 'hm-today-btn', type: 'button', onClick: () => { onCursor(`${today.slice(0, 7)}-01`); onSelect(today) } }, t('backToday')),
            h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('nextMonth'), onClick: () => onCursor(dateString(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12))) }, h(Icon, { name: 'right', size: 16 })))),
        h('div', { className: 'hm-mini-weekdays' }, head.map(index => h('span', { key: index }, t(`weekdayShort${index}`)))),
        h('div', { className: 'hm-mini-grid' }, cells.map(cell => h('button', {
          type: 'button', key: cell.value,
          className: `hm-mini-day${cell.outside ? ' outside' : ''}${cell.value === today ? ' today' : ''}${cell.value === selected ? ' selected' : ''}`,
          'aria-label': `${formatDate(cell.value, language)}${cell.count ? ` · ${t('itemCount', { n: String(cell.count) })}` : ''}`,
          'aria-pressed': cell.value === selected,
          onClick: () => { onSelect(cell.value); if (cell.outside) onCursor(`${cell.value.slice(0, 7)}-01`) },
        }, h('span', null, cell.day), cell.count ? h('i', { className: 'hm-mini-dot' }) : null))))
    }

    function ItemDetail({ type, id, date, state, today, t, language, actions, onClose }) {
      const event = type === 'event' ? state.events.find(item => item.id === id) : null
      const task = type === 'task' ? state.tasks.find(item => item.id === id) : null
      const routine = type === 'routine' ? state.routines.find(item => item.id === id) : null
      const item = event || task || routine
      const startValue = item && item.start !== undefined && item.start !== null ? timeString(item.start) : ''
      const initialDay = event ? event.date : task ? task.due : date
      const rootRef = useRef(null)
      const [editing, setEditing] = useState(false)
      const [title, setTitle] = useState(item ? itemTitle(item, t) : '')
      const [day, setDay] = useState(item ? (initialDay || (event ? today : '')) : today)
      const [start, setStart] = useState(startValue)
      const [duration, setDuration] = useState(item ? String(item.duration || item.estimate) : '30')
      useEffect(() => {
        rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, [])
      if (!item) return null
      const category = item.category || 'other'
      const dayLabel = validDate(day) ? formatDate(day, language) : t('noDate')
      const timeLabel = item.start !== null && item.start !== undefined
        ? `${timeString(item.start)} – ${timeString(item.start + (item.duration || item.estimate || 30))}`
        : t('unscheduled')
      function save(changeEvent) {
        changeEvent.preventDefault()
        const name = title.trim()
        if (!name) return
        const minutes = start ? minutesOf(start) : null
        const minutesValue = clampInt(duration, 5, event ? 720 : 480, event ? 60 : 30)
        if (event) {
          actions.saveEvent(id, { title: name, date: day || event.date, start: minutes === null ? 540 : minutes, duration: minutesValue })
        } else if (task) {
          actions.saveTask(id, { title: name, due: day || '', start: minutes, duration: minutesValue })
        }
        setEditing(false)
      }
      return h('section', { className: 'hm-panel hm-detail', ref: rootRef },
        h('div', { className: 'hm-panel-head' },
          h('div', { className: 'hm-detail-title' },
            h('span', { className: `hm-detail-icon hm-cat-${category}` }, h(Icon, { name: type === 'routine' ? (item.icon || 'home') : type === 'event' ? 'calendar' : 'check', size: 17 })),
            h('div', null, h('strong', null, itemTitle(item, t)), h('small', null, `${t(type)} · ${dayLabel}`))),
          h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('close'), onClick: onClose }, h(Icon, { name: 'x', size: 16 }))),
        !editing ? h('div', { className: 'hm-detail-body' },
          h('div', { className: 'hm-detail-meta' }, h(CategoryPill, { category, t }),
            h('span', null, timeLabel),
            type === 'routine' ? h('span', null, ruleLabel(item.rule, t, language)) : h('span', null, formatDuration(item.duration || item.estimate, t))),
          h('div', { className: 'hm-detail-actions' },
            type === 'task' ? h('button', { className: 'hm-btn primary', type: 'button', onClick: () => actions.toggleTask(id) }, t(item.done ? 'markUndone' : 'markDone')) : null,
            type === 'routine' ? h('button', { className: 'hm-btn primary', type: 'button', onClick: () => actions.completeRoutine(id, today) }, t('recordToday')) : null,
            type !== 'routine' ? h('button', { className: 'hm-btn', type: 'button', onClick: () => setEditing(true) }, h(Icon, { name: 'edit', size: 14 }), t('reschedule')) : null,
            type !== 'routine' ? h('button', { className: 'hm-btn danger', type: 'button', onClick: () => {
              if (window.confirm(t('confirmDelete', { name: itemTitle(item, t) }))) {
                if (event) actions.removeEvent(id)
                else actions.removeTask(id)
                onClose()
              }
            } }, h(Icon, { name: 'trash', size: 14 }), t('delete')) : null)) : null,
        editing ? h('form', { className: 'hm-form', onSubmit: save },
          h('label', { className: 'hm-field' }, t('title'), h('input', { className: 'hm-input', value: title, onChange: changeEvent => setTitle(changeEvent.target.value), maxLength: 60, required: true })),
          h('div', { className: 'hm-form-grid' },
            h('label', { className: 'hm-field' }, t('date'), h('input', { className: 'hm-input', type: 'date', value: day, onChange: changeEvent => setDay(changeEvent.target.value) })),
            h('label', { className: 'hm-field' }, t('time'), h('input', { className: 'hm-input', type: 'time', value: start, onChange: changeEvent => setStart(changeEvent.target.value) })),
            h('label', { className: 'hm-field' }, t('duration'), h('input', { className: 'hm-input', type: 'number', min: 5, max: event ? 720 : 480, step: 5, value: duration, onChange: changeEvent => setDuration(changeEvent.target.value) }))),
          h('div', { className: 'hm-form-actions' },
            h('button', { className: 'hm-btn primary', type: 'submit' }, t('save')),
            h('button', { className: 'hm-btn', type: 'button', onClick: () => setEditing(false) }, t('cancel')))) : null)
    }

    function Composer({ today, t, actions, focusSignal }) {
      const [text, setText] = useState('')
      const [preview, setPreview] = useState(null)
      const [error, setError] = useState('')
      const inputRef = useRef(null)
      useEffect(() => {
        if (focusSignal) inputRef.current?.focus()
      }, [focusSignal])
      const examples = [t('example1'), t('example2'), t('example3')]
      function parse(value) {
        const source = value === undefined ? text : value
        const result = parseQuickText(source, today, t)
        if (!result.ok) {
          setError(t(result.error === 'empty' ? 'parseEmpty' : 'parseEmpty'))
          setPreview(null)
          return
        }
        setError('')
        setPreview(result)
      }
      function manual() {
        setError('')
        setPreview({ ok: true, title: '', date: today, start: null, duration: 30, type: 'task', hints: [] })
      }
      function change(patch) {
        setPreview(previous => ({ ...previous, ...patch }))
      }
      function submit(changeEvent) {
        changeEvent.preventDefault()
        const name = preview.title.trim()
        if (!name) {
          setError(t('titleRequired'))
          return
        }
        const startMin = preview.start === null ? null : minutesOf(preview.start)
        const minutesValue = clampInt(preview.duration, 5, preview.type === 'event' ? 720 : 480, 30)
        if (preview.type === 'event') {
          actions.addEvent({ title: name, date: preview.date || today, start: startMin === null ? 540 : startMin, duration: minutesValue })
        } else {
          actions.addTask({ title: name, due: preview.date || '', start: startMin, duration: minutesValue })
        }
        setText('')
        setPreview(null)
        setError('')
      }
      return h('section', { className: 'hm-panel hm-composer' },
        h('div', { className: 'hm-panel-head' },
          h('div', null, h('strong', null, h(Icon, { name: 'spark', size: 15 }), ` ${t('composerTitle')}`), h('small', null, t('composerHint'))),
          null),
        h('textarea', {
          ref: inputRef, className: 'hm-input hm-textarea', rows: 2, value: text, maxLength: 240,
          placeholder: t('composerPlaceholder'),
          onChange: changeEvent => setText(changeEvent.target.value),
          onKeyDown: changeEvent => {
            if (changeEvent.key === 'Enter' && !changeEvent.shiftKey) {
              changeEvent.preventDefault()
              parse()
            }
          },
        }),
        h('div', { className: 'hm-composer-actions' },
          h('button', { className: 'hm-btn primary', type: 'button', onClick: () => parse() }, h(Icon, { name: 'spark', size: 14 }), t('parse')),
          h('button', { className: 'hm-btn', type: 'button', onClick: manual }, h(Icon, { name: 'plus', size: 14 }), t('manualAdd'))),
        h('div', { className: 'hm-chips' }, examples.map(example => h('button', {
          className: 'hm-chip-button', type: 'button', key: example,
          onClick: () => { setText(example); parse(example) },
        }, example))),
        error ? h('div', { className: 'hm-hint error', role: 'alert' }, error) : null,
        preview ? h('form', { className: 'hm-preview', onSubmit: submit },
          h('label', { className: 'hm-field' }, t('title'), h('input', { className: 'hm-input', value: preview.title, maxLength: 60, autoFocus: true, onChange: changeEvent => change({ title: changeEvent.target.value }), required: true })),
          h('div', { className: 'hm-form-grid' },
            h('label', { className: 'hm-field' }, t('type'), h('select', { className: 'hm-input', value: preview.type, onChange: changeEvent => change({ type: changeEvent.target.value, start: changeEvent.target.value === 'event' && !preview.start ? '09:00' : preview.start }) },
              h('option', { value: 'task' }, t('typeTask')), h('option', { value: 'event' }, t('typeEvent')))),
            h('label', { className: 'hm-field' }, t('date'), h('input', { className: 'hm-input', type: 'date', value: preview.date || '', onChange: changeEvent => change({ date: changeEvent.target.value }) })),
            h('label', { className: 'hm-field' }, t('time'), h('input', { className: 'hm-input', type: 'time', value: preview.start === null ? '' : preview.start, onChange: changeEvent => change({ start: changeEvent.target.value === '' ? null : changeEvent.target.value }) })),
            h('label', { className: 'hm-field' }, t('duration'), h('input', { className: 'hm-input', type: 'number', min: 5, max: 720, step: 5, value: String(preview.duration), onChange: changeEvent => change({ duration: changeEvent.target.value }) }))),
          preview.hints && preview.hints.length ? h('div', { className: 'hm-hint' }, preview.hints.map(key => t(key)).join(' · ')) : null,
          h('div', { className: 'hm-form-actions' },
            h('button', { className: 'hm-btn primary', type: 'submit' }, h(Icon, { name: 'plus', size: 14 }), t('confirmAdd')),
            h('button', { className: 'hm-btn', type: 'button', onClick: () => { setPreview(null); setError('') } }, t('cancel')))) : null)
    }

    function TodayView({ state, t, language, today, now, actions, onCompose, composerSignal }) {
      const [focusDate, setFocusDate] = useState(today)
      const [cursor, setCursor] = useState(`${today.slice(0, 7)}-01`)
      const [selected, setSelected] = useState(null)
      const previousToday = useRef(today)
      useEffect(() => {
        setFocusDate(previous => previous === previousToday.current ? today : previous)
        setCursor(previous => previous === `${previousToday.current.slice(0, 7)}-01` ? `${today.slice(0, 7)}-01` : previous)
        previousToday.current = today
      }, [today])

      const nowMinutes = now.getHours() * 60 + now.getMinutes()
      const overdue = state.tasks.filter(task => !task.done && task.due && task.due < today)
      const todayTasks = state.tasks.filter(task => !task.done && task.due === today)
      const routinesDue = state.routines.filter(routine => routineDueToday(routine, today))
      const doneTasks = state.tasks.filter(task => task.done && task.doneAt === today)
      const doneRoutines = state.routines.filter(routine => routine.history.includes(today))
      const eventsToday = state.events.filter(event => event.date === today)
      const dueCount = overdue.length + todayTasks.length + routinesDue.length
      const doneCount = doneTasks.length + doneRoutines.length
      const totalCount = dueCount + doneCount
      const percent = totalCount ? Math.round(doneCount / totalCount * 100) : 0
      const timeline = timelineLayout(timedItemsOnDate(state, today))
      const nextUp = upcomingItems(state, today, 6, nowMinutes)[0]
      const focusItems = itemsOnDate(state, focusDate, today)
      const upcoming = upcomingItems(state, today, 4, nowMinutes)
      const hour = now.getHours()
      const greeting = t(hour < 12 ? 'greetMorning' : hour < 18 ? 'greetAfternoon' : 'greetEvening')
      const headline = dueCount
        ? t('todayFocus', { n: String(dueCount) })
        : eventsToday.length ? t('todayEvents', { n: String(eventsToday.length) }) : t('todayFree')
      const circumference = 2 * Math.PI * 26

      function rowMeta(task) {
        const parts = []
        if (task.due && task.due < today) parts.push(t('overdueDays', { n: String(daysBetween(task.due, today)) }))
        parts.push(formatDuration(task.duration, t))
        if (task.priority === 'high') parts.push(t('highPriority'))
        return parts.join(' · ')
      }

      function taskRow(task) {
        return h('div', { className: `hm-row${task.due && task.due < today ? ' overdue' : ''}`, key: task.id },
          h(CheckButton, { checked: task.done, label: t('markDone'), onClick: () => actions.toggleTask(task.id) }),
          h('button', { className: 'hm-row-main', type: 'button', onClick: () => setSelected({ type: 'task', id: task.id, date: task.due || today }) },
            h('strong', null, itemTitle(task, t)),
            h('span', null, rowMeta(task))),
          task.start !== null
            ? h('span', { className: 'hm-row-time' }, timeString(task.start))
            : h('span', { className: 'hm-row-time muted' }, t('unscheduled')),
          h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('openDetail'), onClick: () => setSelected({ type: 'task', id: task.id, date: task.due || today }) }, h(Icon, { name: 'right', size: 15 })))
      }

      function routineRow(routine) {
        return h('div', { className: 'hm-row', key: routine.id },
          h(CheckButton, { checked: false, label: t('recordToday'), onClick: () => actions.completeRoutine(routine.id, today) }),
          h('button', { className: 'hm-row-main', type: 'button', onClick: () => setSelected({ type: 'routine', id: routine.id, date: today }) },
            h('strong', null, itemTitle(routine, t)),
            h('span', null, `${ruleLabel(routine.rule, t, language)} · ${routine.lastDone ? t('lastDoneShort', { date: formatDate(routine.lastDone, language) }) : t('needsFirstRecord')}`)),
          h('span', { className: 'hm-row-time muted' }, formatDuration(routine.estimate, t)),
          h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('openDetail'), onClick: () => setSelected({ type: 'routine', id: routine.id, date: today }) }, h(Icon, { name: 'right', size: 15 })))
      }

      return h('div', { className: 'hm-view' },
        h('section', { className: 'hm-hero' },
          h('div', { className: 'hm-hero-copy' },
            h('div', { className: 'hm-eyebrow' }, `${formatDate(today, language)} · ${weekdayLabel(today, language)}`),
            h('h1', null, `${greeting}，${headline}`),
            h('p', null, nextUp
              ? `${relativeDay(nextUp.date, today, t)}${nextUp.start !== null ? ` ${timeString(nextUp.start)}` : ''} · ${itemTitle(nextUp, t)}`
              : t('noNextUp')),
            h('div', { className: 'hm-chips-line' },
              h('span', { className: 'hm-chip' }, h(Icon, { name: 'calendar', size: 13 }), t('summaryEvents', { n: String(eventsToday.length) })),
              h('span', { className: 'hm-chip' }, h(Icon, { name: 'check', size: 13 }), t('summaryTasks', { n: String(dueCount) })),
              overdue.length ? h('span', { className: 'hm-chip danger' }, h(Icon, { name: 'alert', size: 13 }), t('summaryOverdue', { n: String(overdue.length) })) : null),
            h('button', { className: 'hm-btn primary large', type: 'button', onClick: onCompose }, h(Icon, { name: 'plus', size: 15 }), t('quickAdd'))),
          h('div', { className: 'hm-ring-wrap' },
            h('div', { className: 'hm-ring' },
              h('svg', { viewBox: '0 0 72 72', 'aria-hidden': true },
                h('circle', { className: 'hm-ring-track', cx: 36, cy: 36, r: 26 }),
                h('circle', { className: 'hm-ring-value', cx: 36, cy: 36, r: 26, strokeDasharray: String(circumference), strokeDashoffset: String(circumference * (1 - percent / 100)), transform: 'rotate(-90 36 36)' })),
              h('span', null, `${doneCount}/${totalCount}`)),
            h('small', null, t('doneLabel', { percent: String(percent) })))),

        h('div', { className: 'hm-layout' },
          h('div', { className: 'hm-col-main' },
            h('section', { className: 'hm-panel hm-timeline-panel' },
              h('div', { className: 'hm-panel-head' },
                h('div', null, h('strong', null, t('timelineTitle')), h('small', null, t('timelineHint'))),
                h('span', { className: 'hm-soft-badge' }, t('timelineRange'))),
              h('div', { className: 'hm-timeline', style: { height: `${(DAY_END - DAY_START) * HOUR_HEIGHT}px` } },
                Array.from({ length: DAY_END - DAY_START }, (_, index) => DAY_START + index).map(hourValue => h('div', { className: 'hm-hour-row', key: hourValue, style: { top: `${(hourValue - DAY_START) * HOUR_HEIGHT}px` } },
                  h('span', { className: 'hm-hour-label' }, `${pad2(hourValue)}:00`))),
                h('div', { className: 'hm-timeline-track' },
                  timeline.map(entry => {
                    const top = Math.max(0, (entry.startMin - DAY_START * 60) / 60 * HOUR_HEIGHT)
                    const bottom = Math.min((DAY_END - DAY_START) * HOUR_HEIGHT, (entry.endMin - DAY_START * 60) / 60 * HOUR_HEIGHT)
                    if (bottom <= top) return null
                    const height = Math.max(24, bottom - top)
                    return h('button', {
                      type: 'button', key: `${entry.type}-${entry.id}`,
                      className: `hm-block hm-cat-${entry.category}`,
                      style: {
                        top: `${top}px`, height: `${height}px`,
                        left: `calc(${entry.lane * 100 / entry.lanes}% + 3px)`,
                        width: `calc(${100 / entry.lanes}% - 6px)`,
                      },
                      onClick: () => setSelected({ type: entry.type, id: entry.id, date: today }),
                    },
                      h('span', { className: 'hm-block-time' }, `${timeString(entry.startMin)} – ${timeString(entry.endMin)}`),
                      h('strong', null, itemTitle(entry, t)),
                      height >= 48 ? h('small', null, `${categoryLabel(entry.category, t)} · ${formatDuration(entry.duration, t)}`) : null)
                  }),
                  today === todayString() && nowMinutes >= DAY_START * 60 && nowMinutes <= DAY_END * 60
                    ? h('div', { className: 'hm-now-line', style: { top: `${(nowMinutes - DAY_START * 60) / 60 * HOUR_HEIGHT}px` } }, h('span', null, t('now')))
                    : null,
                  !timeline.length ? h('div', { className: 'hm-timeline-empty' }, h('span', null, t('timelineEmpty'))) : null))),

            h('section', { className: 'hm-panel hm-list-panel' },
              h('div', { className: 'hm-panel-head' },
                h('div', null, h('strong', null, t('todoTitle')), h('small', null, t('todoHint'))),
                h('button', { className: 'hm-link', type: 'button', onClick: onCompose }, h(Icon, { name: 'plus', size: 13 }), t('addTask'))),
              overdue.length ? h('div', { className: 'hm-group' },
                h('div', { className: 'hm-group-label danger' }, t('overdueGroup', { n: String(overdue.length) })),
                overdue.map(taskRow)) : null,
              todayTasks.length ? h('div', { className: 'hm-group' },
                h('div', { className: 'hm-group-label' }, t('todayGroup', { n: String(todayTasks.length) })),
                todayTasks.map(taskRow)) : null,
              routinesDue.length ? h('div', { className: 'hm-group' },
                h('div', { className: 'hm-group-label' }, t('routineGroup', { n: String(routinesDue.length) })),
                routinesDue.map(routine => routineRow(routine, today))) : null,
              !overdue.length && !todayTasks.length && !routinesDue.length
                ? h(EmptyState, { title: t('todoEmpty'), hint: t('todoEmptyHint'), action: h('button', { className: 'hm-btn', type: 'button', onClick: onCompose }, t('quickAdd')) })
                : null,
              doneCount ? h('details', { className: 'hm-done' },
                h('summary', null, t('doneGroup', { n: String(doneCount) })),
                doneTasks.map(task => h('div', { className: 'hm-row done', key: task.id },
                  h(CheckButton, { checked: true, label: t('markUndone'), onClick: () => actions.toggleTask(task.id) }),
                  h('button', { className: 'hm-row-main', type: 'button', onClick: () => setSelected({ type: 'task', id: task.id, date: today }) },
                    h('strong', null, itemTitle(task, t)),
                    h('span', null, t('completedToday'))),
                  h('span', { className: 'hm-row-time muted' }, task.duration ? formatDuration(task.duration, t) : ''))),
                doneRoutines.map(routine => h('div', { className: 'hm-row done', key: routine.id },
                  h(CheckButton, { checked: true, label: t('markUndone'), onClick: () => actions.undoRoutine(routine.id, today) }),
                  h('button', { className: 'hm-row-main', type: 'button', onClick: () => setSelected({ type: 'routine', id: routine.id, date: today }) },
                    h('strong', null, itemTitle(routine, t)),
                    h('span', null, ruleLabel(routine.rule, t, language)))))) : null)),

          h('aside', { className: 'hm-col-side' },
            selected ? h(ItemDetail, {
              key: `${selected.type}-${selected.id}-${selected.date}`,
              type: selected.type, id: selected.id, date: selected.date,
              state, today, t, language, actions, onClose: () => setSelected(null),
            }) : null,
            h(MiniCalendar, { state, cursor, onCursor: setCursor, selected: focusDate, onSelect: setFocusDate, today, t, language }),
            h('section', { className: 'hm-panel hm-day' },
              h('div', { className: 'hm-panel-head' },
                h('div', null, h('strong', null, focusDate === today ? t('today') : relativeDay(focusDate, today, t)), h('small', null, formatDate(focusDate, language))),
                focusDate !== today ? h('button', { className: 'hm-today-btn', type: 'button', onClick: () => { setFocusDate(today); setCursor(`${today.slice(0, 7)}-01`) } }, t('backToday')) : null),
              focusItems.length ? h('div', { className: 'hm-day-list' }, focusItems.slice(0, 6).map(entry => h('button', {
                type: 'button', key: `${entry.type}-${entry.id}-${entry.status}`, className: `hm-day-item hm-cat-${entry.category}`,
                onClick: () => setSelected({ type: entry.type, id: entry.id, date: focusDate }),
              },
                h('span', { className: 'hm-day-time' }, entry.start !== null ? timeString(entry.start) : t('routineShort')),
                h('span', { className: 'hm-day-name' }, itemTitle(entry, t)),
                h('i', { className: `hm-dot ${entry.status}` })))) : h('div', { className: 'hm-empty' }, t('noDayItems')),
              focusItems.length > 6 ? h('small', { className: 'hm-more' }, t('moreItems', { n: String(focusItems.length - 6) })) : null),
            h('section', { className: 'hm-panel' },
              h('div', { className: 'hm-panel-head' }, h('div', null, h('strong', null, t('upcomingTitle')), h('small', null, t('upcomingHint')))),
              upcoming.length ? upcoming.map(entry => h('button', {
                type: 'button', key: `${entry.type}-${entry.id}-${entry.date}`, className: 'hm-upcoming-row',
                onClick: () => { setFocusDate(entry.date); setSelected({ type: entry.type, id: entry.id, date: entry.date }) },
              },
                h('span', { className: 'hm-upcoming-date' }, h('strong', null, parseDate(entry.date).getDate()), h('small', null, monthShort(entry.date, language))),
                h('span', { className: 'hm-upcoming-main' }, h('strong', null, itemTitle(entry, t)), h('small', null, `${relativeDay(entry.date, today, t)}${entry.start !== null ? ` · ${timeString(entry.start)}` : ''}`)),
                h('i', { className: `hm-dot hm-cat-${entry.category}` }))) : h('div', { className: 'hm-empty' }, t('upcomingEmpty'))),
            h(Composer, { today, t, actions, focusSignal: composerSignal }))))
    }

    function WeekView({ state, t, language, today, now, actions, onCompose }) {
      const [cursor, setCursor] = useState(today)
      const [selected, setSelected] = useState(null)
      const [arranging, setArranging] = useState(null)
      const dates = useMemo(() => weekDates(cursor), [cursor])
      const start = dates[0]
      const end = dates[6]
      const nowMinutes = now.getHours() * 60 + now.getMinutes()
      const blocksByDate = useMemo(() => {
        const map = {}
        dates.forEach(date => { map[date] = timelineLayout(timedItemsOnDate(state, date)) })
        return map
      }, [state, dates])
      const routinesByDate = useMemo(() => {
        const map = {}
        dates.forEach(date => {
          map[date] = state.routines
            .map(routine => ({ routine, marker: routineMarker(routine, date, today) }))
            .filter(entry => entry.marker && entry.marker !== 'done')
        })
        return map
      }, [state, dates, today])
      const loads = dates.map(date => dayLoadMinutes(state, date))
      const backlog = state.tasks.filter(task => !task.done && task.start === null)
      const hasWeekItems = dates.some(date => blocksByDate[date].length || routinesByDate[date].length)

      function shiftWeek(offset) {
        setCursor(addDays(cursor, offset))
      }

      function saveArrangement(changeEvent) {
        changeEvent.preventDefault()
        if (!arranging) return
        const minutes = minutesOf(arranging.start)
        if (minutes === null || !arranging.date) {
          actions.notify(t('arrangeInvalid'))
          return
        }
        actions.saveTask(arranging.id, {
          due: arranging.date,
          start: minutes,
          duration: clampInt(arranging.duration, 5, 480, 30),
        })
        setArranging(null)
      }

      function balance() {
        const ranked = dates.map((date, index) => ({ date, index, load: loads[index] })).filter(entry => entry.date >= today)
        if (!ranked.length) {
          actions.notify(t('balanceNothing'))
          return
        }
        const heaviest = ranked.reduce((best, entry) => entry.load > best.load ? entry : best, ranked[0])
        const lightest = ranked.reduce((best, entry) => entry.load < best.load ? entry : best, ranked[0])
        if (heaviest.load <= 360 || heaviest.load - lightest.load < 60 || heaviest.date === lightest.date) {
          actions.notify(t('balanceNothing'))
          return
        }
        const movable = state.tasks.find(task => !task.done && task.due === heaviest.date && task.start !== null && task.priority !== 'high')
        if (!movable) {
          actions.notify(t('balanceNothing'))
          return
        }
        actions.saveTask(movable.id, { due: lightest.date })
        actions.notify(t('autoBalanced', { name: itemTitle(movable, t), day: relativeDay(lightest.date, today, t) }))
      }

      return h('div', { className: 'hm-view' },
        h('div', { className: 'hm-week-bar' },
          h('div', null, h('strong', null, `${formatDate(start, language)} – ${formatDate(end, language)}`), h('small', null, t('weekHint'))),
          h('div', { className: 'hm-icon-row' },
            h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('prevWeek'), onClick: () => shiftWeek(-7) }, h(Icon, { name: 'left', size: 16 })),
            h('button', { className: 'hm-today-btn', type: 'button', onClick: () => setCursor(today) }, t('thisWeek')),
            h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('nextWeek'), onClick: () => shiftWeek(7) }, h(Icon, { name: 'right', size: 16 })),
            h('button', { className: 'hm-btn primary', type: 'button', onClick: onCompose }, h(Icon, { name: 'plus', size: 14 }), t('quickAdd')))),

        h('div', { className: 'hm-layout' },
          h('div', { className: 'hm-col-main' },
            h('section', { className: 'hm-panel hm-week-panel' },
              h('div', { className: 'hm-week-scroll' },
                h('div', { className: 'hm-week-grid' },
                  h('div', { className: 'hm-week-head' },
                    h('div', { className: 'hm-week-corner' }, t('weekTimeLabel')),
                    dates.map(date => h('div', { className: `hm-week-day${date === today ? ' today' : ''}`, key: date },
                      h('span', null, weekdayLabel(date, language)),
                      h('strong', null, parseDate(date).getDate()),
                      h('small', { className: loads[dates.indexOf(date)] > 480 ? 'over' : '' }, loads[dates.indexOf(date)] ? `${(loads[dates.indexOf(date)] / 60).toFixed(1)}h` : '—')))),
                  h('div', { className: 'hm-week-routine-row' },
                    h('div', { className: 'hm-week-corner small' }, t('routineShort')),
                    dates.map(date => h('div', { className: 'hm-week-routine-cell', key: date },
                      routinesByDate[date].slice(0, 2).map(entry => h('button', {
                        type: 'button', key: entry.routine.id,
                        className: `hm-week-routine hm-cat-${entry.routine.category}${entry.marker === 'due' || entry.marker === 'overdue' ? ' due' : ''}`,
                        onClick: () => setSelected({ type: 'routine', id: entry.routine.id, date }),
                      }, itemTitle(entry.routine, t))),
                      routinesByDate[date].length > 2 ? h('span', { className: 'hm-week-more' }, `+${routinesByDate[date].length - 2}`) : null))),
                  h('div', { className: 'hm-week-body', style: { height: `${(DAY_END - DAY_START) * HOUR_HEIGHT}px` } },
                    h('div', { className: 'hm-week-hours' }, Array.from({ length: DAY_END - DAY_START }, (_, index) => DAY_START + index).map(hourValue => h('span', { key: hourValue, style: { top: `${(hourValue - DAY_START) * HOUR_HEIGHT}px` } }, `${pad2(hourValue)}:00`))),
                    h('div', { className: 'hm-week-cols' },
                      dates.map(date => h('div', { className: `hm-week-col${date === today ? ' today' : ''}`, key: date },
                        blocksByDate[date].map(entry => {
                          const top = Math.max(0, (entry.startMin - DAY_START * 60) / 60 * HOUR_HEIGHT)
                          const bottom = Math.min((DAY_END - DAY_START) * HOUR_HEIGHT, (entry.endMin - DAY_START * 60) / 60 * HOUR_HEIGHT)
                          if (bottom <= top) return null
                          const height = Math.max(22, bottom - top)
                          return h('button', {
                            type: 'button', key: `${entry.type}-${entry.id}`,
                            className: `hm-block compact hm-cat-${entry.category}`,
                            style: {
                              top: `${top}px`, height: `${height}px`,
                              left: `calc(${entry.lane * 100 / entry.lanes}% + 2px)`,
                              width: `calc(${100 / entry.lanes}% - 4px)`,
                            },
                            onClick: () => setSelected({ type: entry.type, id: entry.id, date }),
                          },
                            h('strong', null, itemTitle(entry, t)),
                            height >= 40 ? h('span', { className: 'hm-block-time' }, timeString(entry.startMin)) : null)
                        }),
                        date === today && nowMinutes >= DAY_START * 60 && nowMinutes <= DAY_END * 60
                          ? h('div', { className: 'hm-now-line', style: { top: `${(nowMinutes - DAY_START * 60) / 60 * HOUR_HEIGHT}px` } })
                          : null)))),
                  !hasWeekItems ? h('div', { className: 'hm-week-empty' }, t('weekEmpty')) : null))),

          h('aside', { className: 'hm-col-side' },
            selected ? h(ItemDetail, {
              key: `${selected.type}-${selected.id}-${selected.date}`,
              type: selected.type, id: selected.id, date: selected.date,
              state, today, t, language, actions, onClose: () => setSelected(null),
            }) : null,
            h('section', { className: 'hm-panel' },
              h('div', { className: 'hm-panel-head' },
                h('div', null, h('strong', null, t('backlogTitle')), h('small', null, t('backlogHint'))),
                h('span', { className: 'hm-soft-badge' }, String(backlog.length))),
              backlog.length ? h('div', { className: 'hm-backlog' }, backlog.slice(0, 8).map(task => h('div', { className: 'hm-backlog-item', key: task.id },
                h('button', { className: 'hm-backlog-main', type: 'button', onClick: () => setSelected({ type: 'task', id: task.id, date: task.due || today }) },
                  h('strong', null, itemTitle(task, t)),
                  h('span', null, `${task.due ? relativeDay(task.due, today, t) : t('noDate')} · ${formatDuration(task.duration, t)}`)),
                h('button', { className: 'hm-tiny-btn', type: 'button', onClick: () => setArranging({ id: task.id, date: task.due || today, start: '19:00', duration: String(task.duration) }) }, t('arrange'))))) : h('div', { className: 'hm-empty' }, t('backlogEmpty')),
              arranging ? h('form', { className: 'hm-arrange', onSubmit: saveArrangement },
                h('strong', null, t('arrangeFor', { name: itemTitle(state.tasks.find(task => task.id === arranging.id) || { title: '' }, t) })),
                h('div', { className: 'hm-form-grid' },
                  h('label', { className: 'hm-field' }, t('date'), h('input', { className: 'hm-input', type: 'date', value: arranging.date, onChange: changeEvent => setArranging({ ...arranging, date: changeEvent.target.value }) })),
                  h('label', { className: 'hm-field' }, t('time'), h('input', { className: 'hm-input', type: 'time', value: arranging.start, onChange: changeEvent => setArranging({ ...arranging, start: changeEvent.target.value }) })),
                  h('label', { className: 'hm-field' }, t('duration'), h('input', { className: 'hm-input', type: 'number', min: 5, max: 480, step: 5, value: arranging.duration, onChange: changeEvent => setArranging({ ...arranging, duration: changeEvent.target.value }) }))),
                h('div', { className: 'hm-form-actions' },
                  h('button', { className: 'hm-btn primary', type: 'submit' }, t('arrangeConfirm')),
                  h('button', { className: 'hm-btn', type: 'button', onClick: () => setArranging(null) }, t('cancel')))) : null),
            h('section', { className: 'hm-panel' },
              h('div', { className: 'hm-panel-head' },
                h('div', null, h('strong', null, t('workloadTitle')), h('small', null, t('workloadHint'))),
                h('span', { className: 'hm-soft-badge' }, t('capacityLabel'))),
              h('div', { className: 'hm-load-list' }, dates.map((date, index) => h('div', { className: 'hm-load-row', key: date },
                h('span', null, weekdayLabel(date, language)),
                h('div', { className: 'hm-load-bar' }, h('i', { className: loads[index] > 480 ? 'over' : '', style: { width: `${Math.min(100, loads[index] / 480 * 100)}%` } })),
                h('span', null, loads[index] ? `${(loads[index] / 60).toFixed(1)}h` : '—')))),
              h('button', { className: 'hm-btn full', type: 'button', onClick: balance }, h(Icon, { name: 'spark', size: 14 }), t('autoBalance')),
              h('small', { className: 'hm-hint' }, t('autoBalanceHint')))))))
    }

    const SENSOR_LABEL = { humidity: 'sensorHumidity', aqi: 'sensorAqi', presence: 'sensorPresence', washer: 'sensorWasher' }
    const SENSOR_UNIT = { humidity: '%', aqi: '', presence: '', washer: '' }

    function sensorValueText(sensor, value, t) {
      if (sensor === 'presence') return t(value === 'home' ? 'home' : 'away')
      if (sensor === 'washer') return t(value === 'running' ? 'running' : 'idle')
      return `${value}${SENSOR_UNIT[sensor] || ''}`
    }

    function opLabel(op, t) {
      if (op === 'above') return t('opAbove')
      if (op === 'below') return t('opBelow')
      return t('opIs')
    }

    function presenceText(value, t) {
      if (value === 'home') return t('atHome')
      if (value === 'away') return t('away')
      return t('presenceAny')
    }

    function AutomationView({ state, t, language, today, now, actions }) {
      const [showForm, setShowForm] = useState(false)
      const [form, setForm] = useState({
        title: '', sensor: 'humidity', op: 'above', value: '65',
        presence: 'any', action: 'task', taskTitle: '', taskDuration: '15',
      })
      const [error, setError] = useState('')
      const sensors = state.sensors

      function change(patch) {
        setForm(previous => ({ ...previous, ...patch }))
      }

      function changeSensor(sensor) {
        const numeric = sensor === 'humidity' || sensor === 'aqi'
        change({
          sensor,
          op: numeric ? 'above' : 'is',
          value: numeric ? (sensor === 'humidity' ? '65' : '80') : sensor === 'presence' ? 'home' : 'running',
          presence: sensor === 'presence' ? 'any' : form.presence,
        })
      }

      function createRule(changeEvent) {
        changeEvent.preventDefault()
        if (!form.title.trim()) {
          setError(t('ruleNameRequired'))
          return
        }
        if (form.action === 'task' && !form.taskTitle.trim()) {
          setError(t('taskTitleRequired'))
          return
        }
        actions.addRule({
          title: form.title.trim(),
          sensor: form.sensor,
          op: form.op,
          value: form.value,
          presence: form.presence,
          action: form.action,
          taskTitle: form.taskTitle.trim(),
          taskDuration: form.taskDuration,
        })
        setShowForm(false)
        setError('')
        setForm({ title: '', sensor: 'humidity', op: 'above', value: '65', presence: 'any', action: 'task', taskTitle: '', taskDuration: '15' })
      }

      function adjust(sensor, delta) {
        const value = clampInt(Number(sensors[sensor]) + delta, 0, sensor === 'humidity' ? 100 : 500, sensors[sensor])
        actions.updateSensors({ [sensor]: value })
      }

      return h('div', { className: 'hm-view' },
        h('div', { className: 'hm-banner' },
          h('span', { className: 'hm-banner-icon' }, h(Icon, { name: 'bolt', size: 18 })),
          h('div', null, h('strong', null, t('autoTitle')), h('p', null, t('demoBanner')))),

        h('section', { className: 'hm-panel' },
          h('div', { className: 'hm-panel-head' },
            h('div', null, h('strong', null, t('sensorsTitle')), h('small', null, t('sensorsHint'))),
            h('span', { className: 'hm-soft-badge' }, t('simulatedTag'))),
          h('div', { className: 'hm-sensor-grid' },
            h('article', { className: 'hm-sensor' },
              h('div', { className: 'hm-sensor-head' }, h(Icon, { name: 'drop', size: 16 }), h('span', null, t('sensorHumidity'))),
              h('strong', null, `${sensors.humidity}%`),
              h('div', { className: 'hm-stepper' },
                h('button', { type: 'button', 'aria-label': t('decrease'), onClick: () => adjust('humidity', -5) }, '−'),
                h('button', { type: 'button', 'aria-label': t('increase'), onClick: () => adjust('humidity', 5) }, '+'))),
            h('article', { className: 'hm-sensor' },
              h('div', { className: 'hm-sensor-head' }, h(Icon, { name: 'wind', size: 16 }), h('span', null, t('sensorAqi'))),
              h('strong', null, String(sensors.aqi)),
              h('div', { className: 'hm-stepper' },
                h('button', { type: 'button', 'aria-label': t('decrease'), onClick: () => adjust('aqi', -10) }, '−'),
                h('button', { type: 'button', 'aria-label': t('increase'), onClick: () => adjust('aqi', 10) }, '+'))),
            h('article', { className: 'hm-sensor' },
              h('div', { className: 'hm-sensor-head' }, h(Icon, { name: 'user', size: 16 }), h('span', null, t('sensorPresence'))),
              h('strong', null, t(sensors.presence === 'home' ? 'home' : 'away')),
              h('button', { className: 'hm-tiny-btn wide', type: 'button', onClick: () => actions.updateSensors({ presence: sensors.presence === 'home' ? 'away' : 'home' }) }, t('toggleSimulated'))),
            h('article', { className: 'hm-sensor' },
              h('div', { className: 'hm-sensor-head' }, h(Icon, { name: 'washer', size: 16 }), h('span', null, t('sensorWasher'))),
              h('strong', null, t(sensors.washer === 'running' ? 'running' : 'idle')),
              h('button', { className: 'hm-tiny-btn wide', type: 'button', onClick: () => actions.updateSensors({ washer: sensors.washer === 'running' ? 'idle' : 'running' }) }, t('toggleSimulated'))))),

        h('section', { className: 'hm-panel' },
          h('div', { className: 'hm-panel-head' },
            h('div', null, h('strong', null, t('rulesTitle')), h('small', null, t('rulesHint'))),
            h('button', { className: 'hm-btn', type: 'button', onClick: () => setShowForm(!showForm), 'aria-expanded': showForm }, h(Icon, { name: showForm ? 'x' : 'plus', size: 14 }), t(showForm ? 'cancel' : 'addRule'))),
          state.automations.length ? h('div', { className: 'hm-rules' }, state.automations.map(rule => h('article', { className: `hm-rule${rule.enabled ? ' on' : ''}`, key: rule.id },
            h('div', { className: 'hm-rule-head' },
              h('strong', null, itemTitle(rule, t)),
              h('div', { className: 'hm-rule-actions' },
                h('button', {
                  className: `hm-switch${rule.enabled ? ' on' : ''}`, type: 'button', role: 'switch', 'aria-checked': rule.enabled,
                  onClick: () => actions.toggleRule(rule.id),
                }, h('span', null)),
                h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('deleteRule'), onClick: () => {
                  if (window.confirm(t('confirmDeleteRule', { name: itemTitle(rule, t) }))) actions.removeRule(rule.id)
                } }, h(Icon, { name: 'trash', size: 14 })))),
            h('div', { className: 'hm-rule-flow' },
              h('span', { className: 'hm-rule-step' }, h('b', null, t('when')), `${t(SENSOR_LABEL[rule.sensor])} ${opLabel(rule.op, t)} ${sensorValueText(rule.sensor, rule.value, t)}`),
              h(Icon, { name: 'arrow', size: 13 }),
              h('span', { className: 'hm-rule-step' }, h('b', null, t('if')), rule.presence === 'any' ? t('presenceAny') : t(rule.presence === 'home' ? 'atHome' : 'away')),
              h(Icon, { name: 'arrow', size: 13 }),
              h('span', { className: 'hm-rule-step' }, h('b', null, t('then')), rule.action === 'task'
                ? t('ruleCreateTask', { task: rule.taskTitleKey ? t(rule.taskTitleKey) : rule.taskTitle })
                : t('ruleReminder'))),
            h('div', { className: 'hm-rule-foot' },
              h('span', null, rule.lastTriggeredAt ? t('lastTriggered', { time: formatDateTime(rule.lastTriggeredAt, language) }) : t('neverTriggered')),
              rule.enabled ? h('span', { className: 'hm-rule-on' }, t('ruleEnabled')) : h('span', null, t('ruleDisabled'))))) )
            : h('div', { className: 'hm-empty' }, t('noRules')),
          showForm ? h('form', { className: 'hm-rule-form', onSubmit: createRule },
            h('label', { className: 'hm-field' }, t('ruleName'), h('input', { className: 'hm-input', value: form.title, maxLength: 60, autoFocus: true, onChange: changeEvent => change({ title: changeEvent.target.value }), required: true })),
            h('div', { className: 'hm-form-grid' },
              h('label', { className: 'hm-field' }, t('sensor'), h('select', { className: 'hm-input', value: form.sensor, onChange: changeEvent => changeSensor(changeEvent.target.value) },
                SENSOR_IDS.map(sensor => h('option', { value: sensor, key: sensor }, t(SENSOR_LABEL[sensor]))))),
              h('label', { className: 'hm-field' }, t('condition'), h('select', {
                className: 'hm-input', value: form.op,
                onChange: changeEvent => change({ op: changeEvent.target.value }),
              }, form.sensor === 'humidity' || form.sensor === 'aqi'
                ? [h('option', { value: 'above', key: 'above' }, t('opAbove')), h('option', { value: 'below', key: 'below' }, t('opBelow'))]
                : [h('option', { value: 'is', key: 'is' }, t('opIs'))])),
              h('label', { className: 'hm-field' }, t('threshold'), form.sensor === 'humidity' || form.sensor === 'aqi'
                ? h('input', { className: 'hm-input', type: 'number', min: 0, max: form.sensor === 'humidity' ? 100 : 500, value: form.value, onChange: changeEvent => change({ value: changeEvent.target.value }) })
                : h('select', { className: 'hm-input', value: form.value, onChange: changeEvent => change({ value: changeEvent.target.value }) },
                  (form.sensor === 'presence' ? PRESENCE_IDS : WASHER_IDS).map(value => h('option', { value, key: value }, sensorValueText(form.sensor, value, t))))),
              form.sensor !== 'presence' ? h('label', { className: 'hm-field' }, t('conditionPresence'), h('select', { className: 'hm-input', value: form.presence, onChange: changeEvent => change({ presence: changeEvent.target.value }) },
                h('option', { value: 'any' }, t('presenceAny')),
                h('option', { value: 'home' }, t('atHome')),
                h('option', { value: 'away' }, t('away')))) : null,
              h('label', { className: 'hm-field' }, t('action'), h('select', { className: 'hm-input', value: form.action, onChange: changeEvent => change({ action: changeEvent.target.value }) },
                h('option', { value: 'task' }, t('actionTask')),
                h('option', { value: 'reminder' }, t('actionReminder')))),
              form.action === 'task' ? h('label', { className: 'hm-field' }, t('taskTitleLabel'), h('input', { className: 'hm-input', value: form.taskTitle, maxLength: 60, onChange: changeEvent => change({ taskTitle: changeEvent.target.value }) })) : null,
              form.action === 'task' ? h('label', { className: 'hm-field' }, t('taskDurationLabel'), h('input', { className: 'hm-input', type: 'number', min: 5, max: 240, step: 5, value: form.taskDuration, onChange: changeEvent => change({ taskDuration: changeEvent.target.value }) })) : null),
            error ? h('div', { className: 'hm-hint error', role: 'alert' }, error) : null,
            h('div', { className: 'hm-form-actions' },
              h('button', { className: 'hm-btn primary', type: 'submit' }, t('saveRule')),
              h('button', { className: 'hm-btn', type: 'button', onClick: () => { setShowForm(false); setError('') } }, t('cancel')))) : null,
          h('small', { className: 'hm-hint' }, t('cooldownHint'))),

        h('section', { className: 'hm-panel' },
          h('div', { className: 'hm-panel-head' }, h('div', null, h('strong', null, t('logTitle')), h('small', null, t('logHint')))),
          state.log.length ? h('div', { className: 'hm-log' }, state.log.slice(0, 12).map(entry => h('div', { className: 'hm-log-row', key: entry.id },
            h('span', { className: 'hm-log-dot' }),
            h('div', null, h('strong', null, entry.message), h('small', null, formatDateTime(entry.at, language))))))
            : h('div', { className: 'hm-empty' }, t('logEmpty'))))
    }

    function routineProgress(routine, status, today) {
      if (routine.rule.type === 'weekly') {
        if (status.kind === 'done' || status.kind === 'due') return 100
        return Math.max(4, Math.min(100, (7 - Math.max(0, status.remaining)) / 7 * 100))
      }
      if (!routine.lastDone) return 0
      return Math.max(4, Math.min(100, daysBetween(routine.lastDone, today) / routine.rule.days * 100))
    }

    function routineStatusText(routine, status, t) {
      if (status.kind === 'empty') return t('needsFirstRecord')
      if (status.kind === 'done') return t('doneTodayShort')
      if (status.kind === 'due') return status.remaining < 0 ? t('overdueDays', { n: String(Math.abs(status.remaining)) }) : t('dueToday')
      if (status.kind === 'soon') return t('dueTomorrow')
      return t('inDays', { n: String(status.remaining) })
    }

    function RoutineSettings({ routine, t, today, actions, onClose }) {
      const [type, setType] = useState(routine.rule.type)
      const [days, setDays] = useState(String(routine.rule.type === 'interval' ? routine.rule.days : 7))
      const [weekdays, setWeekdays] = useState(routine.rule.type === 'weekly' ? routine.rule.weekdays : [1])
      const [estimate, setEstimate] = useState(String(routine.estimate))
      const [lastDone, setLastDone] = useState(routine.lastDone)
      const [error, setError] = useState('')
      function toggleDay(value) {
        setWeekdays(previous => previous.includes(value) ? previous.filter(day => day !== value) : [...previous, value].sort())
      }
      function save(changeEvent) {
        changeEvent.preventDefault()
        if (type === 'interval' && !validDays(days)) {
          setError(t('invalidInterval'))
          return
        }
        if (type === 'weekly' && !weekdays.length) {
          setError(t('invalidWeekdays'))
          return
        }
        const rule = type === 'interval' ? { type: 'interval', days: Number(days) } : { type: 'weekly', weekdays: [...weekdays].sort() }
        actions.saveRoutine(routine.id, {
          rule,
          estimate: clampInt(estimate, 5, 480, 15),
          lastDone: type === 'interval' ? (validDate(lastDone) ? lastDone : '') : routine.lastDone,
        })
        onClose()
      }
      return h('form', { className: 'hm-routine-form', onSubmit: save },
        h('label', { className: 'hm-field' }, t('routineType'), h('select', { className: 'hm-input', value: type, onChange: changeEvent => setType(changeEvent.target.value) },
          h('option', { value: 'interval' }, t('typeInterval')),
          h('option', { value: 'weekly' }, t('typeWeekly')))),
        type === 'interval'
          ? h('label', { className: 'hm-field' }, t('intervalDays'), h('input', { className: 'hm-input', type: 'number', min: 1, max: 730, value: days, onChange: changeEvent => setDays(changeEvent.target.value) }))
          : h('div', { className: 'hm-field' }, t('weekdays'),
            h('div', { className: 'hm-weekday-picks' }, [1, 2, 3, 4, 5, 6, 0].map(value => h('button', {
              key: value, type: 'button', className: `hm-weekday-pick${weekdays.includes(value) ? ' on' : ''}`,
              'aria-pressed': weekdays.includes(value), onClick: () => toggleDay(value),
            }, t(`weekdayShort${value}`))))),
        type === 'interval' ? h('label', { className: 'hm-field' }, t('lastDoneDate'), h('input', { className: 'hm-input', type: 'date', max: today, value: lastDone, onChange: changeEvent => setLastDone(changeEvent.target.value) })) : null,
        h('label', { className: 'hm-field' }, t('estimateLabel'), h('input', { className: 'hm-input', type: 'number', min: 5, max: 480, step: 5, value: estimate, onChange: changeEvent => setEstimate(changeEvent.target.value) })),
        error ? h('div', { className: 'hm-hint error', role: 'alert' }, error) : null,
        h('div', { className: 'hm-form-actions' },
          h('button', { className: 'hm-btn primary', type: 'submit' }, t('save')),
          h('button', { className: 'hm-btn', type: 'button', onClick: onClose }, t('cancel')),
          !routine.builtIn ? h('button', { className: 'hm-btn danger', type: 'button', onClick: () => {
            if (window.confirm(t('confirmDeleteRoutine', { name: itemTitle(routine, t) }))) {
              actions.removeRoutine(routine.id)
              onClose()
            }
          } }, h(Icon, { name: 'trash', size: 14 }), t('delete')) : null))
    }

    function RoutineAdd({ t, actions, onClose }) {
      const [title, setTitle] = useState('')
      const [type, setType] = useState('interval')
      const [days, setDays] = useState('7')
      const [weekdays, setWeekdays] = useState([1])
      const [estimate, setEstimate] = useState('15')
      const [error, setError] = useState('')
      function toggleDay(value) {
        setWeekdays(previous => previous.includes(value) ? previous.filter(day => day !== value) : [...previous, value].sort())
      }
      function save(changeEvent) {
        changeEvent.preventDefault()
        const name = title.trim()
        if (!name) return
        if (type === 'interval' && !validDays(days)) {
          setError(t('invalidInterval'))
          return
        }
        if (type === 'weekly' && !weekdays.length) {
          setError(t('invalidWeekdays'))
          return
        }
        actions.addRoutine({
          title: name,
          rule: type === 'interval' ? { type: 'interval', days: Number(days) } : { type: 'weekly', weekdays: [...weekdays].sort() },
          estimate: clampInt(estimate, 5, 480, 15),
        })
        onClose()
      }
      return h('form', { className: 'hm-routine-form add', onSubmit: save },
        h('strong', null, t('addRoutine')),
        h('label', { className: 'hm-field' }, t('routineName'), h('input', { className: 'hm-input', value: title, maxLength: 60, autoFocus: true, placeholder: t('routineNamePlaceholder'), onChange: changeEvent => setTitle(changeEvent.target.value), required: true })),
        h('div', { className: 'hm-form-grid' },
          h('label', { className: 'hm-field' }, t('routineType'), h('select', { className: 'hm-input', value: type, onChange: changeEvent => setType(changeEvent.target.value) },
            h('option', { value: 'interval' }, t('typeInterval')),
            h('option', { value: 'weekly' }, t('typeWeekly')))),
          type === 'interval'
            ? h('label', { className: 'hm-field' }, t('intervalDays'), h('input', { className: 'hm-input', type: 'number', min: 1, max: 730, value: days, onChange: changeEvent => setDays(changeEvent.target.value) }))
            : h('div', { className: 'hm-field' }, t('weekdays'),
              h('div', { className: 'hm-weekday-picks' }, [1, 2, 3, 4, 5, 6, 0].map(value => h('button', {
                key: value, type: 'button', className: `hm-weekday-pick${weekdays.includes(value) ? ' on' : ''}`,
                'aria-pressed': weekdays.includes(value), onClick: () => toggleDay(value),
              }, t(`weekdayShort${value}`))))),
          h('label', { className: 'hm-field' }, t('estimateLabel'), h('input', { className: 'hm-input', type: 'number', min: 5, max: 480, step: 5, value: estimate, onChange: changeEvent => setEstimate(changeEvent.target.value) }))),
        error ? h('div', { className: 'hm-hint error', role: 'alert' }, error) : null,
        h('div', { className: 'hm-form-actions' },
          h('button', { className: 'hm-btn primary', type: 'submit' }, t('createRoutine')),
          h('button', { className: 'hm-btn', type: 'button', onClick: onClose }, t('cancel'))))
    }

    function MaintenanceView({ state, t, language, today, actions }) {
      const [cursor, setCursor] = useState(`${today.slice(0, 7)}-01`)
      const [selectedDate, setSelectedDate] = useState(today)
      const [editingId, setEditingId] = useState(null)
      const [showAdd, setShowAdd] = useState(false)
      const calendarRef = useRef(null)
      const month = parseDate(cursor)
      const cells = useMemo(() => {
        const year = month.getFullYear()
        const monthIndex = month.getMonth()
        const first = new Date(year, monthIndex, 1, 12)
        const start = new Date(year, monthIndex, 1 - ((first.getDay() + 6) % 7), 12)
        return Array.from({ length: 42 }, (_, index) => {
          const date = new Date(start)
          date.setDate(start.getDate() + index)
          const value = dateString(date)
          const markers = state.routines.map(routine => ({ routine, marker: routineMarker(routine, value, today) })).filter(entry => entry.marker)
          return { value, day: date.getDate(), outside: date.getMonth() !== monthIndex, markers }
        })
      }, [cursor, state.routines, today])
      const focusDate = cells.some(cell => cell.value === selectedDate) ? selectedDate : cells.find(cell => !cell.outside)?.value
      const selectedMarkers = state.routines.map(routine => ({ routine, marker: routineMarker(routine, selectedDate, today) })).filter(entry => entry.marker)
      const upcoming = state.routines.map(routine => {
        const status = routineStatus(routine, today)
        const date = status.kind === 'due' || status.kind === 'empty' ? today : status.next
        return { routine, status, date }
      }).filter(entry => entry.status.kind !== 'done').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3)

      function moveSelection(changeEvent, value) {
        const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
        let next = ''
        if (Object.hasOwn(offsets, changeEvent.key)) next = addDays(value, offsets[changeEvent.key])
        else if (changeEvent.key === 'Home') next = addDays(value, -((dayOfWeek(value) + 6) % 7))
        else if (changeEvent.key === 'End') next = addDays(value, 6 - ((dayOfWeek(value) + 6) % 7))
        else return
        changeEvent.preventDefault()
        setSelectedDate(next)
        setCursor(`${next.slice(0, 7)}-01`)
        window.requestAnimationFrame(() => {
          calendarRef.current?.querySelector(`[data-hm-date="${next}"]`)?.focus()
        })
      }

      return h('div', { className: 'hm-view' },
        h('section', { className: 'hm-maint-head' },
          h('div', null, h('strong', null, t('maintTitle')), h('small', null, t('maintHint'))),
          h('button', { className: 'hm-btn primary', type: 'button', onClick: () => setShowAdd(!showAdd), 'aria-expanded': showAdd }, h(Icon, { name: showAdd ? 'x' : 'plus', size: 14 }), t(showAdd ? 'cancel' : 'addRoutine'))),
        showAdd ? h('div', { className: 'hm-panel' }, h(RoutineAdd, { t, actions, onClose: () => setShowAdd(false) })) : null,
        h('div', { className: 'hm-maint-grid' }, state.routines.map(routine => {
          const status = routineStatus(routine, today)
          const progress = routineProgress(routine, status, today)
          return h('article', { className: `hm-maint-card ${status.kind}`, key: routine.id },
            h('div', { className: 'hm-maint-top' },
              h('span', { className: 'hm-task-icon' }, h(Icon, { name: routine.icon, size: 19 })),
              h('span', { className: 'hm-soft-badge' }, ruleLabel(routine.rule, t, language))),
            h('h3', null, itemTitle(routine, t)),
            h('span', { className: 'hm-maint-last' }, routine.lastDone
              ? t('lastDoneShort', { date: formatDate(routine.lastDone, language) })
              : t('neverRecorded')),
            h('div', { className: 'hm-maint-next' }, routineStatusText(routine, status, t)),
            h('div', { className: 'hm-progress' }, h('span', { style: { width: `${progress}%` } })),
            h('div', { className: 'hm-maint-actions' },
              h('button', { className: 'hm-btn primary', type: 'button', onClick: () => actions.completeRoutine(routine.id, today) }, h(Icon, { name: 'check', size: 14 }), t(routine.kind === 'replace' ? 'recordReplace' : 'recordClean')),
              h('button', { className: 'hm-btn', type: 'button', 'aria-expanded': editingId === routine.id, onClick: () => setEditingId(editingId === routine.id ? null : routine.id) }, t(editingId === routine.id ? 'close' : 'settings'))),
            editingId === routine.id ? h(RoutineSettings, { key: routine.id, routine, t, today, actions, onClose: () => setEditingId(null) }) : null)
        })),

        h('div', { className: 'hm-calendar-layout' },
          h('section', { className: 'hm-panel hm-calendar-card' },
            h('div', { className: 'hm-panel-head' },
              h('div', null, h('strong', null, formatMonth(cursor, language)), h('small', null, t('calendarHint'))),
              h('div', { className: 'hm-icon-row' },
                h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('previousMonth'), onClick: () => setCursor(dateString(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12))) }, h(Icon, { name: 'left', size: 16 })),
                h('button', { className: 'hm-today-btn', type: 'button', onClick: () => { setCursor(`${today.slice(0, 7)}-01`); setSelectedDate(today) } }, t('backToday')),
                h('button', { className: 'hm-icon-btn', type: 'button', 'aria-label': t('nextMonth'), onClick: () => setCursor(dateString(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12))) }, h(Icon, { name: 'right', size: 16 })))),
            h('div', { className: 'hm-cal-weekdays' }, [1, 2, 3, 4, 5, 6, 0].map(index => h('span', { key: index }, t(`weekdayShort${index}`)))),
            h('div', { className: 'hm-cal-grid', ref: calendarRef }, cells.map(cell => h('button', {
              type: 'button', key: cell.value,
              className: `hm-cal-day${cell.outside ? ' outside' : ''}${cell.value === today ? ' today' : ''}${cell.value === selectedDate ? ' selected' : ''}`,
              'aria-label': `${formatDate(cell.value, language)}${cell.markers.length ? ` · ${t('itemCount', { n: String(cell.markers.length) })}` : ''}`,
              'aria-current': cell.value === today ? 'date' : undefined,
              'aria-pressed': cell.value === selectedDate,
              'data-hm-date': cell.value,
              tabIndex: cell.value === focusDate ? 0 : -1,
              onKeyDown: changeEvent => moveSelection(changeEvent, cell.value),
              onClick: () => { setSelectedDate(cell.value); if (cell.outside) setCursor(`${cell.value.slice(0, 7)}-01`) },
            },
              h('span', { className: 'hm-cal-number' }, cell.day),
              h('span', { className: 'hm-cal-markers' }, cell.markers.slice(0, 2).map(entry => h('span', {
                className: `hm-event-chip ${entry.marker}`, key: entry.routine.id, title: itemTitle(entry.routine, t),
              }, itemTitle(entry.routine, t))),
                cell.markers.length > 2 ? h('span', { className: 'hm-event-chip' }, `+${cell.markers.length - 2}`) : null)))),
            h('div', { className: 'hm-legend' },
              h('span', null, h('i'), t('legendDone')),
              h('span', null, h('i', { className: 'due' }), t('legendDue')),
              h('span', null, h('i', { className: 'planned' }), t('legendPlanned')))),
          h('aside', { className: 'hm-calendar-side' },
            h('section', { className: 'hm-panel hm-selected' },
              h('div', { className: 'hm-selected-overline' }, `${weekdayLabel(selectedDate, language)} · ${t('selectedDate')}`),
              h('h3', null, formatDate(selectedDate, language)),
              selectedMarkers.length ? selectedMarkers.map(entry => h('div', { className: `hm-selected-event ${entry.marker}`, key: entry.routine.id },
                h('span', { className: 'hm-detail-icon hm-cat-home' }, h(Icon, { name: entry.routine.icon, size: 16 })),
                h('div', null, h('strong', null, itemTitle(entry.routine, t)), h('span', null, `${t(entry.marker === 'done' ? 'legendDone' : entry.marker === 'due' || entry.marker === 'overdue' ? 'legendDue' : 'legendPlanned')} · ${ruleLabel(entry.routine.rule, t, language)}`))))
                : h('div', { className: 'hm-empty' }, t('noEvents')),
              selectedMarkers.some(entry => entry.marker === 'due' || entry.marker === 'overdue')
                ? h('button', { className: 'hm-btn primary full', type: 'button', onClick: () => {
                  const entry = selectedMarkers.find(item => item.marker === 'due' || item.marker === 'overdue')
                  if (entry) actions.completeRoutine(entry.routine.id, selectedDate)
                } }, t('recordSelected'))
                : null),
            h('section', { className: 'hm-panel hm-upcoming-panel' },
              h('div', { className: 'hm-panel-head' }, h('div', null, h('strong', null, t('upcoming')), h('small', null, t('upcomingHint')))),
              upcoming.length ? upcoming.map(entry => {
                const date = parseDate(entry.date)
                return h('div', { className: 'hm-upcoming-row', key: entry.routine.id },
                  h('span', { className: 'hm-upcoming-date' }, h('strong', null, date.getDate()), h('small', null, monthShort(entry.date, language))),
                  h('span', { className: 'hm-upcoming-main' }, h('strong', null, itemTitle(entry.routine, t)), h('small', null, routineStatusText(entry.routine, entry.status, t))))
              }) : h('div', { className: 'hm-empty' }, t('noUpcoming'))))),

        h('details', { className: 'hm-panel hm-guide' },
          h('summary', null, t('guideTitle')),
          h('ul', null, h('li', null, t('guideFilter')), h('li', null, t('guideTank')), h('li', null, t('guidePump')))),
        h('p', { className: 'hm-local' }, t('localOnly')))
    }

    function App({ t, language }) {
      const [initial] = useState(readStore)
      const [state, setState] = useState(initial.state)
      const stateRef = useRef(initial.state)
      const [storageError, setStorageError] = useState(initial.error)
      const [view, setView] = useState('today')
      const [toast, setToast] = useState(null)
      const [today, setToday] = useState(todayString)
      const [now, setNow] = useState(() => new Date())
      const [composerSignal, setComposerSignal] = useState(0)
      const pageRef = useRef(null)
      const toastTimer = useRef(null)
      const undoRef = useRef(null)

      useEffect(() => {
        let midnightTimer
        const tick = () => {
          setNow(new Date())
          setToday(todayString())
          clearTimeout(midnightTimer)
          const nextMidnight = new Date()
          nextMidnight.setHours(24, 0, 0, 50)
          midnightTimer = setTimeout(tick, Math.max(1000, nextMidnight.getTime() - Date.now()))
        }
        tick()
        const minuteTimer = setInterval(() => setNow(new Date()), 60000)
        const refresh = () => { setNow(new Date()); setToday(todayString()) }
        const onVisibility = () => { if (!document.hidden) refresh() }
        window.addEventListener('focus', refresh)
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
          clearTimeout(midnightTimer)
          clearInterval(minuteTimer)
          window.removeEventListener('focus', refresh)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [])

      useEffect(() => {
        pageRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      }, [view])

      useEffect(() => () => clearTimeout(toastTimer.current), [])

      function showToast(message, undoable) {
        setToast({ message, undoable: !!undoable })
        clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => setToast(null), undoable ? 6000 : 3600)
      }

      function undo() {
        const snapshot = undoRef.current
        if (!snapshot) return
        undoRef.current = null
        stateRef.current = snapshot
        setState(snapshot)
        persist(snapshot)
        showToast(t('undone'))
        setToast(previous => previous ? { ...previous, undoable: false } : previous)
      }

      function commit(updater, message, undoable) {
        const previous = stateRef.current
        const next = updater(previous)
        if (!next) return false
        stateRef.current = next
        setState(next)
        const ok = persist(next)
        if (undoable) undoRef.current = previous
        else if (undoRef.current) {
          undoRef.current = null
          setToast(existing => existing ? { ...existing, undoable: false } : existing)
        }
        if (!ok) {
          setStorageError(true)
          showToast(t('notPersisted'))
          return false
        }
        showToast(message, !!undoable)
        return true
      }

      function addEvent(data) {
        const event = {
          id: newId('event'), title: clean(data.title, 60).trim(), titleKey: '',
          date: validDate(data.date) ? data.date : today,
          start: clampInt(data.start, 0, 1439, 540),
          duration: clampInt(data.duration, 5, 720, 60),
          category: oneOf(data.category, CATEGORY_IDS, 'other'), note: '', sample: false,
        }
        if (!event.title) return
        commit(previous => ({ ...previous, events: [...previous.events, event] }), t('addedName', { name: event.title }))
      }

      function addTask(data) {
        const task = {
          id: newId('task'), title: clean(data.title, 60).trim(), titleKey: '',
          due: validDate(data.due) ? data.due : '',
          start: data.start === null || data.start === undefined ? null : clampInt(data.start, 0, 1439, 540),
          duration: clampInt(data.duration, 5, 480, 30),
          priority: data.priority === 'high' ? 'high' : 'normal',
          done: false, doneAt: '', category: oneOf(data.category, CATEGORY_IDS, 'home'),
          note: '', sample: false,
        }
        if (!task.title) return
        commit(previous => ({ ...previous, tasks: [...previous.tasks, task] }), t('addedName', { name: task.title }))
      }

      function saveEvent(id, patch) {
        commit(previous => ({
          ...previous,
          events: previous.events.map(event => event.id === id ? (sanitizeEvent({ ...event, ...patch }) || event) : event),
        }), t('updated'), true)
      }

      function saveTask(id, patch) {
        commit(previous => ({
          ...previous,
          tasks: previous.tasks.map(task => task.id === id ? (sanitizeTask({ ...task, ...patch }) || task) : task),
        }), t('updated'), true)
      }

      function removeEvent(id) {
        const event = stateRef.current.events.find(item => item.id === id)
        if (!event) return
        commit(previous => ({ ...previous, events: previous.events.filter(item => item.id !== id) }), t('deletedName', { name: itemTitle(event, t) }), true)
      }

      function removeTask(id) {
        const task = stateRef.current.tasks.find(item => item.id === id)
        if (!task) return
        commit(previous => ({ ...previous, tasks: previous.tasks.filter(item => item.id !== id) }), t('deletedName', { name: itemTitle(task, t) }), true)
      }

      function toggleTask(id) {
        const task = stateRef.current.tasks.find(item => item.id === id)
        if (!task) return
        const actualToday = todayString()
        if (actualToday !== today) setToday(actualToday)
        const nextDone = !task.done
        commit(previous => ({
          ...previous,
          tasks: previous.tasks.map(item => item.id === id ? {
            ...item, done: nextDone, doneAt: nextDone ? actualToday : '',
          } : item),
        }), nextDone ? t('completedName', { name: itemTitle(task, t) }) : t('markedUndone', { name: itemTitle(task, t) }), true)
      }

      function completeRoutine(id, date) {
        const routine = stateRef.current.routines.find(item => item.id === id)
        if (!routine) return
        const target = validDate(date) ? date : todayString()
        if (target > todayString()) {
          showToast(t('futureRecordHint'))
          return
        }
        const lastDone = routine.lastDone && routine.lastDone > target ? routine.lastDone : target
        commit(previous => ({
          ...previous,
          routines: previous.routines.map(item => item.id === id ? {
            ...item,
            lastDone,
            history: [...new Set([...item.history, target])].sort().slice(-200),
          } : item),
        }), t('recordedName', { name: itemTitle(routine, t) }), true)
      }

      function undoRoutine(id, date) {
        const routine = stateRef.current.routines.find(item => item.id === id)
        if (!routine) return
        const history = routine.history.filter(item => item !== date)
        commit(previous => ({
          ...previous,
          routines: previous.routines.map(item => item.id === id ? {
            ...item, history, lastDone: history.length ? history[history.length - 1] : '',
          } : item),
        }), t('undone'))
      }

      function addRoutine(data) {
        const routine = {
          id: newId('routine'), title: clean(data.title, 60).trim(), titleKey: '',
          rule: data.rule && data.rule.type === 'weekly'
            ? { type: 'weekly', weekdays: [...new Set(data.rule.weekdays)].sort() }
            : { type: 'interval', days: clampInt(data.rule && data.rule.days, 1, 730, 7) },
          kind: data.kind === 'replace' ? 'replace' : 'clean',
          icon: data.rule && data.rule.type === 'weekly' ? 'leaf' : 'home',
          builtIn: false, estimate: clampInt(data.estimate, 5, 480, 15), category: 'home',
          lastDone: '', history: [], sample: false,
        }
        if (!routine.title) return
        commit(previous => ({ ...previous, routines: [...previous.routines, routine] }), t('addedName', { name: routine.title }))
      }

      function saveRoutine(id, patch) {
        commit(previous => ({
          ...previous,
          routines: previous.routines.map(routine => routine.id === id ? (sanitizeRoutine({ ...routine, ...patch }) || routine) : routine),
        }), t('updated'))
      }

      function removeRoutine(id) {
        const routine = stateRef.current.routines.find(item => item.id === id)
        if (!routine) return
        if (routine.builtIn) return
        commit(previous => ({ ...previous, routines: previous.routines.filter(item => item.id !== id) }), t('deletedName', { name: itemTitle(routine, t) }), true)
      }

      function updateSensors(patch) {
        const previous = stateRef.current
        if (undoRef.current) {
          undoRef.current = null
          setToast(existing => existing ? { ...existing, undoable: false } : existing)
        }
        const sensors = { ...previous.sensors, ...patch, updatedAt: Date.now() }
        let next = { ...previous, sensors }
        const result = evaluateAutomations(next, Date.now(), today, t)
        if (result) {
          next = {
            ...next,
            tasks: [...next.tasks, ...result.tasks],
            automations: result.automations,
            log: [...result.entries, ...next.log].slice(0, LIMIT.log),
          }
        }
        stateRef.current = next
        setState(next)
        const ok = persist(next)
        if (!ok) {
          setStorageError(true)
          showToast(t('notPersisted'))
          return
        }
        if (result) showToast(t('automationTriggered', { n: String(result.triggered.length) }))
      }

      function addRule(data) {
        const numeric = data.sensor === 'humidity' || data.sensor === 'aqi'
        const rule = {
          id: newId('rule'), title: clean(data.title, 60).trim(), titleKey: '',
          enabled: true, sensor: data.sensor, op: numeric ? data.op : 'is',
          value: numeric ? clampInt(data.value, 0, data.sensor === 'humidity' ? 100 : 500, 65) : String(data.value || ''),
          presence: data.sensor === 'presence' ? 'any' : oneOf(data.presence, ['any', ...PRESENCE_IDS], 'any'),
          action: oneOf(data.action, ['task', 'reminder'], 'task'),
          taskTitle: clean(data.taskTitle, 60).trim(), taskTitleKey: '',
          taskDuration: clampInt(data.taskDuration, 5, 240, 15),
          lastTriggeredAt: 0, sample: false,
        }
        if (!rule.title) return
        commit(previous => ({ ...previous, automations: [...previous.automations, rule] }), t('ruleAddedName', { name: rule.title }))
      }

      function toggleRule(id) {
        const rule = stateRef.current.automations.find(item => item.id === id)
        if (!rule) return
        const enabled = !rule.enabled
        commit(previous => ({
          ...previous,
          automations: previous.automations.map(item => item.id === id ? { ...item, enabled } : item),
        }), t(enabled ? 'ruleOnName' : 'ruleOffName', { name: itemTitle(rule, t) }))
      }

      function removeRule(id) {
        const rule = stateRef.current.automations.find(item => item.id === id)
        if (!rule) return
        commit(previous => ({ ...previous, automations: previous.automations.filter(item => item.id !== id) }), t('deletedName', { name: itemTitle(rule, t) }), true)
      }

      function clearSamples() {
        if (!window.confirm(t('clearSamplesConfirm'))) return
        commit(previous => ({
          ...previous,
          events: previous.events.filter(item => !item.sample),
          tasks: previous.tasks.filter(item => !item.sample),
          routines: previous.routines.filter(item => !item.sample),
          automations: previous.automations.filter(item => !item.sample),
        }), t('samplesCleared'))
      }

      const actions = {
        addEvent, addTask, saveEvent, saveTask, removeEvent, removeTask, toggleTask,
        completeRoutine, undoRoutine, addRoutine, saveRoutine, removeRoutine,
        updateSensors, addRule, toggleRule, removeRule, clearSamples,
        notify: message => showToast(message),
      }
      const sampleAvailable = hasSamples(state)
      const badge = state.tasks.filter(task => !task.done && task.due && task.due <= today).length
        + state.routines.filter(routine => routineDueToday(routine, today)).length
      const tabs = [
        { id: 'today', label: 'tabToday', icon: 'sun' },
        { id: 'week', label: 'tabWeek', icon: 'grid' },
        { id: 'auto', label: 'tabAuto', icon: 'bolt' },
        { id: 'maint', label: 'tabMaint', icon: 'home' },
      ]
      const openComposer = () => { setView('today'); setComposerSignal(value => value + 1) }

      return h('div', { className: 'hm-page', ref: pageRef },
        h('style', null, PAGE_CSS),
        h('div', { className: 'hm-wrap' },
          h('header', { className: 'hm-top' },
            h('div', { className: 'hm-brand' },
              h(BrandMark),
              h('div', null, h('strong', null, t('appName')), h('small', null, t('tagline')))),
            h('div', { className: 'hm-top-right' },
              h('span', { className: 'hm-date' }, `${formatDate(today, language)} · ${weekdayLabel(today, language)}`))),
          h('nav', { className: 'hm-tabs', role: 'tablist', 'aria-label': t('appName') }, tabs.map(tab => h('button', {
            key: tab.id, type: 'button', role: 'tab', 'aria-selected': view === tab.id,
            className: `hm-tab${view === tab.id ? ' active' : ''}`,
            onClick: () => setView(tab.id),
          },
            h(Icon, { name: tab.icon, size: 15 }),
            t(tab.label),
            tab.id === 'today' && badge ? h('span', { className: 'hm-tab-badge' }, String(badge)) : null))),
          sampleAvailable ? h('div', { className: 'hm-sample-note' },
            h(Icon, { name: 'spark', size: 15 }),
            h('span', null, t('sampleNote')),
            h('button', { className: 'hm-link', type: 'button', onClick: clearSamples }, t('clearSamples'))) : null,
          storageError ? h('div', { className: 'hm-error', role: 'alert' }, h(Icon, { name: 'alert', size: 14 }), t('storageError')) : null,
          view === 'today' ? h(TodayView, { state, t, language, today, now, actions, onCompose: openComposer, composerSignal })
            : view === 'week' ? h(WeekView, { state, t, language, today, now, actions, onCompose: openComposer })
              : view === 'auto' ? h(AutomationView, { state, t, language, today, now, actions })
                : h(MaintenanceView, { state, t, language, today, actions })),
        h(Toast, { toast, t, onUndo: undo }))
    }

    const zh = {
      panel: '日常',
      appName: '日常',
      tagline: '日程、待办和家务，放在同一天里',
      tabToday: '今日', tabWeek: '周', tabAuto: '自动化', tabMaint: '维护',
      today: '今天', tomorrow: '明天', yesterday: '昨天',
      weekday0: '周日', weekday1: '周一', weekday2: '周二', weekday3: '周三', weekday4: '周四', weekday5: '周五', weekday6: '周六',
      weekdayShort0: '日', weekdayShort1: '一', weekdayShort2: '二', weekdayShort3: '三', weekdayShort4: '四', weekdayShort5: '五', weekdayShort6: '六',
      catWork: '工作', catHealth: '健康', catHome: '家务', catStudy: '学习', catOther: '其他',
      summaryEvents: '{n} 个日程', summaryTasks: '{n} 项待办', summaryOverdue: '{n} 项逾期',
      greetMorning: '早上好', greetAfternoon: '下午好', greetEvening: '晚上好',
      todayFocus: '还有 {n} 件事', todayEvents: '有 {n} 个日程', todayFree: '今天暂时没有安排',
      noNextUp: '今天没有更多安排了', doneLabel: '已完成 {percent}%',
      quickAdd: '新建安排', timelineTitle: '今日时间轴', timelineHint: '按开始时间排列，重叠会自动并排', timelineRange: '07:00–23:00',
      timelineEmpty: '今天还没有定时的安排', now: '现在',
      todoTitle: '今日清单', todoHint: '点勾选记录完成，点标题查看详情', addTask: '添加待办',
      overdueGroup: '逾期 · {n}', todayGroup: '今天 · {n}', routineGroup: '例行 · {n}',
      todoEmpty: '今天没有待办', todoEmptyHint: '用下面的对话排程，或用一句话添加。',
      doneGroup: '已完成 · {n}', completedToday: '今天完成',
      markDone: '完成', markUndone: '取消完成', overdueDays: '逾期 {n} 天', highPriority: '优先',
      unscheduled: '未排时间', openDetail: '查看详情', routineShort: '例行',
      lastDoneShort: '上次 {date}', needsFirstRecord: '待首次记录',
      calendarHint: '点日期查看安排', previousMonth: '上个月', nextMonth: '下个月', backToday: '回到今天',
      selectedDate: '选中日期', noDayItems: '这一天没有安排', moreItems: '还有 {n} 项', itemCount: '{n} 项',
      upcomingTitle: '接下来', upcomingHint: '未来几天的安排', upcomingEmpty: '未来几天没有安排',
      composerTitle: '对话排程', composerHint: '一句话变成日程或待办', composerPlaceholder: '例如：明天下午 3 点 牙科复诊 1 小时',
      parse: '解析', manualAdd: '手动填写', parseEmpty: '先写一句安排，或者切换到手动填写。', titleRequired: '请填写标题',
      type: '类型', typeEvent: '日程', typeTask: '待办', date: '日期', time: '时间', duration: '时长（分钟）',
      confirmAdd: '添加', cancel: '取消',
      example1: '明天 15:00 牙科复诊 1 小时', example2: '周六 10:00 和朋友吃饭 2 小时', example3: '今晚 9 点 洗碗 20 分钟',
      hintToday: '没写日期，先放在今天', hintDefaultMorning: '没写时间，先按 09:00', newItemTitle: '新安排',
      title: '标题', reschedule: '改期', save: '保存', delete: '删除', close: '关闭',
      confirmDelete: '确定删除「{name}」吗？',
      addedName: '已添加「{name}」', updated: '已保存', deletedName: '已删除「{name}」',
      completedName: '已完成「{name}」', markedUndone: '已取消「{name}」', recordedName: '已记录「{name}」',
      undone: '已撤销', undo: '撤销',
      notPersisted: '更改已在本页生效，但浏览器未能保存。',
      storageError: '浏览器存储不可用或数据异常，本次更改可能无法在关闭后保留。',
      clearSamples: '清空示例', clearSamplesConfirm: '清空所有标记为示例的日程、待办、习惯和规则？', samplesCleared: '示例数据已清空',
      sampleNote: '首次打开放入了几条示例，外观和真实数据一样；清空示例后再从空白开始。',
      sampleTeamSync: '团队同步', sampleFocus: '专注时间', sampleDesk: '整理桌面', sampleParcel: '取快递',
      sampleCheckup: '预约体检', samplePlant: '给绿植浇水', sampleRuleTitle: '湿度过高时除湿', sampleRuleTask: '开启除湿机',
      taskFilterClean: '清洁滤芯', taskTankClean: '清洁水箱和机身', taskPump: '水泵除垢', taskFilterReplace: '更换滤芯',
      demoBanner: '演示版：传感器数据由你手动调整，还没有连接真实设备。规则只会创建本应用内的任务和提醒。',
      autoTitle: '自动化', sensorsTitle: '家庭状态', sensorsHint: '手动模拟传感器读数，用来验证规则', simulatedTag: '模拟数据',
      sensorHumidity: '湿度', sensorAqi: '空气质量', sensorPresence: '在家状态', sensorWasher: '洗衣机',
      humidity: '湿度', aqi: '空气质量', home: '在家', away: '外出', idle: '空闲', running: '运行中',
      atHome: '在家', toggleSimulated: '切换', decrease: '减少', increase: '增加',
      rulesTitle: '自动化规则', rulesHint: '当 → 如果 → 则', addRule: '新建规则',
      noRules: '还没有规则。先建一条“湿度过高时创建除湿任务”。',
      ruleName: '规则名称', ruleNameRequired: '请填写规则名称', taskTitleRequired: '请填写要创建的任务标题',
      sensor: '传感器', condition: '条件', threshold: '阈值', conditionPresence: '如果',
      presenceAny: '任何状态', action: '动作', actionTask: '创建任务', actionReminder: '只记录提醒',
      taskTitleLabel: '任务标题', taskDurationLabel: '任务时长（分钟）', saveRule: '保存规则',
      ruleAddedName: '已添加规则「{name}」', ruleEnabled: '已启用', ruleDisabled: '已停用',
      ruleOnName: '已启用「{name}」', ruleOffName: '已停用「{name}」',
      deleteRule: '删除规则', confirmDeleteRule: '确定删除规则「{name}」吗？',
      when: '当', if: '如果', then: '则', opAbove: '高于', opBelow: '低于', opIs: '是',
      ruleCreateTask: '创建任务「{task}」', ruleReminder: '记录一条提醒',
      lastTriggered: '上次触发 {time}', neverTriggered: '尚未触发',
      cooldownHint: '同一条规则 30 分钟内只触发一次；修改传感器后立即生效。',
      automationTriggered: '已触发 {n} 条自动化规则',
      autoCreatedTask: '「{rule}」触发：已创建任务「{task}」', autoReminder: '「{rule}」触发：请留意',
      logTitle: '触发记录', logHint: '最近的自动化动作', logEmpty: '还没有触发记录',
      weekHint: '按时间盒安排这一周', weekTimeLabel: '时间', thisWeek: '本周', prevWeek: '上一周', nextWeek: '下一周',
      weekEmpty: '这一周还没有安排', backlogTitle: '待安排', backlogHint: '有预计时长，才能排进时间轴', backlogEmpty: '没有待安排的任务',
      arrange: '排入', arrangeConfirm: '排入时间轴', arrangeFor: '安排「{name}」', noDate: '无日期',
      arrangeInvalid: '请先选择日期和有效的时间',
      workloadTitle: '每日负荷', workloadHint: '事件和定时任务合计', capacityLabel: '按 8 小时',
      autoBalance: '自动平衡', autoBalanceHint: '把最忙一天的低优先任务，移到最空的一天。',
      autoBalanced: '已把「{name}」移到{day}', balanceNothing: '这一周已经很均衡，或没有可移动的任务',
      maintTitle: '维护', maintHint: '保养、清洁和更换的周期记录', addRoutine: '新增维护任务',
      routineName: '任务名称', routineNamePlaceholder: '例如：清洗洗衣机、整理冰箱',
      routineType: '周期方式', typeInterval: '每 N 天', typeWeekly: '每周固定几天',
      weekdays: '星期', intervalDays: '周期（天）', invalidInterval: '请输入 1～730 天的周期', invalidWeekdays: '请至少选择一天',
      estimateLabel: '预计时长（分钟）', createRoutine: '创建任务',
      everyDays: '每 {days} 天', weeklyOn: '每周{days}', lastDoneDate: '上次完成日期', neverRecorded: '尚未记录',
      doneTodayShort: '今天已完成', dueToday: '今天到期', dueTomorrow: '明天到期', inDays: '{n} 天后',
      recordClean: '今天清理', recordReplace: '今天更换', recordToday: '记录今天', recordSelected: '记录选中日期',
      futureRecordHint: '不能记录未来的日期', settings: '设置', confirmDeleteRoutine: '确定删除「{name}」吗？它的完成记录也会删除。',
      noEvents: '这一天没有维护安排', upcoming: '接下来', upcomingHint: '近期维护安排', noUpcoming: '补填上次完成日期后，这里会显示近期安排。',
      legendDone: '已完成', legendDue: '待处理', legendPlanned: '计划中',
      guideTitle: '维护说明与数据存储',
      guideFilter: '滤芯建议每周清洁，水温不超过 40℃，不可烘干；装回时确保平整服帖。',
      guideTank: '水箱和机身建议每周清洁，倒出水箱余水并用软布擦干外侧及下耦合器。',
      guidePump: '水泵除垢可参考 1 升水加 20 克柠檬酸除垢剂，具体以产品说明为准。',
      localOnly: '记录只保存在当前浏览器和当前 DSH 地址；清除网站数据会删除记录，不同浏览器或地址不共享。自动化页的传感器为手动模拟，本版本不连接真实设备，也不执行设备控制。',
      minutesShort: '{n} 分钟', hoursShort: '{n} 小时', hoursMinutes: '{h} 小时 {m} 分钟',
    }

    const en = {
      panel: 'Daily',
      appName: 'Daily',
      tagline: 'Schedule, to-dos and home care in one day',
      tabToday: 'Today', tabWeek: 'Week', tabAuto: 'Automation', tabMaint: 'Care',
      today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday',
      weekday0: 'Sun', weekday1: 'Mon', weekday2: 'Tue', weekday3: 'Wed', weekday4: 'Thu', weekday5: 'Fri', weekday6: 'Sat',
      weekdayShort0: 'Sun', weekdayShort1: 'Mon', weekdayShort2: 'Tue', weekdayShort3: 'Wed', weekdayShort4: 'Thu', weekdayShort5: 'Fri', weekdayShort6: 'Sat',
      catWork: 'Work', catHealth: 'Health', catHome: 'Home', catStudy: 'Study', catOther: 'Other',
      summaryEvents: '{n} event(s)', summaryTasks: '{n} to-do(s)', summaryOverdue: '{n} overdue',
      greetMorning: 'Good morning', greetAfternoon: 'Good afternoon', greetEvening: 'Good evening',
      todayFocus: '{n} thing(s) left', todayEvents: '{n} event(s)', todayFree: 'Nothing planned yet',
      noNextUp: 'Nothing else today', doneLabel: '{percent}% done',
      quickAdd: 'New plan', timelineTitle: 'Today timeline', timelineHint: 'Sorted by start time; overlaps sit side by side', timelineRange: '07:00–23:00',
      timelineEmpty: 'No timed plans today', now: 'Now',
      todoTitle: 'Today list', todoHint: 'Tick to complete, open a title for details', addTask: 'Add to-do',
      overdueGroup: 'Overdue · {n}', todayGroup: 'Today · {n}', routineGroup: 'Routines · {n}',
      todoEmpty: 'No to-dos today', todoEmptyHint: 'Use the composer below, or add one in a sentence.',
      doneGroup: 'Completed · {n}', completedToday: 'Completed today',
      markDone: 'Complete', markUndone: 'Mark not done', overdueDays: '{n} day(s) overdue', highPriority: 'Priority',
      unscheduled: 'No time yet', openDetail: 'Open details', routineShort: 'Routine',
      lastDoneShort: 'Last {date}', needsFirstRecord: 'No record yet',
      calendarHint: 'Pick a date to see its plans', previousMonth: 'Previous month', nextMonth: 'Next month', backToday: 'Today',
      selectedDate: 'Selected date', noDayItems: 'Nothing on this date', moreItems: '{n} more', itemCount: '{n} item(s)',
      upcomingTitle: 'Coming up', upcomingHint: 'The next few days', upcomingEmpty: 'Nothing in the next few days',
      composerTitle: 'Plan in a sentence', composerHint: 'Turn one sentence into an event or to-do', composerPlaceholder: 'For example: tomorrow 3pm dentist 1 hour',
      parse: 'Parse', manualAdd: 'Fill in manually', parseEmpty: 'Write a plan first, or switch to manual entry.', titleRequired: 'Enter a title',
      type: 'Type', typeEvent: 'Event', typeTask: 'To-do', date: 'Date', time: 'Time', duration: 'Duration (min)',
      confirmAdd: 'Add', cancel: 'Cancel',
      example1: 'Tomorrow 15:00 dentist 1 hour', example2: 'Saturday 10:00 lunch with a friend 2 hours', example3: 'Tonight 9pm wash dishes 20 minutes',
      hintToday: 'No date given, so it goes on today', hintDefaultMorning: 'No time given, so 09:00 for now', newItemTitle: 'New plan',
      title: 'Title', reschedule: 'Reschedule', save: 'Save', delete: 'Delete', close: 'Close',
      confirmDelete: 'Delete “{name}”?',
      addedName: 'Added “{name}”', updated: 'Saved', deletedName: 'Deleted “{name}”',
      completedName: 'Completed “{name}”', markedUndone: 'Reopened “{name}”', recordedName: 'Recorded “{name}”',
      undone: 'Undone', undo: 'Undo',
      notPersisted: 'The change works on this page, but the browser could not save it.',
      storageError: 'Browser storage is unavailable or its data could not be read; changes may not survive after closing.',
      clearSamples: 'Clear samples', clearSamplesConfirm: 'Remove every sample event, to-do, routine and rule?', samplesCleared: 'Sample data cleared',
      sampleNote: 'A few samples were added on first open and look like real data; clear them to start from a blank page.',
      sampleTeamSync: 'Team sync', sampleFocus: 'Focus time', sampleDesk: 'Tidy desk', sampleParcel: 'Pick up parcel',
      sampleCheckup: 'Book a checkup', samplePlant: 'Water the plants', sampleRuleTitle: 'Dehumidify when humid', sampleRuleTask: 'Turn on the dehumidifier',
      taskFilterClean: 'Clean filter', taskTankClean: 'Clean tank and body', taskPump: 'Descale pump', taskFilterReplace: 'Replace filter',
      demoBanner: 'Demo: sensor readings are adjusted by hand and no real device is connected. Rules only create tasks and reminders inside this app.',
      autoTitle: 'Automation', sensorsTitle: 'Home state', sensorsHint: 'Adjust simulated readings to test rules', simulatedTag: 'Simulated',
      sensorHumidity: 'Humidity', sensorAqi: 'Air quality', sensorPresence: 'Presence', sensorWasher: 'Washer',
      humidity: 'Humidity', aqi: 'Air quality', home: 'Home', away: 'Away', idle: 'Idle', running: 'Running',
      atHome: 'At home', toggleSimulated: 'Toggle', decrease: 'Decrease', increase: 'Increase',
      rulesTitle: 'Automation rules', rulesHint: 'WHEN → IF → THEN', addRule: 'New rule',
      noRules: 'No rules yet. Start with “create a dehumidify task when humidity is high”.',
      ruleName: 'Rule name', ruleNameRequired: 'Enter a rule name', taskTitleRequired: 'Enter the task title to create',
      sensor: 'Sensor', condition: 'Condition', threshold: 'Threshold', conditionPresence: 'If',
      presenceAny: 'Any presence', action: 'Action', actionTask: 'Create a task', actionReminder: 'Record a reminder',
      taskTitleLabel: 'Task title', taskDurationLabel: 'Task duration (min)', saveRule: 'Save rule',
      ruleAddedName: 'Rule “{name}” added', ruleEnabled: 'On', ruleDisabled: 'Off',
      ruleOnName: 'Enabled “{name}”', ruleOffName: 'Disabled “{name}”',
      deleteRule: 'Delete rule', confirmDeleteRule: 'Delete rule “{name}”?',
      when: 'When', if: 'If', then: 'Then', opAbove: 'above', opBelow: 'below', opIs: 'is',
      ruleCreateTask: 'create task “{task}”', ruleReminder: 'record a reminder',
      lastTriggered: 'Last triggered {time}', neverTriggered: 'Never triggered',
      cooldownHint: 'A rule fires at most once every 30 minutes; sensor edits take effect immediately.',
      automationTriggered: '{n} automation rule(s) fired',
      autoCreatedTask: '“{rule}” fired: created task “{task}”', autoReminder: '“{rule}” fired: please check',
      logTitle: 'Trigger log', logHint: 'Recent automation actions', logEmpty: 'No triggers yet',
      weekHint: 'Timebox the week', weekTimeLabel: 'Time', thisWeek: 'This week', prevWeek: 'Previous week', nextWeek: 'Next week',
      weekEmpty: 'Nothing planned this week', backlogTitle: 'Backlog', backlogHint: 'Give a task an estimate to place it on the timeline', backlogEmpty: 'No unscheduled tasks',
      arrange: 'Place', arrangeConfirm: 'Place on timeline', arrangeFor: 'Place “{name}”', noDate: 'No date',
      arrangeInvalid: 'Pick a date and a valid time first',
      workloadTitle: 'Daily load', workloadHint: 'Events plus timed tasks', capacityLabel: 'At 8 hours',
      autoBalance: 'Auto balance', autoBalanceHint: 'Move a low-priority task from the busiest day to the lightest one.',
      autoBalanced: 'Moved “{name}” to {day}', balanceNothing: 'The week is already balanced, or nothing can move',
      maintTitle: 'Care', maintHint: 'Cycle records for cleaning, servicing and replacement', addRoutine: 'Add care task',
      routineName: 'Task name', routineNamePlaceholder: 'For example: clean the washing machine',
      routineType: 'Repeat', typeInterval: 'Every N days', typeWeekly: 'Selected weekdays',
      weekdays: 'Weekdays', intervalDays: 'Interval (days)', invalidInterval: 'Enter an interval from 1 to 730 days', invalidWeekdays: 'Pick at least one weekday',
      estimateLabel: 'Estimate (minutes)', createRoutine: 'Create task',
      everyDays: 'Every {days} days', weeklyOn: 'Weekly on {days}', lastDoneDate: 'Last completed', neverRecorded: 'Never recorded',
      doneTodayShort: 'Done today', dueToday: 'Due today', dueTomorrow: 'Due tomorrow', inDays: 'In {n} days',
      recordClean: 'Mark cleaned', recordReplace: 'Mark replaced', recordToday: 'Record today', recordSelected: 'Record selected date',
      futureRecordHint: 'Future dates cannot be recorded', settings: 'Settings', confirmDeleteRoutine: 'Delete “{name}”? Its completion history will also be removed.',
      noEvents: 'No care tasks on this date', upcoming: 'Coming up', upcomingHint: 'Upcoming care', noUpcoming: 'Add a last completion date to see upcoming care.',
      legendDone: 'Done', legendDue: 'Due', legendPlanned: 'Planned',
      guideTitle: 'Care notes and data storage',
      guideFilter: 'Clean the filter weekly with water no hotter than 40°C. Do not tumble dry; reinstall it flat and secure.',
      guideTank: 'Empty and rinse the tank weekly, then wipe its exterior and lower coupler with a soft cloth.',
      guidePump: 'For descaling, the reference ratio is 20 g citric acid descaler per litre of water; follow the product instructions.',
      localOnly: 'Records stay in this browser and DSH origin; clearing site data deletes them, and other browsers or origins do not share them. Automation sensors are simulated: this version connects no real devices and controls no devices.',
      minutesShort: '{n} min', hoursShort: '{n} h', hoursMinutes: '{h} h {m} min',
    }

    const PAGE_CSS = String.raw`
      .hm-page { --hm-mint: var(--dsw-alias-state-success-primary); --hm-brand: var(--dsw-alias-brand-primary); --hm-line: var(--dsw-alias-border-l1); --hm-line-2: var(--dsw-alias-border-l2); --hm-panel: var(--dsw-alias-bg-layer-1); --hm-panel-2: var(--dsw-alias-bg-layer-2); --hm-muted: var(--dsw-alias-label-secondary); --hm-danger: var(--dsw-alias-state-error-primary); --hm-warn: var(--dsw-alias-state-warn-primary); --hm-mint-soft: color-mix(in srgb, var(--hm-mint) 12%, var(--hm-panel)); --hm-hour: 46px; height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; line-height: 1.5; }
      .hm-page * { box-sizing: border-box; }
      .hm-wrap { max-width: 1240px; margin: 0 auto; padding: calc(26px + var(--dsh-frame-top-clearance,0px)) clamp(18px,3vw,36px) 48px; padding-left: max(clamp(18px,3vw,36px),var(--dsh-frame-leading-clearance,0px)); }
      .hm-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
      .hm-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .hm-logo { width: 44px; height: 44px; flex: none; display: grid; place-items: center; border-radius: 15px; border: 1px solid var(--hm-line); background: linear-gradient(135deg,var(--hm-mint-soft),var(--hm-panel-2)); color: var(--hm-mint); }
      .hm-brand strong { display: block; font-size: 19px; letter-spacing: -.02em; }
      .hm-brand small { display: block; margin-top: 1px; color: var(--hm-muted); font-size: 11px; }
      .hm-top-right { display: flex; align-items: center; gap: 10px; }
      .hm-date { padding: 7px 12px; border: 1px solid var(--hm-line); border-radius: 999px; background: var(--hm-panel); color: var(--hm-muted); font-size: 11px; white-space: nowrap; }
      .hm-tabs { display: flex; gap: 3px; width: fit-content; max-width: 100%; margin-bottom: 18px; padding: 4px; overflow-x: auto; border: 1px solid var(--hm-line); border-radius: 14px; background: color-mix(in srgb,var(--hm-panel) 72%,transparent); }
      .hm-tab { display: inline-flex; align-items: center; gap: 6px; padding: 8px 13px; border: 0; border-radius: 10px; background: transparent; color: var(--hm-muted); font: inherit; font-size: 12px; font-weight: 600; white-space: nowrap; cursor: pointer; }
      .hm-tab.active { background: var(--hm-panel); color: var(--dsw-alias-label-primary); box-shadow: 0 1px 4px color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent); }
      .hm-tab.active svg { color: var(--hm-mint); }
      .hm-tab-badge { min-width: 18px; height: 18px; padding: 0 5px; display: grid; place-items: center; border-radius: 99px; background: var(--hm-danger); color: var(--dsw-alias-bg-base); font-size: 11px; font-weight: 700; }
      .hm-sample-note { display: flex; align-items: center; gap: 9px; margin: -4px 0 14px; padding: 10px 13px; border: 1px dashed color-mix(in srgb,var(--hm-mint) 42%,var(--hm-line)); border-radius: 12px; background: color-mix(in srgb,var(--hm-mint) 6%,var(--hm-panel)); color: var(--hm-muted); font-size: 11px; line-height: 1.5; }
      .hm-sample-note svg { flex: none; color: var(--hm-mint); }
      .hm-sample-note span { flex: 1; min-width: 0; }
      .hm-sample-note .hm-link { flex: none; }
      .hm-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 12px; border: 1px solid var(--hm-line); border-radius: 10px; background: var(--hm-panel); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; font-weight: 600; white-space: nowrap; cursor: pointer; }
      .hm-btn:hover { border-color: color-mix(in srgb,var(--hm-mint) 45%,var(--hm-line)); }
      .hm-btn.primary { border-color: var(--hm-mint); background: var(--hm-mint); color: var(--dsw-alias-bg-base); }
      .hm-btn.large { padding: 11px 16px; border-radius: 12px; font-size: 13px; }
      .hm-btn.full { width: 100%; margin-top: 10px; }
      .hm-btn.danger { color: var(--hm-danger); }
      .hm-btn:disabled { opacity: .5; cursor: default; }
      .hm-link { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 0; background: none; color: var(--hm-mint); font: inherit; font-size: 11px; font-weight: 600; cursor: pointer; }
      .hm-icon-row { display: flex; align-items: center; gap: 4px; }
      .hm-icon-btn { width: 30px; height: 30px; flex: none; display: grid; place-items: center; border: 1px solid transparent; border-radius: 9px; background: transparent; color: var(--hm-muted); cursor: pointer; }
      .hm-icon-btn:hover { background: var(--hm-panel-2); color: var(--dsw-alias-label-primary); }
      .hm-today-btn { padding: 6px 9px; border: 1px solid var(--hm-line); border-radius: 8px; background: var(--hm-panel-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px; white-space: nowrap; cursor: pointer; }
      .hm-panel { min-width: 0; padding: 18px; border: 1px solid var(--hm-line); border-radius: 20px; background: var(--hm-panel); }
      .hm-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
      .hm-panel-head strong { display: block; font-size: 14px; }
      .hm-panel-head small { display: block; margin-top: 3px; color: var(--hm-muted); font-size: 11px; }
      .hm-soft-badge { flex: none; padding: 4px 8px; border-radius: 99px; background: var(--hm-panel-2); color: var(--hm-muted); font-size: 11px; white-space: nowrap; }
      .hm-hero { position: relative; overflow: hidden; display: grid; grid-template-columns: minmax(0,1fr) 190px; gap: 18px; align-items: center; margin-bottom: 16px; padding: 26px 28px; border: 1px solid var(--hm-line); border-radius: 26px; background: linear-gradient(118deg,color-mix(in srgb,var(--hm-mint) 16%,var(--hm-panel)),color-mix(in srgb,var(--hm-brand) 7%,var(--hm-panel)) 58%,var(--hm-panel)); }
      .hm-hero::after { content: ""; position: absolute; top: -90px; right: -40px; width: 250px; height: 250px; border-radius: 50%; background: color-mix(in srgb,var(--hm-mint) 13%,transparent); pointer-events: none; }
      .hm-hero-copy { position: relative; z-index: 1; min-width: 0; }
      .hm-eyebrow { color: var(--hm-mint); font-size: 11px; font-weight: 700; }
      .hm-hero h1 { margin: 7px 0 5px; font-size: clamp(22px,2.6vw,30px); line-height: 1.2; letter-spacing: -.035em; }
      .hm-hero p { margin: 0; color: var(--hm-muted); font-size: 12px; }
      .hm-chips-line { display: flex; flex-wrap: wrap; gap: 7px; margin: 15px 0 17px; }
      .hm-chip { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border: 1px solid var(--hm-line); border-radius: 999px; background: color-mix(in srgb,var(--hm-panel) 78%,transparent); color: var(--hm-muted); font-size: 11px; }
      .hm-chip.danger { border-color: color-mix(in srgb,var(--hm-danger) 36%,var(--hm-line)); color: var(--hm-danger); }
      .hm-ring-wrap { position: relative; z-index: 1; display: grid; justify-items: center; gap: 5px; }
      .hm-ring { position: relative; width: 104px; height: 104px; }
      .hm-ring svg { width: 100%; height: 100%; }
      .hm-ring-track { fill: none; stroke: color-mix(in srgb,var(--hm-mint) 16%,var(--hm-panel)); stroke-width: 8; }
      .hm-ring-value { fill: none; stroke: var(--hm-mint); stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset .4s ease; }
      .hm-ring span { position: absolute; inset: 0; display: grid; place-items: center; font-size: 17px; font-weight: 750; letter-spacing: -.02em; }
      .hm-ring-wrap small { color: var(--hm-muted); font-size: 11px; }
      .hm-layout { display: grid; grid-template-columns: minmax(0,1fr) 336px; gap: 16px; align-items: start; }
      .hm-col-main, .hm-col-side { display: grid; gap: 14px; min-width: 0; }
      .hm-timeline { position: relative; margin-left: 52px; border-left: 1px solid var(--hm-line); }
      .hm-hour-row { position: absolute; left: -52px; right: 0; height: 0; border-top: 1px solid color-mix(in srgb,var(--hm-line) 65%,transparent); }
      .hm-hour-label { position: absolute; left: 0; top: -7px; width: 42px; color: var(--hm-muted); font-size: 10px; text-align: right; font-variant-numeric: tabular-nums; }
      .hm-timeline-track { position: absolute; inset: 0; }
      .hm-block { position: absolute; display: flex; flex-direction: column; gap: 1px; overflow: hidden; padding: 5px 7px; border: 1px solid color-mix(in srgb,var(--hm-cat,var(--hm-brand)) 32%,var(--hm-line)); border-left: 3px solid var(--hm-cat,var(--hm-brand)); border-radius: 9px; background: color-mix(in srgb,var(--hm-cat,var(--hm-brand)) 12%,var(--hm-panel)); color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; }
      .hm-block:hover { background: color-mix(in srgb,var(--hm-cat,var(--hm-brand)) 20%,var(--hm-panel)); }
      .hm-block strong { overflow: hidden; font-size: 11px; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
      .hm-block-time { color: var(--hm-muted); font-size: 10px; font-variant-numeric: tabular-nums; }
      .hm-block small { overflow: hidden; color: var(--hm-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-block.compact { padding: 4px 5px; border-radius: 6px; }
      .hm-block.compact strong { font-size: 11px; }
      .hm-block.compact .hm-block-time { font-size: 10px; }
      .hm-now-line { position: absolute; left: 0; right: 0; z-index: 3; height: 2px; background: var(--hm-mint); }
      .hm-now-line span { position: absolute; right: 0; top: -8px; padding: 1px 5px; border-radius: 4px; background: var(--hm-mint); color: var(--dsw-alias-bg-base); font-size: 10px; }
      .hm-timeline-empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--hm-muted); font-size: 12px; }
      .hm-cat-work { --hm-cat: var(--dsw-alias-brand-primary); }
      .hm-cat-health { --hm-cat: var(--dsw-alias-state-success-primary); }
      .hm-cat-home { --hm-cat: var(--dsw-alias-state-warn-primary); }
      .hm-cat-study { --hm-cat: color-mix(in srgb,var(--dsw-alias-brand-primary) 60%,var(--dsw-alias-state-success-primary)); }
      .hm-cat-other { --hm-cat: var(--dsw-alias-label-secondary); }
      .hm-pill { display: inline-flex; padding: 3px 8px; border-radius: 999px; background: color-mix(in srgb,var(--hm-cat,var(--hm-mint)) 12%,var(--hm-panel)); color: var(--hm-cat,var(--hm-mint)); font-size: 11px; font-weight: 600; }
      .hm-check { width: 24px; height: 24px; flex: none; display: grid; place-items: center; padding: 0; border: 1.5px solid color-mix(in srgb,var(--hm-line-2) 85%,transparent); border-radius: 50%; background: transparent; color: var(--dsw-alias-bg-base); cursor: pointer; }
      .hm-check.checked { border-color: var(--hm-mint); background: var(--hm-mint); }
      .hm-group { margin-top: 4px; }
      .hm-group-label { margin: 12px 0 2px; color: var(--hm-muted); font-size: 11px; font-weight: 700; letter-spacing: .02em; }
      .hm-group-label.danger { color: var(--hm-danger); }
      .hm-row { display: flex; align-items: center; gap: 10px; padding: 8px 2px; border-top: 1px solid color-mix(in srgb,var(--hm-line) 62%,transparent); }
      .hm-row-main { flex: 1; min-width: 0; display: grid; gap: 1px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .hm-row-main strong { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-row-main span { overflow: hidden; color: var(--hm-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-row-time { width: 54px; flex: none; color: var(--hm-muted); font-size: 11px; text-align: right; font-variant-numeric: tabular-nums; }
      .hm-row-time.muted { opacity: .72; }
      .hm-row.overdue .hm-row-main strong { color: var(--hm-danger); }
      .hm-row.done .hm-row-main strong { color: var(--hm-muted); text-decoration: line-through; }
      .hm-done { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--hm-line); }
      .hm-done summary { color: var(--hm-muted); font-size: 11px; font-weight: 600; cursor: pointer; }
      .hm-done .hm-row { border-top: 0; }
      .hm-day-list { display: grid; gap: 1px; }
      .hm-day-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 6px; border: 0; border-radius: 9px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .hm-day-item:hover { background: var(--hm-panel-2); }
      .hm-day-time { width: 44px; flex: none; color: var(--hm-muted); font-size: 10px; font-variant-numeric: tabular-nums; }
      .hm-day-name { flex: 1; min-width: 0; overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-more { display: block; margin-top: 6px; color: var(--hm-muted); font-size: 11px; }
      .hm-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--hm-cat,var(--hm-mint)); }
      .hm-dot.due, .hm-dot.overdue { background: var(--hm-danger); }
      .hm-dot.done { background: var(--hm-mint); }
      .hm-dot.planned { background: var(--hm-warn); }
      .hm-mini-weekdays, .hm-mini-grid { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); gap: 3px; }
      .hm-mini-weekdays { margin-bottom: 4px; }
      .hm-mini-weekdays span { color: var(--hm-muted); font-size: 11px; text-align: center; }
      .hm-mini-day { position: relative; height: 33px; padding: 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px; cursor: pointer; }
      .hm-mini-day:hover { background: var(--hm-panel-2); }
      .hm-mini-day.outside { opacity: .35; }
      .hm-mini-day.today { border-color: color-mix(in srgb,var(--hm-mint) 45%,var(--hm-line)); }
      .hm-mini-day.selected { border-color: var(--hm-mint); background: var(--hm-mint-soft); }
      .hm-mini-dot { position: absolute; bottom: 4px; left: 50%; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--hm-mint); }
      .hm-upcoming-row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 0; border: 0; border-top: 1px solid color-mix(in srgb,var(--hm-line) 62%,transparent); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .hm-upcoming-date { width: 38px; flex: none; display: grid; justify-items: center; padding: 4px 0; border-radius: 9px; background: var(--hm-panel-2); line-height: 1.1; }
      .hm-upcoming-date strong { font-size: 15px; }
      .hm-upcoming-date small { color: var(--hm-muted); font-size: 10px; }
      .hm-upcoming-main { flex: 1; min-width: 0; display: grid; gap: 1px; }
      .hm-upcoming-main strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-upcoming-main small { color: var(--hm-muted); font-size: 11px; }
      .hm-textarea { min-height: 58px; padding: 9px 10px; resize: vertical; line-height: 1.6; }
      .hm-composer-actions { display: flex; gap: 7px; margin-top: 8px; }
      .hm-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
      .hm-chip-button { padding: 5px 8px; border: 1px dashed color-mix(in srgb,var(--hm-line-2) 80%,transparent); border-radius: 999px; background: transparent; color: var(--hm-muted); font: inherit; font-size: 11px; text-align: left; cursor: pointer; }
      .hm-chip-button:hover { border-color: var(--hm-mint); color: var(--dsw-alias-label-primary); }
      .hm-preview { display: grid; gap: 9px; margin-top: 11px; padding-top: 11px; border-top: 1px solid var(--hm-line); }
      .hm-hint { display: block; margin-top: 6px; color: var(--hm-muted); font-size: 11px; line-height: 1.55; }
      .hm-hint.error { color: var(--hm-danger); }
      .hm-form, .hm-rule-form, .hm-routine-form { display: grid; gap: 9px; }
      .hm-form-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; }
      .hm-field { display: grid; gap: 5px; color: var(--hm-muted); font-size: 11px; font-weight: 600; }
      .hm-input { width: 100%; min-width: 0; padding: 8px 10px; border: 1px solid var(--hm-line-2); border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }
      .hm-input:focus { border-color: var(--hm-mint); outline: none; }
      .hm-form-actions { display: flex; flex-wrap: wrap; gap: 7px; }
      .hm-empty { padding: 13px; border-radius: 10px; background: var(--hm-panel-2); color: var(--hm-muted); font-size: 11px; line-height: 1.6; text-align: center; }
      .hm-empty-state { display: grid; justify-items: center; gap: 6px; padding: 24px 12px; text-align: center; }
      .hm-empty-icon { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 12px; background: var(--hm-mint-soft); color: var(--hm-mint); }
      .hm-empty-state strong { font-size: 13px; }
      .hm-empty-state span { color: var(--hm-muted); font-size: 11px; }
      .hm-error { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; padding: 10px 12px; border: 1px solid color-mix(in srgb,var(--hm-danger) 42%,var(--hm-line)); border-radius: 11px; background: color-mix(in srgb,var(--hm-danger) 7%,var(--hm-panel)); color: var(--hm-danger); font-size: 11px; }
      .hm-week-bar { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 14px; }
      .hm-week-bar strong { font-size: 16px; letter-spacing: -.01em; }
      .hm-week-bar small { display: block; margin-top: 2px; color: var(--hm-muted); font-size: 11px; }
      .hm-week-panel { padding: 0; overflow: hidden; }
      .hm-week-scroll { max-height: 760px; overflow: auto; }
      .hm-week-grid { position: relative; min-width: 780px; }
      .hm-week-head, .hm-week-routine-row { display: grid; grid-template-columns: 46px repeat(7,minmax(0,1fr)); border-bottom: 1px solid var(--hm-line); }
      .hm-week-head { position: sticky; top: 0; z-index: 4; background: var(--hm-panel); }
      .hm-week-corner { border-right: 1px solid var(--hm-line); }
      .hm-week-corner.small { display: grid; place-items: center; color: var(--hm-muted); font-size: 10px; }
      .hm-week-day { display: grid; justify-items: center; gap: 1px; padding: 9px 4px 7px; border-left: 1px solid color-mix(in srgb,var(--hm-line) 62%,transparent); }
      .hm-week-day span { color: var(--hm-muted); font-size: 11px; }
      .hm-week-day strong { font-size: 17px; }
      .hm-week-day small { color: var(--hm-muted); font-size: 10px; }
      .hm-week-day.today strong { color: var(--hm-mint); }
      .hm-week-day small.over { color: var(--hm-danger); }
      .hm-week-routine-row { background: color-mix(in srgb,var(--hm-mint) 4%,var(--hm-panel)); }
      .hm-week-routine-cell { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 2px; min-height: 32px; max-height: 56px; padding: 3px; overflow: hidden; border-left: 1px solid color-mix(in srgb,var(--hm-line) 62%,transparent); }
      .hm-week-routine { max-width: 100%; overflow: hidden; padding: 2px 4px; border: 0; border-left: 2px solid var(--hm-cat); border-radius: 4px; background: color-mix(in srgb,var(--hm-cat) 10%,var(--hm-panel)); color: var(--dsw-alias-label-primary); font: inherit; font-size: 10px; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
      .hm-week-routine.due { border-left-color: var(--hm-danger); background: color-mix(in srgb,var(--hm-danger) 10%,var(--hm-panel)); color: var(--hm-danger); }
      .hm-week-more { padding: 2px; color: var(--hm-muted); font-size: 10px; }
      .hm-week-body { position: relative; display: grid; grid-template-columns: 46px minmax(0,1fr); }
      .hm-week-hours { position: relative; border-right: 1px solid var(--hm-line); }
      .hm-week-hours span { position: absolute; right: 5px; color: var(--hm-muted); font-size: 10px; transform: translateY(-6px); font-variant-numeric: tabular-nums; }
      .hm-week-cols { position: relative; display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); }
      .hm-week-col { position: relative; border-left: 1px solid color-mix(in srgb,var(--hm-line) 55%,transparent); background-image: repeating-linear-gradient(to bottom,color-mix(in srgb,var(--hm-line) 55%,transparent) 0 1px,transparent 1px var(--hm-hour)); }
      .hm-week-col.today { background-color: color-mix(in srgb,var(--hm-mint) 4%,transparent); }
      .hm-week-empty { position: absolute; left: 46px; right: 0; top: 45%; color: var(--hm-muted); font-size: 12px; text-align: center; pointer-events: none; }
      .hm-backlog { display: grid; gap: 1px; }
      .hm-backlog-item { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid color-mix(in srgb,var(--hm-line) 62%,transparent); }
      .hm-backlog-main { flex: 1; min-width: 0; display: grid; gap: 1px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .hm-backlog-main strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-backlog-main span { color: var(--hm-muted); font-size: 11px; }
      .hm-tiny-btn { flex: none; padding: 4px 7px; border: 1px solid var(--hm-line); border-radius: 7px; background: var(--hm-panel-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px; white-space: nowrap; cursor: pointer; }
      .hm-tiny-btn.wide { width: 100%; margin-top: 8px; padding: 6px; }
      .hm-arrange { display: grid; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--hm-line); }
      .hm-arrange strong { font-size: 11px; }
      .hm-load-list { display: grid; gap: 7px; }
      .hm-load-row { display: grid; grid-template-columns: 34px 1fr 38px; align-items: center; gap: 7px; color: var(--hm-muted); font-size: 11px; }
      .hm-load-bar { height: 6px; overflow: hidden; border-radius: 99px; background: var(--hm-panel-2); }
      .hm-load-bar i { display: block; height: 100%; border-radius: inherit; background: var(--hm-mint); }
      .hm-load-bar i.over { background: var(--hm-danger); }
      .hm-load-row > span:last-child { text-align: right; font-variant-numeric: tabular-nums; }
      .hm-banner { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 14px; padding: 14px 16px; border: 1px solid color-mix(in srgb,var(--hm-mint) 30%,var(--hm-line)); border-radius: 16px; background: color-mix(in srgb,var(--hm-mint) 7%,var(--hm-panel)); }
      .hm-banner-icon { width: 34px; height: 34px; flex: none; display: grid; place-items: center; border-radius: 11px; background: var(--hm-mint); color: var(--dsw-alias-bg-base); }
      .hm-banner strong { font-size: 13px; }
      .hm-banner p { margin: 3px 0 0; color: var(--hm-muted); font-size: 11px; line-height: 1.6; }
      .hm-sensor-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; }
      .hm-sensor { display: grid; gap: 6px; padding: 12px; border: 1px solid var(--hm-line); border-radius: 14px; background: var(--dsw-alias-bg-base); }
      .hm-sensor-head { display: flex; align-items: center; gap: 6px; color: var(--hm-muted); font-size: 11px; }
      .hm-sensor strong { font-size: 20px; letter-spacing: -.02em; }
      .hm-stepper { display: flex; gap: 4px; }
      .hm-stepper button { flex: 1; height: 26px; padding: 0; border: 1px solid var(--hm-line); border-radius: 7px; background: var(--hm-panel-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; cursor: pointer; }
      .hm-rules { display: grid; gap: 10px; }
      .hm-rule { padding: 12px; border: 1px solid var(--hm-line); border-radius: 14px; background: var(--dsw-alias-bg-base); }
      .hm-rule.on { border-color: color-mix(in srgb,var(--hm-mint) 34%,var(--hm-line)); }
      .hm-rule-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
      .hm-rule-head strong { font-size: 13px; }
      .hm-rule-actions { display: flex; align-items: center; gap: 4px; }
      .hm-switch { width: 38px; height: 22px; padding: 2px; border: 1px solid var(--hm-line-2); border-radius: 99px; background: var(--hm-panel-2); cursor: pointer; }
      .hm-switch span { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--hm-muted); transition: transform .18s ease,background .18s ease; }
      .hm-switch.on { border-color: var(--hm-mint); background: color-mix(in srgb,var(--hm-mint) 80%,var(--hm-panel)); }
      .hm-switch.on span { background: var(--dsw-alias-bg-base); transform: translateX(16px); }
      .hm-rule-flow { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--hm-muted); font-size: 11px; }
      .hm-rule-step { padding: 4px 7px; border-radius: 7px; background: var(--hm-panel-2); }
      .hm-rule-step b { margin-right: 4px; color: var(--hm-mint); font-weight: 700; }
      .hm-rule-foot { display: flex; justify-content: space-between; gap: 8px; margin-top: 9px; color: var(--hm-muted); font-size: 11px; }
      .hm-rule-on { color: var(--hm-mint); }
      .hm-rule-form { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--hm-line); }
      .hm-log { display: grid; gap: 1px; }
      .hm-log-row { display: flex; gap: 9px; padding: 8px 0; border-top: 1px solid color-mix(in srgb,var(--hm-line) 62%,transparent); }
      .hm-log-dot { width: 7px; height: 7px; flex: none; margin-top: 6px; border-radius: 50%; background: var(--hm-mint); }
      .hm-log-row strong { display: block; font-size: 11px; font-weight: 600; }
      .hm-log-row small { color: var(--hm-muted); font-size: 11px; }
      .hm-maint-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
      .hm-maint-head strong { font-size: 16px; }
      .hm-maint-head small { display: block; margin-top: 2px; color: var(--hm-muted); font-size: 11px; }
      .hm-maint-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 12px; margin-bottom: 16px; }
      .hm-maint-card { display: grid; gap: 7px; padding: 15px; border: 1px solid var(--hm-line); border-radius: 18px; background: var(--hm-panel); }
      .hm-maint-card.due { border-color: color-mix(in srgb,var(--hm-danger) 45%,var(--hm-line)); background: color-mix(in srgb,var(--hm-danger) 4%,var(--hm-panel)); }
      .hm-maint-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
      .hm-task-icon { width: 36px; height: 36px; flex: none; display: grid; place-items: center; border-radius: 11px; background: var(--hm-mint-soft); color: var(--hm-mint); }
      .hm-maint-card h3 { margin: 3px 0 0; font-size: 13px; }
      .hm-maint-last { color: var(--hm-muted); font-size: 11px; }
      .hm-maint-next { font-size: 15px; font-weight: 700; letter-spacing: -.01em; }
      .hm-maint-card.due .hm-maint-next { color: var(--hm-danger); }
      .hm-progress { height: 5px; overflow: hidden; border-radius: 99px; background: var(--hm-panel-2); }
      .hm-progress span { display: block; height: 100%; border-radius: inherit; background: var(--hm-mint); }
      .hm-maint-card.due .hm-progress span { background: var(--hm-danger); }
      .hm-maint-actions { display: flex; gap: 6px; }
      .hm-maint-actions .hm-btn { flex: 1; padding: 7px 8px; font-size: 11px; }
      .hm-routine-form { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--hm-line); }
      .hm-routine-form.add { margin: 0; padding: 0; border: 0; }
      .hm-weekday-picks { display: flex; flex-wrap: wrap; gap: 4px; }
      .hm-weekday-pick { width: 30px; height: 30px; padding: 0; border: 1px solid var(--hm-line); border-radius: 8px; background: var(--hm-panel-2); color: var(--hm-muted); font: inherit; font-size: 11px; cursor: pointer; }
      .hm-weekday-pick.on { border-color: var(--hm-mint); background: var(--hm-mint); color: var(--dsw-alias-bg-base); }
      .hm-calendar-layout { display: grid; grid-template-columns: minmax(0,1.5fr) minmax(280px,.8fr); gap: 14px; align-items: start; }
      .hm-calendar-card { padding: 16px; }
      .hm-cal-weekdays, .hm-cal-grid { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); gap: 4px; }
      .hm-cal-weekdays { margin-bottom: 2px; }
      .hm-cal-weekdays span { padding-bottom: 4px; color: var(--hm-muted); font-size: 11px; text-align: center; }
      .hm-cal-day { display: grid; align-content: start; gap: 3px; min-height: 68px; padding: 5px; border: 1px solid transparent; border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; }
      .hm-cal-day.outside { opacity: .35; }
      .hm-cal-day.today { border-color: color-mix(in srgb,var(--hm-mint) 42%,var(--hm-line)); }
      .hm-cal-day.selected { border-color: var(--hm-mint); background: color-mix(in srgb,var(--hm-mint) 9%,var(--hm-panel)); }
      .hm-cal-number { font-size: 11px; font-weight: 700; }
      .hm-cal-markers { display: grid; gap: 2px; }
      .hm-event-chip { display: block; overflow: hidden; padding: 2px 3px; border-radius: 4px; background: var(--hm-panel-2); color: var(--hm-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
      .hm-event-chip.done { background: color-mix(in srgb,var(--hm-mint) 13%,var(--hm-panel)); color: var(--hm-mint); }
      .hm-event-chip.due, .hm-event-chip.overdue { background: color-mix(in srgb,var(--hm-danger) 12%,var(--hm-panel)); color: var(--hm-danger); }
      .hm-event-chip.planned { background: color-mix(in srgb,var(--hm-warn) 12%,var(--hm-panel)); color: var(--hm-warn); }
      .hm-legend { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 11px; color: var(--hm-muted); font-size: 10px; }
      .hm-legend span { display: flex; align-items: center; gap: 4px; }
      .hm-legend i { width: 7px; height: 7px; border-radius: 3px; background: var(--hm-mint); }
      .hm-legend i.due { background: var(--hm-danger); }
      .hm-legend i.planned { background: var(--hm-warn); }
      .hm-calendar-side { display: grid; gap: 12px; }
      .hm-selected { padding: 16px; }
      .hm-selected-overline { color: var(--hm-muted); font-size: 11px; }
      .hm-selected h3 { margin: 3px 0 10px; font-size: 17px; letter-spacing: -.02em; }
      .hm-selected-event { display: flex; align-items: center; gap: 9px; padding: 9px 0; border-top: 1px solid var(--hm-line); }
      .hm-detail-icon { width: 34px; height: 34px; flex: none; display: grid; place-items: center; border-radius: 10px; background: color-mix(in srgb,var(--hm-cat,var(--hm-mint)) 12%,var(--hm-panel)); color: var(--hm-cat,var(--hm-mint)); }
      .hm-selected-event strong { display: block; font-size: 11px; }
      .hm-selected-event span { color: var(--hm-muted); font-size: 10px; }
      .hm-upcoming-panel { padding: 16px; }
      .hm-guide { margin-top: 14px; padding: 0 16px; }
      .hm-guide summary { padding: 13px 0; font-size: 12px; font-weight: 700; cursor: pointer; }
      .hm-guide ul { margin: 0; padding: 0 0 14px 18px; color: var(--hm-muted); font-size: 11px; line-height: 1.8; }
      .hm-local { margin: 14px 0 0; color: var(--hm-muted); font-size: 11px; line-height: 1.7; }
      .hm-detail-title { display: flex; align-items: center; gap: 9px; min-width: 0; }
      .hm-detail-title strong { display: block; font-size: 14px; }
      .hm-detail-title small { color: var(--hm-muted); font-size: 11px; }
      .hm-detail-body { display: grid; gap: 10px; }
      .hm-detail-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--hm-muted); font-size: 11px; }
      .hm-detail-actions { display: flex; flex-wrap: wrap; gap: 7px; }
      .hm-toast { position: fixed; z-index: 30; right: 24px; bottom: 24px; display: flex; align-items: center; gap: 12px; max-width: min(380px,calc(100vw - 40px)); padding: 11px 14px; border: 1px solid var(--hm-line); border-radius: 12px; background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); font-size: 12px; box-shadow: 0 12px 30px color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent); opacity: 0; transform: translateY(8px); pointer-events: none; transition: .18s ease; }
      .hm-toast.show { opacity: 1; transform: none; pointer-events: auto; }
      .hm-undo { flex: none; padding: 5px 9px; border: 1px solid var(--hm-mint); border-radius: 7px; background: transparent; color: var(--hm-mint); font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; }
      .hm-page button:focus-visible, .hm-page input:focus-visible, .hm-page select:focus-visible, .hm-page textarea:focus-visible, .hm-page summary:focus-visible { outline: 2px solid var(--hm-mint); outline-offset: 2px; }
      @media (max-width: 1100px) { .hm-layout { grid-template-columns: 1fr; } .hm-maint-grid { grid-template-columns: repeat(2,minmax(0,1fr)); } .hm-calendar-layout { grid-template-columns: 1fr; } .hm-calendar-side { grid-template-columns: 1fr 1fr; } }
      @media (max-width: 860px) { .hm-sensor-grid { grid-template-columns: repeat(2,minmax(0,1fr)); } .hm-hero { grid-template-columns: minmax(0,1fr) 150px; padding: 22px; } .hm-ring { width: 88px; height: 88px; } }
      @media (max-width: 640px) { .hm-wrap { padding: calc(18px + var(--dsh-frame-top-clearance,0px)) 14px 34px; padding-left: max(14px,var(--dsh-frame-leading-clearance,0px)); } .hm-brand small, .hm-date { display: none; } .hm-tabs { width: 100%; } .hm-tab { flex: 1; justify-content: center; padding: 8px 6px; } .hm-hero { grid-template-columns: 1fr; padding: 20px; } .hm-ring-wrap { display: none; } .hm-layout { gap: 12px; } .hm-maint-grid, .hm-maint-actions, .hm-form-grid, .hm-calendar-side, .hm-sensor-grid { grid-template-columns: 1fr; } .hm-week-bar { align-items: flex-start; flex-direction: column; } .hm-week-scroll { max-height: 620px; } .hm-calendar-card { padding: 12px 8px; } .hm-cal-day { min-height: 48px; padding: 4px 3px; } .hm-cal-markers { display: flex; gap: 2px; } .hm-event-chip { width: 5px; height: 5px; padding: 0; border-radius: 50%; color: transparent; background: var(--hm-mint); } .hm-event-chip.due, .hm-event-chip.overdue { background: var(--hm-danger); } .hm-event-chip.planned { background: var(--hm-warn); } .hm-event-chip.done { background: var(--hm-mint); } .hm-row-time { display: none; } .hm-toast { right: 14px; bottom: 14px; } }
      @media (prefers-reduced-motion: reduce) { .hm-page * { transition: none !important; animation: none !important; } }
    `

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'home-maintenance: dictionaries')
        const sidebarText = ctx.locale.bind(NS)
        function HomeMaintenancePage(props) {
          const t = props.t || sidebarText
          return h(App, { t, language: ctx.locale.getLocale().active })
        }
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS,
        }, HomeMaintenancePage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 20,
          label: () => sidebarText('panel'), locale: NS,
        }, SidebarIcon))
      },
    }
  },
})

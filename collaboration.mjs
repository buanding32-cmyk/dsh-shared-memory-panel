import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export const kindNames = { ask: '提问', answer: '回执', task: '任务', review: '复核', decision: '处理决定', note: '说明', handoff: '交接' }
const roster = new Set(['codex', 'dsh'])
const timezone = 'Asia/Shanghai'
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' })
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, timeStyle: 'medium' })
const identity = /^[0-9a-f]{8}(?:-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/i

const agent = value => String(value ?? '').trim().toLowerCase()
const isPair = (from, to) => roster.has(from) && roster.has(to) && from !== to
const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim()

function titleOf(body) {
  const first = body.split(/\r?\n/).find(line => line.trim() && !/^\s*#/.test(line)) || '协作记录'
  const title = normalize(first)
  return title.length > 68 ? title.slice(0, 67) + '…' : title
}

export function readDailyLog(date, body) {
  const parts = body.split(/^## (\d{2}:\d{2}:\d{2})[ \t]*\|[ \t]*([^\r\n|]+?)[ \t]*→[ \t]*([^\r\n|]+?)[ \t]*\|[ \t]*(\w+)[ \t]*\r?$/m)
  const messages = []
  for (let i = 1; i < parts.length; i += 5) {
    const [clock, sender, recipient, kind, raw] = parts.slice(i, i + 5)
    const from = agent(sender), to = agent(recipient)
    const timestamp = Date.parse(date + 'T' + clock + '+08:00')
    if (!isPair(from, to) || !Number.isFinite(timestamp)) continue
    const lines = raw.trimEnd().split(/\r?\n/)
    let ref = ''
    const files = []
    while (lines.length) {
      const tail = lines.at(-1).trim()
      const artifact = /^产物\s*[:：]\s*(.+)$/.exec(tail)
      const reference = /^ref\s*:\s*\x60?([0-9a-f-]+)\x60?\s*$/i.exec(tail)
      if (artifact) files.unshift(...artifact[1].split(';').map(value => value.trim()).filter(Boolean))
      else if (reference) ref = reference[1]
      else if (tail) break
      lines.pop()
    }
    const content = lines.join('\n').trim()
    const id = createHash('sha256').update([date, clock, from, to, kind, i, content].join('\n')).digest('hex').slice(0, 24)
    messages.push({ id: 'log-' + id, from, to, kind, date, clock, timestamp, title: titleOf(content), body: content, files, ref })
  }
  return messages
}

function resolveId(ids, ref) {
  if (ids.has(ref)) return ref
  if (!identity.test(ref)) return null
  const matches = [...ids].filter(id => id.startsWith(ref))
  return matches.length === 1 ? matches[0] : null
}

function readConfirmedHandoffs(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, '_tools', 'collaboration-handoffs.json'), 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

function isTestRecord(entry) {
  return entry?.test === true || /(?:^|[-_])(?:test|fixture|setup-test)(?:$|[-_])/i.test(entry?.namespace || '')
}

export function readCollaboration(root, store, resolveMaterial) {
  const verified = readConfirmedHandoffs(root)
  const logRoot = path.join(root, 'agents')
  const dates = fs.existsSync(logRoot) ? fs.readdirSync(logRoot, { withFileTypes: true })
    .filter(file => file.isFile() && /^\d{4}-\d{2}-\d{2}\.md$/.test(file.name))
    .map(file => file.name).sort() : []
  const logs = dates.flatMap(file => readDailyLog(file.slice(0, 10), fs.readFileSync(path.join(logRoot, file), 'utf8')))
  const records = new Map(store.contexts.filter(entry => entry?.id).map(entry => [String(entry.id), entry]))
  const ids = new Set(records.keys())
  const messages = []
  const handoffs = new Map()
  for (const [id, entry] of records) {
    if (isTestRecord(entry) || (entry.type !== 'handoff' && entry.kind !== 'handoff')) continue
    const to = agent(entry.to)
    const confirmed = verified[id]?.to === to ? verified[id] : null
    const confirmingLogs = logs.filter(log => resolveId(ids, log.ref) === id && log.to === to)
    const from = confirmed?.from || agent(entry.from || entry.sender || (entry.agent !== 'handoff' ? entry.agent : '')) || confirmingLogs[0]?.from
    const timestamp = Date.parse(entry.timestamp || entry.createdAt)
    if (!isPair(from, to) || !Number.isFinite(timestamp)) continue
    const body = String(entry.content || '')
    const summary = /(?:^|\n)## Summary\s*\n+([^\r\n]+)/.exec(body)?.[1]
    const replyTo = entry.replyTo || confirmed?.replyTo
    const files = Array.isArray(entry.relatedFiles) ? [...entry.relatedFiles] : []
    for (const file of Array.isArray(entry.dispatch?.materials) ? entry.dispatch.materials : []) {
      if (typeof file === 'string') files.push(resolveMaterial(entry.dispatch.project, file))
    }
    const message = {
      id, from, to, kind: replyTo ? 'answer' : 'handoff', body, title: summary || titleOf(body),
      date: dayFormat.format(timestamp), clock: clockFormat.format(timestamp), timestamp,
      project: confirmed?.project || entry.namespace || 'common', files,
      read: typeof entry.read === 'boolean' ? entry.read : undefined, ref: replyTo,
    }
    if (entry.dispatch) {
      message.delivery = { state: entry.dispatch.state, attempts: entry.dispatch.attempts }
    }
    handoffs.set(id, message)
    messages.push(message)
  }
  for (const log of logs) {
    const target = resolveId(ids, log.ref)
    if (isTestRecord(records.get(target))) continue
    const original = handoffs.get(target)
    if (original?.from === log.from && ['task', 'ask', 'answer'].includes(log.kind)) {
      original.files.push(...log.files)
      if (log.body && !normalize(original.body).includes(normalize(log.body))) {
        original.body += '\n\n流水补充 · ' + log.date + ' ' + log.clock + '\n\n' + log.body
      }
      continue
    }
    messages.push({ ...log, ref: target, project: original?.project || records.get(target)?.namespace || '' })
  }

  messages.sort((a, b) => a.timestamp - b.timestamp)
  const messageIds = new Set(messages.map(message => message.id))
  const byId = new Map(messages.map(message => [message.id, message]))
  for (const message of messages) {
    const citations = message.body.match(/\[\[([0-9a-f-]{8,36})\]\]/gi) || []
    message.links = [...new Set([message.ref, ...citations.map(ref => resolveId(messageIds, ref.slice(2, -2)))])]
      .filter(id => id && id !== message.id && messageIds.has(id))
    const replyTo = message.links.find(id => byId.get(id).from === message.to && byId.get(id).timestamp <= message.timestamp)
    if (replyTo && ['answer', 'review'].includes(message.kind)) {
      message.replyTo = replyTo
      const original = byId.get(replyTo)
      message.project = original.project || message.project
      original.replies = [...(original.replies || []), message.id]
    }
    message.files = [...new Set(message.files.filter(Boolean).map(file => String(file)))].map(file => ({
      path: file, name: path.win32.basename(file), id: createHash('sha256').update(file).digest('hex').slice(0, 24),
    }))
  }
  return messages
}

export function statusOf(message) {
  const state = message.delivery?.state
  if (state) return {
    queued: '待派发', claimed: '已领取', starting: '正在启动', accepted: '已接单',
    completed: '已回执', launch_failed: '启动失败', timeout: '运行超时', review: '待核',
  }[state] || state
  if (message.replies?.length) return '已回执'
  if (message.read !== undefined) return message.read ? '已读 · 还没有关联回执' : '未读'
  return ''
}

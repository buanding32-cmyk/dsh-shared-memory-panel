const $ = selector => document.querySelector(selector)
const labels = { codex: 'Codex', dsh: 'DSH' }
const chatScroll = $('#chat-scroll')
const list = $('#messages')
const search = $('#search')
const projectSelect = $('#project-select')
const taskSelect = $('#task-select')
let messages = []
let byId = new Map()
let fingerprint = ''
let loaded = false
let error = ''
let mode = ''
let fetching = false
let activeId = new URLSearchParams(location.search).get('task') || ''
let pinnedId = ''
let project = ''

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

function action(text, run, className = 'text-button') {
  const button = el('button', className, text)
  button.type = 'button'
  button.onclick = run
  return button
}

function item(id) {
  return document.getElementById('record-' + id)
}

function fileRow(file) {
  const row = el('div', 'artifact')
  if (file.open) {
    const link = el('a', '', file.name)
    const url = new URL('./api/file', location.href)
    url.searchParams.set('id', file.id)
    link.href = url.href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    row.append(link)
  } else {
    row.append(el('span', '', file.name), el('span', 'muted', '文件不可打开'))
  }
  row.title = file.path
  const fullPath = el('code', 'artifact-path', file.path)
  fullPath.hidden = true
  fullPath.tabIndex = 0
  const copy = action('复制路径', async () => {
    try {
      await navigator.clipboard.writeText(file.path)
      copy.textContent = '已复制'
    } catch {
      fullPath.hidden = false
      fullPath.focus()
    }
  })
  row.append(copy, fullPath)
  return row
}

function jumpToChat(id) {
  pinnedId = id
  search.value = ''
  showView('chat')
  renderChat(false)
  const message = item(id)
  message?.focus({ preventScroll: true })
  message?.scrollIntoView({ block: 'center' })
}

function messageRow(message) {
  const row = el('li', 'message ' + message.from + (message.id === pinnedId ? ' highlight' : ''))
  row.id = 'record-' + message.id
  row.tabIndex = -1
  const avatar = el('span', 'avatar', message.from === 'codex' ? 'C' : 'D')
  avatar.setAttribute('aria-hidden', 'true')
  const body = el('div', 'message-main')
  const meta = el('div', 'message-meta')
  meta.append(el('strong', '', labels[message.from]), el('span', 'muted',
    [message.clock, message.kindLabel, message.statusLabel].filter(Boolean).join(' · ')))
  const bubble = el('div', 'bubble')
  const original = byId.get(message.replyTo)
  if (original) bubble.append(action('回复 · ' + original.title, () => jumpToChat(original.id), 'quoted'))
  bubble.append(el('p', 'body', message.body || message.title))
  for (const file of message.files) bubble.append(fileRow(file))
  const actions = el('div', 'message-actions')
  const firstReply = message.replies?.find(id => byId.has(id))
  if (firstReply) actions.append(action('查看回执', () => jumpToChat(firstReply)))
  const task = linkedTask(message)
  if (task) actions.append(action('查看任务关系', () => selectTask(task.id)))
  body.append(meta, bubble, actions)
  row.append(avatar, body)
  return row
}

function renderChat(keepPosition = true) {
  const query = search.value.trim().toLocaleLowerCase()
  const visible = messages.filter(message => !query || [message.title, message.body, message.projectLabel,
    labels[message.from], ...message.files.map(file => file.name)].join(' ').toLocaleLowerCase().includes(query))
  const box = chatScroll.getBoundingClientRect()
  const atBottom = chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 32
  const anchor = keepPosition && [...list.children].find(node => node.id && node.getBoundingClientRect().bottom > box.top)
  const anchorTop = anchor ? anchor.getBoundingClientRect().top : 0
  const active = document.activeElement?.closest('.message')
  const activeIndex = active && [...active.querySelectorAll('button,a')].indexOf(document.activeElement)
  const fragment = document.createDocumentFragment()
  let day
  for (const message of visible) {
    if (day !== message.date) {
      day = message.date
      fragment.append(el('li', 'date', day))
    }
    fragment.append(messageRow(message))
  }
  list.replaceChildren(fragment)
  $('#count').textContent = loaded ? visible.length + ' 条' : ''
  const empty = $('#chat-empty')
  empty.hidden = visible.length > 0
  empty.textContent = error || (query ? '没有找到匹配的协作记录。' : loaded ? '暂无双人交流。' : '正在读取记录…')
  if (active?.id && keepPosition) {
    const next = document.getElementById(active.id)
    const control = activeIndex >= 0 ? next?.querySelectorAll('button,a')[activeIndex] : next
    control?.focus({ preventScroll: true })
  }
  const sameAnchor = anchor && document.getElementById(anchor.id)
  if (keepPosition && atBottom && !query) chatScroll.scrollTop = chatScroll.scrollHeight
  else if (sameAnchor) chatScroll.scrollTop += sameAnchor.getBoundingClientRect().top - anchorTop
  else if (query) chatScroll.scrollTop = 0
}

function isTask(message) {
  return ['handoff', 'task', 'ask'].includes(message.kind)
}

function linkedTask(message) {
  const seen = new Set()
  while (message && !seen.has(message.id)) {
    if (isTask(message)) return message
    seen.add(message.id)
    message = byId.get(message.replyTo)
  }
  return null
}

function taskChoices() {
  const primary = messages.filter(isTask)
  const eligible = primary.length ? primary : messages
  const projects = new Map(eligible.map(message => [message.project || '', message.projectLabel || '未归档协作']))
  if (!projects.has(project)) project = projects.keys().next().value ?? ''
  const tasks = eligible.filter(message => (message.project || '') === project).reverse()
  if (!tasks.some(message => message.id === activeId)) activeId = tasks[0]?.id || ''
  return { projects, tasks }
}

function setOptions(select, pairs, selected) {
  const fragment = document.createDocumentFragment()
  for (const [value, name] of pairs) {
    const option = el('option', '', name)
    option.value = value
    fragment.append(option)
  }
  select.replaceChildren(fragment)
  select.value = selected
  select.disabled = !select.options.length
}

function selectTask(id) {
  const message = byId.get(id)
  if (!message) return
  activeId = id
  project = message.project || ''
  showView('task')
}

function relationLane(title, entries, render) {
  const lane = el('section', 'lane')
  lane.append(el('h3', '', title))
  if (!entries.length) lane.append(el('p', 'muted', '暂无记录'))
  for (const entry of entries) lane.append(render(entry))
  return lane
}

function relationEntry(message) {
  const entry = el('div', 'lane-entry')
  entry.append(el('strong', '', message.title), el('span', 'muted', labels[message.from] + ' · ' + message.clock),
    action('在聊天中查看', () => jumpToChat(message.id)))
  return entry
}

function renderTask() {
  const { projects, tasks } = taskChoices()
  setOptions(projectSelect, projects, project)
  setOptions(taskSelect, tasks.map(message => [message.id, message.title]), activeId)
  const content = $('#task-content')
  const root = byId.get(activeId)
  if (!root) {
    content.replaceChildren(el('p', 'empty', error || (loaded ? '暂无可查看的任务。' : '正在读取记录…')))
    return
  }
  const summary = el('header', 'task-summary')
  summary.append(el('span', 'muted', root.projectLabel || '未归档协作'),
    el('h2', '', root.title),
    el('p', 'muted', [labels[root.from] + ' → ' + labels[root.to], root.date, root.clock, root.statusLabel].filter(Boolean).join(' · ')),
    action('在聊天中查看', () => jumpToChat(root.id)))
  const related = messages.filter(message => root.links.includes(message.id) || message.links.includes(root.id))
  const replies = related.filter(message => message.replyTo === root.id || root.replies?.includes(message.id))
  const replyIds = new Set(replies.map(message => message.id))
  const decisions = messages.filter(message => message.kind === 'decision' &&
    (message.id === root.id || related.includes(message) || message.links.some(id => replyIds.has(id))))
  const files = new Map([root, ...related, ...decisions].flatMap(message => message.files).map(file => [file.id, file]))
  const lanes = el('div', 'lanes')
  lanes.append(
    relationLane('交接', [root, ...related.filter(message => message.id !== root.id && isTask(message))], relationEntry),
    relationLane('回执', replies, relationEntry),
    relationLane('处理决定', decisions, relationEntry),
    relationLane('成果', [...files.values()], fileRow),
  )
  content.replaceChildren(summary, lanes)
}

function showView(view) {
  const chat = view === 'chat'
  $('#chat-view').hidden = !chat
  $('#task-view').hidden = chat
  $('#chat-tab').setAttribute('aria-pressed', String(chat))
  $('#task-tab').setAttribute('aria-pressed', String(!chat))
  if (!chat) renderTask()
}

function updateStatus() {
  const status = $('#status')
  status.dataset.state = error ? 'error' : mode || 'loading'
  status.textContent = error ? (loaded ? '更新中断' : '连接失败') :
    mode === 'demo' ? '演示数据' : mode === 'live' ? '本地记录' : '正在连接'
  status.title = error
  $('#retry').hidden = !error
}

async function refresh() {
  if (fetching) return
  fetching = true
  try {
    const response = await fetch('./api/collaboration', { signal: AbortSignal.timeout(8000), cache: 'no-store' })
    const data = await response.json()
    if (!response.ok || !['demo', 'live'].includes(data.mode) || !Array.isArray(data.messages)) {
      throw new Error(data.error || '看板没有返回有效记录。')
    }
    const next = JSON.stringify(data.messages)
    const shouldRender = !loaded || Boolean(error) || next !== fingerprint
    const initial = !loaded
    loaded = true
    mode = data.mode
    error = ''
    if (shouldRender) {
      fingerprint = next
      messages = data.messages
      byId = new Map(messages.map(message => [message.id, message]))
      if (initial && byId.has(activeId)) project = byId.get(activeId).project || ''
      renderChat()
      if (!$('#task-view').hidden) renderTask()
    }
  } catch (problem) {
    error = problem instanceof TypeError ? '无法连接看板服务。请确认服务在运行后重试。' :
      problem.name === 'TimeoutError' ? '连接超时。请稍后重试。' : problem.message
    if (!loaded) {
      renderChat()
      if (!$('#task-view').hidden) renderTask()
    }
  } finally {
    updateStatus()
    fetching = false
  }
}

$('#chat-tab').onclick = () => showView('chat')
$('#task-tab').onclick = () => showView('task')
$('#retry').onclick = refresh
search.oninput = () => renderChat(false)
projectSelect.onchange = () => {
  project = projectSelect.value
  activeId = ''
  renderTask()
}
taskSelect.onchange = () => {
  activeId = taskSelect.value
  renderTask()
}
if (location.hash === '#relations') showView('task')
void refresh()
setInterval(() => { if (!document.hidden && mode !== 'demo') void refresh() }, 5000)

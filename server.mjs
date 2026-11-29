import { createServer } from 'node:http'
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { kindNames, readCollaboration, statusOf } from './collaboration.mjs'

const web = new URL('./web/', import.meta.url)
const demo = new URL('./demo/', import.meta.url)
const assets = new Map([
  ['', ['index.html', 'text/html; charset=utf-8']],
  ['dashboard.css', ['dashboard.css', 'text/css; charset=utf-8']],
  ['dashboard.js', ['dashboard.js', 'text/javascript; charset=utf-8']],
])
const preview = new Map([
  ['.txt', 'text/plain; charset=utf-8'], ['.md', 'text/plain; charset=utf-8'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'],
])
const json = 'application/json; charset=utf-8'
const securityHeaders = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
}

function realDirectory(directory) {
  try {
    const resolved = realpathSync(directory)
    if (statSync(resolved).isDirectory()) return resolved
  } catch { /* Report only a configuration hint, without the local path. */ }
  throw new Error('数据或成果目录无法读取，请确认路径存在且可访问。')
}

function underRoot(root, file) {
  const relative = path.relative(root, file)
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

function resolveArtifact(candidate, roots) {
  if (!path.isAbsolute(candidate)) return null
  try {
    const resolved = realpathSync(candidate)
    return roots.some(root => underRoot(root, resolved)) && statSync(resolved).isFile() ? resolved : null
  } catch {
    return null
  }
}

export function optionsFromEnv(env = process.env) {
  let projects = {}
  if (env.DSH_COLLAB_PROJECT_ROOTS) {
    try {
      projects = JSON.parse(env.DSH_COLLAB_PROJECT_ROOTS)
      if (!projects || Array.isArray(projects) || typeof projects !== 'object' ||
          Object.values(projects).some(value => typeof value !== 'string' || !path.isAbsolute(value))) throw Error()
    } catch {
      throw new Error('DSH_COLLAB_PROJECT_ROOTS 应为项目名到绝对目录的 JSON 对象。')
    }
  }
  const port = env.DSH_COLLAB_PORT || '0'
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error('DSH_COLLAB_PORT 应为 0 至 65535 的整数。')
  return {
    port: Number(port), dataDir: env.DSH_COLLAB_DATA_DIR || '',
    artifactDirs: (env.DSH_COLLAB_FILES_DIRS || '').split(path.delimiter).filter(Boolean),
    projects,
  }
}

function liveReader(dataDir, artifactDirs, projects) {
  const root = realDirectory(dataDir)
  const artifactRoots = artifactDirs.map(realDirectory)
  function resolveMaterial(project, relative) {
    if (!Object.hasOwn(projects, project) || path.isAbsolute(relative)) return null
    const workspace = projects[project]
    const candidate = path.resolve(workspace, relative)
    return underRoot(workspace, candidate) ? candidate : null
  }
  return () => {
    let contents
    try {
      contents = readFileSync(path.join(root, 'contexts.json'), 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT' || !statSync(path.join(root, 'agents'), { throwIfNoEntry: false })?.isDirectory()) throw error
    }
    const store = contents == null ? { contexts: [] } : JSON.parse(contents.replace(/^\uFEFF/, ''))
    if (!store || !Array.isArray(store.contexts)) throw new Error('Invalid collaboration data')
    return readCollaboration(root, store, resolveMaterial).map(message => ({
      ...message,
      projectLabel: message.project || '未归档协作',
      kindLabel: kindNames[message.kind] || message.kind,
      statusLabel: statusOf(message),
      files: message.files.map(file => ({ ...file, open: Boolean(resolveArtifact(file.path, artifactRoots)) })),
    }))
  }
}

function send(res, code, type, body) {
  res.writeHead(code, { ...securityHeaders, 'Content-Type': type })
  res.end(body)
}

export async function startDashboard({ port = 0, dataDir = '', artifactDirs = [], projects = {} } = {}) {
  const mode = dataDir ? 'live' : 'demo'
  const readMessages = mode === 'live' ? liveReader(dataDir, artifactDirs, projects) :
    () => JSON.parse(readFileSync(new URL('messages.json', demo), 'utf8'))
  const prefix = '/' + randomBytes(24).toString('hex') + '/'
  let localAuthority
  const server = createServer((req, res) => {
    if (req.headers.host !== localAuthority ||
        !['GET', 'HEAD'].includes(req.method)) {
      return send(res, 404, 'text/plain; charset=utf-8', 'Not found')
    }
    try {
      const request = new URL(req.url, 'http://127.0.0.1')
      if (!request.pathname.startsWith(prefix)) return send(res, 404, 'text/plain; charset=utf-8', 'Not found')
      const route = request.pathname.slice(prefix.length)
      const asset = assets.get(route)
      if (asset) {
        return send(res, 200, asset[1], readFileSync(new URL(asset[0], web)))
      }
      if (route === 'api/collaboration') {
        return send(res, 200, json, JSON.stringify({ mode, messages: readMessages() }))
      }
      if (route === 'api/file') {
        const id = request.searchParams.get('id')
        const file = readMessages().flatMap(message => message.files).find(candidate => candidate.id === id && candidate.open)
        const target = file && (mode === 'demo' && id === 'demo-report' ? new URL('review.txt', demo) :
          resolveArtifact(file.path, artifactDirs.map(realDirectory)))
        if (target) {
          const type = preview.get(path.extname(file.name).toLowerCase())
          const disposition = (type ? 'inline' : 'attachment') + "; filename*=UTF-8''" +
            encodeURIComponent(file.name).replace(/['()]/g, value => '%' + value.charCodeAt(0).toString(16))
          const stream = createReadStream(target)
          stream.once('error', () => res.headersSent ? res.destroy() : send(res, 404, json, '{"error":"成果文件无法读取。"}'))
          stream.once('open', () => {
            res.writeHead(200, { ...securityHeaders, 'Content-Security-Policy': "sandbox; default-src 'none'",
              'Content-Type': type || 'application/octet-stream', 'Content-Disposition': disposition })
            if (req.method === 'HEAD') {
              stream.destroy()
              return res.end()
            }
            stream.pipe(res)
          })
          res.once('close', () => stream.destroy())
          return
        }
      }
      return send(res, 404, json, '{"error":"地址或成果文件无法访问。"}')
    } catch {
      return send(res, 503, json, '{"error":"数据暂时无法读取。请检查数据目录和文件格式，再重试。"}')
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      localAuthority = '127.0.0.1:' + server.address().port
      server.off('error', reject)
      resolve()
    })
  })
  const url = 'http://' + localAuthority + prefix
  return { url, mode, close: () => new Promise(resolve => server.close(resolve)) }
}

export function startupError(error) {
  return error.code === 'EADDRINUSE' ? '看板端口已被占用。请将 DSH_COLLAB_PORT 设为 0，或选择其他端口。' : error.message
}

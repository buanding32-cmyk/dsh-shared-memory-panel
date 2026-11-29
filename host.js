import { optionsFromEnv, startDashboard, startupError } from './server.mjs'

export const name = 'dsh-shared-memory-panel'
export const inject = ['webServer', 'connection']

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

export function apply(ctx) {
  ctx.effect(() => {
    let opening
    let disposed = false
    const unregister = ctx.webServer.register({
      kind: 'exact',
      path: '/shared-memory-panel/open',
      async handler(req, res) {
        if (ctx.connection.requestRejection(req) !== undefined) {
          return json(res, 403, { error: 'DSH 会话验证失败，请重新打开看板。' })
        }
        if (req.method !== 'POST') return json(res, 405, { error: '请从 DSH 侧栏打开看板。' })

        try {
          opening ??= Promise.resolve().then(() => startDashboard(optionsFromEnv()))
          const dashboard = await opening
          if (disposed) return json(res, 503, { error: '看板已停用，请重新打开。' })
          return json(res, 200, { url: dashboard.url, mode: dashboard.mode })
        } catch (error) {
          opening = undefined
          return json(res, 503, { error: startupError(error) })
        }
      },
    })
    return () => {
      disposed = true
      unregister()
      void opening?.then(dashboard => dashboard.close(), () => {})
    }
  })
}

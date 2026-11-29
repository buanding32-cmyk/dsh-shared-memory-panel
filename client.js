window.__ModuleLoader__.load({
  id: 'dsh-shared-memory-panel',
  factory(require) {
    const title = '共享记忆看板'

    function Dashboard() {
      const { createElement: h, useEffect, useState } = require('react')
      const [attempt, setAttempt] = useState(0)
      const [result, setResult] = useState(null)

      useEffect(() => {
        const controller = new AbortController()
        async function open() {
          try {
            const endpoint = new URL('shared-memory-panel/open', document.baseURI)
            const response = await fetch(endpoint, { method: 'POST', signal: controller.signal })
            const data = await response.json()
            if (!response.ok) throw Error(data.error || '看板启动失败。')
            const url = new URL(data.url)
            if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
                url.username || url.password || !/^\/[a-f0-9]{48}\/$/.test(url.pathname)) {
              throw Error('看板地址无法验证。')
            }
            if (!controller.signal.aborted) setResult({ url: url.href })
          } catch (error) {
            if (!controller.signal.aborted) setResult({ error: error.message })
          }
        }
        void open()
        return () => controller.abort()
      }, [attempt])

      function retry() {
        setResult(null)
        setAttempt(count => count + 1)
      }

      return h('section', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
        h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '6px 10px' } },
          !result && h('span', { role: 'status' }, '正在连接看板…'),
          result?.error && h('button', { type: 'button', onClick: retry }, '重试'),
          result?.url && h('a', { href: result.url, target: '_blank', rel: 'noopener noreferrer' }, '在浏览器打开'),
        ),
        result?.error && h('p', { role: 'alert', style: { margin: '0 10px' } }, result.error),
        result?.url && h('iframe', {
          title, src: result.url, referrerPolicy: 'no-referrer',
          allow: 'clipboard-write',
          sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads',
          style: { flex: '1 1 0', width: '100%', border: 0, minHeight: 0 },
        }),
      )
    }

    function apply(ctx) {
      ctx.inject(['betterSidebar'], sidebar => {
        sidebar.effect(() => sidebar.betterSidebar.registerTab({
          id: 'shared-memory-panel:dashboard',
          title,
          description: '查看 Codex 与 DSH 的交接、回执与成果',
          icon: '▤',
          single: true,
          component: Dashboard,
        }))
      })
    }

    return { apply }
  },
})

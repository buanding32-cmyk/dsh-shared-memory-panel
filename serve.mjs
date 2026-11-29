import { optionsFromEnv, startDashboard, startupError } from './server.mjs'

try {
  const dashboard = await startDashboard(optionsFromEnv())
  console.log((dashboard.mode === 'demo' ? '演示看板' : '本地协作看板') + ' · ' + dashboard.url)
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => void dashboard.close())
} catch (error) {
  console.error(startupError(error))
  process.exitCode = 1
}

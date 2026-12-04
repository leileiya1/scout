// The servers as the panel shows them, from the connections this window holds.
import type { Forecast } from './disk'
import type { createReader } from './log'
import type { Stats } from './metrics'
import { allHosts, idOf, type Config } from './targets'
import type { Machine } from './view'

export type Connection = Readonly<{ state: string; failures: number; readers: ReadonlyMap<string, ReturnType<typeof createReader>> }>
const READING = { connecting: '连接中', running: '运行中', stopped: '已停止', gone: '找不到容器' }

export function machinesOf(c: Config | null, servers: ReadonlyMap<string, Connection>, shown: ReadonlyMap<string, { stats: Stats; at: number }>, forecast: (host: string) => Forecast): Machine[] {
  return (c ? allHosts(c) : []).map(host => {
    const server = servers.get(host)
    const isUp = server?.state === 'up'
    return {
      // One break that mends at once is nothing to look up for.
      host, isUp, isLost: !!server && !isUp && server.failures > 1,
      state: c?.isPaused ? '已暂停' : isUp ? '已连接' : server?.state ?? '连接中',
      stats: shown.get(host)?.stats ?? null, statsAt: shown.get(host)?.at ?? 0, forecast: shown.has(host) ? forecast(host) : null,
      boxes: c!.targets.filter(t => t.host === host).map(t => {
        const state = isUp ? server.readers.get(idOf(t))?.state() ?? 'connecting' : null
        return { name: t.container, project: t.repo, state: state ? READING[state] : '', isUp: state !== 'stopped' && state !== 'gone', ...(t.source ? { source: t.source } : {}) }
      }),
    }
  })
}

// What each watched container runs now, as its image says: "host/container" to a commit.
export function runningOf(servers: ReadonlyMap<string, Connection>): Map<string, string | null> {
  return new Map([...servers.values()].flatMap(s => [...s.readers].map(([id, r]) => [id, r.commit()] as const)))
}

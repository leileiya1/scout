// The servers as the panel shows them, from the connections this window holds.
import type { Forecast } from './disk'
import { waitingOf, type Health } from './health'
import { waitingCerts, type Cert } from './cert'
import type { createReader } from './log'
import type { Stats } from './metrics'
import { allHosts, idOf, type Config } from './targets'
import type { Machine } from './view'
import { t } from './i18n'

export type Connection = Readonly<{ state: string; failures: number; readers: ReadonlyMap<string, ReturnType<typeof createReader>>; health?: { states: () => Health[] }; certs?: { states: () => Cert[] } }>
const reading = (state: 'connecting' | 'running' | 'stopped' | 'gone') => ({ connecting: t('连接中', 'connecting'), running: t('运行中', 'running'), stopped: t('已停止', 'stopped'), gone: t('找不到容器', 'container not found') })[state]

export function machinesOf(c: Config | null, servers: ReadonlyMap<string, Connection>, shown: ReadonlyMap<string, { stats: Stats; at: number }>, forecast: (host: string) => Forecast): Machine[] {
  return (c ? allHosts(c) : []).map(host => {
    const server = servers.get(host)
    const isUp = server?.state === 'up'
    return {
      // One break that mends at once is nothing to look up for.
      host, isUp, isLost: !!server && !isUp && server.failures > 1,
      state: c?.isPaused ? t('已暂停', 'paused') : isUp ? t('已连接', 'connected') : server?.state ?? t('连接中', 'connecting'),
      stats: shown.get(host)?.stats ?? null, statsAt: shown.get(host)?.at ?? 0, forecast: shown.has(host) ? forecast(host) : null,
      // 没连上时不拿上次的结果冒充现在。
      checks: isUp && server.health ? server.health.states() : waitingOf(c!.checks.filter(x => x.host === host)),
      // 证书的到期日不随连接变：断线重连期间照旧显示上次读到的。
      certs: server?.certs ? server.certs.states() : waitingCerts(c!.certs.filter(x => x.host === host)),
      boxes: c!.targets.filter(t => t.host === host).map(t => {
        const reader = isUp ? server.readers.get(idOf(t)) : undefined
        const state = isUp ? reader?.state() ?? 'connecting' : null
        return { name: t.container, project: t.repo, state: state ? reading(state) : '', isUp: state !== 'stopped' && state !== 'gone', commit: reader?.commit() ?? null, ...(t.source ? { source: t.source } : {}) }
      }),
    }
  })
}

// What each watched container runs now, as its image says: "host/container" to a commit.
export function runningOf(servers: ReadonlyMap<string, Connection>): Map<string, string | null> {
  return new Map([...servers.values()].flatMap(s => [...s.readers].map(([id, r]) => [id, r.commit()] as const)))
}

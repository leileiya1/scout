// 一台服务器的监听：一条 ssh 读它上面所有被监听容器的日志、状态和指标，断了按退避重连。
// 从 register.ts 拆出来；记录本、配置等仍由 register.ts 持有，经 Listening 传进来。
import type { EngineInterface } from 'claude-code'
import { record, sayName, type Book } from './incidents'
import { createReader, type Finding } from './log'
import { inMaintenance } from './maintenance'
import { createHealth, type Check } from './health'
import { createCerts, type Site } from './cert'
import { createSampler } from './metrics'
import { idOf, sshArgv, watchScript, type Config, type Target } from './targets'
import { t } from './i18n'

const MAX_LINE = 4096
const RETRY_MS = [2_000, 5_000, 15_000, 60_000, 300_000]

type Reader = ReturnType<typeof createReader>
/** 一台服务器的连接。`signature` 是它要看的容器和健康检查，变了就停掉重连。`health` 跨重连保留。 */
export type Server = { signature: string; state: string; failures: number; readers: Map<string, Reader>; sampler: ReturnType<typeof createSampler>; health: ReturnType<typeof createHealth>; certs: ReturnType<typeof createCerts>; isStopped: boolean; stop: () => void; wake: () => void }

/**
 * 监听要用到的外部状态和回调。用函数取值，因为 register.ts 会整体换掉记录本和配置（换窗口监听、改配置时）。
 */
export type Listening = Readonly<{
  book: () => Book
  config: () => Config | null
  // 这个窗口开始监听的时间：更早的日志里新出现的异常不逐个提示，攒成一条“你不在时出了 N 个”。
  startedAt: () => string
  // 这台已经画出 CPU 占比了没有；第一次读到两次采样（才算得出占比）时立刻重画。
  hasCpu: (host: string) => boolean
  refresh: () => Promise<void>
  // 这一批读到了新异常：存盘、开始修复、重画。
  found: () => Promise<void>
}>

// 不在时出的新异常，读完积压后提示一次。
let missed = 0

/** 开始监听一台服务器，返回它的连接；出了意外只把状态写成“监听出错”，不抛出。 */
export function watch($: EngineInterface, host: string, targets: readonly Target[], checks: readonly Check[], sites: readonly Site[], l: Listening): Server {
  const me: Server = { signature: signatureOf(targets, checks, sites), state: t('连接中', 'connecting'), failures: 0, readers: new Map(), sampler: createSampler(), health: createHealth(checks), certs: createCerts(sites), isStopped: false, stop: () => {}, wake: () => {} }
  follow($, host, targets, checks, sites, me, l).catch(() => { me.state = t('监听出错，已停止', 'watching failed and stopped') })
  return me
}

/** 连接要看的东西：reconcile 拿配置算一遍，和 Server.signature 不同就重连。 */
export const signatureOf = (targets: readonly Target[], checks: readonly Check[], sites: readonly Site[]) => JSON.stringify({ targets, checks, sites })

async function follow($: EngineInterface, host: string, targets: readonly Target[], checks: readonly Check[], sites: readonly Site[], me: Server, l: Listening) {
  while (!me.isStopped) {
    const cursors = l.book().cursors
    me.readers = new Map(targets.map(t => [idOf(t), createReader(t.root, cursors[idOf(t)])]))
    const began = await $.clock.now()
    me.state = t('连接中', 'connecting')
    const ssh = $.process.spawn({ argv: sshArgv(host), input: watchScript(targets, cursors, checks, sites) })
    me.stop = () => void ssh.return({ code: null, signal: null })
    let beats = 0
    try {
      let buffer = ''
      for await (const { stream, text } of ssh) {
        if (me.isStopped) break
        if (stream !== 'stdout') continue
        const lines = (buffer + text).split('\n')
        buffer = (lines.pop() ?? '').slice(0, MAX_LINE)
        let hasFound = false
        const take = (target: Target, finding: Finding) => {
          // 维护中：计划内重启引起的退出不算异常；代码报错照记照修，只是不弹提示。按日志自己的时间判断。
          const isResting = inMaintenance(l.config(), host, Date.parse(finding.at))
          if (isResting && finding.kind === 'exit') return
          hasFound = true
          const { incident, isNew } = record(l.book(), target, finding)
          if (isNew && finding.at < l.startedAt()) missed++
          else if (isNew && !isResting) $.ui.toast(t(`Scout：${incident.places[0]} 出现 ${sayName(incident.name)}，后台处理中`, `Scout: ${sayName(incident.name)} in ${incident.places[0]}, being handled`))
        }
        for (const line of lines) {
          if (line === '~') {
            me.state = 'up'
            for (const target of targets) {
              const finding = me.readers.get(idOf(target))!.beat()
              if (finding) take(target, finding)
            }
            // By the second one the backlog of a break has been read.
            if (++beats === 2 && missed > 0) {
              $.ui.toast(t(`Scout：你不在时出了 ${missed} 个新异常，正在处理`, `Scout: ${missed} new error${missed === 1 ? '' : 's'} while you were away, being handled`))
              missed = 0
            }
            continue
          }
          // 健康检查的结果：状态变了才值得重画，refresh 会比较着决定。
          if (line.startsWith('=c ')) {
            if (me.health.read(line, await $.clock.now())) await l.refresh()
            continue
          }
          // 证书的到期日：几小时才读一次，读到就重画。
          if (line.startsWith('=t ')) {
            if (me.certs.read(line)) await l.refresh()
            continue
          }
          if (line.startsWith('=')) {
            // The first two at once: a share of the CPU takes two.
            if (me.sampler.read(line) && !l.hasCpu(host)) await l.refresh()
            continue
          }
          const space = line.indexOf(' ')
          const target = targets.find(t => t.container === line.slice(0, space))
          const finding = target && me.readers.get(idOf(target))!.read(line.slice(space + 1, MAX_LINE))
          if (finding) take(target, finding)
        }
        // Reading positions alone are saved by the tick, not for every line of a busy log.
        if (hasFound) await l.found()
      }
    } catch {
      // could not start ssh: same as a lost connection
    }
    if (me.isStopped) return
    for (const [id, reader] of me.readers) l.book().cursors[id] = reader.cursor()
    if ((await $.clock.now()) - began > 60_000) me.failures = 0
    const wait = RETRY_MS[Math.min(me.failures++, RETRY_MS.length - 1)]!
    me.state = t(`断开，${wait / 1000} 秒后重连`, `disconnected, retrying in ${wait / 1000} s`)
    const nap = new AbortController()
    me.wake = () => nap.abort()
    await $.clock.sleep(wait, { signal: nap.signal }).catch(() => {})
  }
}

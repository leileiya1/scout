// 跟同组比：只用已经采到的 CPU、内存、磁盘数字算，不额外读服务器，也不发通知。
import { t } from './i18n'
import { SAMPLE_SECONDS, type Stats } from './metrics'
import type { Machine } from './view'

/** 名字去掉末尾编号就是它的组：web-1、web_2、web.3 都归到 web；没有编号的自成一组。 */
export const prefixOf = (host: string) => host.replace(/[-_.]?\d+$/, '') || host

// 连续 8 次采样（15 秒一次，即 2 分钟）都在 90% 以上才算 CPU 满载，一次尖峰不算。
const RECENT = 8
const CPU_FULL = 90
// 同组至少 3 台（自己加至少 2 台别的）才比；高出同组中位数 30 个百分点、且自己到了 60% 才算明显偏高。
const MIN_GROUP = 3
const GAP = 30
const FLOOR = 60

export type Metric = 'cpu' | 'memory' | 'disk'
const NAMES: Record<Metric, readonly [string, string]> = { cpu: ['CPU', 'CPU'], memory: ['内存', 'memory'], disk: ['磁盘', 'disk'] }

const mean = (all: readonly number[]) => all.reduce((a, b) => a + b, 0) / all.length
const median = (all: readonly number[]) => {
  const s = all.toSorted((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** 一台机器某项指标的“近况”：CPU 和内存取最近几次的平均，避免一次读数就下结论；磁盘变化慢，取当前值。 */
function levelOf(s: Stats, metric: Metric): number | null {
  if (metric === 'disk') return s.disk
  const trend = metric === 'cpu' ? s.cpuTrend : s.memoryTrend
  return trend.length >= RECENT ? mean(trend.slice(-RECENT)) : null
}

/** CPU 最近 2 分钟一直在 90% 以上：返回那段时间的最低值，否则 null。 */
export function cpuPinned(s: Stats): number | null {
  const recent = s.cpuTrend.slice(-RECENT)
  return recent.length >= RECENT && recent.every(n => n >= CPU_FULL) ? Math.min(...recent) : null
}

/**
 * 这台机器和同组其他机器比，哪几项明显偏高。
 * skip 是已经因为绝对值报过的指标（磁盘满、内存满、CPU 满载），不重复说。
 * 同组只算连得上、有数字的机器；组太小、或别人没有数字时不比，宁可不说也不乱说。
 */
export function peerSays(machine: Machine, all: readonly Machine[], skip: ReadonlySet<Metric>): { metric: Metric; says: string }[] {
  const s = machine.stats
  if (!s) return []
  const group = prefixOf(machine.host)
  const others = all.filter(m => m !== machine && m.isUp && m.stats && prefixOf(m.host) === group)
  if (others.length + 1 < MIN_GROUP) return []
  return (['cpu', 'memory', 'disk'] as const).flatMap(metric => {
    if (skip.has(metric)) return []
    const mine = levelOf(s, metric)
    const theirs = others.map(m => levelOf(m.stats!, metric)).filter((n): n is number => n !== null)
    if (mine === null || theirs.length + 1 < MIN_GROUP) return []
    const usual = median(theirs)
    if (mine < FLOOR || mine - usual < GAP) return []
    const [zh, en] = NAMES[metric]
    return [{ metric, says: t(`${zh} ${Math.round(mine)}%，同组 ${group} 一般 ${Math.round(usual)}%`, `${en} ${Math.round(mine)}%, ${group} servers usually ${Math.round(usual)}%`) }]
  })
}

export const metricName = (metric: Metric) => t(...NAMES[metric])

export const PINNED_MINUTES = (RECENT * SAMPLE_SECONDS) / 60

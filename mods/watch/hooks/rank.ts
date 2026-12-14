// 全局资源排行：所有已连接服务器上正在运行的容器，按 CPU 或内存从高到低排，看谁最吃资源。
// 数据就是卡片里已有的那份采样（docker stats，15 秒一次），不多连一次服务器；只给面板，不发给 Claude。
import type { Machine } from './view'

export type Metric = 'cpu' | 'memory'
// `value`：CPU 是 docker 的百分比（100 = 占满一个核），内存是 MB。`memory` 是卡片里那样的写法（“1.5 GB”）。
export type Ranked = Readonly<{ host: string; name: string; value: number; cpu: number | null; memory: string }>

export const TOP = 10

/** 卡片里的内存写法换回 MB：“412 MB”“1.5 GB”“1.2 TB”；认不出时为 null。 */
export function mbOf(memory: string): number | null {
  const m = /^([\d.]+) ([MGT])B$/.exec(memory)
  return m ? Number(m[1]) * { M: 1, G: 1024, T: 1_048_576 }[m[2] as 'M' | 'G' | 'T'] : null
}

/** 能排的容器：连着的服务器上正在运行、这一项已经量到的。 */
export function rowsOf(machines: readonly Machine[], metric: Metric): Ranked[] {
  return machines.flatMap(m => (m.isUp && m.stats ? m.stats.containers : []).flatMap(c => {
    const value = metric === 'cpu' ? c.cpu : mbOf(c.memory)
    return c.isRunning && value !== null ? [{ host: m.host, name: c.name, value, cpu: c.cpu, memory: c.memory }] : []
  }))
}

/**
 * 排名次。每个容器记一个“排序用的值”，新值和它差得不多时不更新：CPU 差 5 个百分点以内、内存差 10%（至少 16 MB）以内。
 * 这样 CPU 每 15 秒抖一下时行不会上下换位置（换位置会让面板跳），真变多了、变少了才换。显示的数字仍是最新的。
 * 不在这一次里的容器（停了、删了、服务器断了）从记录里去掉。
 */
export function createRanking() {
  const kept: Record<Metric, Map<string, number>> = { cpu: new Map(), memory: new Map() }
  return (rows: readonly Ranked[], metric: Metric, top = TOP): Ranked[] => {
    const was = kept[metric]
    const next = new Map<string, number>()
    for (const r of rows) {
      const key = `${r.host}/${r.name}`
      const before = was.get(key)
      const near = metric === 'cpu' ? 5 : Math.max(16, (before ?? 0) * 0.1)
      next.set(key, before !== undefined && Math.abs(r.value - before) <= near ? before : r.value)
    }
    kept[metric] = next
    const at = (r: Ranked) => next.get(`${r.host}/${r.name}`)!
    return [...rows].sort((a, b) => at(b) - at(a) || a.name.localeCompare(b.name) || a.host.localeCompare(b.host)).slice(0, top)
  }
}

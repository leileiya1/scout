// 版本分布：同一个容器在几台服务器上跑时，各台跑的是哪个版本，以及报错出在哪个版本上。只读面板已有的数据，不连服务器。
import { standing, type Incident } from './incidents'
import type { Machine } from './view'
import { t } from './i18n'

/** 一个版本，以及跑它的服务器、其中有未处理完的报错的服务器。`version` 为 null 是不知道。 */
export type Group = Readonly<{ version: string | null; hosts: readonly string[]; failing: readonly string[] }>
/** 一个容器名在各台服务器上的版本。`isMixed`：已知的版本不止一个。 */
export type Spread = Readonly<{ name: string; groups: readonly Group[]; isMixed: boolean }>

/**
 * 镜像名里的 tag，如 `registry:5000/shop/api:1.8.2@sha256:…` 的 `1.8.2`。
 * 没有 tag，或者是 latest 时为 null：它说明不了跑的是哪个版本。
 */
export function tagOf(image: string): string | null {
  const name = image.split('@')[0]!
  const colon = name.lastIndexOf(':')
  const tag = colon > name.lastIndexOf('/') ? name.slice(colon + 1) : ''
  return tag && tag !== 'latest' ? tag.slice(0, 24) : null
}

const commitOf = (m: Machine, name: string) => m.boxes.find(b => b.name === name)?.commit ?? null
const tagIn = (m: Machine, name: string) => {
  const c = m.stats?.containers.find(x => x.name === name && x.isRunning)
  return c ? tagOf(c.image) : null
}
const runs = (m: Machine, name: string) => !!m.stats?.containers.some(c => c.name === name && c.isRunning) || m.boxes.some(b => b.name === name && b.isUp && b.commit)

/**
 * 一个容器名在这几台上各自的版本。
 *
 * 每台都有提交号（被监听、镜像带 org.opencontainers.image.revision）时用提交号前 7 位；只要有一台没有，
 * 整组改用镜像 tag。不混用两种：提交号和 tag 永远不相等，混着比会把同一个版本说成不一致。
 */
function versionsOf(name: string, on: readonly Machine[]): Map<string, string | null> {
  const isByCommit = on.every(m => commitOf(m, name) !== null)
  return new Map(on.map(m => [m.host, isByCommit ? commitOf(m, name)!.slice(0, 7) : tagIn(m, name)]))
}

const isOpen = (i: Incident) => standing(i) !== 'over'
const failingOn = (incidents: readonly Incident[], name: string) => new Set(incidents.filter(isOpen).flatMap(i => i.places).filter(p => p.split('/')[1] === name).map(p => p.split('/')[0]!))

/** 在 2 台以上服务器上跑的容器，按版本分组；版本不一致的在前，其余按名字。 */
export function spreads(machines: readonly Machine[], incidents: readonly Incident[]): Spread[] {
  const names = [...new Set(machines.flatMap(m => [...(m.stats?.containers.map(c => c.name) ?? []), ...m.boxes.map(b => b.name)]))]
  return names.flatMap((name): Spread[] => {
    const on = machines.filter(m => runs(m, name))
    if (on.length < 2) return []
    const versions = versionsOf(name, on)
    const failing = failingOn(incidents, name)
    const byVersion = new Map<string | null, string[]>()
    for (const m of on) byVersion.set(versions.get(m.host)!, [...(byVersion.get(versions.get(m.host)!) ?? []), m.host])
    // 台数多的版本在前，不知道的放最后。
    const groups = [...byVersion].map(([version, hosts]) => ({ version, hosts, failing: hosts.filter(h => failing.has(h)) }))
      .sort((a, b) => (a.version === null ? 1 : 0) - (b.version === null ? 1 : 0) || b.hosts.length - a.hosts.length)
    return [{ name, groups, isMixed: groups.filter(g => g.version !== null).length > 1 }]
  }).sort((a, b) => Number(b.isMixed) - Number(a.isMixed) || a.name.localeCompare(b.name))
}

/** “web-1、web-2 等 5 台”：多了只写前几台。 */
export function sayHosts(hosts: readonly string[], most = 3): string {
  const shown = hosts.slice(0, most).join(t('、', ', '))
  return hosts.length > most ? t(`${shown} 等 ${hosts.length} 台`, `${shown} and ${hosts.length - most} more`) : shown
}

/**
 * 异常详情里的一句：报错只出在一个版本上，而同一个容器的其它版本没有时，说出来。
 * 例：“只在跑 abc1234 的 2 台上出现，跑 def5678 的 web-3 没有”。看不出这种关系时为 null。
 */
export function versionSays(i: Incident, machines: readonly Machine[], incidents: readonly Incident[]): string | null {
  const name = i.places[0]?.split('/')[1]
  const spread = name ? spreads(machines, incidents).find(s => s.name === name) : undefined
  if (!spread?.isMixed) return null
  const hit = new Set(i.places.filter(p => p.split('/')[1] === name).map(p => p.split('/')[0]!))
  const known = spread.groups.filter(g => g.version !== null)
  const bad = known.filter(g => g.hosts.some(h => hit.has(h)))
  if (bad.length !== 1) return null
  const clean = known.filter(g => g !== bad[0] && !g.hosts.some(h => hit.has(h)))
  if (clean.length === 0) return null
  const count = bad[0]!.hosts.filter(h => hit.has(h)).length
  const others = clean.map(g => t(`跑 ${g.version} 的 ${sayHosts(g.hosts)}`, `${sayHosts(g.hosts)} on ${g.version}`)).join(t('、', ', '))
  return t(`只在跑 ${bad[0]!.version} 的 ${count} 台上出现，${others} 没有`, `Only on ${count} running ${bad[0]!.version}; not on ${others}`)
}

/**
 * 异常详情里的一句：一处都不知道线上跑的是哪个提交时，报错的行号可能和最新代码对不上，说出来并告诉怎么补上。
 * 只对有行号的崩溃说；退出没有行号。服务（systemd）从它工作目录的 .git 读提交号，镜像从
 * org.opencontainers.image.revision 标签读；只读日志文件的没有办法知道，只说对不上的可能。
 */
export function unknownSays(i: Incident, machines: readonly Machine[]): string | null {
  if (i.finding.kind !== 'crash' || i.isIgnored || i.finding.commit !== null || Object.values(i.seen).some(s => s.commit !== null)) return null
  const kinds = new Set(i.places.map(p => {
    const [host, name] = p.split('/')
    return machines.find(m => m.host === host)?.boxes.find(b => b.name === name)?.source?.kind ?? 'container'
  }))
  const head = t('不知道线上跑的是哪个版本，行号可能和最新代码对不上', 'Which version runs there is unknown, so the line may not match the latest code')
  if (kinds.size !== 1 || kinds.has('file')) return head
  return kinds.has('service')
    ? t(`${head}。让服务的工作目录是一个 git 仓库，就能对上`, `${head}. Run the service from a git checkout to match it`)
    : t(`${head}。给镜像加上 org.opencontainers.image.revision 标签，就能对上`, `${head}. Label the image with org.opencontainers.image.revision to match it`)
}

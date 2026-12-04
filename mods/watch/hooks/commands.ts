// What the person types after /scout to change which containers are watched. Says what came of it, and what to write down.
import type { EngineInterface } from 'claude-code'
import { check } from './connect'
import { idOf, parseAdd, USAGE, type Config } from './targets'

type Answer = Readonly<{ text: string; next?: Config }>

// Null for a word that is none of these.
export async function edit($: EngineInterface, args: string, current: Config, userHome: string): Promise<Answer | null> {
  const [verb = '', host, container] = args.trim().split(/\s+/)
  if (verb === 'add') {
    const asked = parseAdd(args.trim().slice(3).trim(), userHome)
    if (!asked) return { text: `写法不对。用法：${USAGE}` }
    const result = await check($, asked)
    if ('error' in result) return { text: `没有添加：${result.error}` }
    const target = { ...asked, root: result.root }
    return {
      text: `已添加 ${idOf(target)}（${result.note}），从现在开始监听`,
      next: { ...current, targets: [...current.targets.filter(t => idOf(t) !== idOf(target)), target], resting: current.resting.filter(h => h !== target.host) },
    }
  }
  if (verb === 'remove') {
    const left = current.targets.filter(t => t.host !== host || t.container !== container)
    if (left.length === current.targets.length) return { text: '没有这个容器。用法：/scout remove <服务器> <容器>' }
    return { text: `已移除 ${host}/${container}`, next: { ...current, targets: left } }
  }
  if (verb === 'check') {
    if (current.targets.length === 0) return { text: `还没有监听任何容器。用法：${USAGE}` }
    const results = await Promise.all(current.targets.map(async t => {
      const r = await check($, t)
      return `- ${idOf(t)}：${'error' in r ? `有问题，${r.error}` : `正常，${r.note}`}`
    }))
    return { text: results.join('\n') }
  }
  return null
}

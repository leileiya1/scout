// What the person types after /scout to change which containers are watched. Says what came of it, and what to write down.
import type { EngineInterface } from 'claude-code'
import { check } from './connect'
import { idOf, parseAdd, usage, type Config } from './targets'
import { t } from './i18n'

type Answer = Readonly<{ text: string; next?: Config }>

// Null for a word that is none of these.
export async function edit($: EngineInterface, args: string, current: Config, userHome: string): Promise<Answer | null> {
  const [verb = '', host, container] = args.trim().split(/\s+/)
  if (verb === 'add') {
    const asked = parseAdd(args.trim().slice(3).trim(), userHome)
    if (!asked) return { text: t(`写法不对。用法：${usage()}`, `That is not how it goes. Usage: ${usage()}`) }
    const result = await check($, asked)
    if ('error' in result) return { text: t(`没有添加：${result.error}`, `Not added: ${result.error}`) }
    const target = { ...asked, root: result.root }
    return {
      text: t(`已添加 ${idOf(target)}（${result.note}），从现在开始监听`, `Added ${idOf(target)} (${result.note}). Watching from now on.`),
      next: { ...current, targets: [...current.targets.filter(t => idOf(t) !== idOf(target)), target], resting: current.resting.filter(h => h !== target.host) },
    }
  }
  if (verb === 'remove') {
    const left = current.targets.filter(t => t.host !== host || t.container !== container)
    if (left.length === current.targets.length) return { text: t('没有这个容器。用法：/scout remove <服务器> <容器>', 'No such container. Usage: /scout remove <server> <container>') }
    return { text: t(`已移除 ${host}/${container}`, `Removed ${host}/${container}`), next: { ...current, targets: left } }
  }
  if (verb === 'check') {
    if (current.targets.length === 0) return { text: t(`还没有监听任何容器。用法：${usage()}`, `Nothing is watched yet. Usage: ${usage()}`) }
    const results = await Promise.all(current.targets.map(async x => {
      const r = await check($, x)
      return `- ${idOf(x)}: ${'error' in r ? t(`有问题，${r.error}`, `problem: ${r.error}`) : t(`正常，${r.note}`, `fine, ${r.note}`)}`
    }))
    return { text: results.join('\n') }
  }
  return null
}

type Doers = Readonly<{
  status: () => Promise<string>
  write: (next: Config) => Promise<void>
  pause: (isPaused: boolean) => Promise<unknown>
  retry: (id: number) => Promise<boolean>
}>

// Everything /scout answers. What it changes, it changes through `doers`.
export async function answer($: EngineInterface, args: string, current: Config | null, userHome: string, doers: Doers): Promise<string> {
  const [verb = '', first] = args.trim().split(/\s+/)
  if (verb === '') return doers.status()
  if (!current) return t('~/.aiops-watch/config.json 格式不对，请先改好或移走它', '~/.aiops-watch/config.json is not valid. Fix it or move it away first.')
  const edited = await edit($, args, current, userHome)
  if (edited?.next) await doers.write(edited.next)
  if (edited) return edited.text
  if (verb === 'pause' || verb === 'resume') {
    await doers.pause(verb === 'pause')
    return verb === 'pause' ? t('已暂停监听和新的修复，正在进行的修复会做完', 'Paused watching and new fixes. A fix under way finishes.') : t('已恢复，会从暂停的位置接着读', 'Resumed. Reading on from where it paused.')
  }
  if (verb === 'retry') {
    const id = Number(first?.replace('#', ''))
    return (await doers.retry(id)) ? t(`#${id} 已重新排队`, `#${id} is queued again.`) : t('只能在负责监听的窗口里重试没修好、只分析过、已关闭或已撤销的异常。用法：/scout retry <编号>', 'Only the window that listens can retry, and only an error that failed, was analysed, closed or undone. Usage: /scout retry <number>')
  }
  return t('add / remove / check / pause / resume / retry / panel，留空看状态', 'add / remove / check / pause / resume / retry / panel, or nothing for the status')
}

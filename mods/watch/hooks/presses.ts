// 人在面板上按下的 PR 操作：合并、关闭、撤销合并，以及“重新处理”。从 register.ts 拆出来。
// Only ever from a press in the panel; there is no command for these, so nothing that writes prompts can reach them.
// Nothing is asked twice: it waits a few seconds, in sight, and can be taken back until then.
import type { EngineInterface } from 'claude-code'
import { close, doing, done, merge, undo, type Kind } from './actions'
import { audit, type Who } from './audit'
import { canStartOver, startOver, titleOf, type Book } from './incidents'
import { t } from './i18n'

export const GRACE_MS = 5_000
// 几秒后要做、还能撤回的；正在做的，以及做的结果（没成功时说为什么）。按异常编号。
export const pending = new Map<number, { kind: Kind; at: number; cancel: () => void }>()
export const busy = new Map<number, string>()
export const said = new Map<number, string>()

/**
 * 这些操作要用到的 register.ts 里的东西。`book` 在这个窗口不负责监听时为 null：只有监听的窗口能动 PR。
 */
export type Pressing = Readonly<{
  book: () => Book | null
  save: () => Promise<void>
  work: () => void
  // 按下合并等之后，收起正在写的“打回重改”。
  stopWriting: () => void
  // 做成了：列表跳到下一个等你处理的。
  settled: (kind: Kind) => void
}>

/** 按下合并、关闭或撤销：等 GRACE_MS 再做，期间可以撤回；到时 PR 已经变了（有新提交）就不做。 */
export async function later($: EngineInterface, p: Pressing, id: number, kind: Kind) {
  const book = p.book()
  const incident = book?.incidents.find(i => i.id === id)
  if (!incident || incident.status !== 'pushed' || !incident.pr || busy.has(id) || pending.has(id)) return
  said.delete(id)
  p.stopWriting()
  const { head } = incident.pr
  const fire = $.clock.after(GRACE_MS, () => {
    takeBack(id)
    // Only what the person was looking at when they pressed.
    if (incident.pr?.head === head) void perform($, p, id, kind)
    else $.ui.invalidate('ui.render')
  })
  pending.set(id, { kind, at: (await $.clock.now()) + GRACE_MS, cancel: () => fire.cancel() })
  $.ui.invalidate('ui.render')
}

export function takeBack(id: number) {
  pending.get(id)?.cancel()
  pending.delete(id)
}

/** 真正去 GitHub 做；结果记进操作记录，失败的原因留在 `said` 里给面板看。 */
export async function perform($: EngineInterface, p: Pressing, id: number, kind: Kind, who: Who = 'you') {
  const book = p.book()
  const incident = book?.incidents.find(i => i.id === id)
  if (!book || !incident || incident.status !== 'pushed' || busy.has(id)) return
  busy.set(id, doing(kind))
  $.ui.invalidate('ui.render')
  try {
    const trouble = kind === 'merge' ? await merge($, book, incident) : kind === 'close' ? await close($, book, incident) : await undo($, book, incident)
    audit(who, `${{ merge: t('合并', 'Merged'), close: t('关闭', 'Closed'), undo: t('撤销合并', 'Undid') }[kind]} PR #${incident.pr?.number}${trouble ? t('，没有成功', ', which did not work') : ''}`, titleOf(incident), trouble ?? (kind === 'undo' && incident.undo ? t(`撤销用的 PR #${incident.undo.number}`, `undo PR #${incident.undo.number}`) : ''))
    if (trouble) said.set(id, trouble)
    else p.settled(kind)
    $.ui.toast(`Scout: ${titleOf(incident)} ${trouble ?? done(kind)}`)
  } catch {
    said.set(id, t('没有做完，请到 GitHub 看看现在的状态', 'It did not finish; see where it stands on GitHub'))
  } finally {
    busy.delete(id)
    await p.save()
    $.ui.invalidate('ui.render')
  }
}

/** “重新处理”：从头再修一次；不能重来（正在做、已经有结果）时返回 false。 */
export async function again($: EngineInterface, p: Pressing, id: number): Promise<boolean> {
  const incident = p.book()?.incidents.find(i => i.id === id)
  if (!incident || busy.has(id) || !canStartOver(incident)) return false
  startOver(incident)
  audit('you', t('重新处理', 'Fix again'), titleOf(incident))
  incident.isAsked = true
  said.delete(id)
  await p.save()
  p.work()
  $.ui.invalidate('ui.render')
  return true
}

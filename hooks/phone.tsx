// Scout away from the panel: one row above the prompt in any session while something waits for the person, and the
// panel as the phone draws it, with what needs them and the presses to settle it. Nothing here hovers or needs a mouse.
import type { ElementTable, RenderElement } from 'claude-code'
import { canStartOver, standing, titleOf, type Incident } from './incidents'
import { whySmall } from './judge'
import { brokeAfter, fixBehind, sayCause, trendOf } from './story'
import { groups, headline, look, worries, type Act, type View } from './view'
import { t } from './i18n'

type Ui = ElementTable

// What the row says, or null for no row. Put off by the person, it stays away until what it says changes.
let putOff = ''
export function bandOf(v: View): { text: string; color: string; small: number } | null {
  const { yours, small } = groups({ incidents: v.incidents, project: '' })
  const worried = worries(v)
  if (!v.problem && yours.length === 0 && worried.length === 0) return null
  const line = headline(v)
  const text = [line.text, yours.length > 0 && worried.length > 0 ? t(`${yours.length} 个等你处理`, `${yours.length} waiting for you`) : ''].filter(Boolean).join(' · ')
  return text === putOff ? null : { text, color: line.color, small: small.length }
}

export function drawBand({ Box, Text, Button }: Ui, v: View, open: () => unknown, redraw: () => void): RenderElement | null {
  const band = bandOf(v)
  if (!band) return null
  return (
    <Box columnGap="sm" alignItems="center" width="100%">
      <Text color={band.color}>●</Text>
      <Box flexGrow={1} width={0} minWidth={0}><Text wrap="truncate-end"><Text weight="semibold">Scout</Text> {band.text}{band.small > 0 ? <Text dimColor> · {t(`${band.small} 个可以直接合并`, `${band.small} ready to merge`)}</Text> : ''}</Text></Box>
      <Button key="band-open" label={t('打开 Scout', 'Open Scout')} onPress={() => { void open() }} />
      <Button key="band-later" label={t('稍后', 'Later')} plain dimColor onPress={() => { putOff = band.text; redraw() }} />
    </Box>
  )
}

// The panel on a phone: what waits for the person, each with the presses that settle it; then the servers in trouble.
export function drawPhone(ui: Ui, v: View, act: Act): RenderElement {
  const { Box, Text, Button, Input, Link } = ui
  const g = groups(v)
  const line = headline(v)
  const button = (key: string, label: string, press: () => unknown, variant?: 'primary') => <Button key={key} label={label} variant={variant} onPress={() => { void press() }} />
  const quiet = (key: string, label: string, press: () => unknown) => <Button key={key} label={label} plain dimColor onPress={() => { void press() }} />

  const Presses = (i: Incident) => {
    const doing = v.busy.get(i.id)
    if (doing) return <Text color="suggestion" size="footnote">{doing}</Text>
    const pending = v.pending.get(i.id)
    if (pending) return <Box columnGap="sm" alignItems="center"><Text size="footnote">{t(`${Math.ceil(pending.left / 1000)} 秒后${{ merge: '合并', close: '关闭', undo: '撤销合并' }[pending.kind]}`, `${{ merge: 'Merging', close: 'Closing', undo: 'Undoing' }[pending.kind]} in ${Math.ceil(pending.left / 1000)} s`)}</Text>{button(`back-${i.id}`, t('取消', 'Cancel'), () => act.takeBack(i.id))}</Box>
    if (!v.isLeader) return <Text dimColor size="footnote">{t('在负责监听的那个窗口里操作', 'Act from the window that listens')}</Text>
    const isOpen = i.status === 'pushed' && i.pr?.state === 'open'
    if (isOpen && v.isWriting && v.opened === i.id) return <Box flexDirection="column" rowGap="xs" width="100%"><Input key={`opinion-${i.id}`} rows={2} placeholder={t('想怎么改？', 'What should change?')} submitLabel={t('发给 Claude', 'Send to Claude')} onSubmit={text => { void act.opinion(i.id, text) }} />{quiet(`unwrite-${i.id}`, t('取消', 'Cancel'), act.write)}</Box>
    const fix = fixBehind(i, v.incidents)
    const target = fix ?? (brokeAfter(i, v.incidents).length > 0 ? i : null)
    return (
      <Box columnGap="sm" rowGap="xs" flexWrap="wrap" alignItems="center" width="100%">
        {target?.pr && target.undo?.state !== 'merged' && button(`rollback-${target.id}`, t(`撤回修复 #${target.pr.number}`, `Roll back fix #${target.pr.number}`), () => act.later(target.id, 'undo'), 'primary')}
        {isOpen && i.verdict && button(`merge-${i.id}`, t('合并', 'Merge'), () => act.later(i.id, 'merge'), 'primary')}
        {isOpen && button(`rework-${i.id}`, t('打回重改', 'Send back'), () => { if (v.opened !== i.id) act.open(i.id); act.write() })}
        {canStartOver(i) && button(`retry-${i.id}`, t('重新处理', 'Fix again'), () => act.retry(i.id))}
        {standing(i) === 'yours' && !i.pr && quiet(`seen-${i.id}`, t('知道了', 'Got it'), () => act.seen(i.id))}
        {['failed', 'analysed'].includes(i.status) && !i.isIgnored && quiet(`ignore-${i.id}`, t('这个不用管', 'Leave it alone'), () => act.ignore(i.id))}
        {i.pr && <Link href={i.pr.url}>#{i.pr.number}</Link>}
      </Box>
    )
  }

  const Card = (i: Incident) => {
    const l = look(i)
    const fix = fixBehind(i, v.incidents)
    const story = [sayCause(i, v.events), t(`共 ${i.count} 次`, `${i.count} in all`), trendOf(i, v.now).says].filter(Boolean).join(' · ')
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" borderStyle="round" borderColor="#8080801f" backgroundColor="#8080800c" paddingX="sm" paddingY="xs">
        <Text weight="semibold">{titleOf(i)}</Text>
        <Text size="footnote" color={l.color}>{l.says}</Text>
        <Text dimColor size="caption">{story}</Text>
        {fix?.pr && <Text size="footnote" color="warning">{t(`可能是修复 #${fix.pr.number} 上线引起的`, `Maybe caused by fix #${fix.pr.number} going out`)}</Text>}
        {i.pr?.state === 'open' && i.verdict?.size === 'small' && <Text dimColor size="caption">{t('算小问题：', 'Small because: ')}{whySmall(i).join(' · ')}</Text>}
        {i.verdict?.size === 'big' && <Text size="caption" color="warning">{i.verdict.reasons.join(t('；', '; '))}</Text>}
        {v.said.has(i.id) && <Text size="footnote" color="warning">{v.said.get(i.id)}</Text>}
        {Presses(i)}
      </Box>
    )
  }

  const worried = worries(v)
  return (
    <Box flexDirection="column" rowGap="sm" width="100%">
      <Box flexDirection="column"><Text size="heading" weight="bold">Scout</Text><Text color={line.color}>{line.mark} {line.text}</Text></Box>
      {v.problem && <Text color="error">{v.problem}</Text>}
      {g.yours.length > 0 && <Text dimColor size="caption" weight="semibold">{t(`等你处理 ${g.yours.length}`, `Waiting for you: ${g.yours.length}`)}</Text>}
      {g.yours.slice(0, 10).map(Card)}
      {g.working.length > 0 && <Text dimColor size="footnote">{t(`另有 ${g.working.length} 个正在处理`, `${g.working.length} more in progress`)}</Text>}
      {worried.length > 0 && <Text dimColor size="caption" weight="semibold">{t('服务器', 'Servers')}</Text>}
      {worried.map(w => <Text size="footnote" color="error">{w.machine.host}{t('：', ': ')}{w.says}</Text>)}
      {g.yours.length + worried.length === 0 && <Text dimColor size="footnote">{t('没有要你处理的。改动详情和服务器图表在电脑上的面板里看', 'Nothing for you. Changes and server charts are in the panel on your computer')}</Text>}
    </Box>
  )
}

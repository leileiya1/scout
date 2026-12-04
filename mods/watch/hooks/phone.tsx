// Scout away from the panel: one row above the prompt in any session while something waits for the person, and the
// panel as the phone draws it, with what needs them and the presses to settle it. Nothing here hovers or needs a mouse.
import type { ElementTable, RenderElement } from 'claude-code'
import { canStartOver, standing, titleOf, type Incident } from './incidents'
import { whySmall } from './judge'
import { brokeAfter, fixBehind, sayCause, trendOf } from './story'
import { groups, headline, look, worries, type Act, type View } from './view'

type Ui = ElementTable

// What the row says, or null for no row. Put off by the person, it stays away until what it says changes.
let putOff = ''
export function bandOf(v: View): { text: string; color: string; small: number } | null {
  const { yours, small } = groups({ incidents: v.incidents, project: '' })
  const worried = worries(v)
  if (!v.problem && yours.length === 0 && worried.length === 0) return null
  const line = headline(v)
  const text = [line.text, yours.length > 0 && worried.length > 0 ? `${yours.length} 个等你处理` : ''].filter(Boolean).join(' · ')
  return text === putOff ? null : { text, color: line.color, small: small.length }
}

export function drawBand({ Box, Text, Button }: Ui, v: View, open: () => unknown, redraw: () => void): RenderElement | null {
  const band = bandOf(v)
  if (!band) return null
  return (
    <Box columnGap="sm" alignItems="center" width="100%">
      <Text color={band.color}>●</Text>
      <Box flexGrow={1} width={0} minWidth={0}><Text wrap="truncate-end"><Text weight="semibold">Scout</Text> {band.text}{band.small > 0 ? <Text dimColor> · {band.small} 个可以直接合并</Text> : ''}</Text></Box>
      <Button key="band-open" label="打开 Scout" onPress={() => { void open() }} />
      <Button key="band-later" label="稍后" plain dimColor onPress={() => { putOff = band.text; redraw() }} />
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
    if (pending) return <Box columnGap="sm" alignItems="center"><Text size="footnote">{Math.ceil(pending.left / 1000)} 秒后{{ merge: '合并', close: '关闭', undo: '撤销合并' }[pending.kind]}</Text>{button(`back-${i.id}`, '取消', () => act.takeBack(i.id))}</Box>
    if (!v.isLeader) return <Text dimColor size="footnote">在负责监听的那个窗口里操作</Text>
    const isOpen = i.status === 'pushed' && i.pr?.state === 'open'
    if (isOpen && v.isWriting && v.opened === i.id) return <Box flexDirection="column" rowGap="xs" width="100%"><Input key={`opinion-${i.id}`} rows={2} placeholder="想怎么改？" submitLabel="发给 Claude" onSubmit={text => { void act.opinion(i.id, text) }} />{quiet(`unwrite-${i.id}`, '取消', act.write)}</Box>
    const fix = fixBehind(i, v.incidents)
    const target = fix ?? (brokeAfter(i, v.incidents).length > 0 ? i : null)
    return (
      <Box columnGap="sm" rowGap="xs" flexWrap="wrap" alignItems="center" width="100%">
        {target?.pr && target.undo?.state !== 'merged' && button(`rollback-${target.id}`, `撤回修复 #${target.pr.number}`, () => act.later(target.id, 'undo'), 'primary')}
        {isOpen && i.verdict && button(`merge-${i.id}`, '合并', () => act.later(i.id, 'merge'), 'primary')}
        {isOpen && button(`rework-${i.id}`, '打回重改', () => { if (v.opened !== i.id) act.open(i.id); act.write() })}
        {canStartOver(i) && button(`retry-${i.id}`, '重新处理', () => act.retry(i.id))}
        {standing(i) === 'yours' && !i.pr && quiet(`seen-${i.id}`, '知道了', () => act.seen(i.id))}
        {['failed', 'analysed'].includes(i.status) && !i.isIgnored && quiet(`ignore-${i.id}`, '这个不用管', () => act.ignore(i.id))}
        {i.pr && <Link href={i.pr.url}>#{i.pr.number}</Link>}
      </Box>
    )
  }

  const Card = (i: Incident) => {
    const l = look(i)
    const fix = fixBehind(i, v.incidents)
    const story = [sayCause(i, v.events), `共 ${i.count} 次`, trendOf(i, v.now).says].filter(Boolean).join(' · ')
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" borderStyle="round" borderColor="#8080801f" backgroundColor="#8080800c" paddingX="sm" paddingY="xs">
        <Text weight="semibold">{titleOf(i)}</Text>
        <Text size="footnote" color={l.color}>{l.says}</Text>
        <Text dimColor size="caption">{story}</Text>
        {fix?.pr && <Text size="footnote" color="warning">可能是修复 #{fix.pr.number} 上线引起的</Text>}
        {i.pr?.state === 'open' && i.verdict?.size === 'small' && <Text dimColor size="caption">算小问题：{whySmall(i).join(' · ')}</Text>}
        {i.verdict?.size === 'big' && <Text size="caption" color="warning">{i.verdict.reasons.join('；')}</Text>}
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
      {g.yours.length > 0 && <Text dimColor size="caption" weight="semibold">等你处理 {g.yours.length}</Text>}
      {g.yours.slice(0, 10).map(Card)}
      {g.working.length > 0 && <Text dimColor size="footnote">另有 {g.working.length} 个正在处理</Text>}
      {worried.length > 0 && <Text dimColor size="caption" weight="semibold">服务器</Text>}
      {worried.map(w => <Text size="footnote" color="error">{w.machine.host}：{w.says}</Text>)}
      {g.yours.length + worried.length === 0 && <Text dimColor size="footnote">没有要你处理的。改动详情和服务器图表在电脑上的面板里看</Text>}
    </Box>
  )
}

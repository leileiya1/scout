// The few things the person may set, behind the gear: notifications, how many fixes an hour, which model, and which
// projects merge their small fixes by themselves. Each is written to config.json at once.
import type { ElementTable, RenderElement } from 'claude-code'
import type { Who } from './audit'
import { ICON_COLOR, makeIcons } from './icons'
import { ROW, SURFACE } from './look'
import { trustOf } from './trust'
import { nameOf, type Act, type View } from './view'
import { langOf, t } from './i18n'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const PER_HOUR = ['3', '5', '10', '20']
const models = () => [['sonnet', t('Sonnet（默认）', 'Sonnet (default)')], ['opus', t('Opus（更强，更慢更贵）', 'Opus (stronger, slower, costlier)')], ['haiku', t('Haiku（最快最省）', 'Haiku (fastest, cheapest)')]] as const

/**
 * 设置页：点齿轮后整页替换面板内容（不再叠在列表上方），右上角“完成”或再点齿轮回到原来的标签页。
 * 返回元素数组，由 panel 放进内容区，宽窄布局都占满内容区宽度。
 */
export function drawSettings(ui: Ui, _svg: Svg | undefined, v: View, act: Act): RenderElement[] {
  const { Box, Text, Button, Select } = ui
  const projects = [...new Set([...v.machines.flatMap(m => m.boxes.map(b => b.project)), ...v.autoMerge])].sort()
  const Row = (label: string, hint: string, control: RenderElement) => (
    <Box columnGap="md" alignItems="center" width="100%">
      <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}><Text size="footnote">{label}</Text>{hint && <Text dimColor size="caption">{hint}</Text>}</Box>
      {control}
    </Box>
  )
  const Switch = (key: string, isOn: boolean, says: string, press: () => unknown) => (
    <Button key={key} label={`${says}${t('：', ': ')}${isOn ? t('开，点一下关闭', 'on; press to turn off') : t('关，点一下打开', 'off; press to turn on')}`} plain onPress={() => { void press() }}><Text color={isOn ? 'success' : undefined} dimColor={!isOn} weight="semibold">{isOn ? t('开', 'On') : t('关', 'Off')}</Text></Button>
  )
  return [
    <Box columnGap="sm" alignItems="center" width="100%">
      <Box flexGrow={1} width={0} minWidth={0}><Text size="title" weight="bold">{t('设置', 'Settings')}</Text></Box>
      <Button key="fold-settings-done" label={t('完成', 'Done')} onPress={() => act.fold('settings')} />
    </Box>,
    <Box flexDirection="column" width="100%" rowGap="md" {...SURFACE} paddingX="md" paddingY="md">
      {Row('Language · 语言', '', <Select key="set-lang" value={langOf()} options={[{ value: 'en', label: 'English' }, { value: 'zh', label: '中文' }]} onSelect={l => { void act.set({ lang: l === 'zh' ? 'zh' : 'en' }) }} />)}
      {Row(t('系统通知', 'Notifications'), t('服务器出问题、修复等你处理时弹通知', 'When a server is in trouble or a fix waits for you'), Switch('set-quiet', !v.isQuiet, t('系统通知', 'Notifications'), act.quiet))}
      {Row(t('每小时最多开始几个修复', 'Fixes started per hour, at most'), t('多出来的排队，你点的“重新处理”不受限制', 'More wait their turn; your own “Fix again” always goes'), <Select key="set-per-hour" value={String(v.fixesPerHour)} options={PER_HOUR.map(n => ({ value: n, label: t(`${n} 个`, n) }))} onSelect={n => { void act.set({ fixesPerHour: Number(n) }) }} />)}
      {Row(t('修复和“问 Claude”用的模型', 'Model for fixes and questions'), '', <Select key="set-model" value={v.model} options={models().map(([value, label]) => ({ value, label }))} onSelect={m => { void act.set({ model: m }) }} />)}
      {projects.length > 0 && <Text dimColor size="caption" weight="semibold">{t('小问题自动合并', 'Auto-merge small fixes')}</Text>}
      {projects.map(p => Row(nameOf(p), v.autoMerge.includes(p) ? trustOf(p, v.incidents, v, v.now).says : p, Switch(`set-auto-${p}`, v.autoMerge.includes(p), t(`${nameOf(p)} 自动合并`, `Auto-merge for ${nameOf(p)}`), () => act.auto(p))))}
      {Row(t('操作记录', 'Activity record'), t('合并、重启、发给 Claude 的内容都有记录', 'Merges, restarts and what went to Claude, all on record'), <Button key="fold-audit" label={t('看看操作记录', 'See the record')} plain onPress={() => act.fold('audit')}><Text color="suggestion">{t('看看', 'See')}</Text></Button>)}
      {Row(t('Scout 介绍', 'About Scout'), t('第一次打开时的那页', 'The page shown the first time'), <Button key="fold-welcome" label={t('看看介绍', 'See the introduction')} plain onPress={() => act.fold('welcome')}><Text color="suggestion">{t('看看', 'See')}</Text></Button>)}
      {v.machines.length > 1 && Row(t('维护时段', 'Maintenance'), v.maintenance.size > 0 ? t(`${v.maintenance.size} 台维护中。单台在服务器卡片里设`, `${v.maintenance.size} under maintenance. One server: on its card`) : t('全部服务器 1 小时不弹通知，容器退出不算异常；单台在服务器卡片里设', 'All servers: an hour without notifications, containers stopping not errors. One server: on its card'),
        v.maintenance.size > 0
          ? <Button key="set-maintain-0" label={t('结束全部维护', 'End all maintenance')} plain onPress={() => { void act.maintain(null, 0) }}><Text color="suggestion">{t('全部结束', 'End all')}</Text></Button>
          : <Button key="set-maintain-60" label={t('全部服务器维护 1 小时', 'Maintenance on all servers for an hour')} plain onPress={() => { void act.maintain(null, 60) }}><Text color="suggestion">{t('全部 1 小时', 'All, 1 hour')}</Text></Button>)}
      {Row(t('监听全部服务器', 'Watch all servers'), v.isPaused ? t('已暂停：不读日志、不开始新修复，打开后接着读', 'Paused: no logs read, no new fixes; turning it on reads on') : t('关掉就暂停：不读日志、不开始新修复', 'Off pauses it: no logs read, no new fixes'), Switch('set-pause', !v.isPaused, t('监听', 'Watching'), act.pause))}
    </Box>,
  ]
}

// Everything done that changed something, the newest first, by day.
const who = (w: Who) => ({ you: [t('你', 'You'), ICON_COLOR.now], scout: ['Scout', ICON_COLOR.ok], claude: ['Claude', '#d97757'] } as const)[w]
const SHOWN = 200
const two = (n: number) => String(n).padStart(2, '0')

export function drawAudit(ui: Ui, Svg: Svg | undefined, v: View, act: Act): RenderElement[] {
  const { Box, Text, Button } = ui
  const { Chip } = makeIcons(ui, Svg)
  const all = v.audit.toReversed().slice(0, SHOWN)
  const day = (at: number) => { const d = new Date(at); return new Date(v.now).toDateString() === d.toDateString() ? t('今天', 'Today') : t(`${d.getMonth() + 1} 月 ${d.getDate()} 日`, d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) }
  const time = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
  const days = [...new Set(all.map(e => day(e.at)))]
  return [
    <Box columnGap="sm" alignItems="center" width="100%">
      <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
        <Text weight="semibold">{t('操作记录', 'Activity record')}</Text>
        <Text dimColor size="caption">{t('最近 90 天。发给 Claude 的日志只记行数和遮掉几处，日志本身不落盘', 'The last 90 days. For logs sent to Claude only the line count and what was hidden are kept; the log is never written down')}</Text>
      </Box>
      <Button key="fold-audit-back" label={t('回到面板', 'Back to the panel')} onPress={() => act.fold('audit')} />
    </Box>,
    ...(all.length === 0 ? [<Text dimColor size="footnote">{t('还没有记录。合并、重启、开关自动合并、发给 Claude 分析时都会记在这里', 'Nothing yet. Merges, restarts, auto-merge switches and what goes to Claude are kept here')}</Text>] : []),
    ...days.flatMap(d => [
      <Text dimColor size="caption" weight="semibold">{d}</Text>,
      ...all.filter(e => day(e.at) === d).map(e => (
        <Box columnGap="sm" alignItems="flex-start" width="100%" {...ROW}>
          <Box width={6} flexShrink={0}><Text dimColor mono size="caption" tabular>{time(e.at)}</Text></Box>
          <Box width={8} flexShrink={0}>{Svg ? Chip(who(e.who)[0], who(e.who)[1]) : <Text size="caption" weight="semibold">{who(e.who)[0]}</Text>}</Box>
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Text size="footnote">{e.what}{e.where ? <Text dimColor> · {e.where}</Text> : ''}</Text>
            {e.detail && <Text dimColor size="caption">{e.detail}</Text>}
          </Box>
        </Box>
      )),
    ]),
  ]
}

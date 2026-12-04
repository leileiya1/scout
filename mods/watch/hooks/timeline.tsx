// The 动态 page: a drawer for each server. In it, each error is one line with where it stands on its way, and what
// happened to each container or the server itself is one line too, the newest first; the history of one behind a press.
import type { ElementTable, RenderElement } from 'claude-code'
import { doneSvg, dottedSvg, PAINT, stepsSvg } from './art'
import type { Event, Level } from './events'
import { makeIcons } from './icons'
import { LIT, ROW, SURFACE } from './look'
import { titleOf, type Incident } from './incidents'
import { clock, look, stepsOf, type Act, type View } from './view'
import { t as tr } from './i18n'
import { kindOf } from './story'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const COLOR: Record<Level, string> = { bad: PAINT.no, warn: PAINT.warn, good: PAINT.ok, info: '#8e8e93' }
const KEY: Record<Level, 'error' | 'warning' | 'success' | 'inactive'> = { bad: 'error', warn: 'warning', good: 'success', info: 'inactive' }
const RECENT_MS = 2 * 60 * 60_000
const HISTORY = 12
const two = (n: number) => String(n).padStart(2, '0')
const isTrouble = (l: Level) => l === 'bad' || l === 'warn'

// What one server's drawer holds: its errors by their last news, and the rest by what it happened to.
type Thread = Readonly<{ key: string; box: string; events: readonly Event[]; incident: Incident | null }>
export function threadsOf(events: readonly Event[], incidents: readonly Incident[]): Map<string, Thread[]> {
  const byHost = new Map<string, Map<string, Event[]>>()
  for (const e of events) {
    const key = e.incident !== null ? `#${e.incident}` : e.box || '·'
    const host = byHost.get(e.host) ?? new Map<string, Event[]>()
    host.set(key, [...(host.get(key) ?? []), e])
    byHost.set(e.host, host)
  }
  return new Map([...byHost].map(([host, threads]) => [host, [...threads].map(([key, list]) => ({
    key, box: list[0]!.box, events: list.toSorted((a, b) => b.at - a.at), incident: key.startsWith('#') ? incidents.find(i => i.id === Number(key.slice(1))) ?? null : null,
  })).toSorted((a, b) => b.events[0]!.at - a.events[0]!.at)]))
}

export function drawTimeline(ui: Ui, Svg: Svg | undefined, v: View, act: Act): RenderElement[] {
  const { Box, Text, Button } = ui
  const { IconButton, Disclosure } = makeIcons(ui, Svg)
  const when = (at: number) => clock(new Date(at).toISOString(), v.now)
  const hhmm = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
  const onlyTrouble = v.folds.has('events-trouble')
  // Its level now: an error by where it stands, anything else by its last news.
  const levelOf = (t: Thread): Level => {
    if (!t.incident) return t.events[0]!.level
    const steps = stepsOf(t.incident).map(s => s.state)
    return steps.includes('bad') ? 'bad' : steps.includes('wait') ? 'warn' : steps.includes('now') ? 'info' : 'good'
  }
  const hosts = [...threadsOf(v.events, v.incidents)].map(([host, threads]) => ({ host, threads: onlyTrouble ? threads.filter(t => isTrouble(levelOf(t))) : threads }))
    .filter(h => h.threads.length > 0)
  const Dot = (level: Level) => (Svg ? <Svg source={`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4" fill="${COLOR[level]}"/></svg>`} width={10} height={10} alt="" /> : <Text color={KEY[level]}>●</Text>)
  const inset = Svg ? 0.75 : 0

  const ErrorLine = (t: Thread) => {
    const i = t.incident!
    return (
      <Box key={`line-${i.id}`} flexDirection="column" width="100%" {...ROW} hover={{ backgroundColor: LIT }}>
        <Box columnGap="sm" alignItems="center" width="100%">
          <Box flexGrow={1} width={0} minWidth={0}><Button key={`event-${i.id}`} plain onPress={() => act.open(i.id)}><Text weight="semibold" color={levelOf(t) === 'bad' ? 'error' : undefined}>{titleOf(i)}</Text></Button></Box>
          <Text dimColor size="caption" tabular>{when(t.events[0]!.at)}</Text>
        </Box>
        <Box columnGap="sm" alignItems="center" width="100%" paddingLeft={inset}>
          {Svg ? <Svg source={stepsSvg(stepsOf(i), 104, false)} width={104} height={14} alt={look(i).says} /> : <Text>{stepsOf(i).map(s => (s.state === 'done' ? '●' : s.state === 'off' ? '' : '○')).join('')}</Text>}
          <Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="footnote" wrap="truncate-end">{[t.box, look(i).says].filter(Boolean).join(' · ')}</Text></Box>
        </Box>
      </Box>
    )
  }
  const OtherLine = (host: string, t: Thread) => {
    const fold = `events-${host}/${t.key}`
    const isOpen = v.folds.has(fold)
    const [last, ...rest] = t.events
    const place = `${host}/${t.box}`
    const isMuted = v.muted.includes(place)
    return (
      <Box key={`line-${fold}`} flexDirection="column" width="100%" {...ROW} hover={{ scope: `line-${fold}`, backgroundColor: LIT }}>
        <Box columnGap="sm" alignItems="center" width="100%">
          {Dot(last!.level)}
          <Box flexGrow={1} width={0} minWidth={0}>
            <Button key={`fold-${fold}`} plain onPress={() => act.fold(fold)}>
              <Text>{t.box || tr('服务器', 'Server')}</Text> <Text color={isTrouble(last!.level) ? KEY[last!.level] : undefined} dimColor={!isTrouble(last!.level)}>{last!.text}</Text>{rest.length > 0 ? <Text dimColor> · {tr(`还有 ${rest.length} 条`, `${rest.length} more`)}</Text> : ''}
            </Button>
          </Box>
          <Text dimColor size="caption" tabular>{when(last!.at)}</Text>
          {/* Room kept for it, so it shows on the pointer without anything moving. */}
          {t.box && Svg && <Box width={2} flexShrink={0}><Box {...(isMuted ? {} : { display: 'none' as const, hover: { scope: `line-${fold}`, display: 'flex' as const } })}>{IconButton(`mute-${place}`, isMuted ? 'quiet' : 'bell', isMuted ? tr(`${t.box} 的通知已关，点一下打开`, `${t.box} is muted; press to unmute`) : tr(`不再通知 ${t.box} 的动静`, `Mute ${t.box}`), () => act.mute(place))}</Box></Box>}
          {t.box && !Svg && <Button key={`mute-${place}`} plain dimColor onPress={() => { void act.mute(place) }}>{isMuted ? tr('已静音', 'Muted') : tr('静音', 'Mute')}</Button>}
          {rest.length > 0 && IconButton(`fold-${fold}-icon`, isOpen ? 'down' : 'right', isOpen ? tr('收起', 'Fold') : tr('展开', 'Unfold'), () => act.fold(fold))}
        </Box>
        {isOpen && rest.slice(0, HISTORY).map(e => (
          <Box columnGap="sm" width="100%" paddingLeft={2.5}>
            <Box width={6} flexShrink={0}><Text dimColor mono size="caption" tabular>{hhmm(e.at)}</Text></Box>
            <Text size="footnote" dimColor={!isTrouble(e.level)} color={isTrouble(e.level) ? KEY[e.level] : undefined}>{e.text}</Text>
          </Box>
        ))}
      </Box>
    )
  }

  const Drawer = (host: string, threads: Thread[], isFirst: boolean) => {
    const fold = `events-${host}`
    const latest = threads[0]!.events[0]!.at
    const levels = threads.map(levelOf)
    const worst: Level = levels.includes('bad') ? 'bad' : levels.includes('warn') ? 'warn' : 'good'
    // Open from the start where something went wrong lately, or where it is the only one; a press turns that round.
    const isOpen = (isFirst && (v.now - latest < RECENT_MS || hosts.length === 1)) !== v.folds.has(fold)
    const errors = threads.filter(t => t.incident)
    // Containers that are gone are history: one line for all of them, open on a press.
    const isGone = (t: Thread) => !t.incident && t.box !== '' && kindOf(t.events[0]!) === 'deleted'
    const others = threads.filter(t => !t.incident && !isGone(t))
    const gone = threads.filter(isGone)
    const goneFold = `events-${host}-gone`
    const trouble = levels.filter(isTrouble).length
    const good = threads.filter(t => levelOf(t) === 'good' && t.incident).length
    return (
      <Box flexDirection="column" width="100%" {...SURFACE} paddingX="md" paddingY="sm" rowGap="sm">
        <Box columnGap="sm" alignItems="center" width="100%">
          {Svg ? <Svg source={dottedSvg('server', 26, false, COLOR[worst], v.now)} width={34} height={34} alt="" /> : Dot(worst)}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Box columnGap="xs" alignItems="center"><Button key={`fold-${fold}`} plain onPress={() => act.fold(fold)}><Text weight="semibold">{host}</Text></Button>{IconButton(`fold-${fold}-icon`, isOpen ? 'down' : 'right', isOpen ? tr('收起', 'Fold') : tr('展开', 'Unfold'), () => act.fold(fold))}</Box>
            <Box paddingLeft={inset}><Text size="footnote" dimColor>{[trouble > 0 ? tr(`${trouble} 件要留意`, `${trouble} to watch`) : '', good > 0 ? tr(`${good} 件修好`, `${good} fixed`) : '', tr(`${threads.length} 项`, `${threads.length} item${threads.length === 1 ? '' : 's'}`)].filter(Boolean).join(' · ')}</Text></Box>
          </Box>
          <Text dimColor size="caption" tabular>{when(latest)}</Text>
        </Box>
        {isOpen && errors.length > 0 && <Text dimColor size="caption" weight="semibold">{tr('异常和修复', 'Errors and fixes')}</Text>}
        {isOpen && errors.map(ErrorLine)}
        {isOpen && others.length + gone.length > 0 && <Text dimColor size="caption" weight="semibold">{tr('容器和服务器', 'Containers and the server')}</Text>}
        {isOpen && others.map(t => OtherLine(host, t))}
        {isOpen && gone.length > 0 && Disclosure(`fold-${goneFold}`, v.folds.has(goneFold), tr(`已删除的容器 ${gone.length} 个`, `${gone.length} removed container${gone.length === 1 ? '' : 's'}`), () => act.fold(goneFold), true)}
        {isOpen && v.folds.has(goneFold) && gone.map(t => OtherLine(host, t))}
      </Box>
    )
  }

  const todays = v.events.filter(e => new Date(e.at).toDateString() === new Date(v.now).toDateString())
  const bad = todays.filter(e => isTrouble(e.level)).length
  return [
    <Box columnGap="md" alignItems="center" width="100%">
      <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" dimColor>{tr(`今天 ${todays.length} 条`, `${todays.length} today`)}{bad > 0 ? <Text color="error">{tr(`，${bad} 条要留意`, `, ${bad} to watch`)}</Text> : ''}</Text></Box>
      {IconButton('fold-events-trouble-icon', 'filter', onlyTrouble ? tr('看全部', 'Show all') : tr('只看要留意的', 'Only what needs a look'), () => act.fold('events-trouble'), onlyTrouble ? '#3b8cf5' : undefined)}
      <Button key="fold-events-trouble" label={onlyTrouble ? tr('正在只看要留意的，点一下看全部', 'Showing only what needs a look; press for all') : tr('只看要留意的', 'Only what needs a look')} plain dimColor={!onlyTrouble} onPress={() => act.fold('events-trouble')}><Text color={onlyTrouble ? 'suggestion' : undefined}>{tr('只看要留意', 'Needs a look')}</Text></Button>
      {IconButton('quiet-icon', v.isQuiet ? 'quiet' : 'bell', v.isQuiet ? tr('通知已关', 'Notifications off') : tr('通知已开', 'Notifications on'), () => act.quiet())}
      <Button key="quiet" label={v.isQuiet ? tr('通知已关，点一下打开', 'Notifications off; press to turn on') : tr('通知已开，点一下关闭', 'Notifications on; press to turn off')} plain dimColor={v.isQuiet} onPress={() => { void act.quiet() }}>{v.isQuiet ? tr('通知：关', 'Notify: off') : tr('通知：开', 'Notify: on')}</Button>
    </Box>,
    ...(hosts.length === 0 ? [<Box flexDirection="column" alignItems="center" rowGap="sm" paddingY="xl" width="100%">{Svg && <Svg source={doneSvg(56, false)} width={56} height={56} alt="" />}<Text weight="semibold">{onlyTrouble ? tr('最近三天没有要留意的', 'Nothing needed a look in three days') : tr('最近三天没有动静', 'Quiet for three days')}</Text><Text dimColor size="footnote">{tr('服务器出问题、修复有进展时都会记在这里', 'Server trouble and fixes on their way show up here')}</Text></Box>] : hosts.map((h, n) => Drawer(h.host, h.threads, n === 0))),
  ]
}

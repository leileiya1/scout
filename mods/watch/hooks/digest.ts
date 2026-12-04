// Once a day, in the morning: the last day in one notification, with what was not worth one of its own.
import type { EngineInterface } from 'claude-code'
import { readText, writeText } from './around'
import type { Event } from './events'
import { standing, type Incident } from './incidents'

const DAY_MS = 24 * 60 * 60_000
const FROM_HOUR = 9

// What the last day came to, in a sentence or two.
export function digestOf(events: readonly Event[], incidents: readonly Incident[], now: number): string {
  const day = events.filter(e => now - e.at < DAY_MS)
  const found = incidents.filter(i => now - Date.parse(i.firstAt) < DAY_MS)
  const fixed = found.filter(i => i.pr?.state === 'merged' && i.undo?.state !== 'merged').length
  const yours = incidents.filter(i => standing(i) === 'yours').length
  const trouble = day.filter(e => e.incident === null && e.level === 'bad').length
  const later = day.filter(e => e.text.startsWith('磁盘按现在的速度')).map(e => `${e.host} ${e.text}`).at(-1)
  const parts = [
    found.length > 0 ? `${found.length} 个新问题${fixed > 0 ? `，修好 ${fixed} 个` : ''}` : '',
    yours > 0 ? `${yours} 个等你处理` : '',
    trouble > 0 ? `服务器出了 ${trouble} 次状况` : '',
    later ?? '',
  ].filter(Boolean)
  return parts.length > 0 ? `过去一天：${parts.join('；')}` : '过去一天一切正常'
}

// Said once a day by whichever window listens, from nine in the morning, from the day after Scout first ran; the day is
// kept in a file, so a new window does not say it again.
export async function sendDigest($: EngineInterface, home: string, events: readonly Event[], incidents: readonly Incident[], now: number, isQuiet: boolean) {
  const d = new Date(now)
  const today = d.toDateString()
  const last = await readText($, `${home}/digest`)
  if (last === today || (last !== null && d.getHours() < FROM_HOUR)) return
  await writeText($, home, 'digest', today)
  // The first day has no day before it to sum up.
  if (last !== null && !isQuiet) await $.ui.notify(digestOf(events, incidents, now), { title: 'Scout 日报', key: 'digest' }).catch(() => null)
}

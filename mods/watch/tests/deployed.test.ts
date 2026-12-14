// 线上跑的版本和要修的代码不一样时：给 Claude 看线上那一版，新代码已修好就说重新部署；不知道版本时说出来。
import { expect, test } from 'claude-code/testing'
import { begin, configText, hello, HOME, log, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'
import { watchScript } from '../hooks/targets'
import { unknownSays } from '../hooks/versions'
import { look, stepsOf } from '../hooks/view'

setLang('zh')

const one = { [`${HOME}/config.json`]: configText([target()]) }
// 线上那一版的 shop/cart.py：第 5 行是出错的那行。
const OLD = ['def average_price(items):', '    total = sum(i.price for i in items)', '    count = len(items)', '    # 空购物车', '    return total // count'].join('\n')
const schemaOf = (argv: readonly string[]) => argv[argv.indexOf('--json-schema') + 1]!
// 线上跑的提交 0dd1234 不是主分支最新的 abc1234fffff；出错的文件此后改过（diff --quiet 返回 1）。
const older = { files: one, shown: OLD, fails: (a: readonly string[]) => a.includes('--quiet'), ssh: { 'web-1': [[hello('shop-a', '0dd1234') + log(1, trace(5))]] } }

test('the running version is older and its file changed since: Claude reads that version around the line, and what changed', async ($, on) => {
  const w = world(on, older)
  await $.session.start(begin)
  await w.clock.advance(1000)
  const { input, argv } = w.claude[0]!
  expect(w.git.some(g => g.endsWith(' show 0dd1234:shop/cart.py'))).toBe(true)
  expect(input).toContain('<running-version file="shop/cart.py">')
  expect(input).toContain('>5:     return total // count')
  expect(input).toContain(' 1: def average_price(items):')
  expect(input).toContain('<changed-since file="shop/cart.py">\ndiff --git a/shop/cart.py')
  expect(input).toContain('answer fixed_since')
  expect(schemaOf(argv)).toContain('fixed_since')
})

test('fixed in newer code: nothing is changed or pushed, and it says a release brings it', async ($, on) => {
  const w = world(on, { ...older, answer: { outcome: 'fixed_since', summary: '主分支 3 天前已处理空购物车，部署新版本即可', title: '空购物车打开页面会报错' } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const [i] = w.state().incidents
  expect(i).toMatchObject({ status: 'analysed', isFixedSince: true, note: '主分支 3 天前已处理空购物车，部署新版本即可' })
  expect(w.git.some(g => g.includes(' push '))).toBe(false)
  expect(look(i).says).toBe('新代码已修好，重新部署就行')
  expect(stepsOf(i)[1]!.label).toBe('已修在新版')
})

test('the same version as the code: no fixed_since to choose, and one said anyway is plain advice', async ($, on) => {
  const w = world(on, { files: one, answer: { outcome: 'fixed_since', summary: '看起来已经修好了' }, ssh: { 'web-1': [[hello() + log(1, trace(5))]] } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(schemaOf(w.claude[0]!.argv)).not.toContain('fixed_since')
  expect(w.claude[0]!.input).toContain('Running version: the same as this code')
  expect(w.claude[0]!.input).not.toContain('<running-version')
  const [i] = w.state().incidents
  expect(i).toMatchObject({ status: 'analysed', isFixedSince: false })
  expect(look(i).says).toBe('看建议')
})

test('an older version whose failing file is the same: no code shown, fixed_since still allowed', async ($, on) => {
  const w = world(on, { files: one, ssh: { 'web-1': [[hello('shop-a', '0dd1234') + log(1, trace(5))]] } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(w.claude[0]!.input).toContain('an earlier one than this code, but the file that failed is the same')
  expect(w.claude[0]!.input).not.toContain('<running-version')
  expect(schemaOf(w.claude[0]!.argv)).toContain('fixed_since')
})

test('an unknown version: Claude is told the line may have moved, and the error says how to make it known', async ($, on) => {
  const w = world(on, { files: one, ssh: { 'web-1': [[hello('shop-a', '') + log(1, trace(5))]] } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(w.claude[0]!.input).toContain('Running version: unknown, so the place may not be where the error is')
  const [i] = w.state().incidents
  const box = (source?: object) => [{ host: 'web-1', boxes: [{ name: 'shop-a', ...(source ? { source } : {}) }] }] as never
  expect(unknownSays(i, box())).toBe('不知道线上跑的是哪个版本，行号可能和最新代码对不上。给镜像加上 org.opencontainers.image.revision 标签，就能对上')
  expect(unknownSays(i, box({ kind: 'service', ref: 'shop.service' }))).toContain('让服务的工作目录是一个 git 仓库')
  expect(unknownSays(i, box({ kind: 'file', ref: '/var/log/shop.log' }))).toBe('不知道线上跑的是哪个版本，行号可能和最新代码对不上')
  expect(unknownSays({ ...i, finding: { ...i.finding, commit: 'abc1234' } }, box())).toBeNull()
})

test('a service says which commit it runs, from the .git of its folder, read without running git', () => {
  const script = watchScript([target({ container: 'api', source: { kind: 'service', ref: 'api.service' } }) as never], {})
  expect(script).toContain('echo "$n @$(date -u +%Y-%m-%dT%H:%M:%S.%NZ) $(commit_of "$u")"')
  const fn = /commit_of\(\) \{[\s\S]*?\n\}/.exec(script)![0]
  expect(fn).toContain('*..*|*[!A-Za-z0-9._/-]*) return')
  expect(fn).not.toMatch(/\bgit (rev-parse|log|show)/)
})

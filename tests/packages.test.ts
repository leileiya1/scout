// A project's installed packages: copied into the clone from the person's checkout, anew for each run, never committed.
import { expect, test } from 'claude-code/testing'
import { begin, configText, hello, HOME, log, target, trace, world } from './world'

const shop = (over: object) => ({ files: { [`${HOME}/config.json`]: configText([target({ test: 'npm test' })], { lang: 'en' }) }, ssh: { 'web-1': [[hello() + log(1, trace(5))]] }, ...over })
const work = `${HOME}/work/1`

test('each folder of packages is copied before Claude starts and again before each run of the tests', async ($, on) => {
  const w = world(on, shop({ tracked: ['package.json', 'apps/web/package.json', 'apps/docs/package.json', 'kept/package.json', 'kept/node_modules/x.js', 'shop/cart.py'], installed: ['node_modules', 'apps/web/node_modules', 'kept/node_modules'] }))
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const round = ['node_modules', 'apps/web/node_modules'].flatMap(p => [`/bin/rm -rf ${work}/${p}`, `/bin/cp -c -R /code/shop/${p} ${work}/${p}`])
  expect(w.supplied.map(s => s.what)).toEqual([...round, ...round, ...round])
  // For Claude; then with what is committed, and with the old code.
  expect(w.supplied.map(s => [s.claudes, s.runs].join())).toEqual([...Array(4).fill('0,0'), ...Array(4).fill('1,0'), ...Array(4).fill('1,1')])
  expect(w.git.filter(g => g.endsWith('clean -ffdxq'))).toHaveLength(2)
  expect(w.files.get(`${HOME}/git/1/info/exclude`)).toBe('node_modules\n')
  expect(w.state().incidents[0]).toMatchObject({ status: 'pushed', proof: 'proven' })
})

test('tests that fail for want of packages say what to do about it', async ($, on) => {
  const w = world(on, shop({ tracked: ['package.json'], tests: [false, false] }))
  await $.session.start(begin)
  await w.clock.advance(60_000)
  expect(w.supplied).toEqual([])
  expect(w.state().incidents[0].status).toBe('failed')
  expect(w.state().incidents[0].note).toContain('There is no node_modules in /code/shop: install the packages there once, then press Fix again.')
})

test('the tests get this machine to talk to, and nothing beyond it', async ($, on) => {
  const w = world(on, shop({}))
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const profile = w.sandboxed[0]![2]!
  expect(profile).toContain('(deny default)')
  expect(profile.match(/\(allow network-outbound[^\n]*?\)\)/g)).toEqual(['(allow network-outbound (remote ip "localhost:*"))'])
  expect(profile.match(/\(allow network-inbound[^\n]*?\)\)/g)).toEqual(['(allow network-inbound (local ip "localhost:*"))'])
})

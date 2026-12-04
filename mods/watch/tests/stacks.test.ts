// Errors in Node.js, Java and Go are found as Python's are: the first frame in the service's own code.
import { expect, test } from 'claude-code/testing'
import { createReader } from '../hooks/log'
import { at } from './world'

const feed = (root: string, lines: string[], end?: string) => {
  const r = createReader(root, undefined)
  r.read('@' + at(0) + ' abc1234')
  const found = lines.map((l, n) => r.read(`${at(n + 1)} ${l}`)).filter(Boolean)
  if (end) found.push(r.read(end))
  return found.filter(Boolean)
}

test('Node.js: the first frame of the service, not node_modules nor node itself', () => {
  expect(feed('/app', [
    'TypeError: Cannot read properties of undefined (reading \'total\')',
    '    at sum (/app/node_modules/lodash/sum.js:5:3)',
    '    at average (/app/src/cart.js:12:15)',
    '    at async handler (/app/src/index.js:3:1)',
    '    at node:internal/process/task_queues:95:5',
  ])).toMatchObject([{ kind: 'crash', error: 'TypeError', file: 'src/cart.js', line: 12, commit: 'abc1234' }])
  expect(feed('/srv', ['Error: boom', '    at Object.<anonymous> (file:///srv/app.mjs:7:9)'])).toMatchObject([{ error: 'Error', file: 'app.mjs', line: 7 }])
})

test('Java: the first frame outside the libraries, its file by its package', () => {
  expect(feed('/app', [
    'Exception in thread "main" java.lang.NullPointerException: Cannot invoke "String.length()"',
    '\tat java.base/java.util.Objects.requireNonNull(Objects.java:233)',
    '\tat org.springframework.web.Handler.handle(Handler.java:10)',
    '\tat jdk.internal.reflect.NativeMethodAccessorImpl.invoke0(Native Method)',
    '\tat app//com.acme.shop.Cart.total(Cart.java:42) ~[classes/:na]',
    '\tat com.acme.shop.App.main(App.java:10)',
    '\t... 3 more',
  ])).toMatchObject([{ error: 'NullPointerException', file: 'com/acme/shop/Cart.java', line: 42 }])
})

test('Go: a panic, at the first frame under the service\'s folder', () => {
  expect(feed('/app', [
    'panic: runtime error: index out of range [3] with length 3',
    '',
    'goroutine 1 [running]:',
    'main.handler(...)',
    '\t/usr/local/go/src/net/http/server.go:2136 +0x29',
    '\t/app/main.go:42 +0x1d',
    'main.main()',
    '\t/app/main.go:12 +0x25',
  ])).toMatchObject([{ error: 'runtime.Error', file: 'main.go', line: 42 }])
})

test('a trace with no frame of the service\'s own, or a lone error line, is not a finding', () => {
  expect(feed('/app', ['TypeError: x', '    at sum (/app/node_modules/lodash/sum.js:5:3)', 'next request'])).toEqual([])
  expect(feed('/app', ['ValueError: bad input from a form', 'GET /health 200'])).toEqual([])
  expect(feed('/app', ['java.lang.IllegalStateException: x', '\tat org.apache.catalina.Valve.invoke(Valve.java:1)'])).toEqual([])
})

test('the stop right after a trace is that trace, not a second problem', () => {
  const found = feed('/app', ['TypeError: x', '    at f (/app/a.js:1:1)', '    at g (/app/b.js:2:1)'], '!exited 1 false 2026-12-04T10:00:05.123Z')
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ kind: 'crash', file: 'a.js' })
})

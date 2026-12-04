// Errors in Node.js, Java and Go, as small services printed them in containers on a real server; shortened.
import { expect, test } from 'claude-code/testing'
import { locate } from '../hooks/fix'
import { createReader } from '../hooks/log'
import { at } from './world'

const trap = (root: string) => {
  const r = createReader(root, undefined)
  r.read('@' + at(0) + ' abc1234')
  let n = 0
  const say = (f: ReturnType<typeof r.read>) => (f ? [f.kind === 'crash' ? `${f.error} ${f.file}:${f.line}` : `exit ${f.code}`] : [])
  return { feed: (text: string) => text.split('\n').flatMap(l => say(r.read(`${at(++n)} ${l}`))), rest: () => [...say(r.beat()), ...say(r.beat())], stop: (code: number, oom = false, second = '01') => say(r.read(`!exited ${code} ${oom} 2026-12-04T10:00:${second}.5Z`)), cursor: r.cursor }
}

test('Node.js: alone, after words of its own, with a long message, and past frames that have no file', () => {
  const t = trap('/app')
  expect(t.feed(`TypeError: Cannot read properties of undefined (reading 'name')
    at cheapest (/app/src/cart.js:8:20)
    at /cheapest (/app/src/server.js:9:28)
    at Server.emit (node:events:519:28)
request failed: TypeError: Cannot read properties of undefined (reading 'trim')
    at greeting (/app/src/receipt.js:3:38)
    at Server.emit (node:events:519:28)
SyntaxError: Unexpected token 'h', "hello" is not valid JSON
    at JSON.parse (<anonymous>)
    at load (/app/node_modules/kit/load.js:4:9)
    at settings (/app/src/settings.js:11:15)
Error [ERR_X]: one
two

three
    at async save (file:///app/src/save.mjs:7:3) {
  code: 'ERR_X'
}`)).toEqual(['TypeError src/cart.js:8', 'TypeError src/receipt.js:3', 'SyntaxError src/settings.js:11', 'Error src/save.mjs:7'])
})

test('Node.js: what it says after an uncaught error, and its stop, are no second problem; out of memory is', () => {
  const crash = `/app/src/receipt.js:3
  return customer.name.trim()
                       ^

TypeError: Cannot read properties of undefined (reading 'trim')
    at greeting (/app/src/receipt.js:3:38)
    at process.processTimers (node:internal/timers:523:7)

Node.js v22.21.1`
  const t = trap('/app')
  expect(t.feed(crash)).toEqual(['TypeError src/receipt.js:3'])
  expect(t.stop(1)).toEqual([])
  const u = trap('/app')
  u.feed(crash)
  expect(u.stop(137, true)).toEqual(['exit 137'])
  const later = trap('/app')
  later.feed(crash)
  expect(later.stop(1, false, '30')).toEqual(['exit 1'])
})

const WRAPPED = `SEVERE: request failed
java.lang.IllegalStateException: could not answer
	at com.acme.shop.Server.handle(Server.java:35)
	at jdk.httpserver/com.sun.net.httpserver.Filter$Chain.doFilter(Filter.java:98)
	at java.base/java.lang.Thread.run(Thread.java:1583)
Caused by: java.util.NoSuchElementException: No value present
	at java.base/java.util.Optional.get(Optional.java:143)
	at com.acme.shop.Cart.cheapest(Cart.java:17)
	at com.acme.shop.Server.answer(Server.java:21)
	... 9 more`

test('Java: the cause, not what it was wrapped in; told once nothing more comes', () => {
  const t = trap('/app')
  expect(t.feed(WRAPPED)).toEqual([])
  expect(t.rest()).toEqual(['NoSuchElementException com/acme/shop/Cart.java:17'])
  expect(t.rest()).toEqual([])
  // Or at the next line, or when it stops.
  expect(t.feed(WRAPPED + '\n')).toEqual(['NoSuchElementException com/acme/shop/Cart.java:17'])
  t.feed(`Exception in thread "main" java.lang.ArithmeticException: / by zero
	at org.springframework.web.Handler.handle(Handler.java:10) ~[spring-web.jar:6.1]
	at app//com.acme.shop.Cart.averagePrice(Cart.java:21) ~[classes/:na]`)
  expect(t.stop(1)).toEqual(['ArithmeticException com/acme/shop/Cart.java:21'])
})

const served = (where: string, go: string) => `2026/12/04 23:24:57 http: panic serving 127.0.0.1:51642: runtime error: index out of range [0] with length 0
goroutine 17 [running]:
net/http.(*conn).serve.func1()
	${go}net/http/server.go:1963 +0xbb
main.recovering.func1()
	${where}main.go:60 +0x33
panic({0x93d058?, 0x26ce88930018?})
	${go}runtime/panic.go:859 +0x125
example.com/shop/cart.Cheapest({0x0?, 0x0?, 0x0?})
	${where}cart/cart.go:35 +0xef
main.main.func3({0x94fcd0, 0x26ce88938000}, 0x0?)
	${where}main.go:17 +0x27
created by net/http.(*Server).Serve in goroutine 1
	${go}net/http/server.go:3608 +0x4fd`

test('Go: where it broke, not who caught it; built elsewhere, or with the paths trimmed', () => {
  expect(trap('/src').feed(served('/src/', '/usr/local/go/src/'))).toEqual(['runtime.Error cart/cart.go:35'])
  expect(trap('/app').feed(served('/build/', '/usr/local/go/src/'))).toEqual(['runtime.Error build/cart/cart.go:35'])
  expect(trap('/app').feed(served('example.com/shop/', ''))).toEqual(['runtime.Error example.com/shop/cart/cart.go:35'])
})

test('Go: a panic nobody caught, with its signal line, and its stop', () => {
  const t = trap('/src')
  expect(t.feed(`panic: runtime error: invalid memory address or nil pointer dereference
[signal SIGSEGV: segmentation violation code=0x1 addr=0x0 pc=0x628aa8]

goroutine 21 [running]:
example.com/shop/cart.Destination(...)
	/src/cart/cart.go:40
created by main.main.func5 in goroutine 19
	/src/main.go:24 +0x8f`)).toEqual(['runtime.Error cart/cart.go:40'])
  expect(t.stop(2)).toEqual([])
})

test('only library frames, or an error line without a trace, is nothing; the reading position does not wait for it for ever', () => {
  const t = trap('/app')
  expect(t.feed(`TypeError: x
    at sum (/app/node_modules/lodash/sum.js:5:3)
ValueError: bad input from a form
GET /health 200
java.lang.IllegalStateException: x
	at org.apache.catalina.Valve.invoke(Valve.java:1)
Error: 3 retries left
${Array(40).fill('GET /health 200').join('\n')}`)).toEqual([])
  expect(t.rest()).toEqual([])
  expect(t.cursor().since).toBe(at(47))
})

test('the file a trace means is found in the repository', () => {
  const files = ['go.mod', 'main.go', 'cart/cart.go', 'src/main/java/com/acme/shop/Cart.java', 'a/index.js', 'b/index.js', 'src/receipt.ts']
  expect(['cart/cart.go', 'example.com/shop/cart/cart.go', 'build/main.go', 'com/acme/shop/Cart.java', 'dist/index.js', 'dist/receipt.js'].map(f => locate(files, f)))
    .toEqual(['cart/cart.go', 'cart/cart.go', 'main.go', 'src/main/java/com/acme/shop/Cart.java', 'dist/index.js', 'dist/receipt.js'])
})

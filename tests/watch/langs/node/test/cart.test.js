const test = require('node:test')
const assert = require('node:assert')
const { total, cheapest } = require('../src/cart')

test('the total counts quantities', () => assert.strictEqual(total([{ price: 3, quantity: 2 }]), 6))
test('the cheapest is named', () => assert.strictEqual(cheapest([{ name: 'pen', price: 1 }, { name: 'book', price: 9 }]), 'pen'))

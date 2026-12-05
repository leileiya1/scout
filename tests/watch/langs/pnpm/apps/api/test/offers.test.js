import { expect, test } from 'vitest'
import { line } from '../src/offers.js'

test('a product with offers', () => {
  expect(line({ name: 'pen', full: 10, offers: [{ price: 9 }, { price: 5 }] })).toBe('pen: 5, 50% off')
})

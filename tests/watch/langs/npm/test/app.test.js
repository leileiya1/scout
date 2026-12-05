import request from 'supertest'
import { expect, test } from 'vitest'
import { app } from '../src/app.js'

test('the total counts quantities', async () => {
  const answer = await request(app).post('/total').send({ items: [{ name: 'pen', price: 3, quantity: 2 }] })
  expect(answer.body).toEqual({ total: 6 })
})

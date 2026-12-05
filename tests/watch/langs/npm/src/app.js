import express from 'express'
import { cheapest, total } from './cart.js'

export const app = express()
app.use(express.json())
app.post('/total', (request, response) => { response.json({ total: total(request.body.items) }) })
// Nothing cheapest in an empty cart: null.
app.post('/cheapest', (request, response) => { response.json({ name: cheapest(request.body.items) }) })

const http = require('node:http')
const { total, cheapest } = require('./cart')
const { greeting } = require('./receipt')

const routes = {
  '/health': async () => 'ok',
  '/total': async () => total([{ price: 3, quantity: 2 }]),
  // An empty cart.
  '/cheapest': async () => cheapest([]),
  // A guest has no name.
  '/receipt': async () => greeting({ id: 7 }),
  // Thrown where nobody catches it: the process goes down.
  '/later': async () => { setTimeout(() => greeting({ id: 8 }), 10); return 'queued' },
}

http.createServer(async (request, response) => {
  try {
    response.end(String(await routes[request.url]()))
  } catch (error) {
    // Both ways people log one: alone, and after words of their own.
    if (request.url === '/receipt') console.error('request failed:', error)
    else console.error(error)
    response.statusCode = 500
    response.end('error')
  }
}).listen(8080, '127.0.0.1', () => console.log('listening'))

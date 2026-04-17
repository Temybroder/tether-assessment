'use strict'

// This is our Main entry point. Each running instance of this file is one exchange node.
// Usage: node src/node.js <port>
// examples is:  node src/node.js 3001

const { LamportClock, makeEventId, makeOrderId, freezeEvent } = require('./utils')
const { EventLog }  = require('./eventLog')
const { Orderbook } = require('./orderbook')
const { P2PLayer }  = require('./p2p')

const port   = parseInt(process.argv[2], 10)
if (!port || isNaN(port)) {
  console.error('Usage: node src/node.js <port>')
  process.exit(1)
}

// nodeId is just the port - short and readable in logs
const nodeId = String(port)

const clock =  new LamportClock()
const eventLog = new EventLog(nodeId)
const book  = new Orderbook(nodeId)

// -- event handling ----------------------------------------------------------

function applyEvent(event) {
  // Update lamport clock on every receive
  clock.update(event.lamportTime)

  const isNew = eventLog.add(event)
  if (!isNew) return  // already processed

// rebuild orderbook from full sorted log
// simple full replay - correct and deterministic
  book.rebuild(eventLog.getSorted())

  console.log(`[Node:${nodeId}] applied event ${event.id} type=${event.type}  logSize=${eventLog.size()}`)
  book.print()
 }

  function onSyncRequest(sinceTime) {
    return eventLog.since(sinceTime)
  }

// --the  P2P layer -

const p2p = new P2PLayer(
  nodeId,
  port,
  (event) => {
  // this is a received event from a peer
    applyEvent(event)
  },
  (sinceTime) => onSyncRequest(sinceTime)
)

// -the order submission ---

   function submitOrder(side, price, quantity) {
  const t = clock.tick()
  const orderId = makeOrderId(nodeId, t)
  const eventId = makeEventId(nodeId, t)

  const event = freezeEvent({
    id: eventId,
    type:  'NEW_ORDER',
    lamportTime: t,
    nodeId: nodeId,
    payload: {
      orderId,
       side,
      price:    Number(price),
      quantity: Number(quantity)
      }
  })

  // apply locally first
  applyEvent(event)

  // then broadcast to peers
  p2p.broadcast(event)

  return event
 }

// --periodic sync 
// Every 5 seconds ask the network for events we might have missed.
// This handles late-joining nodes and dropped messages.

let lastSyncedAt = 0

function runSync() {
 p2p.requestSync(lastSyncedAt, (err, events) => {
    
if (err || !events || events.length === 0) return

    let applied = 0
  for (const evt of events) {
    const wasNew = eventLog.has(evt.id) === false
    applyEvent(evt)
      if (wasNew) applied++
     }

  if (applied > 0) {
      
    console.log(`[Node:${nodeId}] sync pulled ${applied} new events`)
    }

    // advance our sync cursor to the highest lamport time we know
    const sorted = eventLog.getSorted()
    if (sorted.length > 0) {
      lastSyncedAt = sorted[sorted.length - 1].lamportTime
    }
    })
}

// -- we wnat to simulate demo order here  -
// Each node will place a few random orders after startup to demo the system.
// In a real exchange, orders would come from a client API / CLI.

const SIDES = ['buy', 'sell']

function randomOrder() {
  const side  = SIDES[Math.floor(Math.random() * 2)]
  
  // keep prices in a narrow band so matches are likely
  const price    = 95 + Math.floor(Math.random() * 11)   // 95-105
  const quantity = 1  + Math.floor(Math.random() * 10)   // 1-10
  return { side, price, quantity }
}

// stagger startup so nodes don't all submit at exactly the same millisecond
const startupDelay = 2000 + (port % 100) * 200   // for example. 3001->2200ms, 3002->2400ms

async function main() {
  await p2p.start()

  // periodic sync - every 5s
 setInterval(runSync, 5000)

  // submit a burst of demo orders after startup
 setTimeout(() => {
  const numOrders = 3 + Math.floor(Math.random() * 4)  // 3-6 orders per node
  
  console.log(`[Node:${nodeId}] submitting ${numOrders} demo orders`)

    for (let i = 0; i < numOrders; i++) {
  // small stagger between orders from same node
    
     setTimeout(() => {
        const { side, price, quantity } = randomOrder()
      console.log(`[Node:${nodeId}] >>> submit order side=${side} price=${price} qty=${quantity}`)
        submitOrder(side, price, quantity)
      }, i * 300)
      }
    
  }, startupDelay)

  // Also accept orders via stdin: "buy 100 5" or "sell 98 3"
  process.stdin.setEncoding('utf8')
   process.stdin.on('data', (raw) => {
    const line = raw.trim()
    if (!line) return

    const parts = line.split(/\s+/)
    if (parts.length < 3) {
     console.log('usage: <buy|sell> <price> <quantity>')
    return
    }

    const [side, priceStr, qtyStr] = parts
    if (side !== 'buy' && side !== 'sell') {
      console.log('side must be buy or sell')
      return
    }
    const price    = parseFloat(priceStr)
    const quantity = parseFloat(qtyStr)
    if (isNaN(price) || isNaN(quantity) || price <= 0 || quantity <= 0) {
      console.log('price and quantity must be positive numbers')
      return
      }

    console.log(`[Node:${nodeId}] >>> manual order side=${side} price=${price} qty=${quantity}`)
    
    submitOrder(side, price, quantity)
    })

  console.log(`[Node:${nodeId}] started. Type orders as: buy <price> <qty>  or  sell <price> <qty>`)
  }

main().catch(err => {
  console.error(`[Node:${nodeId}] fatal:`, err)
  process.exit(1)
  })

process.on('SIGINT', () => {
  console.log(`\n[Node:${nodeId}] shutting down`)
  p2p.stop()
  process.exit(0)
   })

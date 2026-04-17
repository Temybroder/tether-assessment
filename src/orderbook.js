'use strict'

const { match } = require('./matcher')

// this orderbook is a pure projection over an EventLog.
// Call rebuild() with a sorted event list to get current state.
// This is the "deterministic state derivation" piece.

class Orderbook {
  constructor(nodeId) {
    this.nodeId = nodeId
  // current live orders (post-matching)
    this.orders = []
    // trade history
    this.trades = []
   }

  // Recompute entire state from scratch, given the sorted events.
// Although its expensive on huge logs but correct and simple.
  // For the scale of this task, I think this is fine.
  rebuild(sortedEvents) {
  let workingOrders = []
    const allTrades   = []

    for (const evt of sortedEvents) {
      if (evt.type === 'NEW_ORDER') {
        const p = evt.payload
        workingOrders.push({
          orderId: p.orderId,
          side:  p.side,
          price:   p.price,
          quantity:  p.quantity,
          lamportTime: evt.lamportTime,
          nodeId:  evt.nodeId
        })

      // run matcher after every new order - this aproach gives us incremental matching
      // even though its still being deterministic (same events = same result)
     const result = match(workingOrders)
      workingOrders = result.orders
     allTrades.push(...result.trades)

      } else if (evt.type === 'CANCEL_ORDER') {
        workingOrders = workingOrders.filter(o => o.orderId !== evt.payload.orderId)
      }
     }

    this.orders = workingOrders
    this.trades = allTrades
    }

  getBids() {
    return this.orders
    .filter(o => o.side === 'buy')
    .sort((a, b) => b.price - a.price || a.lamportTime - b.lamportTime)
  }

  getAsks() {
    return this.orders
    .filter(o => o.side === 'sell')
    .sort((a, b) => a.price - b.price || a.lamportTime - b.lamportTime)
  }

  // pretty-print for console output
  print() {
    const bids = this.getBids()
    const asks = this.getAsks()

    // console statements to help monitor flow
  console.log('\n--- ORDERBOOK -')
  console.log('ASKS (sell):')
  if (asks.length === 0) console.log('  (empty)')
    asks.slice().reverse().forEach(o => {
      console.log(`  [${o.orderId}] price=${o.price}  qty=${o.quantity}  from=${o.nodeId}  t=${o.lamportTime}`)
    })
  console.log('****START PRINTING***')
    console.log('BIDS (buy):')
    if (bids.length === 0) console.log('  (empty)')
    bids.forEach(o => {
      console.log(`  [${o.orderId}] price=${o.price}  qty=${o.quantity}  from=${o.nodeId}  t=${o.lamportTime}`)
    })
    if (this.trades.length > 0) {
      console.log('\nTRADES:')
      this.trades.forEach(t => {
        console.log(`  buy=${t.buyOrderId} <-> sell=${t.sellOrderId}  price=${t.price}  qty=${t.quantity}`)
      })
    }
    console.log('END THE PRINTING HERE----\n')
  }
  }

module.exports = { Orderbook }

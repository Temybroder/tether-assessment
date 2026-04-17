'use strict'

// This is a pure, deterministic matching engine.
// The idea is that it takes a list of open orders (which are already sorted by price-time priority)
// and returns a new list of orders after matching, along with a list of trades.
//
// Nothing here mutates input arrays - returns new state each time.

// this is the entry format coming in from orderbook.js:
// { orderId, side, price, quantity, lamportTime, nodeId }

function match(openOrders) {
  // kinda a deep copy, so we're working on fresh objects
  let orders = openOrders.map(o => Object.assign({}, o))

  const trades = []

  // keep looping until no more matches possible
  let matched = true
  while (matched) {
  matched = false

  const buys  = orders.filter(o => o.side === 'buy' && o.quantity > 0)
    const sells = orders.filter(o => o.side === 'sell' && o.quantity > 0)

    if (!buys.length || !sells.length) break

  // best buy = highest price; tie-break: lower lamportTime wins (earlier order)
    // then nodeId for full determinism
    buys.sort((a, b) => {

      if (b.price !== a.price) return b.price - a.price
      if (a.lamportTime !== b.lamportTime) return a.lamportTime - b.lamportTime
      return a.nodeId < b.nodeId ? -1 : 1
    })

     // best sell = lowest price; same tie-break logic
  sells.sort((a, b) => {
      if (a.price !== b.price) return a.price - b.price
      if (a.lamportTime !== b.lamportTime) return a.lamportTime - b.lamportTime
      return a.nodeId < b.nodeId ? -1 : 1
    })

  const bestBuy  = buys[0]
    const bestSell = sells[0]

    // no crossing - done
  if (bestBuy.price < bestSell.price) break

    matched = true

  const fillQty = Math.min(bestBuy.quantity, bestSell.quantity)
    // trade price is maker's price (the earlier order by lamport time)
    const tradePrice = bestBuy.lamportTime <= bestSell.lamportTime
      ? bestBuy.price : bestSell.price

    trades.push({
      buyOrderId:  bestBuy.orderId,
      sellOrderId: bestSell.orderId,
      price:       tradePrice,
      quantity:    fillQty
      })

  // find these orders in the working array and reduce qty
  const buyIdx  = orders.findIndex(o => o.orderId === bestBuy.orderId)
    const sellIdx = orders.findIndex(o => o.orderId === bestSell.orderId)
  orders[buyIdx]  = Object.assign({}, orders[buyIdx],  { quantity: orders[buyIdx].quantity  - fillQty })
  orders[sellIdx] = Object.assign({}, orders[sellIdx], { quantity: orders[sellIdx].quantity - fillQty })
  }

  // Here, we strip fully-filled orders
  const remaining = orders.filter(o => o.quantity > 0)

  return { orders: remaining, trades }
  }

module.exports = { match }

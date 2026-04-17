'use strict'

const crypto = require('crypto')

// Lamport clock - each node tracks its own logical time
// incremented on every send/receive
class LamportClock {
  constructor() {
    this.time = 0
  }

  tick() {
    this.time++
    return this.time
  }

  // on receive we update to max(local, received) + 1
  update(receivedTime) {
    this.time = Math.max(this.time, receivedTime) + 1
    return this.time
  }

  now() { return this.time }
}

function makeEventId(nodeId, lamportTime) {
  // deterministic enough for dedup - nodeId + lamport + small random suffix
  const rand = crypto.randomBytes(4).toString('hex')
  return `${nodeId}-${lamportTime}-${rand}`
}

function makeOrderId(nodeId, lamportTime) {
  const rand = crypto.randomBytes(3).toString('hex')
  return `ord-${nodeId}-${lamportTime}-${rand}`
}

// Sort events deterministically: primary key lamportTime, secondary nodeId (lexicographic)
// This guarantees same ordering across all nodes regardless of network delivery order
function sortEvents(events) {
  return events.slice().sort((a, b) => {
    if (a.lamportTime !== b.lamportTime) return a.lamportTime - b.lamportTime
    // tie-break on nodeId - purely lexicographic, stable
    if (a.nodeId < b.nodeId) return -1
    if (a.nodeId > b.nodeId) return 1
    // same nodeId same lamport? shouldn't happen but fall back to id string
    if (a.id < b.id) return -1
    if (a.id > b.id) return 1
    return 0
  })
}

// shallow freeze so event objects can't be accidentally mutated downstream
function freezeEvent(evt) {
  return Object.freeze(Object.assign({}, evt, {
    payload: Object.freeze(Object.assign({}, evt.payload))
  }))
}

module.exports = { LamportClock, makeEventId, makeOrderId, sortEvents, freezeEvent }

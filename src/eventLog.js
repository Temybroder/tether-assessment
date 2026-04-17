'use strict'

const { sortEvents } = require('./utils')

// Per this strategy, the eventLog is the source of truth.
// The orderbook is always a pure derivation of events in this log.
// We don't allo any direct state mutation from outside.

const VALID_TYPES = new Set(['NEW_ORDER', 'CANCEL_ORDER'])

class EventLog {
  constructor(nodeId) {
    this.nodeId = nodeId
  // we are using event.id for O(1) time-complexity dedup check
    this._byId = new Map()
  // sorted list rebuilt when events are added
    // we keep a dirty flag to avoid re-sorting on every read
   this._sorted = []
    this._dirty = false
  }

  // THis block eturns true if the event was new and added, false if duplicate
  add(event) {
  if (!event || !event.id) {
    //I am simply using console.warn for semantic reasons
      console.warn(`[EventLog:${this.nodeId}] received malformed event, ignoring`)
    return false
    }
    if (this._byId.has(event.id)) {
      return false  
    }

    if (!VALID_TYPES.has(event.type)) {
    console.warn(`[EventLog:${this.nodeId}] unknown event type ${event.type}`)
      return false
    }

     this._byId.set(event.id, event)
    this._dirty = true
    return true
  }

  // This will now return deterministically sorted snapshot of all events.
  // Re-sort only when new events were added since last call.
  getSorted() {
  if (this._dirty) {
    this._sorted = sortEvents(Array.from(this._byId.values()))
      this._dirty = false
    }
    return this._sorted
    }

  has(eventId) {
    return this._byId.has(eventId)
  }

  size() {
  return this._byId.size
  }

  // Finally, this returns all events newer than a given lamport time (used for sync)
  since(lamportTime) {
    return this.getSorted().filter(e => e.lamportTime > lamportTime)
  }
}

module.exports = { EventLog }

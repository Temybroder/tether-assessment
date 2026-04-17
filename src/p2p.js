'use strict'

const { PeerRPCServer, PeerRPCClient } = require('grenache-nodejs-http')
const Link = require('grenache-nodejs-link')

const GRAPE_URLS = ['http://127.0.0.1:30001', 'http://127.0.0.1:40001']
 const SERVICE_NAME = 'exchange:event'
  const SYNC_SERVICE = 'exchange:sync'
  const ANNOUNCE_INTERVAL = 1000 
  const BROADCAST_TIMEOUT = 8000

  class P2PLayer {
  constructor(nodeId, port, onEventReceived, onSyncRequest) {
  this.nodeId = nodeId
  this.port = port
   this.onEventReceived = onEventReceived  // this is callback(event)
   this.onSyncRequest   = onSyncRequest    // callback(sinceTime) -> events[]

    // we pick grape based on port parity - this is simple load distribution
  const grapeUrl = GRAPE_URLS[port % 2]
  this.grapeUrl  = grapeUrl

    this.link = new Link({ grape: grapeUrl, requestTimeout: 10000 })
    this.server = null
    this.client = null
    this._announceTimer = null
    this._ready = false
    }

  start() {
    return new Promise((resolve, reject) => {
      this.link.start()

    this.server = new PeerRPCServer(this.link, { timeout: 60000 })
     this.server.init()

      const transport = this.server.transport('server')
     transport.listen(this.port)

      transport.on('request', (rid, key, payload, handler) => {
       this._handleRequest(key, payload, handler)
      })

    this.client = new PeerRPCClient(this.link, {})
      this.client.init()

      // announce both services from this port
      this._announceTimer = setInterval(() => {
      this.link.announce(SERVICE_NAME, this.port, {})
        this.link.announce(SYNC_SERVICE,  this.port, {})
    }, ANNOUNCE_INTERVAL)

      // here, give grape a moment to register before we say we're ready
      setTimeout(() => {
        this._ready = true
        console.log(`[P2P:${this.nodeId}] listening on port ${this.port}, grape=${this.grapeUrl}`)
        resolve()
      }, 1500)
      })
   }

  _handleRequest(key, payload, handler) {
    if (key === SERVICE_NAME) {
      // an incoming event from another node
      if (!payload || !payload.event) {
        handler.reply(new Error('bad payload'), null)
        return
        }
      try {
        this.onEventReceived(payload.event)
        handler.reply(null, { ok: true })
        } catch(e) {
        handler.reply(e.message, null)
        }
    } else if (key === SYNC_SERVICE) {
      // here is peer asking for events since lamportTime
      const since = (payload && payload.since != null) ? payload.since : 0
      try {
        const events = this.onSyncRequest(since)
        handler.reply(null, { events })
      } catch(e) {
        handler.reply(e.message, null)
      }
    } else {
      handler.reply(new Error(`unknown service key: ${key}`), null)
      }
     }

  // broadcast an event to all known peers
  // We fire-and-forget individual sends - if one peer misses it,
  // the periodic sync will catch them up
  broadcast(event) {
    if (!this._ready) return

    this.client.map(
      SERVICE_NAME,
      { event },
      { timeout: BROADCAST_TIMEOUT },
      (err, results) => {
        if (err) {
      // partial failures are expected - peers may not be up yet
        // sync mechanism handles eventual delivery
          if (err.message !== 'ERR_GRAPE_LOOKUP_NOT_FOUND') {
            console.warn(`[P2P:${this.nodeId}] broadcast partial err: ${err.message}`)
          } }
         }
        )
        }

  // here, ask a random peer for events we might have missed since a given lamport time
  requestSync(sinceTime, cb) {
    if (!this._ready) return cb(null, [])

    this.client.request(
    SYNC_SERVICE,
      { since: sinceTime },
      { timeout: BROADCAST_TIMEOUT },
      (err, data) => {
      if (err) {
          // fine - peer might not be up, skip
       return cb(null, [])
        }
        cb(null, data && data.events ? data.events : [])
      }
      )
     }

  stop() {
    if (this._announceTimer) clearInterval(this._announceTimer)
    if (this.link) this.link.stop()
     }
    }

  module.exports = { P2PLayer }

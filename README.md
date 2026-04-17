# Tether — P2P Distributed Exchange
A simplified distributed exchange built on Grenache.  
Each node owns its own orderbook. Orders are distributed as immutable events.  
All nodes independently derive identical state from the same event log.

## Architecture
event arrives ==> EventLog (dedup + store) == sorted by (lamportTime, nodeId)     <- deterministic ordering
==> Orderbook.rebuild(events)  <- pure state derivation
==> matcher.match(openOrders)   <- price-time priority matching


### What I could have easily done; Why not the simpler approach

The obvious first instinct is to just broadcast orderbook state directly; when a node matches a trade, it tells everyone "here's my current orderbook, update yours." That actually works for a happy path demo. The problem is it breaks badly under any real network condition. If two nodes broadcast at the same time, each overwrites the other's state and you get different books on different nodes with no clean way to reconcile. You'd also need to figure out which node's version "wins," which either means a central coordinator (defeats the whole point) or some form of versioning that ends up being more complex than what's here anyway.

I went with the event log approach instead because the problem it solves is simpler to reason about: every node collects the same set of events, sorts them the same way, and runs the same deterministic logic on top. There's no reconciliation step because divergence can't happen in the first place, assuming all events eventually arrive. The pull-sync handles the "eventually" part.

### Key design choices

The biggest thing I wanted to avoid was any kind of shared mutable state. Every action in the system is an immutable event — once created, it never changes. The orderbook at any point is just what you get when you replay all the events in order. That makes the whole thing a lot easier to reason about.

Ordering was the trickiest part to get right. Messages arrive out of order over the network, and if two nodes apply the same events in different sequences you end up with diverged state. The fix is Lamport timestamps — each node maintains a logical clock and every event gets stamped with it. When events share the same timestamp (two nodes submitted at roughly the same moment), the nodeId breaks the tie lexicographically. That's enough to give every node an identical sort order regardless of when messages actually showed up.

Duplicate delivery is handled by keeping a Map of seen event IDs. `EventLog.add()` just ignores anything it's already stored — the operation is idempotent, so re-broadcasting events as a catch-up mechanism is safe.

For eventual consistency there's a pull-sync that runs every 5 seconds. Each node asks a peer for any events it might have missed since its last known Lamport time. This means a node that starts late or briefly goes offline will catch up on its own without needing any special recovery logic.

Each node is fully self-contained. Nothing shared between processes, no central coordinator, no database. If a node crashes and restarts it simply re-announces itself to the DHT and starts receiving events again.

## Setup

bash
 1. install grenache-grape globally
npm i -g grenache-grape

 2. boot two grape DHT nodes
grape --dp 20001 --aph 30001 --bn '127.0.0.1:20002'
grape --dp 20002 --aph 40001 --bn '127.0.0.1:20001'

 3. install dependencies
npm install

 4. start exchange nodes (each in a separate terminal)
node src/node.js 3001
node src/node.js 3002
node src/node.js 3003

## Interacting

Each node accepts manual orders on stdin:
`
buy 100 5      # buy 5 units at price 100
sell 98 3      # sell 3 units at price 98


Each node also auto-submits a few random demo orders after startup so you can see matching in action immediately.

## Event format

{
  id: "3001-4-a1b2c3",    // nodeId-lamportTime-random
  type: "NEW_ORDER",
  lamportTime: 4,
  nodeId:  "3001",
  payload: {
    orderId:  "ord-3001-4-d4e5",
   side:     "buy",
    price:    100,
    quantity: 5
  }
}
********

 File layout

src/
  utils.js      LamportClock, ID generation, deterministic sort
  eventLog.js   Append-only in-memory event store with dedup
  matcher.js    Pure price-time-priority matching engine
  orderbook.js  State projection over event log
  p2p.js        Grenache RPC server + client (broadcast + sync)
  node.js       Entry point — wires everything, handles stdin

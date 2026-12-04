/* Three routing methods: Link State (Dijkstra), Distance Vector (Bellman-Ford) and Flooding. */
(function (N) {
  'use strict';

  N.DEFAULT_LIMIT = 200;
  N.DEFAULT_TTL = 20;

  function result(net, fields) {
    const path = fields.path || [];
    const delivered = Boolean(fields.delivered);
    return {
      delivered,
      path,
      delay: delivered ? N.pathDelay(net, path) : null,
      hops: delivered ? N.pathHops(net, path) : null,
      copies: N.pathHops(net, path),
      stoppedAt: delivered ? null : path[path.length - 1] || null,
      reason: delivered ? null : fields.reason,
    };
  }

  function endpointsDown(net, src, dst) {
    const a = N.getNode(net, src);
    const b = N.getNode(net, dst);
    return !a || !b || !a.up || !b.up;
  }

  /* ---------- Link State ---------- */

  N.dijkstra = (net, src, adj = N.adjacency(net)) => {
    const dist = {};
    const prev = {};
    const open = new Set();
    for (const n of net.nodes) { dist[n.id] = Infinity; prev[n.id] = null; open.add(n.id); }
    const start = N.getNode(net, src);
    if (start && start.up) dist[src] = 0;
    while (open.size) {
      let current = null;
      for (const id of open) if (current === null || dist[id] < dist[current]) current = id;
      if (dist[current] === Infinity) break;
      open.delete(current);
      for (const edge of adj.get(current)) {
        const cost = dist[current] + edge.delay;
        if (open.has(edge.id) && cost < dist[edge.id]) { dist[edge.id] = cost; prev[edge.id] = current; }
      }
    }
    return { dist, prev };
  };

  function trace(prev, src, dst) {
    const path = [dst];
    while (path[0] !== src) path.unshift(prev[path[0]]);
    return path;
  }

  N.linkStateTable = (net, id) => {
    const { dist, prev } = N.dijkstra(net, id);
    return N.routers(net)
      .filter((n) => n.id !== id)
      .map((n) => ({
        dest: n.id,
        cost: dist[n.id],
        nextHop: dist[n.id] === Infinity ? null : trace(prev, id, n.id)[1],
      }));
  };

  N.linkStateRoute = (net, src, dst) => {
    if (endpointsDown(net, src, dst)) return result(net, { path: [src], reason: 'endpoint-down' });
    const { dist, prev } = N.dijkstra(net, src);
    if (dist[dst] === Infinity) return result(net, { path: [src], reason: 'no-route' });
    return result(net, { delivered: true, path: trace(prev, src, dst) });
  };

  // Breadth-first walk of the live component containing `start`.
  function component(adj, start) {
    const depth = new Map([[start, 0]]);
    const queue = [start];
    let ends = 0;
    for (let i = 0; i < queue.length; i++) {
      for (const edge of adj.get(queue[i])) {
        ends++;
        if (!depth.has(edge.id)) { depth.set(edge.id, depth.get(queue[i]) + 1); queue.push(edge.id); }
      }
    }
    return { nodes: queue, depth, links: ends / 2, furthest: depth.get(queue[queue.length - 1]) };
  }
  N.component = component;

  /* Cost of flooding one link state advertisement from each originator.
     The origin sends on every link, everyone else forwards on all links but one: 2E - V + 1. */
  N.linkStateCost = (net, originators) => {
    const adj = N.adjacency(net);
    const ids = originators || net.nodes.filter((n) => n.up).map((n) => n.id);
    let messages = 0;
    let rounds = 0;
    for (const id of ids) {
      const c = component(adj, id);
      if (c.nodes.length < 2) continue;
      messages += 2 * c.links - c.nodes.length + 1;
      rounds = Math.max(rounds, c.furthest);
    }
    return { messages, rounds };
  };

  /* ---------- Distance Vector ---------- */

  N.createDistanceVector = (network, options = {}) => {
    const limit = options.infinity || N.DEFAULT_LIMIT;
    const splitHorizon = Boolean(options.splitHorizon);
    let net = network;
    let adj = new Map();
    const tables = new Map(); // node -> Map(dest -> {cost, nextHop})
    const heard = new Map(); // node -> Map(neighbour -> the vector it last sent us)
    const signatures = new Map();
    const dirty = new Set(); // nodes that still have news to tell their neighbours
    let round = 0;

    function recompute(id) {
      const old = tables.get(id) || new Map();
      const next = new Map();
      let changed = false;
      for (const target of net.nodes) {
        const dest = target.id;
        if (dest === id) continue;
        const before = old.get(dest);
        let cost = Infinity;
        let hop = null;
        for (const edge of adj.get(id)) {
          let via = edge.delay;
          if (edge.id !== dest) {
            const vector = heard.get(id).get(edge.id);
            via += vector && vector.has(dest) ? vector.get(dest) : Infinity;
          }
          // On a tie, keep the current next hop so routes do not flap.
          if (via < cost || (via === cost && before && before.nextHop === edge.id)) { cost = via; hop = edge.id; }
        }
        if (cost >= limit) { cost = limit; hop = null; }
        next.set(dest, { cost, nextHop: hop });
        const wasCost = before ? before.cost : limit;
        const wasHop = before ? before.nextHop : null;
        if (wasCost !== cost || wasHop !== hop) changed = true;
      }
      tables.set(id, next);
      return changed;
    }

    // Tell the protocol that links or nodes changed. Each node only notices its own links.
    function sync(updated) {
      net = updated;
      adj = N.adjacency(net);
      const alive = new Set(net.nodes.filter((n) => n.up).map((n) => n.id));
      for (const id of [...tables.keys()]) {
        if (!alive.has(id)) { tables.delete(id); heard.delete(id); signatures.delete(id); dirty.delete(id); }
      }
      for (const id of alive) {
        if (!heard.has(id)) heard.set(id, new Map());
        const signature = N.signature(adj.get(id));
        if (signatures.get(id) !== signature) {
          const near = new Set(adj.get(id).map((e) => e.id));
          for (const other of [...heard.get(id).keys()]) if (!near.has(other)) heard.get(id).delete(other);
          signatures.set(id, signature);
          dirty.add(id);
        }
      }
      for (const id of alive) if (recompute(id)) dirty.add(id);
    }

    const isConverged = () => [...dirty].every((id) => adj.get(id).length === 0);

    // One synchronous exchange: every node with news sends its vector to every neighbour.
    function step() {
      if (isConverged()) {
        dirty.clear();
        return { round, messages: 0, changed: [], sends: [], converged: true };
      }
      const mail = [];
      for (const from of dirty) {
        for (const edge of adj.get(from)) {
          const vector = new Map();
          for (const [dest, entry] of tables.get(from)) {
            if (entry.cost >= limit || dest === edge.id) continue;
            if (splitHorizon && entry.nextHop === edge.id) continue;
            vector.set(dest, entry.cost);
          }
          mail.push({ from, to: edge.id, linkId: edge.linkId, vector });
        }
      }
      dirty.clear();
      for (const m of mail) heard.get(m.to).set(m.from, m.vector);
      const changed = [];
      for (const id of new Set(mail.map((m) => m.to))) {
        if (recompute(id)) { dirty.add(id); changed.push(id); }
      }
      round++;
      return {
        round,
        messages: mail.length,
        changed,
        sends: mail.map(({ from, to, linkId }) => ({ from, to, linkId })),
        converged: isConverged(),
      };
    }

    function run(max = 10000) {
      let rounds = 0;
      let messages = 0;
      while (!isConverged() && rounds < max) {
        messages += step().messages;
        rounds++;
      }
      return { rounds, messages, converged: isConverged() };
    }

    function table(id) {
      const mine = tables.get(id);
      return N.routers(net)
        .filter((n) => n.id !== id)
        .map((n) => {
          const entry = mine && mine.get(n.id);
          const reachable = entry && entry.cost < limit;
          return { dest: n.id, cost: reachable ? entry.cost : Infinity, nextHop: reachable ? entry.nextHop : null };
        });
    }

    // Forward a packet hop by hop using whatever each node currently believes.
    function route(src, dst) {
      if (endpointsDown(net, src, dst)) return result(net, { path: [src], reason: 'endpoint-down' });
      const path = [src];
      const seen = new Set(path);
      let at = src;
      while (at !== dst) {
        const entry = tables.get(at).get(dst);
        if (!entry || entry.nextHop === null) {
          const real = N.dijkstra(net, at).dist[dst];
          return result(net, { path, reason: real !== Infinity && real >= limit ? 'beyond-limit' : 'no-route' });
        }
        at = entry.nextHop;
        path.push(at);
        if (seen.has(at)) return result(net, { path, reason: 'loop' });
        seen.add(at);
      }
      return result(net, { delivered: true, path });
    }

    // The Bellman-Ford sum a node is working with for one destination, neighbour by neighbour.
    function explain(id, dest) {
      const mine = tables.get(id);
      if (!mine || id === dest) return [];
      const chosen = mine.get(dest) && mine.get(dest).nextHop;
      return adj.get(id).map((edge) => {
        const vector = heard.get(id).get(edge.id);
        const reported = edge.id === dest ? 0 : vector && vector.has(dest) ? vector.get(dest) : Infinity;
        const total = edge.delay + reported;
        return { via: edge.id, delay: edge.delay, reported, total: total < limit ? total : Infinity, chosen: chosen === edge.id };
      });
    }

    sync(network);
    return {
      sync, step, run, table, route, explain, isConverged,
      get round() { return round; },
      limit,
      splitHorizon,
    };
  };

  /* ---------- Flooding ---------- */

  N.flood = (net, src, dst, ttl = N.DEFAULT_TTL) => {
    if (endpointsDown(net, src, dst)) {
      return { ...result(net, { path: [src], reason: 'endpoint-down' }), duplicates: 0, events: [], reached: [] };
    }
    const adj = N.adjacency(net);
    const isBus = (id) => N.getNode(net, id).kind === 'bus';
    const visited = new Map([[src, { from: null, used: 0, time: 0 }]]);
    const pending = [];
    const events = [];
    let expired = false;

    function forward(at, time) {
      const here = visited.get(at);
      for (const edge of adj.get(at)) {
        if (edge.id === here.from) continue;
        const event = { from: at, to: edge.id, linkId: edge.linkId, start: time, end: time + edge.delay,
          used: here.used + (isBus(at) ? 0 : 1), duplicate: false };
        pending.push(event);
      }
    }

    forward(src, 0);
    while (pending.length) {
      let first = 0;
      for (let i = 1; i < pending.length; i++) if (pending[i].end < pending[first].end) first = i;
      const event = pending.splice(first, 1)[0];
      events.push(event);
      if (visited.has(event.to)) { event.duplicate = true; continue; }
      visited.set(event.to, { from: event.from, used: event.used, time: event.end });
      if (event.to === dst) continue;
      if (event.used < ttl || isBus(event.to)) forward(event.to, event.end);
      else if (adj.get(event.to).length > 1) expired = true;
    }

    let path = [src];
    const delivered = visited.has(dst);
    if (delivered) {
      path = [dst];
      while (path[0] !== src) path.unshift(visited.get(path[0]).from);
    }
    const reachable = component(adj, src).depth.has(dst);
    const heard = events.filter((e) => !isBus(e.to));
    return {
      ...result(net, { delivered, path, reason: expired && reachable ? 'ttl' : 'no-route' }),
      copies: heard.length,
      duplicates: heard.filter((e) => e.duplicate).length,
      events,
      reached: [...visited.keys()].filter((id) => !isBus(id)),
    };
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

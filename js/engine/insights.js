/* Explanations: how a route was worked out, and where a network is fragile. */
(function (N) {
  'use strict';

  // Each link of a path with its delay and the time elapsed on arrival.
  N.pathLegs = (net, path) => {
    let total = 0;
    return path.slice(1).map((to, i) => {
      const from = path[i];
      const { delay } = N.findLink(net, from, to);
      total += delay;
      return { from, to, delay, total };
    });
  };

  // Dijkstra replayed one settled node at a time, with every distance it improved.
  N.dijkstraTrace = (net, src) => {
    const start = N.getNode(net, src);
    if (!start || !start.up) return [];
    const adj = N.adjacency(net);
    const dist = new Map(net.nodes.map((n) => [n.id, Infinity]));
    const open = new Set(dist.keys());
    dist.set(src, 0);
    const steps = [];
    while (open.size) {
      let current = null;
      for (const id of open) if (current === null || dist.get(id) < dist.get(current)) current = id;
      if (dist.get(current) === Infinity) break;
      open.delete(current);
      const updates = [];
      for (const edge of adj.get(current)) {
        const cost = dist.get(current) + edge.delay;
        if (open.has(edge.id) && cost < dist.get(edge.id)) {
          updates.push({ node: edge.id, was: dist.get(edge.id), now: cost });
          dist.set(edge.id, cost);
        }
      }
      steps.push({ node: current, dist: dist.get(current), updates });
    }
    return steps;
  };

  // Router pairs that can currently talk, as "a|b" keys.
  function talkingPairs(net) {
    const adj = N.adjacency(net);
    const seen = new Set();
    const pairs = [];
    for (const r of N.routers(net)) {
      if (!r.up || seen.has(r.id)) continue;
      const members = N.component(adj, r.id).nodes.filter((id) => N.getNode(net, id).kind !== 'bus');
      members.forEach((id) => seen.add(id));
      members.forEach((a, i) => members.slice(i + 1).forEach((b) => pairs.push([a, b])));
    }
    return pairs;
  }

  /* Single points of failure. `cut` is how many pairs of other nodes lose contact
     when that one node or link fails. Worst first. */
  N.weakPoints = (net) => {
    const before = talkingPairs(net);
    const lost = (item, ignore) => {
      item.up = false;
      const after = new Set(talkingPairs(net).map(([a, b]) => [a, b].sort().join('|')));
      item.up = true;
      return before.filter(([a, b]) => a !== ignore && b !== ignore && !after.has([a, b].sort().join('|'))).length;
    };
    const worst = (list) => list.filter((x) => x.cut > 0).sort((a, b) => b.cut - a.cut);
    return {
      nodes: worst(net.nodes.filter((n) => n.up).map((n) => ({ id: n.id, cut: lost(n, n.id) }))),
      links: worst(net.links.filter((l) => N.isLinkLive(net, l)).map((l) => ({ id: l.id, cut: lost(l, null) }))),
    };
  };

  // The two connected routers that are furthest apart by delay.
  N.widestPair = (net) => {
    const adj = N.adjacency(net);
    const routers = N.routers(net);
    let widest = null;
    routers.forEach((a, i) => {
      const { dist } = N.dijkstra(net, a.id, adj);
      for (const b of routers.slice(i + 1)) {
        const delay = dist[b.id];
        if (Number.isFinite(delay) && (!widest || delay > widest.delay)) widest = { a: a.id, b: b.id, delay };
      }
    });
    return widest;
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

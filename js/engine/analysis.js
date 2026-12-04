/* Measurements: network health, method-versus-method and topology-versus-topology. */
(function (N) {
  'use strict';

  // Share of router pairs that can still reach each other, as a percentage.
  N.reachability = (net) => {
    const routers = N.routers(net);
    const pairs = (routers.length * (routers.length - 1)) / 2;
    if (!pairs) return 100;
    const adj = N.adjacency(net);
    const seen = new Set();
    let connected = 0;
    for (const r of routers) {
      if (!r.up || seen.has(r.id)) continue;
      const members = N.component(adj, r.id).nodes;
      members.forEach((id) => seen.add(id));
      const count = members.filter((id) => N.getNode(net, id).kind !== 'bus').length;
      connected += (count * (count - 1)) / 2;
    }
    return (connected / pairs) * 100;
  };

  N.networkStats = (net) => {
    const routers = N.routers(net);
    const adj = N.adjacency(net);
    let count = 0;
    let hops = 0;
    let delay = 0;
    routers.forEach((a, i) => {
      const { dist, prev } = N.dijkstra(net, a.id, adj);
      for (const b of routers.slice(i + 1)) {
        if (!Number.isFinite(dist[b.id])) continue;
        const path = [b.id];
        while (path[0] !== a.id) path.unshift(prev[path[0]]);
        count++;
        hops += N.pathHops(net, path);
        delay += dist[b.id];
      }
    });
    return {
      routers: routers.length,
      links: net.links.length,
      downCount: net.nodes.filter((n) => !n.up).length + net.links.filter((l) => !l.up).length,
      reachability: N.reachability(net),
      avgHops: count ? hops / count : 0,
      avgDelay: count ? delay / count : 0,
    };
  };

  // Average reachability after breaking each working link, one at a time.
  N.resilience = (net) => {
    const live = net.links.filter((l) => N.isLinkLive(net, l));
    if (!live.length) return N.reachability(net);
    let total = 0;
    for (const link of live) {
      link.up = false;
      total += N.reachability(net);
      link.up = true;
    }
    return total / live.length;
  };

  const row = (method, route, setup, recovery) => ({
    method,
    delivered: route.delivered,
    reason: route.reason,
    hops: route.hops,
    delay: route.delay,
    copies: route.copies,
    setupMessages: setup.messages,
    setupRounds: setup.rounds,
    recoveryMessages: recovery ? recovery.messages : null,
    recoveryRounds: recovery ? recovery.rounds : null,
  });

  /* Run all three methods on the same network. Pass `before` (a snapshot taken before the
     last change) to also measure what it cost each method to recover from that change. */
  N.compareMethods = (net, src, dst, options = {}) => {
    const { before, ttl } = options;
    const none = { messages: 0, rounds: 0 };

    const lsRecovery = before ? N.linkStateCost(net, N.changedNodes(before, net)) : null;

    const dv = N.createDistanceVector(net, options);
    const dvSetup = dv.run();
    let dvRecovery = null;
    if (before) {
      const replay = N.createDistanceVector(N.cloneNetwork(before), options);
      replay.run();
      replay.sync(net);
      dvRecovery = replay.run();
    }

    return [
      row('ls', N.linkStateRoute(net, src, dst), N.linkStateCost(net), lsRecovery),
      row('dv', dv.route(src, dst), dvSetup, dvRecovery),
      row('flood', N.flood(net, src, dst, ttl), none, before ? none : null),
    ];
  };

  N.compareTopologies = (count) =>
    N.TOPOLOGY_TYPES.map((type) => {
      const net = N.buildTopology(type, count);
      const stats = N.networkStats(net);
      return {
        type,
        links: stats.links,
        avgHops: stats.avgHops,
        avgDelay: stats.avgDelay,
        resilience: N.resilience(net),
        lsMessages: N.linkStateCost(net).messages,
        dvMessages: N.createDistanceVector(net).run().messages,
      };
    });
})((globalThis.NetSim = globalThis.NetSim || {}));

/* Network model: nodes, links and the questions every algorithm asks about them.
   No drawing code here, so the same file runs in the browser and in Node tests. */
(function (N) {
  'use strict';

  N.MAX_ROUTERS = 30;
  N.DEFAULT_DELAY = 10;
  N.BUS_DELAY = 5;

  N.createNetwork = () => ({ nodes: [], links: [], seq: 1 });

  N.getNode = (net, id) => net.nodes.find((n) => n.id === id) || null;
  N.getLink = (net, id) => net.links.find((l) => l.id === id) || null;
  N.findLink = (net, a, b) =>
    net.links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a)) || null;
  N.routers = (net) => net.nodes.filter((n) => n.kind !== 'bus');

  function nextLabel(net) {
    const used = new Set(net.nodes.map((n) => n.label));
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const c of letters) if (!used.has(c)) return c;
    for (const c of letters) if (!used.has('A' + c)) return 'A' + c;
    return 'N' + net.seq;
  }

  N.addNode = (net, { x, y, kind = 'router' }) => {
    if (kind === 'router' && N.routers(net).length >= N.MAX_ROUTERS) {
      return { ok: false, error: `A network can have at most ${N.MAX_ROUTERS} nodes.` };
    }
    const label = kind === 'bus' ? 'Bus' : nextLabel(net);
    const node = { id: 'n' + net.seq++, label, x, y, kind, up: true };
    net.nodes.push(node);
    return { ok: true, node };
  };

  N.removeNode = (net, id) => {
    net.nodes = net.nodes.filter((n) => n.id !== id);
    net.links = net.links.filter((l) => l.a !== id && l.b !== id);
  };

  // Returns a whole number from 1 to 999, or null if the input is anything else.
  N.parseDelay = (value) => {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= 999 ? n : null;
  };

  N.addLink = (net, a, b, delay) => {
    const na = N.getNode(net, a);
    const nb = N.getNode(net, b);
    if (!na || !nb) return { ok: false, error: 'That node no longer exists.' };
    if (a === b) return { ok: false, error: 'Choose two different nodes.' };
    if (N.findLink(net, a, b)) return { ok: false, error: 'Those nodes are already linked.' };
    const fallback = na.kind === 'bus' || nb.kind === 'bus' ? N.BUS_DELAY : N.DEFAULT_DELAY;
    const ms = delay === undefined ? fallback : N.parseDelay(delay);
    if (ms === null) return { ok: false, error: 'Delay must be a whole number from 1 to 999 ms.' };
    const link = { id: 'l' + net.seq++, a, b, delay: ms, up: true };
    net.links.push(link);
    return { ok: true, link };
  };

  N.removeLink = (net, id) => {
    net.links = net.links.filter((l) => l.id !== id);
  };

  N.setDelay = (net, linkId, value) => {
    const link = N.getLink(net, linkId);
    const ms = N.parseDelay(value);
    if (!link || ms === null) return false;
    link.delay = ms;
    return true;
  };

  N.isLinkLive = (net, link) => {
    if (!link.up) return false;
    const a = N.getNode(net, link.a);
    const b = N.getNode(net, link.b);
    return Boolean(a && b && a.up && b.up);
  };

  // Map of node id -> live neighbours, ordered the way the nodes were created.
  N.adjacency = (net) => {
    const order = new Map(net.nodes.map((n, i) => [n.id, i]));
    const up = new Set(net.nodes.filter((n) => n.up).map((n) => n.id));
    const adj = new Map(net.nodes.map((n) => [n.id, []]));
    for (const l of net.links) {
      if (!l.up || !up.has(l.a) || !up.has(l.b)) continue;
      adj.get(l.a).push({ id: l.b, linkId: l.id, delay: l.delay });
      adj.get(l.b).push({ id: l.a, linkId: l.id, delay: l.delay });
    }
    for (const list of adj.values()) list.sort((x, y) => order.get(x.id) - order.get(y.id));
    return adj;
  };

  N.neighbors = (net, id) => N.adjacency(net).get(id) || [];

  N.signature = (list) => (list || []).map((n) => n.id + ':' + n.delay).sort().join(',');

  N.cloneNetwork = (net) => ({
    seq: net.seq,
    nodes: net.nodes.map((n) => ({ ...n })),
    links: net.links.map((l) => ({ ...l })),
  });

  // Live nodes whose set of live neighbours (or their delays) differs between two snapshots.
  N.changedNodes = (before, after) => {
    const was = N.adjacency(before);
    const now = N.adjacency(after);
    return after.nodes
      .filter((n) => n.up && N.signature(was.get(n.id)) !== N.signature(now.get(n.id)))
      .map((n) => n.id);
  };

  // The shared bus is a cable, not a router, so passing through it is not a hop.
  N.pathHops = (net, path) => {
    const buses = path.slice(1, -1).filter((id) => N.getNode(net, id).kind === 'bus').length;
    return Math.max(0, path.length - 1 - buses);
  };

  N.pathDelay = (net, path) => {
    let total = 0;
    for (let i = 1; i < path.length; i++) total += N.findLink(net, path[i - 1], path[i]).delay;
    return total;
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

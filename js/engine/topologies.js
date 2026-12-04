/* Ready-made topologies, laid out inside a 1000 x 600 drawing area. */
(function (N) {
  'use strict';

  N.TOPOLOGY_TYPES = ['bus', 'star', 'ring', 'mesh', 'tree', 'hybrid'];

  N.TOPOLOGY_INFO = {
    bus: { name: 'Bus', summary: 'Every node taps into one shared backbone cable.',
      strength: 'Cheap and easy to extend.', weakness: 'The backbone is a single point of failure.' },
    star: { name: 'Star', summary: 'Every node connects to one central node.',
      strength: 'Any two nodes are at most two hops apart.', weakness: 'The centre is a single point of failure.' },
    ring: { name: 'Ring', summary: 'Each node connects to two neighbours, closing a loop.',
      strength: 'Survives any single link failure.', weakness: 'Paths grow long as the ring grows.' },
    mesh: { name: 'Full mesh', summary: 'Every node connects directly to every other node.',
      strength: 'Shortest paths and the most redundancy.', weakness: 'Link count grows with the square of the nodes.' },
    tree: { name: 'Tree', summary: 'Nodes form a branching hierarchy from a root.',
      strength: 'Scales neatly with few links.', weakness: 'Breaking a link cuts off its whole branch.' },
    hybrid: { name: 'Hybrid', summary: 'A ring backbone with star branches hanging off it.',
      strength: 'A resilient core with cheap edges.', weakness: 'Edge nodes still depend on one link.' },
  };

  N.clampCount = (value) => {
    if (value === null || value === undefined || String(value).trim() === '') return 6;
    const n = Number(value);
    if (!Number.isFinite(n)) return 6;
    return Math.min(20, Math.max(3, Math.round(n)));
  };

  const onEllipse = (angle, rx, ry) => ({
    x: Math.round(500 + rx * Math.cos(angle)),
    y: Math.round(300 + ry * Math.sin(angle)),
  });

  const around = (i, count, rx = 360, ry = 230) =>
    onEllipse(-Math.PI / 2 + (i * 2 * Math.PI) / count, rx, ry);

  const builders = {
    bus(net, n, add, join) {
      const bus = N.addNode(net, { x: 500, y: 300, kind: 'bus' }).node;
      for (let i = 0; i < n; i++) {
        join(add({ x: Math.round(90 + (i * 820) / (n - 1)), y: i % 2 ? 440 : 160 }), bus);
      }
    },
    star(net, n, add, join) {
      const hub = add({ x: 500, y: 300 });
      for (let i = 0; i < n - 1; i++) join(hub, add(around(i, n - 1)));
    },
    ring(net, n, add, join) {
      const ids = [];
      for (let i = 0; i < n; i++) ids.push(add(around(i, n)));
      ids.forEach((node, i) => join(node, ids[(i + 1) % n]));
    },
    mesh(net, n, add, join) {
      const ids = [];
      for (let i = 0; i < n; i++) ids.push(add(around(i, n)));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) join(ids[i], ids[j]);
    },
    tree(net, n, add, join) {
      const depth = Math.floor(Math.log2(n));
      const ids = [];
      for (let i = 0; i < n; i++) {
        const level = Math.floor(Math.log2(i + 1));
        const slots = 2 ** level;
        const pos = i + 1 - slots;
        ids.push(add({
          x: Math.round(40 + ((pos + 0.5) / slots) * 920),
          y: Math.round(80 + level * (440 / Math.max(1, depth))),
        }));
        if (i > 0) join(ids[Math.floor((i - 1) / 2)], ids[i]);
      }
    },
    hybrid(net, n, add, join) {
      const coreCount = Math.max(3, Math.ceil(n / 3));
      const angle = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / coreCount;
      const core = [];
      for (let i = 0; i < coreCount; i++) core.push(add(onEllipse(angle(i), 185, 125)));
      core.forEach((node, i) => join(node, core[(i + 1) % coreCount]));
      const leaves = n - coreCount;
      for (let k = 0; k < leaves; k++) {
        const i = k % coreCount;
        const mine = Math.floor(leaves / coreCount) + (i < leaves % coreCount ? 1 : 0);
        const j = Math.floor(k / coreCount);
        const spread = Math.min(0.42, (2 * Math.PI) / coreCount / (mine + 0.3));
        join(core[i], add(onEllipse(angle(i) + (j - (mine - 1) / 2) * spread, 405, 252)));
      }
    },
  };

  N.buildTopology = (type, count) => {
    const net = N.createNetwork();
    const add = (pos) => N.addNode(net, pos).node;
    const join = (a, b) => N.addLink(net, a.id, b.id);
    (builders[type] || builders.ring)(net, N.clampCount(count), add, join);
    return net;
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

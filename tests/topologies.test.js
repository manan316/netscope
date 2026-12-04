const test = require('node:test');
const assert = require('node:assert');
const { N } = require('./load');

const connected = (net) => {
  const seen = new Set([net.nodes[0].id]);
  const queue = [net.nodes[0].id];
  while (queue.length) {
    for (const n of N.neighbors(net, queue.pop())) {
      if (!seen.has(n.id)) { seen.add(n.id); queue.push(n.id); }
    }
  }
  return seen.size === net.nodes.length;
};

test('each topology has the expected number of links at six nodes', () => {
  const expected = { bus: 6, star: 5, ring: 6, mesh: 15, tree: 5, hybrid: 6 };
  for (const type of N.TOPOLOGY_TYPES) {
    const net = N.buildTopology(type, 6);
    assert.strictEqual(net.links.length, expected[type], type);
    assert.strictEqual(N.routers(net).length, 6, type);
  }
  assert.strictEqual(N.buildTopology('bus', 6).nodes.filter((n) => n.kind === 'bus').length, 1);
});

test('every topology is connected and on screen at 3 and 20 nodes', () => {
  for (const type of N.TOPOLOGY_TYPES) {
    for (const count of [3, 20]) {
      const net = N.buildTopology(type, count);
      assert.ok(connected(net), type + ' ' + count);
      for (const n of net.nodes) assert.ok(n.x >= 0 && n.x <= 1000 && n.y >= 0 && n.y <= 600);
    }
  }
});

test('node count is clamped to 3..20', () => {
  assert.strictEqual(N.clampCount(''), 6);
  assert.strictEqual(N.clampCount('abc'), 6);
  assert.strictEqual(N.clampCount(2), 3);
  assert.strictEqual(N.clampCount(25), 20);
  assert.strictEqual(N.clampCount('9'), 9);
});

const test = require('node:test');
const assert = require('node:assert');
const { N, make } = require('./load');

test('a ring survives any single link failure, a star does not', () => {
  assert.strictEqual(N.resilience(N.buildTopology('ring', 6)), 100);
  assert.ok(Math.abs(N.resilience(N.buildTopology('star', 6)) - 66.7) < 0.1);
});

test('network statistics count faults and unreachable pairs', () => {
  const { net, link } = make('A-B B-C');
  link['B-C'].up = false;
  const stats = N.networkStats(net);
  assert.strictEqual(stats.routers, 3);
  assert.strictEqual(stats.downCount, 1);
  assert.ok(Math.abs(stats.reachability - 33.3) < 0.1);
  assert.strictEqual(stats.avgHops, 1);
  assert.strictEqual(stats.avgDelay, 10);
});

test('an empty network has safe statistics', () => {
  const stats = N.networkStats(N.createNetwork());
  assert.deepStrictEqual([stats.reachability, stats.avgHops, stats.avgDelay], [100, 0, 0]);
});

test('comparing methods gives three rows and no table messages for flooding', () => {
  const net = N.buildTopology('ring', 6);
  const [a, , , d] = net.nodes;
  const rows = N.compareMethods(net, a.id, d.id);
  assert.deepStrictEqual(rows.map((r) => r.method), ['ls', 'dv', 'flood']);
  assert.ok(rows.every((r) => r.delivered && r.delay === 30));
  assert.strictEqual(rows[2].setupMessages, 0);
  assert.ok(rows[0].setupMessages > 0 && rows[1].setupMessages > 0);
  assert.strictEqual(rows[0].recoveryMessages, null);
});

test('recovery cost is measured after a ring link breaks', () => {
  const net = N.buildTopology('ring', 6);
  const [a, , , d] = net.nodes;
  const before = N.cloneNetwork(net);
  net.links[0].up = false;
  const rows = N.compareMethods(net, a.id, d.id, { before });
  assert.ok(rows[0].recoveryMessages > 0 && rows[0].recoveryRounds > 0);
  assert.ok(rows[1].recoveryMessages > 0 && rows[1].recoveryRounds > 0);
  assert.strictEqual(rows[2].recoveryMessages, 0);
});

test('topology comparison covers every type', () => {
  const rows = N.compareTopologies(6);
  assert.deepStrictEqual(rows.map((r) => r.type), N.TOPOLOGY_TYPES);
  const by = Object.fromEntries(rows.map((r) => [r.type, r]));
  assert.strictEqual(by.mesh.avgHops, 1);
  assert.strictEqual(by.bus.avgHops, 1);
  assert.strictEqual(by.ring.resilience, 100);
  assert.ok(by.mesh.links > by.tree.links);
  assert.ok(by.ring.lsMessages > 0 && by.ring.dvMessages > 0);
});

const test = require('node:test');
const assert = require('node:assert');
const { N, make } = require('./load');

const diamond = () => make('A-B:10 B-D:10 A-C:5 C-D:30');

test('path legs give each link delay and the running total', () => {
  const { net, id } = diamond();
  const legs = N.pathLegs(net, [id.A, id.C, id.D]);
  assert.deepStrictEqual(legs.map((l) => [l.from, l.to, l.delay, l.total]),
    [[id.A, id.C, 5, 5], [id.C, id.D, 30, 35]]);
  assert.deepStrictEqual(N.pathLegs(net, [id.A]), []);
});

test('the Dijkstra trace settles nodes nearest first and records each improvement', () => {
  const { net, id } = diamond();
  const steps = N.dijkstraTrace(net, id.A);
  assert.deepStrictEqual(steps.map((s) => [s.node, s.dist]), [[id.A, 0], [id.C, 5], [id.B, 10], [id.D, 20]]);
  assert.deepStrictEqual(steps[1].updates, [{ node: id.D, was: Infinity, now: 35 }]);
  assert.deepStrictEqual(steps[2].updates, [{ node: id.D, was: 35, now: 20 }]);
});

test('the Dijkstra trace is empty from a down node and skips unreachable ones', () => {
  const { net, id } = make('A-B', ['Z']);
  assert.strictEqual(N.dijkstraTrace(net, id.A).length, 2);
  N.getNode(net, id.A).up = false;
  assert.deepStrictEqual(N.dijkstraTrace(net, id.A), []);
});

test('distance vector can explain each candidate next hop', () => {
  const { net, id } = diamond();
  const dv = N.createDistanceVector(net);
  dv.run();
  assert.deepStrictEqual(dv.explain(id.A, id.D), [
    { via: id.B, delay: 10, reported: 10, total: 20, chosen: true },
    // C's own best route to D is back through A (5 + 20), and without split horizon it says so.
    { via: id.C, delay: 5, reported: 25, total: 30, chosen: false },
  ]);
  assert.strictEqual(dv.explain(id.A, id.B)[0].reported, 0);
});

test('an explanation shows a neighbour with no route', () => {
  const { net, id } = make('A-B', ['Z']);
  const dv = N.createDistanceVector(net);
  dv.run();
  assert.deepStrictEqual(dv.explain(id.A, id.Z),
    [{ via: id.B, delay: 10, reported: Infinity, total: Infinity, chosen: false }]);
});

test('weak points of a line are its middle node and both links', () => {
  const { net, id, link } = make('A-B B-C');
  const weak = N.weakPoints(net);
  assert.deepStrictEqual(weak.nodes, [{ id: id.B, cut: 1 }]);
  assert.deepStrictEqual(weak.links.map((l) => [l.id, l.cut]).sort(),
    [[link['A-B'].id, 2], [link['B-C'].id, 2]].sort());
});

test('a ring has no weak points; a star hub and bus backbone are weak points', () => {
  const ring = N.weakPoints(N.buildTopology('ring', 6));
  assert.strictEqual(ring.nodes.length + ring.links.length, 0);
  assert.deepStrictEqual(N.weakPoints(N.buildTopology('star', 6)).nodes.map((n) => n.cut), [10]);
  const bus = N.buildTopology('bus', 6);
  assert.strictEqual(N.weakPoints(bus).nodes[0].id, bus.nodes.find((n) => n.kind === 'bus').id);
  assert.strictEqual(N.weakPoints(bus).nodes[0].cut, 15);
});

test('weak points are listed worst first and ignore broken parts', () => {
  const { net, link } = make('A-B B-C C-D');
  assert.strictEqual(N.weakPoints(net).links[0].id, link['B-C'].id);
  link['B-C'].up = false;
  assert.deepStrictEqual(N.weakPoints(net).links.map((l) => l.cut), [1, 1]);
});

test('the widest pair is the two routers furthest apart by delay', () => {
  const { net, id } = diamond();
  const wide = N.widestPair(net);
  assert.strictEqual(wide.delay, 25);
  assert.deepStrictEqual([wide.a, wide.b].sort(), [id.C, id.D].sort());
  assert.strictEqual(N.widestPair(N.createNetwork()), null);
});

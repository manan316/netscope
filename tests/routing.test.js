const test = require('node:test');
const assert = require('node:assert');
const { N, make } = require('./load');

const diamond = () => make('A-B:10 B-D:10 A-C:5 C-D:30');
const labels = (net, path) => path.map((id) => N.getNode(net, id).label).join('');

test('link state finds the lowest-delay path', () => {
  const { net, id } = diamond();
  const r = N.linkStateRoute(net, id.A, id.D);
  assert.strictEqual(r.delivered, true);
  assert.strictEqual(labels(net, r.path), 'ABD');
  assert.strictEqual(r.delay, 20);
  assert.strictEqual(r.hops, 2);
});

test('link state reroutes around a broken link', () => {
  const { net, id, link } = diamond();
  link['B-D'].up = false;
  const r = N.linkStateRoute(net, id.A, id.D);
  assert.strictEqual(labels(net, r.path), 'ACD');
  assert.strictEqual(r.delay, 35);
});

test('an unreachable destination stops at the source with no route', () => {
  const { net, id } = make('A-B', ['Z']);
  const r = N.linkStateRoute(net, id.A, id.Z);
  assert.strictEqual(r.delivered, false);
  assert.strictEqual(r.reason, 'no-route');
  assert.strictEqual(r.stoppedAt, id.A);
});

test('a down endpoint is reported', () => {
  const { net, id } = make('A-B');
  N.getNode(net, id.B).up = false;
  assert.strictEqual(N.linkStateRoute(net, id.A, id.B).reason, 'endpoint-down');
});

test('the routing table lists next hops and costs', () => {
  const { net, id } = diamond();
  const row = N.linkStateTable(net, id.A).find((r) => r.dest === id.D);
  assert.strictEqual(row.nextHop, id.B);
  assert.strictEqual(row.cost, 20);
});

test('link state advertisement flooding costs 2E - V + 1 messages each', () => {
  const net = N.buildTopology('ring', 6);
  const cost = N.linkStateCost(net);
  assert.strictEqual(cost.messages, 6 * (12 - 6 + 1));
  assert.strictEqual(cost.rounds, 3);
});

function varied(type) {
  const net = N.buildTopology(type, 8);
  net.links.forEach((l, i) => { l.delay = 3 + ((i * 7) % 23); });
  return net;
}

test('settled distance vector costs match Dijkstra in every topology', () => {
  for (const type of N.TOPOLOGY_TYPES) {
    for (const splitHorizon of [false, true]) {
      const net = varied(type);
      const dv = N.createDistanceVector(net, { splitHorizon });
      assert.strictEqual(dv.run().converged, true);
      for (const a of N.routers(net)) {
        const best = N.dijkstra(net, a.id).dist;
        for (const row of dv.table(a.id)) assert.strictEqual(row.cost, best[row.dest], type);
      }
    }
  }
});

function brokenLine(splitHorizon) {
  const m = make('A-B B-C');
  const dv = N.createDistanceVector(m.net, { splitHorizon, infinity: 200 });
  dv.run();
  N.getLink(m.net, m.link['B-C'].id).up = false;
  dv.sync(m.net);
  return { ...m, dv };
}

test('without split horizon a broken link counts to infinity', () => {
  const { dv, id } = brokenLine(false);
  const toC = () => dv.table(id.B).find((r) => r.dest === id.C);
  assert.strictEqual(toC().cost, 30);
  assert.strictEqual(toC().nextHop, id.A);
  assert.strictEqual(dv.route(id.A, id.C).reason, 'loop');
  const done = dv.run();
  assert.ok(done.rounds > 10);
  assert.strictEqual(toC().cost, Infinity);
});

test('split horizon settles the broken line much sooner', () => {
  const slow = brokenLine(false).dv.run().rounds;
  const fast = brokenLine(true).dv.run().rounds;
  assert.ok(fast <= 3, 'rounds ' + fast);
  assert.ok(fast < slow);
});

test('a destination further than the limit is reported as beyond it', () => {
  const { net, id } = make('A-B B-C C-D D-E E-F F-G G-H');
  const dv = N.createDistanceVector(net, { infinity: 50 });
  dv.run();
  const r = dv.route(id.A, id.H);
  assert.strictEqual(r.delivered, false);
  assert.strictEqual(r.reason, 'beyond-limit');
});

test('distance vector recovers when a link is repaired', () => {
  const { dv, net, id, link } = brokenLine(false);
  dv.run();
  N.getLink(net, link['B-C'].id).up = true;
  dv.sync(net);
  dv.run();
  assert.strictEqual(dv.route(id.A, id.C).delay, 20);
});

test('distance vector copes with nodes being added and removed', () => {
  const { net, id } = make('A-B B-C');
  const dv = N.createDistanceVector(net);
  dv.run();
  const d = N.addNode(net, { x: 0, y: 0 }).node;
  N.addLink(net, id.C, d.id);
  dv.sync(net);
  dv.run();
  assert.strictEqual(dv.route(id.A, d.id).delay, 30);
  N.removeNode(net, id.C);
  dv.sync(net);
  dv.run();
  assert.strictEqual(dv.route(id.A, d.id).delivered, false);
  assert.strictEqual(dv.table(id.A).length, 2);
});

test('flooding delivers by the fastest copy and counts duplicates', () => {
  const net = N.buildTopology('ring', 6);
  const [a, , , d] = net.nodes;
  const r = N.flood(net, a.id, d.id);
  assert.strictEqual(r.delivered, true);
  assert.strictEqual(r.delay, 30);
  assert.strictEqual(r.hops, 3);
  assert.ok(r.duplicates > 0);
  assert.strictEqual(r.copies, r.events.length);
});

test('flooding stops when the time to live runs out', () => {
  const net = N.buildTopology('ring', 6);
  const [a, , , d] = net.nodes;
  const r = N.flood(net, a.id, d.id, 2);
  assert.strictEqual(r.delivered, false);
  assert.strictEqual(r.reason, 'ttl');
});

test('flooding reports no route across a disconnected network', () => {
  const { net, id } = make('A-B', ['Z']);
  assert.strictEqual(N.flood(net, id.A, id.Z).reason, 'no-route');
});

test('flooding over a bus counts one copy per listener and one hop', () => {
  const net = N.buildTopology('bus', 5);
  const [a, b] = N.routers(net);
  const r = N.flood(net, a.id, b.id, 1);
  assert.strictEqual(r.delivered, true);
  assert.strictEqual(r.hops, 1);
  assert.strictEqual(r.copies, 4);
});

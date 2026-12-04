const test = require('node:test');
const assert = require('node:assert');
const { N, make } = require('./load');

test('self-links and duplicate links are refused', () => {
  const { net, id } = make('A-B');
  assert.strictEqual(N.addLink(net, id.A, id.A).ok, false);
  assert.strictEqual(N.addLink(net, id.B, id.A).ok, false);
  assert.strictEqual(net.links.length, 1);
});

test('nodes are labelled with the lowest unused letter', () => {
  const { net, id } = make('A-B B-C');
  N.removeNode(net, id.B);
  assert.strictEqual(N.addNode(net, { x: 0, y: 0 }).node.label, 'B');
});

test('removing a node removes its links', () => {
  const { net, id } = make('A-B B-C A-C');
  N.removeNode(net, id.B);
  assert.strictEqual(net.nodes.length, 2);
  assert.strictEqual(net.links.length, 1);
});

test('no more than 30 routers can be added', () => {
  const net = N.createNetwork();
  for (let i = 0; i < 30; i++) assert.ok(N.addNode(net, { x: 0, y: 0 }).ok);
  assert.strictEqual(N.addNode(net, { x: 0, y: 0 }).ok, false);
});

test('invalid delays are refused and the old value is kept', () => {
  const { net, link } = make('A-B');
  for (const bad of ['', '  ', 0, -3, 'abc', 5000, 2.5, null]) {
    assert.strictEqual(N.setDelay(net, link['A-B'].id, bad), false, String(bad));
  }
  assert.strictEqual(link['A-B'].delay, 10);
  assert.strictEqual(N.setDelay(net, link['A-B'].id, '25'), true);
  assert.strictEqual(link['A-B'].delay, 25);
});

test('down links and down nodes disappear from neighbors', () => {
  const { net, id, link } = make('A-B A-C A-D');
  link['A-B'].up = false;
  N.getNode(net, id.C).up = false;
  assert.deepStrictEqual(N.neighbors(net, id.A).map((n) => n.id), [id.D]);
});

test('changedNodes returns both ends of a broken link', () => {
  const { net, id, link } = make('A-B B-C');
  const before = N.cloneNetwork(net);
  N.getLink(net, link['B-C'].id).up = false;
  assert.deepStrictEqual(N.changedNodes(before, net).sort(), [id.B, id.C].sort());
});

test('a bus in the middle of a path adds no hop', () => {
  const net = N.createNetwork();
  const a = N.addNode(net, { x: 0, y: 0 }).node;
  const bus = N.addNode(net, { x: 0, y: 0, kind: 'bus' }).node;
  const b = N.addNode(net, { x: 0, y: 0 }).node;
  N.addLink(net, a.id, bus.id);
  N.addLink(net, bus.id, b.id);
  assert.strictEqual(N.pathHops(net, [a.id, bus.id, b.id]), 1);
  assert.strictEqual(N.pathDelay(net, [a.id, bus.id, b.id]), 10);
});

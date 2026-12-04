// Loads the browser scripts into Node. Each one attaches itself to globalThis.NetSim.
const fs = require('node:fs');
const path = require('node:path');

for (const name of ['graph', 'topologies', 'routing', 'analysis', 'insights']) {
  const file = path.join(__dirname, '..', 'js', 'engine', name + '.js');
  if (fs.existsSync(file)) require(file);
}

const N = (globalThis.NetSim = globalThis.NetSim || {});

// Build a network from "A-B:10 B-C:5" and return it with a label -> id lookup.
function make(spec, extraLabels = []) {
  const net = N.createNetwork();
  const id = {};
  const node = (label) => {
    if (!id[label]) {
      const added = N.addNode(net, { x: 0, y: 0 }).node;
      added.label = label; // keep the names used in the spec string
      id[label] = added.id;
    }
    return id[label];
  };
  const link = {};
  for (const part of spec.split(/\s+/).filter(Boolean)) {
    const [pair, delay] = part.split(':');
    const [a, b] = pair.split('-');
    link[pair] = N.addLink(net, node(a), node(b), Number(delay || 10)).link;
  }
  extraLabels.forEach(node);
  return { net, id, link };
}

module.exports = { N, make };

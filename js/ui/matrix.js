/* Small drawings of each topology, and the side-by-side measurement matrix. */
(function (N) {
  'use strict';
  const ui = (N.ui = N.ui || {});

  const glyphs = new Map();
  ui.glyph = (type) => {
    if (!glyphs.has(type)) {
      const net = N.buildTopology(type, 7);
      const bus = net.nodes.find((n) => n.kind === 'bus');
      const lines = net.links.map((l) => {
        const a = N.getNode(net, l.a);
        let b = N.getNode(net, l.b);
        if (b.kind === 'bus') b = { x: a.x, y: b.y };
        return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
      }).join('');
      const dots = N.routers(net).map((n) => `<circle cx="${n.x}" cy="${n.y}" r="36"/>`).join('');
      glyphs.set(type, `<svg class="glyph" viewBox="30 10 940 580" aria-hidden="true">${lines}${
        bus ? '<rect x="50" y="286" width="900" height="28" rx="14"/>' : ''}${dots}</svg>`);
    }
    return glyphs.get(type);
  };

  /* One row per topology, one column per measurement, each figure with a bar drawn to scale.
     columns: [{ title, note, values, format, better: 'low' | 'high', color, max }] */
  ui.matrix = (rows, columns) => {
    const scales = columns.map((c) => c.max || Math.max(1e-9, ...c.values));
    const targets = columns.map((c) => (c.better === 'high' ? Math.max : Math.min)(...c.values));
    const head = columns.map((c) => `<th scope="col"><b>${c.title}</b>${c.note}</th>`).join('');
    const body = rows.map((row, r) => `<tr><th scope="row"><span class="shape">${row.glyph}${row.name}</span></th>${
      columns.map((c, i) => {
        const value = c.values[r];
        const best = Math.abs(value - targets[i]) < 1e-9;
        return `<td><span class="value">${c.format(value)}${best ? '<em>best</em>' : ''}</span>
          <span class="bar" style="--w:${(value / scales[i]) * 100}%${c.color ? `;--series:${c.color}` : ''}"></span></td>`;
      }).join('')}</tr>`).join('');
    return `<table class="matrix"><thead><tr><th scope="col"><b>Topology</b></th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

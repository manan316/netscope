/* Turns engine results into explanations: the journey line, the working, and the weak points. */
(function (N) {
  'use strict';
  const ui = (N.ui = N.ui || {});
  const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const copies = (n) => `${n} ${n === 1 ? 'copy' : 'copies'}`;
  const ms = (v) => (Number.isFinite(v) ? `${v} ms` : 'unreachable');

  const label = (net, id) => {
    const node = N.getNode(net, id);
    return node ? escape(node.label) : '?';
  };
  const linkName = (net, id) => {
    const link = N.getLink(net, id);
    return `${label(net, link.a)} to ${label(net, link.b)}`;
  };

  // What a node on the route knows about getting to the destination.
  function knowledge(ctx, at, next) {
    const { net, method, dv, dst } = ctx;
    const to = label(net, dst);
    if (method === 'flood') return `Forwards copies on its other links. The first to arrive went on through ${label(net, next)}.`;
    if (method === 'ls') {
      const rest = N.dijkstra(net, at).dist[dst];
      return `Map says ${to} is ${ms(rest)} away. Next hop ${label(net, next)}.`;
    }
    const row = dv.table(at).find((r) => r.dest === dst);
    return row ? `Table says ${to} is ${ms(row.cost)} away. Next hop ${label(net, next)}.` : `Next hop ${label(net, next)}.`;
  }

  /* The journey as a line of stations. `reached` is the index of the last station the packet
     has passed; pass the path length for a planned or finished journey.
     ctx: { net, route, method, dv, dst, reached } */
  ui.journey = (ctx) => {
    const { net, route, reached } = ctx;
    if (!route || !route.path.length) return '';
    const legs = N.pathLegs(net, route.path);
    return route.path.map((id, i) => {
      const node = N.getNode(net, id);
      const last = i === route.path.length - 1;
      const leg = legs[i - 1];
      const link = leg ? N.findLink(net, leg.from, leg.to) : null;
      const parts = [];
      if (leg) parts.push(`${leg.delay} ms link from ${label(net, leg.from)}.`);
      let fail = false;
      if (last && route.delivered) parts.push('Destination reached.');
      else if (last) {
        fail = true;
        parts.push({
          loop: 'Back at a node it already visited: a routing loop.',
          'no-route': 'No way forward from here.',
          'beyond-limit': 'The rest of the way exceeds the unreachable limit.',
          'endpoint-down': 'The source or destination is down.',
          ttl: 'No copy had enough time to live to get further.',
        }[route.reason]);
      } else if (node.kind === 'bus') parts.push('The shared cable carries it to the next tap.');
      else parts.push(knowledge(ctx, id, route.path[i + 1]));
      const classes = [i > reached ? 'ahead' : '', fail && i <= reached ? 'fail' : ''].join(' ');
      return `<li class="${classes}" data-focus="${link ? link.id : id}"><i></i>
        <b>${node.kind === 'bus' ? 'Shared bus' : `Node ${label(net, id)}`}</b><time>${leg ? leg.total : 0} ms</time>
        <small>${parts.join(' ')}</small></li>`;
    }).join('');
  };

  /* ---------- How the route is chosen ---------- */
  function dijkstraWorking({ net, src, dst, route }) {
    const steps = N.dijkstraTrace(net, src);
    const onRoute = new Set(route.delivered ? route.path : []);
    const rows = steps.map((s, i) => {
      const found = s.updates.map((u) => (Number.isFinite(u.was)
        ? `${label(net, u.node)} shortened from ${u.was} to ${u.now} ms`
        : `${label(net, u.node)} first reached at ${u.now} ms`)).join(', ');
      return `<tr class="${onRoute.has(s.node) ? 'route' : ''}" data-focus="${s.node}">
        <td class="num">${i + 1}</td><td class="num">${label(net, s.node)}</td><td class="num">${s.dist} ms</td>
        <td>${found || '<span class="muted">Nothing shorter</span>'}</td></tr>`;
    }).join('');
    const verdict = route.delivered
      ? `Shaded rows are on the chosen route to ${label(net, dst)}, ${route.delay} ms in total.`
      : `${label(net, dst)} is never reached, so there is no route.`;
    return `<p class="lead">Node ${label(net, src)} runs Dijkstra on the whole map. At each step it settles the nearest node it has not
      settled yet, then checks whether going through that node gives a shorter way to its neighbours. ${verdict}</p>
      <div class="table-scroll"><table><thead><tr><th class="num">Step</th><th class="num">Node settled</th>
      <th class="num">Distance from ${label(net, src)}</th><th>Shorter routes found</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function vectorWorking({ net, src, dst, route, dv }) {
    let hops = [...new Set(route.path)].filter((id) => id !== dst);
    if (!hops.length) hops = [src];
    const sections = hops.slice(0, 6).map((at) => {
      const rows = dv.explain(at, dst).map((c) => `<tr class="${c.chosen ? 'route' : ''}" data-focus="${c.via}">
        <td class="num">${label(net, c.via)}</td><td class="num">${c.delay} ms</td>
        <td class="num">${ms(c.reported)}</td><td class="num">${ms(c.total)}</td></tr>`).join('');
      return `<div><h3>At ${label(net, at)}, heading for ${label(net, dst)}</h3>
        <table><thead><tr><th>Via neighbour</th><th>Link to it</th><th>It reports</th><th>Total</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4">No working neighbours.</td></tr>'}</tbody></table></div>`;
    }).join('');
    return `<p class="lead">No node has the map. Each one adds its link delay to what a neighbour reports and forwards to the
      smallest total (shaded). Totals of ${dv.limit} ms or more count as unreachable.</p><div class="sums">${sections}</div>
      ${hops.length > 6 ? `<p class="note">Showing the first 6 of ${hops.length} nodes on the route.</p>` : ''}`;
  }

  function floodWorking({ net, dst, route, ttl }) {
    const events = route.events.filter((e) => N.getNode(net, e.to).kind !== 'bus');
    const rows = events.slice(0, 80).map((e) => {
      let outcome = 'First copy, forwarded on';
      let cls = '';
      if (e.duplicate) { outcome = 'Duplicate, dropped'; cls = 'muted'; }
      else if (e.to === dst) outcome = 'Reaches the destination';
      else if (e.used >= ttl) outcome = 'Time to live used up';
      return `<tr class="${!e.duplicate && e.to === dst ? 'route' : ''}" data-focus="${e.linkId}">
        <td class="num">${e.end} ms</td><td class="num">${label(net, e.from)} to ${label(net, e.to)}</td><td class="${cls}">${outcome}</td></tr>`;
    }).join('');
    return `<p class="lead">Every node forwards the first copy it hears on all its other links. This flood sends
      ${copies(route.copies)} to reach ${plural(route.reached.length, 'node')}. Duplicates thrown away: ${route.duplicates}.</p>
      <div class="table-scroll"><table><thead><tr><th class="num">Arrives at</th><th class="num">Copy</th><th>What happens</th></tr></thead>
      <tbody>${rows}</tbody></table></div>${events.length > 80 ? `<p class="note">Showing the first 80 of ${events.length} copies.</p>` : ''}`;
  }

  // ctx: { net, src, dst, method, dv, route, ttl }
  ui.working = (ctx) => {
    if (!ctx.route) return `<p class="blank">${escape(ctx.blocked)}</p>`;
    return { ls: dijkstraWorking, dv: vectorWorking, flood: floodWorking }[ctx.method](ctx);
  };

  /* ---------- Weak points ---------- */
  // ctx: { net, weak, widest, topology }
  ui.weakPoints = ({ net, weak, widest, topology }) => {
    const n = N.routers(net).length;
    if (!n) return '<p class="blank">Add some nodes to look for weak points.</p>';
    const list = (items, name) => (items.length
      ? `<ul class="facts">${items.slice(0, 8).map((w) => {
        const others = N.getNode(net, w.id) && N.getNode(net, w.id).kind !== 'bus' ? ((n - 1) * (n - 2)) / 2 : (n * (n - 1)) / 2;
        return `<li data-focus="${w.id}"><b>${name(w.id)}</b><br><span class="meter" style="width:${Math.max(4, (w.cut / others) * 140)}px"></span>
          cuts ${w.cut} of ${plural(others, 'pair')} <button class="text-btn" data-break="${w.id}">Break it</button></li>`;
      }).join('')}</ul>${items.length > 8 ? `<p class="note">${items.length - 8} more not shown.</p>` : ''}`
      : '<p class="muted">None. Any single one can fail and the others stay connected.</p>');
    const info = N.TOPOLOGY_INFO[topology];
    const degrees = N.routers(net).map((r) => ({ id: r.id, links: net.links.filter((l) => l.a === r.id || l.b === r.id).length }));
    const busiest = degrees.sort((a, b) => b.links - a.links)[0];
    const total = weak.nodes.length + weak.links.length;
    return `<p class="lead">${total
      ? 'If any one of these fails on its own, some nodes can no longer reach each other. They are shaded red on the map while this tab is open.'
      : 'No single node or link failure can split this network.'}</p>
      <div class="split-columns">
        <div><h3>Nodes</h3>${list(weak.nodes, (id) => (N.getNode(net, id).kind === 'bus' ? 'Shared bus' : `Node ${label(net, id)}`))}</div>
        <div><h3>Links</h3>${list(weak.links, (id) => `Link ${linkName(net, id)}`)}</div>
        <div><h3>About this network</h3><ul class="facts">
          ${widest ? `<li data-focus="${widest.b}">Longest journey is ${label(net, widest.a)} to ${label(net, widest.b)}, ${widest.delay} ms.</li>` : ''}
          <li data-focus="${busiest.id}">Node ${label(net, busiest.id)} has the most links: ${busiest.links}.</li>
          ${info ? `<li>${info.name} strength: ${info.strength}</li><li>${info.name} weakness: ${info.weakness}</li>` : ''}
        </ul></div>
      </div>`;
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

/* The controller: owns the application state and connects the engine to the screen. */
(function (N) {
  'use strict';
  const ui = N.ui;
  const $ = (id) => document.getElementById(id);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const round = (v) => Math.round(v * 10) / 10;

  const METHODS = {
    ls: { name: 'Link State', help: 'Every node knows the whole map and runs Dijkstra to pick the lowest-delay path. OSPF works this way.' },
    dv: { name: 'Distance Vector', help: 'Nodes only know what their neighbours tell them, and update their tables in rounds. RIP works this way.' },
    flood: { name: 'Flooding', help: 'Every node forwards a copy on all its other links. No routing tables are needed.' },
  };
  const FAILURES = {
    'no-route': 'No route', loop: 'Routing loop', 'beyond-limit': 'Beyond the limit',
    'endpoint-down': 'Node is down', ttl: 'Time to live expired',
  };
  const TABS = ['working', 'table', 'weak', 'comparison', 'log'];

  const state = {
    net: N.createNetwork(), topology: null, tool: 'move', method: 'ls',
    src: null, dst: null, tableNode: null, selected: null, linkFrom: null, focus: null,
    dv: null, limit: N.DEFAULT_LIMIT, ttl: N.DEFAULT_TTL,
    journey: null, // { route, reached, flying } once a packet has been sent
    notice: '', before: null, lastChange: '', weak: { nodes: [], links: [] }, tab: 'working',
    revision: 0, // grows whenever the network changes, so old animations know to give up
    sendRun: 0,
  };

  const canvas = ui.createCanvas($('canvas'), { node: onNode, link: onLink, empty: onEmpty, drag: onDrag, hover: onHover });
  const animator = ui.createAnimator(canvas);

  /* ---------- Names ---------- */
  const label = (id) => {
    const node = N.getNode(state.net, id);
    return node ? node.label : '?';
  };
  const nameOf = (id) => {
    const node = N.getNode(state.net, id);
    if (node) return node.kind === 'bus' ? 'The shared bus' : 'Node ' + node.label;
    const link = N.getLink(state.net, id);
    return `Link ${label(link.a)}–${label(link.b)}`;
  };

  /* ---------- Messages ---------- */
  function toast(message, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = message;
    $('toasts').appendChild(el);
    while ($('toasts').children.length > 3) $('toasts').firstElementChild.remove();
    setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 300); },
      Math.min(10000, 2600 + message.length * 45));
  }

  function log(message, kind = '') {
    const li = document.createElement('li');
    li.className = kind;
    li.innerHTML = `<time>${new Date().toLocaleTimeString([], { hour12: false })}</time><i></i><span>${escape(message)}</span>`;
    $('log').prepend(li);
    while ($('log').children.length > 100) $('log').lastElementChild.remove();
  }

  /* ---------- Distance Vector ---------- */
  const dvOptions = () => ({ infinity: state.limit, splitHorizon: $('split').checked });

  function newDistanceVector() {
    state.dv = N.createDistanceVector(state.net, dvOptions());
    state.dv.run();
  }

  function settleDistanceVector() {
    const sends = []; // only the first few rounds are animated, so only those are kept
    let rounds = 0;
    let messages = 0;
    while (!state.dv.isConverged() && rounds < 10000) {
      const step = state.dv.step();
      rounds++;
      messages += step.messages;
      if (sends.length < 10) sends.push(step.sends);
    }
    return { rounds, messages, sends };
  }

  /* ---------- Changing the network ---------- */
  function stopAnimations() {
    state.sendRun++;
    animator.cancel();
    state.journey = null;
    state.notice = '';
  }

  function loadNetwork(net, topology) {
    stopAnimations();
    state.revision++;
    canvas.reset();
    Object.assign(state, { net, topology, before: null, lastChange: '', selected: null, linkFrom: null, focus: null });
    const routers = N.routers(net);
    state.src = routers[0] ? routers[0].id : null;
    state.dst = null;
    if (state.src) {
      const { dist } = N.dijkstra(net, state.src);
      const far = routers.slice(1).sort((a, b) => dist[b.id] - dist[a.id])[0];
      state.dst = far ? far.id : state.src;
    }
    state.tableNode = state.src;
    if (topology) $('count').value = routers.length;
    tableMemory.clear();
    newDistanceVector();
    resetComparison();
    hideTip();
    render();
  }

  function keepSelectionsValid() {
    const ids = N.routers(state.net).map((n) => n.id);
    if (!ids.includes(state.src)) state.src = ids.find((id) => id !== state.dst) || null;
    // While a network is built by hand, move "To" off "From" as soon as a second node exists.
    if (!ids.includes(state.dst) || state.dst === state.src) state.dst = ids.find((id) => id !== state.src) || state.src;
    if (!ids.includes(state.tableNode)) state.tableNode = state.src;
    for (const key of ['selected', 'linkFrom', 'focus']) {
      if (state[key] && !N.getNode(state.net, state[key]) && !N.getLink(state.net, state[key])) state[key] = null;
    }
  }

  // Every edit goes through here. `mutate` returns a description, or false if nothing changed.
  function change(mutate) {
    const before = N.cloneNetwork(state.net);
    const description = mutate();
    if (!description) return false;
    const hadSent = Boolean(state.journey);
    stopAnimations();
    state.revision++;
    state.before = before;
    state.lastChange = description;
    keepSelectionsValid();
    state.dv.sync(state.net);
    hideTip();

    const originators = N.changedNodes(before, state.net);
    let detail = '';
    if (originators.length) {
      const ls = N.linkStateCost(state.net, originators);
      if ($('auto').checked) {
        const dv = settleDistanceVector();
        detail = ` Link State sends ${plural(ls.messages, 'message')} to update every map; Distance Vector settles in ${plural(dv.rounds, 'round')} (${plural(dv.messages, 'message')}).`;
        if (state.method === 'dv') animator.rounds(dv.sends);
      } else {
        detail = ` Link State sends ${plural(ls.messages, 'message')}. Distance Vector tables are waiting to be stepped.`;
      }
    }
    log(description + detail, /broke|Deleted/.test(description) ? 'bad' : 'ok');
    if (hadSent) state.notice = `${description} The route below is recalculated.`;
    markComparisonStale();
    render();
    return true;
  }

  function toggle(id) {
    change(() => {
      const item = N.getNode(state.net, id) || N.getLink(state.net, id);
      if (!item) return false;
      item.up = !item.up;
      return `${nameOf(id)} ${item.up ? 'was repaired' : 'broke'}.`;
    });
  }

  function remove(id) {
    change(() => {
      if (!N.getNode(state.net, id) && !N.getLink(state.net, id)) return false;
      const name = nameOf(id);
      if (N.getNode(state.net, id)) N.removeNode(state.net, id);
      else N.removeLink(state.net, id);
      state.topology = null;
      return `Deleted ${name.charAt(0).toLowerCase() + name.slice(1)}.`;
    });
  }

  /* ---------- Canvas input ---------- */
  function onNode(id) {
    hideTip();
    if (state.tool === 'break') return toggle(id);
    if (state.tool === 'delete') return remove(id);
    if (state.tool === 'link') {
      if (!state.linkFrom) state.linkFrom = id;
      else if (state.linkFrom === id) state.linkFrom = null;
      else {
        const from = state.linkFrom;
        state.linkFrom = null;
        change(() => {
          const added = N.addLink(state.net, from, id);
          if (!added.ok) { toast(added.error, 'bad'); return false; }
          state.topology = null;
          return `Added link ${label(from)}–${label(id)}.`;
        });
      }
      return render();
    }
    state.selected = id;
    if (N.getNode(state.net, id).kind === 'router') state.tableNode = id;
    render();
  }

  function onLink(id) {
    if (state.tool === 'break') return toggle(id);
    if (state.tool === 'delete') return remove(id);
    state.selected = id;
    render();
  }

  function onEmpty(point) {
    if (state.tool === 'node') {
      change(() => {
        const added = N.addNode(state.net, point);
        if (!added.ok) { toast(added.error, 'bad'); return false; }
        state.topology = null;
        return `Added node ${added.node.label}.`;
      });
      return;
    }
    state.selected = null;
    state.linkFrom = null;
    render();
  }

  function onDrag(id, point) {
    const node = N.getNode(state.net, id);
    if (node.kind !== 'bus') node.x = point.x;
    node.y = point.y;
    hideTip();
    renderCanvas();
  }

  function hideTip() { $('tip').hidden = true; }

  // A card beside the hovered node: what it is connected to and how fragile it is.
  function onHover(id) {
    const node = id && N.getNode(state.net, id);
    if (!node) return hideTip();
    const links = state.net.links.filter((l) => l.a === id || l.b === id);
    const rows = links.slice(0, 6).map((l) => {
      const other = l.a === id ? l.b : l.a;
      return `<tr><td>to ${escape(label(other))}</td><td>${N.isLinkLive(state.net, l) ? l.delay + ' ms' : 'broken'}</td></tr>`;
    }).join('');
    const weak = state.weak.nodes.find((w) => w.id === id);
    const tip = $('tip');
    tip.innerHTML = `<b>${escape(nameOf(id))}</b>${node.up ? 'Working' : 'Broken'}, ${plural(links.length, 'link')}
      <table>${rows}</table>${links.length > 6 ? `and ${links.length - 6} more` : ''}
      ${weak ? `<div>Weak point: failure cuts ${plural(weak.cut, 'pair')}.</div>` : ''}`;
    tip.hidden = false;
    const flipX = node.x > 640;
    const flipY = node.y > 330;
    tip.style.left = node.x / 10 + '%';
    tip.style.top = node.y / 6 + '%';
    tip.style.transform = `translate(${flipX ? 'calc(-100% - 22px)' : '22px'}, ${flipY ? '-100%' : '0'})`;
  }

  function setTool(tool) {
    state.tool = tool;
    state.linkFrom = null;
    all('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    render();
  }

  /* ---------- Routes and the journey ---------- */
  function blockedReason() {
    if (N.routers(state.net).length < 2) return 'Add at least two nodes to send a packet.';
    if (state.src === state.dst) return 'Choose two different nodes.';
    if (!N.getNode(state.net, state.src).up) return `Node ${label(state.src)} is down. Repair it or choose another source.`;
    if (!N.getNode(state.net, state.dst).up) return `Node ${label(state.dst)} is down. Repair it or choose another destination.`;
    return '';
  }

  function currentRoute() {
    if (blockedReason()) return null;
    const { net, src, dst, method } = state;
    return method === 'ls' ? N.linkStateRoute(net, src, dst)
      : method === 'dv' ? state.dv.route(src, dst)
        : N.flood(net, src, dst, state.ttl);
  }

  function explain(route) {
    const to = label(state.dst);
    const stopped = label(route.stoppedAt);
    return {
      'no-route': `There is no working route to ${to}. The packet stops at ${stopped}.`,
      loop: `The packet comes back to ${stopped}. Distance Vector tables are out of date, so run more rounds.`,
      'beyond-limit': `${to} is further than the ${state.limit} ms limit, so Distance Vector treats it as unreachable. The packet stops at ${stopped}.`,
      'endpoint-down': 'The source or destination is down.',
      ttl: `The time to live runs out before any copy reaches ${to}. Raise it and try again.`,
    }[route.reason];
  }

  function floodSummary(route) {
    return ` The flood reaches ${plural(route.reached.length, 'node')} and drops ${plural(route.duplicates, 'duplicate')}.`;
  }

  function setStatus(text, kind = '') {
    $('resultBadge').textContent = text;
    $('resultBadge').className = 'status ' + kind;
  }

  function renderJourney() {
    const journey = state.journey;
    const route = journey ? journey.route : currentRoute();
    const figures = (hops, delay, copies) => { $('rHops').textContent = hops; $('rDelay').textContent = delay; $('rCopies').textContent = copies; };
    if (!route) {
      setStatus('Waiting');
      $('resultHeadline').textContent = 'No journey yet';
      $('resultText').textContent = blockedReason();
      $('resultPath').innerHTML = '';
      figures('–', '–', '–');
      return;
    }
    const from = label(state.src);
    const to = label(state.dst);
    const method = METHODS[state.method].name;
    const extra = state.method === 'flood' ? floodSummary(route) : '';
    let reached = route.path.length;
    if (journey && journey.flying) {
      reached = journey.reached;
      const legs = N.pathLegs(state.net, route.path);
      const elapsed = reached ? legs[reached - 1].total : 0;
      setStatus('In flight', 'busy');
      $('resultHeadline').textContent = state.method === 'flood' ? 'Flooding the network' : `${elapsed} ms so far`;
      $('resultText').textContent = `${from} to ${to} using ${method}.`;
      figures(N.pathHops(state.net, route.path.slice(0, reached + 1)), elapsed + ' ms', '–');
      if (state.method === 'flood') reached = 0;
    } else if (journey) {
      setStatus(route.delivered ? 'Delivered' : FAILURES[route.reason], route.delivered ? 'ok' : 'bad');
      $('resultHeadline').textContent = route.delivered ? `Delivered in ${route.delay} ms` : FAILURES[route.reason];
      $('resultText').textContent = (route.delivered ? `${from} to ${to} using ${method}.` : explain(route)) + extra;
      figures(route.delivered ? route.hops : '–', route.delivered ? route.delay + ' ms' : '–', route.copies);
    } else {
      setStatus('Planned');
      $('resultHeadline').textContent = route.delivered ? `${route.delay} ms expected` : `Would fail: ${FAILURES[route.reason].toLowerCase()}`;
      $('resultText').textContent = `${state.notice ? state.notice + ' ' : ''}${
        route.delivered ? `${from} to ${to} using ${method}. Press Send packet to watch it.` : explain(route)}${extra}`;
      figures(route.delivered ? route.hops : '–', route.delivered ? route.delay + ' ms' : '–', route.copies);
    }
    $('resultPath').innerHTML = ui.journey({ net: state.net, route, method: state.method, dv: state.dv, dst: state.dst, reached });
  }

  async function send() {
    if (blockedReason()) return false;
    stopAnimations();
    const run = state.sendRun;
    const { net, src, dst, method } = state;
    const route = currentRoute();
    const journey = { route, reached: 0, flying: true };
    state.journey = journey;
    renderCanvas();
    renderJourney();
    if (method === 'flood') await animator.flood(net, route.events, src, dst, route.delivered);
    else {
      await animator.packet(net, route.path, method, route.delivered, (i) => {
        if (run !== state.sendRun) return;
        journey.reached = i;
        renderJourney();
      });
    }
    if (run !== state.sendRun) return false;
    journey.flying = false;
    journey.reached = route.path.length;
    renderJourney();
    renderCanvas();
    const summary = route.delivered
      ? `${label(src)} to ${label(dst)} delivered using ${METHODS[method].name}: ${plural(route.hops, 'hop')}, ${route.delay} ms.`
      : explain(route);
    log(summary + (method === 'flood' ? floodSummary(route) : ''), route.delivered ? 'ok' : 'bad');
    return true;
  }

  /* ---------- Method comparison ---------- */
  function resetComparison() {
    $('comparison').innerHTML = '<p class="blank">Press “Compare methods” to run all three on the current network, from the same source to the same destination.</p>';
  }

  function markComparisonStale() {
    if ($('comparison').querySelector('table') && !$('comparison').querySelector('.stale')) {
      $('comparison').insertAdjacentHTML('afterbegin', '<p class="reason stale">The network changed after this comparison. Run it again for current figures.</p>');
    }
  }

  function compare() {
    if (blockedReason()) return;
    const rows = N.compareMethods(state.net, state.src, state.dst,
      { ...dvOptions(), ttl: state.ttl, before: state.before });
    const columns = [
      ['hops', 'Hops'], ['delay', 'Delay (ms)'], ['copies', 'Copies sent'],
      ['setupMessages', 'Setup messages'], ['setupRounds', 'Setup rounds'],
      ['recoveryMessages', 'Recovery messages'], ['recoveryRounds', 'Recovery rounds'],
    ];
    const lows = Object.fromEntries(columns.map(([key]) => {
      const values = rows.filter((r) => r.delivered && r[key] !== null).map((r) => r[key]);
      return [key, values.length ? Math.min(...values) : null];
    }));
    const body = rows.map((r) => `<tr><td><span class="dot ${r.method}"></span>${METHODS[r.method].name}</td>
      <td class="${r.delivered ? '' : 'fail'}">${r.delivered ? 'Delivered' : FAILURES[r.reason]}</td>
      ${columns.map(([key]) => {
        const value = r[key];
        const isBest = r.delivered && value !== null && value === lows[key];
        return `<td class="num ${isBest ? 'best' : ''}">${value === null ? '–' : value}</td>`;
      }).join('')}</tr>`).join('');
    const recovery = state.before
      ? `Recovery columns measure the last change: ${state.lastChange}`
      : 'Break or repair something, then compare again to fill in the recovery columns.';
    $('comparison').innerHTML = `<p class="lead">From ${escape(label(state.src))} to ${escape(label(state.dst))}, with fully settled tables. Green marks the lowest figure in each column.</p>
      <div class="table-scroll"><table><thead><tr><th>Method</th><th>Result</th>
      ${columns.map(([, title]) => `<th>${title}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>
      <p class="note">${escape(recovery)} Setup messages are what it costs to build the tables from nothing.</p>`;
    showTab('comparison');
    $('comparison').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    log(`Compared all three methods from ${label(state.src)} to ${label(state.dst)}.`);
  }

  /* ---------- Rendering ---------- */
  function renderCanvas() {
    const journey = state.journey;
    const done = journey && !journey.flying;
    const planned = !journey && currentRoute();
    const showWeak = $('showWeak').checked || state.tab === 'weak';
    canvas.render(state.net, {
      tool: state.tool, selected: state.selected, linkFrom: state.linkFrom, focus: state.focus,
      path: done && journey.route.path.length > 1 ? journey.route.path : null,
      reached: done && state.method === 'flood' ? journey.route.reached : null,
      planned: planned && planned.path.length > 1 ? planned.path : null,
      weak: showWeak ? new Set([...state.weak.nodes, ...state.weak.links].map((w) => w.id)) : null,
      showDelays: $('showDelays').checked,
      src: state.net.nodes.length ? state.src : null,
      dst: state.dst !== state.src ? state.dst : null,
    });
  }

  function renderSummary() {
    const stats = N.networkStats(state.net);
    const widest = N.widestPair(state.net);
    const percent = (v) => (v >= 99.999 ? 100 : Math.floor(v)) + '%';
    const weakCount = state.weak.nodes.length + state.weak.links.length;
    $('mNodes').textContent = stats.routers;
    $('mLinks').textContent = stats.links;
    $('mReach').textContent = percent(stats.reachability);
    $('mDelay').textContent = round(stats.avgDelay) + ' ms';
    $('mWide').textContent = widest ? widest.delay + ' ms' : '–';
    $('mWideNote').textContent = widest ? `longest, ${label(widest.a)} to ${label(widest.b)}` : 'longest journey';
    $('mWeak').textContent = weakCount;
    $('mFaults').textContent = stats.downCount;
    $('mFaultsBox').classList.toggle('alert', stats.downCount > 0);

    let kind = '';
    let text = 'All nodes reachable';
    if (!state.net.nodes.length) { kind = 'idle'; text = 'Empty network'; }
    else if (stats.reachability <= 0) { kind = 'bad'; text = 'No node pairs can communicate'; }
    else if (stats.reachability < 99.999) { kind = 'bad'; text = `Only ${percent(stats.reachability)} of node pairs connected`; }
    else if (stats.downCount) { kind = 'warn'; text = `${plural(stats.downCount, 'fault')}, all nodes still reachable`; }
    $('health').className = 'health ' + kind;
    $('health').querySelector('span').textContent = text;
  }

  function fillSelect(select, nodes, value) {
    select.innerHTML = nodes.map((n) => `<option value="${n.id}">${escape(n.label)}${n.up ? '' : ' (down)'}</option>`).join('');
    select.value = value || '';
  }

  const tableMemory = new Map();
  function renderTable() {
    const routers = N.routers(state.net);
    fillSelect($('tableNode'), routers, state.tableNode);
    const node = N.getNode(state.net, state.tableNode);
    let message = '';
    if (state.method === 'flood') message = 'Flooding keeps no routing table. Choose Link State or Distance Vector to see one.';
    else if (!node) message = 'Add a node to see its routing table.';
    else if (!node.up) message = `Node ${node.label} is down, so it has no routing table.`;
    $('tableNote').textContent = message ? '' : state.method === 'ls'
      ? 'Link State: calculated with Dijkstra from the shared map. The shaded row is the current destination.'
      : `Distance Vector: live table after round ${state.dv.round}, split horizon ${state.dv.splitHorizon ? 'on' : 'off'}.`;
    if (message) { $('routingTable').innerHTML = `<p class="blank">${escape(message)}</p>`; return; }
    const rows = state.method === 'ls' ? N.linkStateTable(state.net, node.id) : state.dv.table(node.id);
    $('routingTable').innerHTML = `<table><thead><tr><th>Destination</th><th>Send to next hop</th><th>Total delay</th></tr></thead><tbody>${rows.map((r) => {
      const key = `${state.method}:${node.id}:${r.dest}`;
      const value = `${r.nextHop}:${r.cost}`;
      const flash = tableMemory.has(key) && tableMemory.get(key) !== value ? 'flash' : '';
      tableMemory.set(key, value);
      const reachable = Number.isFinite(r.cost);
      return `<tr class="${r.dest === state.dst ? 'route' : ''}" data-focus="${r.dest}"><td class="num">${escape(label(r.dest))}</td>
        <td class="num ${flash}">${reachable ? escape(label(r.nextHop)) : '–'}</td>
        <td class="num ${flash} ${reachable ? '' : 'fail'}">${reachable ? r.cost + ' ms' : 'Unreachable'}</td></tr>`;
    }).join('') || '<tr><td colspan="3">There are no other nodes.</td></tr>'}</tbody></table>`;
  }

  function renderLedger() {
    renderTable();
    $('working').innerHTML = ui.working({ net: state.net, src: state.src, dst: state.dst, method: state.method,
      dv: state.dv, ttl: state.ttl, route: currentRoute(), blocked: blockedReason() });
    $('weak').innerHTML = ui.weakPoints({ net: state.net, weak: state.weak, widest: N.widestPair(state.net), topology: state.topology });
  }

  let inspectorKey = '';
  function renderInspector() {
    const box = $('inspector');
    const node = N.getNode(state.net, state.selected);
    const link = N.getLink(state.net, state.selected);
    box.hidden = !node && !link;
    $('hint').hidden = !box.hidden;
    if (box.hidden) { inspectorKey = ''; return; }
    const item = node || link;
    const degree = node ? state.net.links.filter((l) => l.a === node.id || l.b === node.id).length : 0;
    const key = [item.id, item.up, link ? link.delay : degree].join('|');
    if (key === inspectorKey) return;
    inspectorKey = key;
    const toggleButton = `<button class="btn" data-act="toggle">${item.up ? 'Break' : 'Repair'}</button>`;
    const deleteButton = '<button class="btn" data-act="delete">Delete</button>';
    box.innerHTML = node
      ? `<div><h3>${escape(nameOf(node.id))}</h3><p>${node.up ? 'Working' : 'Broken'}, ${plural(degree, 'link')}</p></div>
         <div class="button-row">${node.kind === 'router' ? '<button class="btn" data-act="from">Make source</button><button class="btn" data-act="to">Make destination</button>' : ''}${toggleButton}${deleteButton}</div>`
      : `<div><h3>${escape(nameOf(link.id))}</h3><p>${link.up ? 'Working' : 'Broken'}</p></div>
         <label class="field row">Delay (ms)<input type="number" id="linkDelay" min="1" max="999" value="${link.delay}"></label>
         <div class="button-row">${toggleButton}${deleteButton}</div>`;
  }

  function renderControls() {
    const routers = N.routers(state.net);
    fillSelect($('src'), routers, state.src);
    fillSelect($('dst'), routers, state.dst);
    const reason = blockedReason();
    $('sendReason').textContent = reason;
    $('send').disabled = $('compareBtn').disabled = Boolean(reason);
    $('dvOptions').hidden = state.method !== 'dv';
    $('floodOptions').hidden = state.method !== 'flood';
    $('methodHelp').textContent = METHODS[state.method].help;
    const settled = state.dv.isConverged();
    $('dvStatus').textContent = settled ? 'Tables are settled.' : `Round ${state.dv.round}: tables are still changing.`;
    $('dvStatus').classList.toggle('busy', !settled);
    $('step').disabled = $('settle').disabled = settled;

    const info = N.TOPOLOGY_INFO[state.topology];
    $('topoInfo').innerHTML = !state.net.nodes.length ? '<h1>New network</h1><p>Nothing here yet.</p>'
      : info ? `<h1>${info.name} network</h1><p>${info.summary} ${info.weakness}</p>`
        : '<h1>Custom network</h1><p>Built or edited by you.</p>';
    all('#topology button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.type === state.topology)));
    $('empty').hidden = state.net.nodes.length > 0;
    $('hint').textContent = {
      move: 'Hover a node for details. Drag to arrange, or click a node or link to change it.',
      node: 'Click empty space to add a node.',
      link: state.linkFrom ? `Now click the node to connect to ${label(state.linkFrom)}. Esc cancels.` : 'Click one node, then another, to link them.',
      break: 'Click a node or link to break it. Click again to repair it.',
      delete: 'Click a node or link to delete it.',
    }[state.tool];
  }

  function render() {
    state.weak = N.weakPoints(state.net);
    renderControls();
    renderCanvas();
    renderSummary();
    renderJourney();
    renderLedger();
    renderInspector();
  }

  function showTab(name) {
    state.tab = name;
    all('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    for (const pane of TABS) $('tab-' + pane).hidden = pane !== name;
    renderCanvas();
  }

  function setMethod(method) {
    stopAnimations();
    state.method = method;
    document.body.dataset.method = method;
    all('#method button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.method === method)));
    render();
  }

  function generate(type, announce = true) {
    const typed = $('count').value;
    const count = N.clampCount(typed);
    if (String(count) !== typed.trim()) toast(`Node count must be from 3 to 20, so ${count} was used.`);
    $('count').value = count;
    loadNetwork(N.buildTopology(type, count), type);
    if (announce) log(`Generated a ${N.TOPOLOGY_INFO[type].name.toLowerCase()} topology with ${count} nodes.`);
  }

  // A new node count redraws a generated network; a hand-built one is left alone.
  function countChanged() {
    if (state.topology) return generate(state.topology);
    $('count').value = N.clampCount($('count').value);
    toast('Choose a topology to build a new network with that many nodes.');
  }

  /* ---------- Demo scenarios ---------- */
  function scenarioNetwork(type, count, method) {
    showView('simulator');
    setTool('move');
    $('auto').checked = true;
    $('count').value = count;
    loadNetwork(N.buildTopology(type, count), type);
    setMethod(method);
  }

  const pick = (index) => N.routers(state.net)[index].id;

  // Send, pause, break something, send again. Gives up if the user changes anything.
  async function sendBreakSend(findTarget) {
    if (!(await send())) return;
    const revision = state.revision;
    const run = state.sendRun;
    await sleep(1500);
    if (revision !== state.revision || run !== state.sendRun) return;
    toggle(findTarget(state.journey.route));
    const after = state.revision;
    await sleep(1100);
    if (after === state.revision) send();
  }

  const SCENARIOS = {
    infinity() {
      showView('simulator');
      setTool('move');
      const net = N.createNetwork();
      const [a, b, c] = [250, 500, 750].map((x) => N.addNode(net, { x, y: 300 }).node);
      N.addLink(net, a.id, b.id);
      const weak = N.addLink(net, b.id, c.id).link;
      $('auto').checked = false;
      state.limit = N.DEFAULT_LIMIT;
      $('limit').value = state.limit;
      loadNetwork(net, null);
      setMethod('dv');
      Object.assign(state, { src: a.id, dst: c.id, tableNode: b.id });
      render();
      toggle(weak.id);
      showTab('table');
      toast('Press “Step one round” and watch B’s cost to C climb. Then turn on split horizon and load this scenario again.');
    },
    failover() {
      scenarioNetwork('ring', 8, 'ls');
      state.dst = pick(3);
      showTab('working');
      render();
      sendBreakSend((route) => N.findLink(state.net, route.path[1], route.path[2]).id);
    },
    shortcut() {
      scenarioNetwork('mesh', 5, 'ls');
      N.findLink(state.net, pick(0), pick(2)).delay = 60;
      state.dst = pick(2);
      newDistanceVector();
      showTab('working');
      render();
      send();
      toast('The direct link takes 60 ms, so the packet goes through a third node over two 10 ms links.');
    },
    flood() {
      scenarioNetwork('mesh', 6, 'flood');
      state.dst = pick(3);
      showTab('working');
      render();
      send();
      toast('Grey rings are duplicate copies being thrown away. The list below shows every one.');
    },
    spof() {
      scenarioNetwork('star', 8, 'ls');
      Object.assign(state, { src: pick(1), dst: pick(5) });
      showTab('weak');
      render();
      const hub = pick(0);
      sendBreakSend(() => hub);
      toast('Watch what happens when the centre of the star fails.');
    },
  };

  /* ---------- Compare topologies view ---------- */
  function runTopologyComparison() {
    const count = Number($('compareCount').value);
    const rows = N.compareTopologies(count);
    const names = rows.map((r) => N.TOPOLOGY_INFO[r.type].name);
    const fragile = N.TOPOLOGY_TYPES.map((type) => {
      const weak = N.weakPoints(N.buildTopology(type, count));
      return weak.nodes.length + weak.links.length;
    });

    const winner = (title, values, lowest, format) => {
      const target = (lowest ? Math.min : Math.max)(...values);
      const winners = names.filter((_, i) => Math.abs(values[i] - target) < 1e-9);
      return `<li><b>${winners.join(' and ')}</b>${title}: ${format(target)}</li>`;
    };
    $('verdicts').innerHTML =
      winner('Cheapest to cable', rows.map((r) => r.links), true, (v) => plural(v, 'link')) +
      winner('Quickest on average', rows.map((r) => r.avgDelay), true, (v) => round(v) + ' ms') +
      winner('Hardest to break with one link', rows.map((r) => r.resilience), false, (v) => round(v) + '% of pairs stay connected') +
      winner('Fewest weak points', fragile, true, (v) => (v ? String(v) : 'none'));

    const column = (title, note, key, format, extra = {}) =>
      ({ title, note, values: rows.map((r) => r[key]), format, better: 'low', ...extra });
    $('matrix').innerHTML = ui.matrix(
      rows.map((r, i) => ({ name: names[i], glyph: ui.glyph(r.type) })),
      [
        column('Links', 'cable cost', 'links', String),
        column('Average hops', 'between any pair', 'avgHops', (v) => String(round(v))),
        column('Average delay', 'between any pair', 'avgDelay', (v) => round(v) + ' ms'),
        column('Resilience', 'after one link breaks', 'resilience', (v) => round(v) + '%', { better: 'high', max: 100 }),
        { title: 'Weak points', note: 'single failures that split it', values: fragile, format: String, better: 'low', color: 'var(--fault)' },
        column('Link State', 'setup messages', 'lsMessages', String, { color: 'var(--ls)' }),
        column('Distance Vector', 'setup messages', 'dvMessages', String, { color: 'var(--dv)' }),
      ]);
    $('reading').innerHTML = `
      <div><dt>Delay against cable</dt><dd>A full mesh reaches everything directly, but its link count grows with the square of the node count.</dd></div>
      <div><dt>Resilience against cost</dt><dd>A ring uses about one link per node and still survives any single link failure, at the price of long paths.</dd></div>
      <div><dt>Routing overhead</dt><dd>Link State floods every advertisement over every link, so dense networks cost it the most messages.</dd></div>`;
  }

  /* ---------- Guide ---------- */
  function buildGuide() {
    $('topoGrid').innerHTML = N.TOPOLOGY_TYPES.map((type) => {
      const info = N.TOPOLOGY_INFO[type];
      return `<article class="topo-entry">${ui.glyph(type)}<div><h3>${info.name}</h3><p>${info.summary}</p>
        <p class="good">${info.strength}</p><p class="weakness">${info.weakness}</p>
        <button class="text-btn" data-open="${type}">Open in simulator</button></div></article>`;
    }).join('');
  }

  /* ---------- Views and theme ---------- */
  const VIEWS = ['home', 'simulator', 'compare', 'guide'];
  let home = null;
  let view = null;
  function showView(name) {
    const changed = view !== name;
    view = name;
    all('.nav-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === name);
      b.setAttribute('aria-current', b.dataset.view === name ? 'page' : 'false');
    });
    for (const each of VIEWS) $('view-' + each).hidden = each !== name;
    $('health').hidden = name !== 'simulator';
    $('scenario').hidden = name === 'home';
    if (name === 'compare') runTopologyComparison();
    if (!changed) return;
    if (name === 'home') home.start();
    else home.stop();
    // The address remembers the page, so a reload or a shared link opens the same one.
    try { history.replaceState(null, '', name === 'home' ? location.pathname + location.search : '#' + name); } catch (e) { /* some file viewers refuse */ }
    window.scrollTo({ top: 0, behavior: 'instant' }); // a new page starts at its top, without gliding
  }

  function setTheme(theme, remember) {
    document.documentElement.dataset.theme = theme;
    $('themeBtn').innerHTML = ui.icon(theme === 'dark' ? 'sun' : 'moon');
    if (remember) try { localStorage.setItem('netscope-theme', theme); } catch (e) { /* private window */ }
  }

  function savedTheme() {
    try { return localStorage.getItem('netscope-theme'); } catch (e) { return null; }
  }

  // Reads a whole number within a range from an input, or restores the old value.
  function readNumber(input, min, max, old, what) {
    const n = Number(input.value);
    if (input.value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max) return n;
    input.value = old;
    toast(`${what} must be a whole number from ${min} to ${max}.`, 'bad');
    return null;
  }

  /* ---------- Wiring ---------- */
  function wire() {
    all('[data-icon]').forEach((el) => { el.innerHTML = ui.icon(el.dataset.icon); });
    $('swap').innerHTML = ui.icon('swap');
    $('topology').innerHTML = N.TOPOLOGY_TYPES.map((t) =>
      `<button role="radio" data-type="${t}" aria-checked="false">${ui.glyph(t)}${N.TOPOLOGY_INFO[t].name}</button>`).join('');

    all('.nav-item, .brand').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
    all('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
    all('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
    all('#method button').forEach((b) => b.addEventListener('click', () => setMethod(b.dataset.method)));
    all('#topology button').forEach((b) => b.addEventListener('click', () => generate(b.dataset.type)));

    $('count').addEventListener('change', countChanged);
    for (const [id, delta] of [['less', -1], ['more', 1]]) {
      $(id).addEventListener('click', () => {
        const next = N.clampCount(N.clampCount($('count').value) + delta);
        if (String(next) === $('count').value) return;
        $('count').value = next;
        countChanged();
      });
    }
    $('showWeak').addEventListener('change', renderCanvas);
    $('showDelays').addEventListener('change', renderCanvas);
    $('randomise').addEventListener('click', () => {
      if (!change(() => {
        if (!state.net.links.length) return false;
        state.net.links.forEach((l) => { l.delay = 5 + Math.floor(Math.random() * 36); });
        return 'Link delays were randomised.';
      })) toast('There are no links to change yet.');
    });
    $('repairAll').addEventListener('click', () => {
      if (!change(() => {
        const broken = [...state.net.nodes, ...state.net.links].filter((x) => !x.up);
        broken.forEach((x) => { x.up = true; });
        return broken.length ? `${plural(broken.length, 'fault')} repaired.` : false;
      })) toast('Nothing is broken.');
    });
    $('clear').addEventListener('click', () => {
      if (!state.net.nodes.length) return;
      loadNetwork(N.createNetwork(), null);
      setTool('node');
      log('Cleared the canvas.');
    });

    $('src').addEventListener('change', (e) => { stopAnimations(); state.src = e.target.value; state.tableNode = state.src; render(); });
    $('dst').addEventListener('change', (e) => { stopAnimations(); state.dst = e.target.value; render(); });
    $('swap').addEventListener('click', () => { stopAnimations(); [state.src, state.dst] = [state.dst, state.src]; render(); });
    $('tableNode').addEventListener('change', (e) => { state.tableNode = e.target.value; renderTable(); });
    $('send').addEventListener('click', send);
    $('compareBtn').addEventListener('click', compare);

    const restart = (why) => {
      stopAnimations();
      newDistanceVector();
      markComparisonStale();
      log(`Distance Vector restarted with ${why} and settled on the current network.`);
      render();
    };
    $('limit').addEventListener('change', (e) => {
      const n = readNumber(e.target, 50, 5000, state.limit, 'The unreachable limit');
      if (n !== null) { state.limit = n; restart(`a ${n} ms limit`); }
    });
    $('split').addEventListener('change', (e) => restart(`split horizon ${e.target.checked ? 'on' : 'off'}`));
    $('ttl').addEventListener('change', (e) => {
      const n = readNumber(e.target, 1, 64, state.ttl, 'Time to live');
      if (n !== null) { stopAnimations(); state.ttl = n; render(); }
    });
    $('auto').addEventListener('change', (e) => {
      if (!e.target.checked) return;
      const done = settleDistanceVector();
      if (done.rounds) { animator.rounds(done.sends); log(`Distance Vector settled in ${plural(done.rounds, 'round')}.`, 'ok'); }
      render();
    });
    $('step').addEventListener('click', () => {
      stopAnimations();
      const step = state.dv.step();
      animator.messages(step.sends);
      log(`Round ${step.round}: ${plural(step.messages, 'message')}. ${step.changed.length ? 'Tables changed at ' + step.changed.map(label).join(', ') + '.' : 'No table changed.'}`);
      state.notice = `Round ${step.round} is done.`;
      if (state.tab !== 'working') showTab('table');
      render();
    });
    $('settle').addEventListener('click', () => {
      stopAnimations();
      const done = settleDistanceVector();
      animator.rounds(done.sends);
      const text = `Distance Vector settled after ${plural(done.rounds, 'more round')} (${plural(done.messages, 'message')}).`;
      log(text, 'ok');
      toast(text, 'ok');
      render();
    });

    // Hovering a station, a table row or a weak point picks it out on the map.
    for (const id of ['resultPath', 'working', 'routingTable', 'weak']) {
      const setFocus = (value) => { if (state.focus !== value) { state.focus = value; renderCanvas(); } };
      $(id).addEventListener('pointerover', (e) => { const el = e.target.closest('[data-focus]'); setFocus(el ? el.dataset.focus : null); });
      $(id).addEventListener('pointerleave', () => setFocus(null));
    }
    $('weak').addEventListener('click', (e) => {
      const button = e.target.closest('[data-break]');
      if (button) { state.focus = null; toggle(button.dataset.break); }
    });

    $('inspector').addEventListener('click', (e) => {
      const button = e.target.closest('[data-act]');
      if (!button) return;
      const id = state.selected;
      const act = button.dataset.act;
      if (act === 'toggle') return toggle(id);
      if (act === 'delete') return remove(id);
      stopAnimations();
      if (act === 'from') { state.src = id; state.tableNode = id; } else state.dst = id;
      render();
    });
    $('inspector').addEventListener('change', (e) => {
      const link = N.getLink(state.net, state.selected);
      if (e.target.id !== 'linkDelay' || !link) return;
      const ms = readNumber(e.target, 1, 999, link.delay, 'Delay');
      if (ms !== null && ms !== link.delay) {
        change(() => { N.setDelay(state.net, link.id, ms); return `${nameOf(link.id)} delay set to ${ms} ms.`; });
      }
    });

    $('speed').addEventListener('input', (e) => {
      animator.setSpeed(Number(e.target.value));
      $('speedOut').textContent = e.target.value + 'x';
    });
    $('scenario').addEventListener('change', (e) => {
      const run = SCENARIOS[e.target.value];
      e.target.value = '';
      e.target.blur();
      if (run) run();
    });

    $('compareCount').addEventListener('input', (e) => { $('compareOut').textContent = e.target.value; runTopologyComparison(); });
    $('topoGrid').addEventListener('click', (e) => {
      const button = e.target.closest('[data-open]');
      if (!button) return;
      scenarioNetwork(button.dataset.open, 8, state.method);
      window.scrollTo(0, 0);
    });

    $('themeBtn').addEventListener('click', () =>
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || $('view-simulator').hidden) return;
      if (e.target.closest('input, select, textarea')) return;
      const tool = { v: 'move', n: 'node', l: 'link', b: 'break', d: 'delete' }[e.key.toLowerCase()];
      if (tool) setTool(tool);
      else if (e.key === 'Escape') { state.linkFrom = null; state.selected = null; render(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected) { e.preventDefault(); remove(state.selected); }
    });
  }

  wire();
  buildGuide();
  setTheme(savedTheme() || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('count').value = 9;
  loadNetwork(N.buildTopology('hybrid', 9), 'hybrid');
  log('Ready. Press Send packet, or load a demo scenario from the top bar.');
  home = ui.createHome({
    open: (type) => scenarioNetwork(type, 8, state.method),
    navigate: showView,
    scenario: (name) => SCENARIOS[name](),
  });
  const wanted = location.hash.slice(1);
  showView(VIEWS.includes(wanted) ? wanted : 'home');
})(globalThis.NetSim);

/* Draws the network in SVG and turns pointer input into simple events for the controller. */
(function (N) {
  'use strict';
  const ui = (N.ui = N.ui || {});
  const NS = 'http://www.w3.org/2000/svg';

  ui.svg = (tag, attrs = {}, parent) => {
    const el = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (parent) parent.appendChild(el);
    return el;
  };

  ui.createCanvas = (svg, handlers) => {
    const svgEl = ui.svg;
    const defs = svgEl('defs', {}, svg);
    const grid = svgEl('pattern', { id: 'graph', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, defs);
    svgEl('path', { d: 'M40 0H0V40', class: 'grid-line' }, grid);
    svgEl('rect', { x: 0, y: 0, width: 1000, height: 600, fill: 'url(#graph)' }, svg);
    const layers = {};
    for (const name of ['links', 'nodes', 'labels', 'fx']) layers[name] = svgEl('g', { class: 'layer-' + name }, svg);
    const rubber = svgEl('line', { class: 'rubber', visibility: 'hidden' }, layers.fx.parentNode);

    const nodeEls = new Map();
    const linkEls = new Map();
    let net = null;
    let view = {};

    const attached = (id) => net.links
      .filter((l) => l.a === id || l.b === id)
      .map((l) => N.getNode(net, l.a === id ? l.b : l.a));

    const busSpan = (bus) => {
      const xs = attached(bus.id).map((n) => n.x);
      const min = Math.min(bus.x - 90, ...xs.map((x) => x - 34));
      const max = Math.max(bus.x + 90, ...xs.map((x) => x + 34));
      return { min: Math.max(6, min), max: Math.min(994, max) };
    };

    // Where a wire from `fromId` towards `toId` starts. On a bus that is the tap under the other node.
    function point(fromId, toId) {
      const from = N.getNode(net, fromId);
      if (from.kind === 'bus') return { x: N.getNode(net, toId).x, y: from.y };
      return { x: from.x, y: from.y };
    }

    function createNode(node, fresh, index) {
      const g = svgEl('g', { 'data-node': node.id, tabindex: 0, role: 'button' }, layers.nodes);
      // The click target sits outside the animated group, so a node is clickable while it pops in.
      if (node.kind !== 'bus') svgEl('circle', { class: 'hit' }, g);
      const pop = svgEl('g', { class: 'pop' }, g);
      if (node.kind === 'bus') {
        svgEl('rect', { class: 'risk', rx: 9, height: 18, y: -9 }, pop);
        svgEl('rect', { class: 'body', rx: 8, height: 16, y: -8 }, pop);
      } else {
        svgEl('circle', { class: 'risk' }, pop);
        svgEl('circle', { class: 'body' }, pop);
      }
      svgEl('text', { class: 'name' }, pop);
      svgEl('path', { class: 'cross', d: 'M12 -24 l12 12 M24 -24 l-12 12' }, pop);
      svgEl('text', { class: 'role' }, g);
      g.addEventListener('pointerenter', () => handlers.hover(node.id));
      g.addEventListener('pointerleave', () => handlers.hover(null));
      if (fresh) {
        pop.style.animationDelay = Math.min(index * 35, 600) + 'ms';
        g.classList.add('enter');
        pop.addEventListener('animationend', () => g.classList.remove('enter'), { once: true });
      }
      return g;
    }

    function updateNode(g, node, radius) {
      g.setAttribute('transform', `translate(${node.x} ${node.y})`);
      const cls = g.classList;
      cls.add('node');
      cls.toggle('bus', node.kind === 'bus');
      cls.toggle('down', !node.up);
      cls.toggle('selected', view.selected === node.id);
      cls.toggle('linking', view.linkFrom === node.id);
      cls.toggle('onpath', Boolean(view.path && view.path.includes(node.id)));
      cls.toggle('reached', Boolean(view.reached && view.reached.includes(node.id)));
      cls.toggle('weak', Boolean(view.weak && view.weak.has(node.id)));
      cls.toggle('focus', view.focus === node.id);
      cls.toggle('source', node.id === view.src);
      cls.toggle('target', node.id === view.dst);
      const risk = g.querySelector('.risk');
      const body = g.querySelector('.body');
      const name = g.querySelector('.name');
      if (node.kind === 'bus') {
        const span = busSpan(node);
        body.setAttribute('x', span.min - node.x);
        body.setAttribute('width', span.max - span.min);
        risk.setAttribute('x', span.min - node.x);
        risk.setAttribute('width', span.max - span.min);
        name.textContent = 'Shared bus';
      } else {
        body.setAttribute('r', radius);
        risk.setAttribute('r', radius + 6);
        g.querySelector('.hit').setAttribute('r', radius);
        name.textContent = node.label;
      }
      const role = node.id === view.src ? 'Source' : node.id === view.dst ? 'Destination' : '';
      const roleText = g.querySelector('.role');
      roleText.setAttribute('y', node.y < 545 ? radius + 20 : -radius - 11);
      roleText.textContent = role;
      g.setAttribute('aria-label', `${node.kind === 'bus' ? 'Shared bus' : 'Node ' + node.label}, ${node.up ? 'working' : 'broken'}`);
    }

    function createLink(link, fresh) {
      const g = svgEl('g', { class: 'link', 'data-link': link.id }, layers.links);
      svgEl('line', { class: 'risk' }, g);
      svgEl('line', { class: 'hit' }, g);
      const wire = svgEl('line', { class: 'wire' }, g);
      svgEl('path', { class: 'gap' }, g);
      const label = svgEl('g', { class: 'delay' }, layers.labels);
      svgEl('rect', { x: -23, y: -10, width: 46, height: 20, rx: 3 }, label);
      svgEl('text', {}, label);
      // The draw-in uses the dash pattern, so skip it when motion is off or broken links would look whole.
      if (fresh && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        g.classList.add('enter');
        wire.setAttribute('pathLength', 1);
        wire.addEventListener('animationend', () => { g.classList.remove('enter'); wire.removeAttribute('pathLength'); }, { once: true });
      }
      g.addEventListener('pointerenter', () => label.classList.add('hover', 'show'));
      g.addEventListener('pointerleave', () => { label.classList.remove('hover'); if (!label.dataset.keep) label.classList.remove('show'); });
      return { g, label };
    }

    function onPath(link, path) {
      if (!path) return false;
      return path.some((id, i) => i > 0 &&
        ((path[i - 1] === link.a && id === link.b) || (path[i - 1] === link.b && id === link.a)));
    }

    function updateLink(els, link, dense) {
      const p = point(link.a, link.b);
      const q = point(link.b, link.a);
      for (const line of els.g.querySelectorAll('line')) {
        line.setAttribute('x1', p.x); line.setAttribute('y1', p.y);
        line.setAttribute('x2', q.x); line.setAttribute('y2', q.y);
      }
      const path = onPath(link, view.path);
      const focus = view.focus === link.id;
      els.g.classList.toggle('down', !N.isLinkLive(net, link));
      els.g.classList.toggle('selected', view.selected === link.id);
      els.g.classList.toggle('onpath', path);
      els.g.classList.toggle('planned', onPath(link, view.planned));
      els.g.classList.toggle('weak', Boolean(view.weak && view.weak.has(link.id)));
      els.g.classList.toggle('focus', focus);
      // A cross marks where a broken link is cut.
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      els.g.querySelector('.gap').setAttribute('d', `M${mx - 7} ${my - 7}l14 14M${mx + 7} ${my - 7}l-14 14`);
      // Label slightly off-centre so crossing links in a mesh do not stack their labels.
      // On a broken link it also stays clear of the cross.
      const t = N.isLinkLive(net, link) ? 0.42 : 0.28;
      els.label.setAttribute('transform', `translate(${p.x + (q.x - p.x) * t} ${p.y + (q.y - p.y) * t})`);
      els.label.querySelector('text').textContent = link.delay + ' ms';
      els.label.classList.toggle('cut', !N.isLinkLive(net, link));
      const keep = path || focus || view.selected === link.id;
      els.label.dataset.keep = keep ? '1' : '';
      // A broken link shows its cross instead of its delay.
      els.label.classList.toggle('quiet', dense || !view.showDelays || !N.isLinkLive(net, link));
      els.label.classList.toggle('strong', path || focus);
      els.label.classList.toggle('show', keep || els.label.classList.contains('hover'));
    }

    function render(network, nextView) {
      net = network;
      view = nextView;
      const routers = N.routers(net).length;
      const dense = net.links.length > 28;
      const radius = routers > 14 ? 18 : 22;
      svg.classList.toggle('dense', dense);
      svg.dataset.tool = view.tool;
      const fresh = nodeEls.size === 0;
      for (const [id, g] of nodeEls) if (!N.getNode(net, id)) { g.remove(); nodeEls.delete(id); }
      for (const [id, els] of linkEls) if (!N.getLink(net, id)) { els.g.remove(); els.label.remove(); linkEls.delete(id); }
      for (const link of net.links) {
        if (!linkEls.has(link.id)) linkEls.set(link.id, createLink(link, true));
        updateLink(linkEls.get(link.id), link, dense);
      }
      net.nodes.forEach((node, i) => {
        if (!nodeEls.has(node.id)) nodeEls.set(node.id, createNode(node, true, fresh ? i : 0));
        updateNode(nodeEls.get(node.id), node, radius);
      });
      if (!view.linkFrom) rubber.setAttribute('visibility', 'hidden');
    }

    // Forget every element so the next render plays the build-in animation again.
    function reset() {
      nodeEls.clear();
      linkEls.clear();
      for (const name of ['links', 'nodes', 'labels']) layers[name].replaceChildren();
    }

    /* ---------- Input ---------- */
    function toLocal(event) {
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      return { x: Math.round(Math.min(970, Math.max(30, p.x))), y: Math.round(Math.min(570, Math.max(30, p.y))) };
    }

    let press = null;
    svg.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const node = event.target.closest('[data-node]');
      const link = event.target.closest('[data-link]');
      press = { node: node && node.dataset.node, link: link && link.dataset.link,
        x: event.clientX, y: event.clientY, dragging: false };
      if (press.node) svg.setPointerCapture(event.pointerId);
    });
    svg.addEventListener('pointermove', (event) => {
      if (view.linkFrom && N.getNode(net, view.linkFrom)) {
        const from = N.getNode(net, view.linkFrom);
        const to = toLocal(event);
        const attrs = { x1: from.kind === 'bus' ? to.x : from.x, y1: from.y, x2: to.x, y2: to.y, visibility: 'visible' };
        for (const [k, v] of Object.entries(attrs)) rubber.setAttribute(k, v);
      }
      if (!press || !press.node || view.tool !== 'move') return;
      if (!press.dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) return;
      press.dragging = true;
      handlers.drag(press.node, toLocal(event));
    });
    svg.addEventListener('pointerup', (event) => {
      if (!press) return;
      const { node, link, dragging } = press;
      press = null;
      if (dragging) return;
      if (node) handlers.node(node);
      else if (link) handlers.link(link);
      else handlers.empty(toLocal(event));
    });
    svg.addEventListener('pointercancel', () => { press = null; });
    svg.addEventListener('keydown', (event) => {
      const node = event.target.closest('[data-node]');
      if (node && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        handlers.node(node.dataset.node);
      }
    });

    return { render, reset, point, layer: layers.fx };
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

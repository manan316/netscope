/* The Home page: a network that glides between the six topologies, and sections that reveal on scroll. */
(function (N) {
  'use strict';
  const ui = (N.ui = N.ui || {});
  const $ = (id) => document.getElementById(id);
  const ORDER = ['ring', 'star', 'mesh', 'tree', 'hybrid', 'bus'];
  const COUNT = 8;
  const BUS_Y = 300;

  // Where each of the eight nodes sits, and which pairs are joined, for one topology.
  function shape(type) {
    const net = N.buildTopology(type, COUNT);
    const routers = N.routers(net);
    const index = new Map(routers.map((r, i) => [r.id, i]));
    const links = new Set();
    for (const l of net.links) {
      const a = index.get(l.a);
      const b = index.get(l.b);
      if (a === undefined || b === undefined) links.add('bus-' + (a === undefined ? b : a));
      else links.add(Math.min(a, b) + '-' + Math.max(a, b));
    }
    const { dist } = N.dijkstra(net, routers[0].id);
    const far = routers.slice(1).sort((a, b) => dist[b.id] - dist[a.id])[0];
    const route = N.linkStateRoute(net, routers[0].id, far.id);
    const weak = N.weakPoints(net);
    return {
      net, links, route,
      points: routers.map((r) => ({ x: r.x, y: r.y })),
      path: route.path.map((id) => (index.has(id) ? index.get(id) : 'bus')),
      bus: type === 'bus' ? 1 : 0,
      figures: { links: net.links.length, resilience: N.resilience(net), weak: weak.nodes.length + weak.links.length },
    };
  }

  ui.createHome = ({ open, navigate, scenario }) => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const svg = $('morph');
    const make = (tag, attrs, parent = svg) => ui.svg(tag, attrs, parent);
    const shapes = Object.fromEntries(ORDER.map((t) => [t, shape(t)]));

    const wires = new Map();
    const wireLayer = make('g', {});
    for (let a = 0; a < COUNT; a++) {
      for (let b = a + 1; b < COUNT; b++) wires.set(`${a}-${b}`, make('line', { class: 'wire' }, wireLayer));
      wires.set(`bus-${a}`, make('line', { class: 'wire' }, wireLayer));
    }
    const bar = make('rect', { class: 'bus-bar', x: 60, y: BUS_Y - 7, width: 880, height: 14, rx: 7 });
    const trail = make('polyline', { class: 'route' });
    const orbs = Array.from({ length: COUNT }, (_, i) => {
      const g = make('g', {});
      make('circle', { class: 'orb', r: 25 }, g);
      make('text', { class: 'orb-name' }, g).textContent = 'ABCDEFGH'[i];
      return g;
    });
    const packet = make('circle', { class: 'packet', r: 8 });
    packet.style.opacity = 0; // hidden until it has somewhere to be

    // What is on screen right now; a morph interpolates from here to the next shape.
    const now = {
      points: Array.from({ length: COUNT }, () => ({ x: 500, y: BUS_Y })),
      alpha: new Map([...wires.keys()].map((k) => [k, 0])),
      bus: 0,
      scale: 0,
    };
    let current = ORDER[0];
    let run = 0;
    let timer = null;
    let playing = !reduced.matches;
    let active = false;

    const nextFrame = (fn) => (document.hidden ? setTimeout(() => fn(performance.now()), 32) : requestAnimationFrame(fn));
    function tween(duration, draw) {
      const mine = run;
      if (reduced.matches) { draw(1); return Promise.resolve(true); } // no motion: jump to the result
      return new Promise((resolve) => {
        const start = performance.now();
        const frame = (time) => {
          if (mine !== run) return resolve(false);
          const t = Math.min(1, Math.max(0, (time - start) / duration));
          draw(t);
          if (t < 1) nextFrame(frame);
          else resolve(true);
        };
        nextFrame(frame);
      });
    }

    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    const mix = (a, b, t) => a + (b - a) * t;

    function paint() {
      for (const [key, line] of wires) {
        const alpha = now.alpha.get(key);
        line.style.opacity = alpha;
        if (!alpha) continue;
        const [a, b] = key.split('-');
        const from = now.points[a === 'bus' ? Number(b) : Number(a)];
        const to = a === 'bus' ? { x: from.x, y: BUS_Y } : now.points[Number(b)];
        line.setAttribute('x1', from.x); line.setAttribute('y1', from.y);
        line.setAttribute('x2', to.x); line.setAttribute('y2', to.y);
      }
      bar.style.opacity = now.bus;
      orbs.forEach((g, i) => {
        g.setAttribute('transform', `translate(${now.points[i].x} ${now.points[i].y}) scale(${now.scale})`);
      });
    }

    // The screen points a packet passes through, including the run along the bus.
    function trace(target) {
      const out = [];
      target.path.forEach((step, i) => {
        if (step === 'bus') {
          out.push({ x: now.points[target.path[i - 1]].x, y: BUS_Y }, { x: now.points[target.path[i + 1]].x, y: BUS_Y });
        } else out.push(now.points[step]);
      });
      return out;
    }

    async function sendPacket(target) {
      const points = trace(target);
      const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
      const total = lengths.reduce((a, b) => a + b, 0);
      packet.setAttribute('cx', points[0].x);
      packet.setAttribute('cy', points[0].y);
      packet.style.opacity = 1;
      const done = await tween(Math.min(1900, 500 + total * 1.3), (t) => {
        let left = ease(t) * total;
        let i = 0;
        while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
        const part = lengths[i] ? Math.min(1, left / lengths[i]) : 1;
        const at = { x: mix(points[i].x, points[i + 1].x, part), y: mix(points[i].y, points[i + 1].y, part) };
        packet.setAttribute('cx', at.x);
        packet.setAttribute('cy', at.y);
        trail.setAttribute('points', [...points.slice(0, i + 1), at].map((p) => `${p.x},${p.y}`).join(' '));
      });
      if (done) packet.style.opacity = 0; // the lit route stays behind
    }

    function caption(type) {
      const info = N.TOPOLOGY_INFO[type];
      const { figures } = shapes[type];
      $('stageName').textContent = info.name;
      $('stageSummary').textContent = `${info.summary} ${info.weakness}`;
      $('stageLinks').textContent = figures.links;
      $('stageResilience').textContent = Math.round(figures.resilience) + '%';
      $('stageWeak').textContent = figures.weak;
      [...$('picker').children].forEach((b) => b.setAttribute('aria-checked', String(b.dataset.type === type)));
    }

    async function show(type) {
      current = type;
      run++;
      const target = shapes[type];
      caption(type);
      trail.setAttribute('points', '');
      packet.style.opacity = 0;
      const from = {
        points: now.points.map((p) => ({ ...p })), alpha: new Map(now.alpha), bus: now.bus, scale: now.scale,
      };
      const done = await tween(1100, (t) => {
        const e = ease(t);
        now.points.forEach((p, i) => {
          p.x = mix(from.points[i].x, target.points[i].x, e);
          p.y = mix(from.points[i].y, target.points[i].y, e);
        });
        for (const key of wires.keys()) {
          const goal = target.links.has(key) ? (type === 'mesh' ? 0.55 : 1) : 0;
          now.alpha.set(key, mix(from.alpha.get(key), goal, e));
        }
        now.bus = mix(from.bus, target.bus, e);
        now.scale = mix(from.scale, 1, e);
        paint();
      });
      if (done) await sendPacket(target);
    }

    function schedule() {
      clearTimeout(timer);
      if (!playing || !active) return;
      timer = setTimeout(() => {
        if (!document.hidden) show(ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]);
        schedule();
      }, 5200);
    }

    function setPlaying(value) {
      playing = value;
      $('play').setAttribute('aria-pressed', String(!value));
      $('play').innerHTML = ui.icon(value ? 'pause' : 'play');
      $('play').title = value ? 'Pause the animation' : 'Play the animation';
      $('play').setAttribute('aria-label', $('play').title);
      schedule();
    }

    /* ---------- The content below the network ---------- */
    const rows = N.compareTopologies(COUNT).sort((a, b) => b.resilience - a.resilience || a.links - b.links);
    $('tradeoff').innerHTML = rows.map((r) => `<div class="trade-row"><strong>${N.TOPOLOGY_INFO[r.type].name}</strong>
      <div class="track"><span style="--w:${r.resilience}%"></span></div><b>${Math.round(r.resilience)}%</b>
      <small>${r.links} links</small></div>`).join('');
    $('picker').innerHTML = ORDER.map((t) =>
      `<button role="radio" data-type="${t}" aria-checked="false">${N.TOPOLOGY_INFO[t].name}</button>`).join('');

    $('picker').addEventListener('click', (e) => {
      const button = e.target.closest('[data-type]');
      if (!button) return;
      setPlaying(false); // a choice made by hand should stay on screen
      show(button.dataset.type);
    });
    $('play').addEventListener('click', () => setPlaying(!playing));
    $('stageOpen').addEventListener('click', () => open(current));
    $('view-home').addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]');
      const demo = e.target.closest('[data-scenario]');
      if (go) navigate(go.dataset.go);
      if (demo) scenario(demo.dataset.scenario);
    });

    // Reveal each block once, when it first comes into view.
    const blocks = [...document.querySelectorAll('#view-home .reveal')];
    let watcher = null;
    if ('IntersectionObserver' in window && !reduced.matches) {
      document.documentElement.classList.add('js-reveal');
      watcher = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('in');
          watcher.unobserve(entry.target);
        }
      }, { threshold: 0.12 });
    } else blocks.forEach((b) => b.classList.add('in'));

    let started = false;
    function start() {
      active = true;
      if (watcher) blocks.filter((b) => !b.classList.contains('in')).forEach((b) => watcher.observe(b));
      if (!started) {
        started = true;
        paint();
        // The opening reveal: the headline settles first, then the nodes fly out from the centre.
        setTimeout(() => { if (active) { show(current); schedule(); } }, reduced.matches ? 0 : 650);
      } else {
        show(current);
        schedule();
      }
    }

    function stop() {
      active = false;
      run++;
      clearTimeout(timer);
    }

    setPlaying(playing);
    return { start, stop };
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

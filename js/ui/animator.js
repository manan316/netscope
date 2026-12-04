/* Packet animations. Every animation returns a promise: true if it finished, false if cancelled. */
(function (N) {
  'use strict';
  const ui = (N.ui = N.ui || {});

  ui.createAnimator = (canvas) => {
    // Packets and control messages live in separate groups so one can be cancelled without the other.
    const packets = ui.svg('g', { class: 'fx' }, canvas.layer);
    const control = ui.svg('g', { class: 'fx' }, canvas.layer);
    const runs = { packet: 0, control: 0 };
    let speed = 1;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    const nextFrame = (fn) =>
      document.hidden ? setTimeout(() => fn(performance.now()), 32) : requestAnimationFrame(fn);

    // Calls draw(progress 0..1) until the duration has passed or the channel is cancelled.
    function tween(channel, duration, draw) {
      const run = runs[channel];
      const length = reduced.matches ? 1 : duration / speed;
      return new Promise((resolve) => {
        const start = performance.now();
        const frame = (now) => {
          if (run !== runs[channel]) return resolve(false);
          const progress = Math.min(1, Math.max(0, (now - start) / length));
          draw(progress);
          if (progress < 1) nextFrame(frame);
          else resolve(true);
        };
        nextFrame(frame);
      });
    }

    const mix = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

    // Position a fraction `t` of the way along a line made of several points.
    function along(points, t) {
      const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
      let left = t * lengths.reduce((a, b) => a + b, 0);
      for (let i = 0; i < lengths.length; i++) {
        if (left <= lengths[i] || i === lengths.length - 1) {
          const at = mix(points[i], points[i + 1], lengths[i] ? Math.min(1, left / lengths[i]) : 1);
          return { at, passed: [...points.slice(0, i + 1), at] };
        }
        left -= lengths[i];
      }
      return { at: points[0], passed: [points[0]] };
    }

    // A packet is drawn as a solid token with a white rim, like a marker on a route chart.
    function dot(parent, radius, color) {
      const g = ui.svg('g', {}, parent);
      ui.svg('circle', { r: radius + 3, fill: '#fff' }, g);
      ui.svg('circle', { r: radius }, g).style.fill = color;
      return g;
    }
    const move = (el, p) => el.setAttribute('transform', `translate(${p.x} ${p.y})`);

    // Expanding ring that marks an arrival (or a dead end, with a cross).
    function burst(at, color, cross) {
      const g = ui.svg('g', {}, packets);
      move(g, at);
      const ring = ui.svg('circle', { r: 20, fill: 'none', 'stroke-width': 4 }, g);
      ring.style.stroke = color;
      if (cross) ui.svg('path', { d: 'M-11 -11 L11 11 M11 -11 L-11 11', 'stroke-width': 5, 'stroke-linecap': 'round' }, g).style.stroke = color;
      return tween('packet', 700, (t) => {
        ring.setAttribute('r', 20 + t * 30);
        g.setAttribute('opacity', 1 - t * t);
      }).then((done) => { g.remove(); return done; });
    }

    const colors = { ls: 'var(--ls)', dv: 'var(--dv)', flood: 'var(--flood)' };
    const OK = 'var(--good)';
    const BAD = 'var(--fault)';

    // Send one packet along a path, one hop at a time. `arrived(i)` fires as it reaches path[i].
    async function packet(net, path, method, delivered, arrived = () => {}) {
      cancel('packet');
      const color = colors[method];
      const trail = ui.svg('polyline', { fill: 'none', 'stroke-width': 9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, packets);
      trail.style.stroke = color;
      const body = dot(packets, 8, 'var(--ink)');
      let travelled = [];
      for (let i = 1; i < path.length; i++) {
        const link = N.findLink(net, path[i - 1], path[i]);
        const points = [canvas.point(path[i - 1], path[i]), canvas.point(path[i], path[i - 1])];
        // Coming off a bus, the signal first runs along the cable to the next tap.
        if (travelled.length) points.unshift(travelled[travelled.length - 1]);
        move(body, points[0]);
        const done = await tween('packet', Math.min(1100, 340 + link.delay * 14), (t) => {
          const step = along(points, t);
          move(body, step.at);
          trail.setAttribute('points', [...travelled, ...step.passed].map((p) => `${p.x},${p.y}`).join(' '));
        });
        if (!done) return false;
        arrived(i);
        travelled = [...travelled, ...points];
      }
      const end = travelled.length ? travelled[travelled.length - 1] : N.getNode(net, path[0]);
      body.remove();
      const done = await burst(end, delivered ? OK : BAD, !delivered);
      if (done) trail.remove();
      return done;
    }

    // Replay a flood: every copy travels for as long as its link's delay.
    async function flood(net, events, source, target, delivered) {
      cancel('packet');
      if (!events.length) return burst(N.getNode(net, source), BAD, true);
      const horizon = Math.max(...events.map((e) => e.end));
      const total = Math.min(7000, Math.max(1400, horizon * 55));
      const items = events.map((e) => {
        const points = [canvas.point(e.from, e.to), canvas.point(e.to, e.from)];
        if (N.getNode(net, e.from).kind === 'bus') {
          const feed = events.find((f) => f.to === e.from && !f.duplicate);
          if (feed) points.unshift(canvas.point(e.from, feed.from));
        }
        return { e, points, el: null, landed: false };
      });
      let arrived = false;
      const done = await tween('packet', total, (progress) => {
        const now = progress * horizon;
        for (const item of items) {
          if (item.landed || now < item.e.start) continue;
          if (!item.el) item.el = dot(packets, 7, colors.flood);
          const t = Math.min(1, (now - item.e.start) / (item.e.end - item.e.start));
          move(item.el, along(item.points, t).at);
          if (t < 1) continue;
          item.landed = true;
          item.el.remove();
          const at = item.points[item.points.length - 1];
          if (item.e.duplicate) burst(at, 'var(--wire)', false);
          else if (N.getNode(net, item.e.to).kind !== 'bus') {
            burst(at, item.e.to === target ? OK : colors.flood, false);
            arrived = arrived || item.e.to === target;
          }
        }
      });
      if (!done) return false;
      return delivered && arrived ? true : burst(N.getNode(net, delivered ? target : source), delivered ? OK : BAD, !delivered);
    }

    // One round of Distance Vector messages, all travelling at once.
    function messages(sends, duration = 620) {
      cancel('control');
      const items = sends.map((s) => ({
        points: [canvas.point(s.from, s.to), canvas.point(s.to, s.from)],
        el: dot(control, 4.5, colors.dv),
      }));
      return tween('control', duration, (t) => {
        for (const item of items) move(item.el, along(item.points, 0.08 + t * 0.84).at);
      }).then((done) => { if (done) control.replaceChildren(); return done; });
    }

    // Play several rounds one after another (long count-to-infinity runs are cut short).
    async function rounds(list) {
      cancel('control');
      const shown = list.slice(0, 10);
      for (const sends of shown) {
        if (!(await messages(sends, shown.length > 4 ? 380 : 560))) return false;
      }
      return true;
    }

    function cancel(channel) {
      for (const name of channel ? [channel] : ['packet', 'control']) {
        runs[name]++;
        (name === 'packet' ? packets : control).replaceChildren();
      }
    }

    return { packet, flood, messages, rounds, cancel, setSpeed: (value) => { speed = value; } };
  };
})((globalThis.NetSim = globalThis.NetSim || {}));

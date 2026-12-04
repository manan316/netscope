/* Small inline icon set, so the app needs no external files. */
(function (N) {
  'use strict';
  const ui = (N.ui = N.ui || {});

  const paths = {
    logo: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M10.8 7.2 6.2 15.8M13.2 7.2l4.6 8.6M7.5 18h9"/>',
    network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
    chart: '<path d="M4 4v16h16M9 16v-5M13 16V8M17 16v-8"/>',
    book: '<path d="M5 4h13v16H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h11"/>',
    node: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>',
    link: '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500"/>',
    shield: '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    alert: '<path d="M12 4 3 19h18zM12 10v4M12 17h.01"/>',
    spark: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',
    cursor: '<path d="m6 4 12 7-5 1.500-2.500 5z"/>',
    addNode: '<circle cx="10" cy="14" r="6"/><path d="M18 3v6M15 6h6"/>',
    bolt: '<path d="M13 3 6 13h5l-1 8 8-11h-5z"/>',
    trash: '<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
    send: '<path d="M4 12 20 4l-5 16-3-7z M12 13l8-9"/>',
    pause: '<path d="M9 6v12M15 6v12"/>',
    play: '<path d="M8 5.500 19 12 8 18.500z"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>',
    moon: '<path d="M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500z"/>',
  };

  ui.icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
})((globalThis.NetSim = globalThis.NetSim || {}));

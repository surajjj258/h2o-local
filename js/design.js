// Which visual design is active, plus small presentation helpers shared by
// the designs. The design itself is picked before first paint by the inline
// script in index.html (?design=a|b|c, remembered in localStorage).

export const DESIGNS = ['classic', 'a', 'b', 'c'];
export const DESIGN = document.documentElement.dataset.design || 'classic';

/** Local / private-network hosts (dev server on this PC or seen from a phone on the same Wi-Fi). */
export const DEV_HOST = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[\w-]+\.local)$/
  .test(location.hostname);

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Short status tags for the console design: [ OK ] [ LOW ] ... */
export const STATUS_TAG = { normal: 'OK', low: 'LOW', full: 'HIGH', filling: 'FILL', offline: 'STALE', none: '....' };

/** Small line above the level, per design. */
export const KICKER = { classic: '', a: '~$ status tank0', b: 'Rooftop tank', c: 'Water level' };

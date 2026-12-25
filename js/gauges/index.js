// Picks the hero gauge for the active design. Every gauge has the same
// interface: set({ pct, filling, stale, status }) with pct = null for "no data".
import { DESIGN } from '../design.js';
import { createTank } from '../tank.js';
import { createConsoleGauge } from './console.js';
import { createOceanGauge } from './ocean.js';
import { createDialGauge } from './dial.js';

const GAUGES = { a: createConsoleGauge, b: createOceanGauge, c: createDialGauge };

export function createGauge(container, root) {
  return (GAUGES[DESIGN] || createTank)(container, root);
}

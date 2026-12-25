// Small environment helpers.

/** Local / private-network hosts (dev server on this PC or seen from a phone on the same Wi-Fi). */
export const DEV_HOST = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[\w-]+\.local)$/
  .test(location.hostname);

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

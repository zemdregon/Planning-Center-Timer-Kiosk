'use strict';
const { nativeFetch } = require('./native-bridge');
globalThis.fetch = nativeFetch;
// Native HTTP times each individual request. Several requests (pages,
// folders and plans) share a deadline even on hosts without browser timers.
globalThis.AbortSignal = {
  timeout(ms) {
    const until = Date.now() + ms;
    return { get aborted() { return Date.now() >= until; } };
  },
};

// bcrypt's cooperative work queue has no browser timer in the TV runtime.
if (typeof globalThis.setTimeout !== 'function') globalThis.setTimeout = callback => Promise.resolve().then(callback);

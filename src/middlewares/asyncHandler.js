'use strict';

/**
 * asyncHandler — wraps an async route handler so any rejected promise is routed
 * to Express's error middleware via next(err), instead of becoming an unhandled
 * rejection that can crash the process.
 *
 * NOTE on Express 5: v5 actually forwards rejected promises from async handlers
 * automatically. We keep this explicit wrapper anyway so the intent is obvious at
 * every call site and the code behaves identically if it's ever run on Express 4
 * or the handler isn't strictly async. It's a tiny, zero-cost safety net.
 *
 * Usage: router.post('/', asyncHandler(async (req, res) => { ... }))
 */
function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    // Promise.resolve() so a non-promise return value is handled too.
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;

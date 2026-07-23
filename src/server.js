'use strict';

// Load .env FIRST — before anything that reads process.env at require-time
// (config/db.js picks log levels from NODE_ENV, upload.js resolves UPLOAD_DIR,
// etc.). Requiring app before this would freeze those with the wrong values.
// quiet: true suppresses dotenv v17's promotional startup banner so our own boot
// logs stay clean.
require('dotenv').config({ quiet: true });

const app = require('./app');
// server.js imports the Prisma singleton ONLY to disconnect it on shutdown — a
// process-lifecycle concern, not data access. All real DB work still goes through
// the repositories.
const prisma = require('./config/db');

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Server listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
  // eslint-disable-next-line no-console
  console.log(`API docs available at http://localhost:${PORT}/api-docs`);
});

/**
 * Graceful shutdown.
 *
 * On SIGINT (Ctrl-C) / SIGTERM (container stop), we:
 *   1. stop accepting new connections and let in-flight requests finish
 *      (server.close),
 *   2. disconnect Prisma so the DB connection pool is released cleanly,
 *   3. exit.
 * A hard timeout force-exits if something hangs, so the process can't get stuck
 * shutting down (e.g. a slow/stuck connection).
 */
let shuttingDown = false;

async function shutdown(signal) {
  // Guard against a second signal re-entering shutdown mid-flight.
  if (shuttingDown) return;
  shuttingDown = true;

  // eslint-disable-next-line no-console
  console.log(`\n${signal} received — shutting down gracefully...`);

  // Force-exit safety net if graceful close takes too long.
  const forceExit = setTimeout(() => {
    // eslint-disable-next-line no-console
    console.error('Graceful shutdown timed out — forcing exit.');
    process.exit(1);
  }, 10000);
  // Don't let this timer itself keep the event loop alive.
  forceExit.unref();

  server.close(async (err) => {
    if (err) {
      // eslint-disable-next-line no-console
      console.error('Error closing HTTP server:', err);
    }

    try {
      await prisma.$disconnect();
    } catch (disconnectErr) {
      // eslint-disable-next-line no-console
      console.error('Error disconnecting Prisma:', disconnectErr);
    }

    clearTimeout(forceExit);
    process.exit(err ? 1 : 0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

/**
 * Last-resort logger for promise rejections that weren't handled anywhere. We log
 * (rather than crash immediately) so the failure is visible; a real deployment
 * would also alert on this. Note: errors inside request handlers are already
 * caught by asyncHandler, so this should only fire for bugs outside the request
 * lifecycle.
 */
process.on('unhandledRejection', (reason) => {
  // eslint-disable-next-line no-console
  console.error('Unhandled promise rejection:', reason);
});

module.exports = server;

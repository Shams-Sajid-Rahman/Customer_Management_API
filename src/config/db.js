'use strict';

const { PrismaClient } = require('@prisma/client');

/**
 * Shared PrismaClient singleton.
 *
 * WHY a singleton: each PrismaClient opens its own connection pool. Creating a
 * new client per request (or per repository) would exhaust MySQL connections
 * fast. One instance for the whole process is the documented Prisma best practice.
 *
 * Layer note: although repositories are the only layer that TALKS to the DB,
 * they import THIS shared instance rather than `@prisma/client` directly — so
 * there is exactly one client, configured in exactly one place.
 */

const isDevelopment = process.env.NODE_ENV === 'development';

/**
 * Log levels are environment-driven:
 * - development: verbose ('query','info','warn','error') to aid local debugging.
 * - everything else (production/test): warnings and errors only, so we don't
 *   spam logs with every query or leak query text/params into prod logs.
 */
const logLevels = isDevelopment ? ['query', 'info', 'warn', 'error'] : ['warn', 'error'];

/**
 * Cache the client on globalThis. In dev, tools like nodemon can re-require
 * modules; reusing a cached instance prevents spinning up multiple clients (and
 * multiple connection pools) during a single running process. In production the
 * module is required once, so this is effectively just a plain singleton.
 */
const globalForPrisma = globalThis;

const prisma =
  globalForPrisma.__prismaClient ||
  new PrismaClient({
    log: logLevels,
  });

if (isDevelopment) {
  globalForPrisma.__prismaClient = prisma;
}

module.exports = prisma;

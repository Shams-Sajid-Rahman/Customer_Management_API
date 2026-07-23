'use strict';

const ApiError = require('../utils/ApiError');

/**
 * notFound — terminal middleware for any request that matched no route.
 *
 * Mounted AFTER all routers. Instead of letting Express send its default HTML
 * 404, it forwards an ApiError.notFound so the response goes through the same
 * global error handler and comes back in our standard JSON envelope.
 */
function notFound(req, res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

module.exports = notFound;

'use strict';

const fs = require('fs');
const ApiError = require('../utils/ApiError');

/**
 * The SINGLE global error handler. Every error in the app funnels here (thrown
 * ApiErrors, rejected promises via asyncHandler, Prisma errors, Multer errors,
 * and unexpected bugs) and leaves as one consistent JSON envelope:
 *   { success: false, message, details? }
 *
 * Its core job is TRANSLATION: turn low-level library errors (Prisma, Multer)
 * into the same ApiError shape as our application-level checks, so the client
 * never sees a raw Prisma/Multer error and never sees two different error formats.
 */

// Maps DB column names (as they appear in Prisma's P2002 meta.target) back to the
// API field names the client sent. Our columns are snake_case via @map, so a
// conflict on `national_id_number` must be reported as `nationalIdNumber`.
const COLUMN_TO_FIELD = {
  email: 'email',
  national_id_number: 'nationalIdNumber',
  nationalIdNumber: 'nationalIdNumber',
  number: 'number',
};

// Human-friendly conflict messages per field. Falls back to a generic message.
const CONFLICT_MESSAGE = {
  email: 'A customer with this email already exists',
  nationalIdNumber: 'A customer with this national ID number already exists',
  number: 'This phone number is already registered to another customer',
};

/**
 * Detect a Prisma "known request error" WITHOUT importing @prisma/client here.
 * Keeping this layer free of the Prisma import preserves the rule that only
 * repositories touch the ORM. Prisma's known error codes all match /^P\d{4}$/.
 */
function isPrismaKnownError(err) {
  return err && typeof err.code === 'string' && /^P\d{4}$/.test(err.code);
}

function translatePrismaError(err) {
  // P2002 — unique constraint violation -> 409, naming the conflicting field(s).
  if (err.code === 'P2002') {
    const target = err.meta && err.meta.target;
    // meta.target is an array of columns on MySQL, but can be a string; normalize.
    const columns = Array.isArray(target) ? target : target ? [target] : [];

    const details = columns.map((column) => {
      const field = COLUMN_TO_FIELD[column] || column;
      return { field, message: CONFLICT_MESSAGE[field] || `${field} already exists` };
    });

    const fieldList = details.map((d) => d.field).join(', ') || 'unique field';
    return ApiError.conflict(`Duplicate value for ${fieldList}`, details);
  }

  // P2025 — an operation failed because a required record was not found -> 404.
  if (err.code === 'P2025') {
    return ApiError.notFound('The requested record was not found');
  }

  // Any other Prisma code is unexpected here — let it fall through to a 500 so
  // we don't accidentally translate a real bug into a friendly-looking response.
  return null;
}

function translateMulterError(err) {
  // Multer flags its own errors with name 'MulterError' and a specific code.
  // The most important one for us is the 5MB size limit.
  if (err.code === 'LIMIT_FILE_SIZE') {
    return ApiError.badRequest('File is too large. Maximum allowed size is 5MB', [
      { field: 'file', message: 'Maximum allowed size is 5MB' },
    ]);
  }
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    return ApiError.badRequest('Unexpected file field. Use the "file" field to upload', [
      { field: 'file', message: 'Unexpected file field' },
    ]);
  }
  // Other Multer errors -> generic 400 with Multer's (safe) message.
  return ApiError.badRequest(err.message || 'File upload error');
}

/**
 * Remove any file(s) Multer wrote for this request. Best-effort and non-blocking:
 * errors (including "already deleted" by the service) are ignored, since this only
 * runs on a request that already failed.
 */
function cleanupUploadedFiles(req) {
  const files = [];
  if (req && req.file) files.push(req.file);
  if (req && Array.isArray(req.files)) files.push(...req.files);

  for (const file of files) {
    if (file && file.path) {
      fs.promises.unlink(file.path).catch(() => {});
    }
  }
}

// eslint-disable-next-line no-unused-vars -- `next` is required so Express treats
// this as an error-handling middleware (it detects the 4-arg signature).
function errorHandler(err, req, res, next) {
  // Safety net for uploads: if Multer already wrote a file to disk but the request
  // then failed (e.g. the `type` field failed Zod validation, so the controller
  // never ran), remove that orphaned file. This is the catch-all for post-Multer
  // failures; the document service still proactively cleans up in the specific
  // customer-not-found case it owns. Fire-and-forget: cleanup must not delay or
  // change the error response, and a missing file is fine.
  cleanupUploadedFiles(req);

  // If the response already started streaming, we can't rewrite it — hand off to
  // Express's built-in handler to close the connection.
  if (res.headersSent) {
    return next(err);
  }

  const isDevelopment = process.env.NODE_ENV === 'development';

  // Resolve the incoming error down to a single ApiError we know how to render.
  let apiError;
  if (err instanceof ApiError) {
    apiError = err;
  } else if (isPrismaKnownError(err)) {
    apiError = translatePrismaError(err); // may be null for unhandled P-codes
  } else if (err && err.name === 'MulterError') {
    apiError = translateMulterError(err);
  }

  // Anything we couldn't classify is an unexpected (non-operational) 500.
  if (!apiError) {
    apiError = ApiError.internal();
  }

  // Log the ORIGINAL error server-side for any 5xx / non-operational case, so we
  // keep full diagnostics (including stack) in our logs even though we won't send
  // them to the client.
  if (apiError.statusCode >= 500 || !apiError.isOperational) {
    // eslint-disable-next-line no-console
    console.error('[errorHandler]', err);
  }

  // Build the client-facing message. For 5xx we NEVER leak internal details in
  // production — the client only gets a generic message. In development we expose
  // the real message (and stack, below) to aid debugging.
  const isServerError = apiError.statusCode >= 500;
  const message =
    isServerError && !isDevelopment ? 'Internal server error' : apiError.message;

  const body = {
    success: false,
    message,
  };

  // Only include `details` when there's something useful (validation/conflict).
  if (Array.isArray(apiError.details) && apiError.details.length > 0) {
    body.details = apiError.details;
  }

  // Development-only aid: attach the stack so we can debug locally. This branch
  // can never run in production, satisfying "never leak stack traces in prod".
  if (isDevelopment && isServerError) {
    body.stack = err && err.stack ? err.stack : undefined;
  }

  return res.status(apiError.statusCode).json(body);
}

module.exports = errorHandler;

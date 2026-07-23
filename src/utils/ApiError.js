'use strict';

/**
 * ApiError — the single error type the whole app throws for *expected* failures
 * (validation, not-found, duplicate, etc.).
 *
 * WHY a custom class: every layer can `throw ApiError.notFound(...)` and the one
 * global error handler can rely on a consistent shape (statusCode + message +
 * optional field-level details) to build the error envelope. Prisma errors get
 * translated INTO this shape too, so the client never sees two different error
 * formats.
 */
class ApiError extends Error {
  /**
   * @param {number} statusCode  HTTP status to send (400/404/409/500...).
   * @param {string} message     Human-readable, client-safe message.
   * @param {Array<{field: string, message: string}>} [details]  Field-level
   *        validation errors. Defaults to [] so callers/handlers can always
   *        iterate without null-checking.
   */
  constructor(statusCode, message, details = []) {
    super(message);

    // Restores the prototype chain / makes `error.name` read "ApiError" instead
    // of the generic "Error" — helps when logging and in instanceof checks.
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.details = details;

    // isOperational marks errors we anticipated and handled deliberately (bad
    // input, missing row) versus unexpected bugs. The global handler uses this
    // to decide whether it's safe to surface `message` to the client, or whether
    // it must fall back to a generic 500 and hide internals.
    this.isOperational = true;

    // Keep our own constructor out of the captured stack trace for cleaner logs.
    Error.captureStackTrace(this, this.constructor);
  }

  // --- Static helpers ------------------------------------------------------
  // These exist so call sites read like intent ("ApiError.conflict(...)")
  // instead of repeating magic status-code numbers everywhere.

  /** 400 — request was malformed or failed validation. */
  static badRequest(message = 'Bad request', details = []) {
    return new ApiError(400, message, details);
  }

  /** 404 — the requested resource does not exist. */
  static notFound(message = 'Resource not found', details = []) {
    return new ApiError(404, message, details);
  }

  /** 409 — a uniqueness/business rule conflict (duplicate email/phone/NID). */
  static conflict(message = 'Conflict', details = []) {
    return new ApiError(409, message, details);
  }

  /**
   * 500 — unexpected server error.
   * Marked NON-operational: this signals the global handler that the underlying
   * cause is untrusted (a bug/unknown), so it must not leak `message`/stack to
   * the client in production.
   */
  static internal(message = 'Internal server error', details = []) {
    const err = new ApiError(500, message, details);
    err.isOperational = false;
    return err;
  }
}

module.exports = ApiError;

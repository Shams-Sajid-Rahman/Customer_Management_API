'use strict';

const ApiError = require('../utils/ApiError');

/**
 * validate(schema, property) — generic Zod validation middleware factory.
 *
 * It safeParses req[property] ('body' | 'query' | 'params'), and:
 *  - on failure: converts every Zod issue into { field, message } and forwards
 *    ApiError.badRequest(details) so the ONE global handler produces the 400.
 *  - on success: writes the PARSED result back onto req[property], so downstream
 *    layers receive coerced/trimmed/defaulted values (e.g. lowercased email,
 *    stripped whitespace) — not the raw input.
 *
 * @param {import('zod').ZodType} schema
 * @param {'body'|'query'|'params'} [property='body']
 */
function validate(schema, property = 'body') {
  return function validateMiddleware(req, res, next) {
    const result = schema.safeParse(req[property]);

    if (!result.success) {
      // Flatten Zod issues into the flat, consumer-facing shape used by the
      // `details` array. issue.path is an array (e.g. ['phoneNumbers', 0,
      // 'number']); join it so the client can see exactly which field failed.
      const details = result.error.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : property,
        message: issue.message,
      }));

      return next(ApiError.badRequest('Validation failed', details));
    }

    // Persist the parsed data so downstream code uses normalized values.
    assignValidated(req, property, result.data);
    return next();
  };
}

/**
 * Write validated data back onto req[property].
 *
 * WHY this isn't a plain `req[property] = data`: in Express 5, req.query is a
 * GETTER defined on the prototype with no setter, so assigning to it throws in
 * strict mode. Mutating the object it returns doesn't work either — the getter
 * RECOMPUTES from the URL on each access, so any in-place edits are discarded.
 * The reliable fix is to define an OWN data property on req that shadows the
 * prototype getter, so every downstream `req.query` read returns our parsed,
 * normalized values. req.body and req.params are normal writable properties and
 * take the fast path.
 */
function assignValidated(req, property, data) {
  try {
    req[property] = data;
  } catch {
    Object.defineProperty(req, property, {
      value: data,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
}

module.exports = validate;

'use strict';

/**
 * ApiResponse — the success-side envelope. Every successful controller response
 * goes through this so the client always receives the exact same shape:
 *   { success: true, message, data }
 *
 * WHY a class with .send() instead of building objects inline in each controller:
 * it guarantees the envelope can never drift field-by-field across endpoints, and
 * keeps controllers thin (they describe *what* to return, not *how* to format it).
 *
 * Deliberately has NO Express import — `res` is passed in — so this stays a pure,
 * unit-testable value object.
 */
class ApiResponse {
  /**
   * @param {string} message  Human-readable summary of the result.
   * @param {*} [data]        Payload. Defaults to null so `data` is always present
   *                          in the JSON (clients can rely on the key existing).
   */
  constructor(message, data = null) {
    this.success = true;
    this.message = message;
    this.data = data;
  }

  /**
   * Serialize and send this envelope.
   * @param {import('express').Response} res  Express response object.
   * @param {number} [statusCode=200]         HTTP status (201 for creates, etc.).
   * @returns the result of res.json(...) so callers may `return res...` if desired.
   */
  send(res, statusCode = 200) {
    return res.status(statusCode).json({
      success: this.success,
      message: this.message,
      data: this.data,
    });
  }

  /**
   * Convenience factory so controllers can one-line it:
   *   ApiResponse.send(res, 201, 'Customer created', customer)
   */
  static send(res, statusCode, message, data = null) {
    return new ApiResponse(message, data).send(res, statusCode);
  }
}

module.exports = ApiResponse;

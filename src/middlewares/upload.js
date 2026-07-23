'use strict';

const path = require('path');
const fs = require('fs');
const { randomUUID } = require('node:crypto');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

/**
 * Multer upload configuration for customer documents.
 *
 * Design:
 *  - Files are stored on DISK (not in the DB) under UPLOAD_ROOT/{customerId}/,
 *    so each customer's documents live in their own folder — easy to find, and
 *    the whole folder can be removed if a customer is deleted.
 *  - Stored filenames are a fresh UUID + the original extension. WHY: the client's
 *    original filename is untrusted (could collide, contain path separators, or
 *    unsafe characters). A UUID guarantees uniqueness on disk and prevents any
 *    path-traversal via the filename; we keep the human-readable originalName in
 *    the DB separately for downloads.
 */

// Resolve the upload root ONCE to an absolute path, from UPLOAD_DIR (default
// 'uploads'), relative to the project root. Exported so repositories/services can
// build/download paths against the exact same base — no divergent path logic.
const UPLOAD_ROOT = path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads');

// Only these MIME types are accepted (jpg/png/pdf), per the validation rules.
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

// 5MB hard cap, enforced by Multer's limits (a LIMIT_FILE_SIZE error is then
// translated to a 400 by the global error handler).
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination(req, file, cb) {
    // Per-customer subfolder. req.params.id is the customer id from the route.
    // Note: the route validates this id as a UUID before Multer runs, so it's
    // safe to use as a path segment (no traversal risk).
    const customerId = req.params.id;
    const destinationDir = path.join(UPLOAD_ROOT, customerId);

    // Create the folder tree if it doesn't exist yet (recursive is a no-op if it
    // already exists). Any fs error is passed to cb -> global error handler.
    fs.mkdir(destinationDir, { recursive: true }, (err) => {
      if (err) {
        return cb(err);
      }
      cb(null, destinationDir);
    });
  },
  filename(req, file, cb) {
    // Keep only the extension from the original name; generate the rest.
    // randomUUID() is Node's built-in, cryptographically-strong UUID v4 — no
    // external dependency needed for a unique on-disk filename.
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${randomUUID()}${ext}`);
  },
});

/**
 * Reject disallowed file types early. We pass an ApiError.badRequest so the
 * rejection flows through the SAME global handler as everything else and yields
 * a clean 400 with a helpful message (rather than a generic Multer error).
 */
function fileFilter(req, file, cb) {
  if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
    return cb(null, true); // accept
  }
  return cb(
    ApiError.badRequest('Unsupported file type. Only JPG, PNG, and PDF are allowed', [
      { field: 'file', message: 'Only JPG, PNG, and PDF are allowed' },
    ]),
    false // reject
  );
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

module.exports = {
  upload,
  UPLOAD_ROOT,
  ALLOWED_MIME_TYPES,
  MAX_FILE_SIZE_BYTES,
};

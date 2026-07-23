'use strict';

const path = require('path');
const fs = require('fs');
const customerRepository = require('../repositories/customer.repository');
const documentRepository = require('../repositories/document.repository');
const ApiError = require('../utils/ApiError');

/**
 * DocumentService — orchestrates the DB (metadata) AND the filesystem (the actual
 * files). This is the layer that knows both, so it's responsible for keeping them
 * in sync: no dangling files when a DB write is rejected, and no dangling files
 * left behind on delete.
 */

/**
 * Delete a file, tolerating "already gone". WHY swallow ENOENT: if the file was
 * already removed (manual cleanup, a retried delete, a failed earlier upload),
 * that's the state we wanted anyway — not an error. Any OTHER fs error (e.g. a
 * permission problem) is real and re-thrown so it surfaces as a 500.
 */
async function safeUnlink(absolutePath) {
  try {
    await fs.promises.unlink(absolutePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }
}

// Documents store filePath RELATIVE to the project root (portable across
// machines/containers). These helpers convert between the stored relative path
// and the absolute path fs needs.
function toRelativePath(absolutePath) {
  return path.relative(process.cwd(), absolutePath);
}

function toAbsolutePath(relativePath) {
  return path.resolve(process.cwd(), relativePath);
}

class DocumentService {
  /**
   * Persist an uploaded document's metadata.
   *
   * By the time we get here, Multer has ALREADY written the file to disk (that's
   * how we obtained `type` and `file`). So we verify the customer exists and, if
   * not, delete that just-written file BEFORE throwing 404 — otherwise a bad
   * customerId would litter the uploads folder with orphaned files.
   *
   * @param {string} customerId
   * @param {string} type   validated DocumentType
   * @param {Express.Multer.File} file  Multer file (path, filename, originalname, mimetype, size)
   */
  async uploadDocument(customerId, type, file) {
    const exists = await customerRepository.existsById(customerId);
    if (!exists) {
      await safeUnlink(file.path); // clean up the orphaned upload first
      throw ApiError.notFound(`Customer with id ${customerId} was not found`);
    }

    return documentRepository.create({
      customerId,
      type,
      fileName: file.filename,
      originalName: file.originalname,
      contentType: file.mimetype,
      filePath: toRelativePath(file.path),
      fileSizeBytes: file.size,
    });
  }

  /** List a customer's documents (newest first), or 404 if the customer is missing. */
  async listDocuments(customerId) {
    const exists = await customerRepository.existsById(customerId);
    if (!exists) {
      throw ApiError.notFound(`Customer with id ${customerId} was not found`);
    }
    return documentRepository.findByCustomerId(customerId);
  }

  /**
   * Resolve a document for download, enforcing ownership.
   *
   * Returns 404 if the document doesn't exist OR belongs to a different customer.
   * WHY one combined 404 (not 403): a caller who guesses a valid documentId under
   * someone else's customerId must not be able to tell the difference between
   * "doesn't exist" and "exists but isn't yours" — that would leak the existence
   * of other customers' documents. Same reason we don't allow cross-customer access.
   *
   * @returns {{document: object, absolutePath: string}}
   */
  async getDownloadableDocument(customerId, documentId) {
    const document = await documentRepository.findById(documentId);
    if (!document || document.customerId !== customerId) {
      throw ApiError.notFound('Document not found');
    }

    const absolutePath = toAbsolutePath(document.filePath);

    // Confirm the file still exists on disk BEFORE handing the path to the
    // controller/res.download. WHY 404 (not 500): the DB row says the resource
    // exists, but the underlying file is gone (manual deletion, a lost volume,
    // DB/disk drift). From the client's perspective the resource can't be
    // fetched — that's a "not found" condition, not a server malfunction. Doing
    // the check here (service layer) keeps all filesystem knowledge out of the
    // controller and gives a clean ApiError instead of an ENOENT surfacing from
    // res.download as a generic 500.
    try {
      await fs.promises.access(absolutePath, fs.constants.F_OK);
    } catch (err) {
      if (err.code === 'ENOENT') {
        // Distinct message from the "row not found" case above so the two
        // failure modes (no DB row vs. missing file) stay separable in logs.
        throw ApiError.notFound('Document file is no longer available on the server');
      }
      // Any OTHER fs error (e.g. a permission problem) IS a genuine server-side
      // fault — let it propagate to the generic 500 handler.
      throw err;
    }

    return {
      document,
      absolutePath,
    };
  }

  /**
   * Delete a document (ownership-checked). Removes the DB row FIRST, then unlinks
   * the file. If the file is already gone, ENOENT is swallowed (see safeUnlink).
   */
  async deleteDocument(customerId, documentId) {
    const document = await documentRepository.findById(documentId);
    if (!document || document.customerId !== customerId) {
      throw ApiError.notFound('Document not found');
    }

    await documentRepository.remove(documentId);
    await safeUnlink(toAbsolutePath(document.filePath));
  }
}

module.exports = new DocumentService();

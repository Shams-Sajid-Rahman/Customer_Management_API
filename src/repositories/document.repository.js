'use strict';

const prisma = require('../config/db');

/**
 * Document repository — DB access for customer documents only. It stores/returns
 * METADATA; the binary file lives on disk (the service handles the filesystem).
 */

// Client-safe document fields (everything except the internal filePath). Reused
// for list responses so we never leak the on-disk path.
const documentPublicSelect = {
  id: true,
  customerId: true,
  type: true,
  fileName: true,
  originalName: true,
  contentType: true,
  fileSizeBytes: true,
  uploadedDate: true,
};

/**
 * Persist a document's metadata after the file has been written to disk by Multer.
 * @param {{customerId, type, fileName, originalName, contentType, filePath, fileSizeBytes}} data
 */
function create(data) {
  return prisma.document.create({
    data: {
      customerId: data.customerId,
      type: data.type,
      fileName: data.fileName,
      originalName: data.originalName,
      contentType: data.contentType,
      filePath: data.filePath,
      fileSizeBytes: data.fileSizeBytes,
    },
    select: documentPublicSelect,
  });
}

/**
 * Fetch a single document by id. Unlike the list/detail views, this returns the
 * FULL row INCLUDING filePath — the download handler needs the on-disk path to
 * stream the file. Returns null if not found.
 */
function findById(id) {
  return prisma.document.findUnique({ where: { id } });
}

/**
 * List a customer's documents, newest first. filePath is excluded — this feeds a
 * client-facing list, and the internal path shouldn't be exposed there.
 */
function findByCustomerId(customerId) {
  return prisma.document.findMany({
    where: { customerId },
    orderBy: { uploadedDate: 'desc' },
    select: documentPublicSelect,
  });
}

/**
 * Delete a document row by id. Only removes the DB record; unlinking the file on
 * disk is the service's responsibility (it orchestrates DB + filesystem so a
 * failure in one can be reasoned about explicitly).
 */
function remove(id) {
  return prisma.document.delete({ where: { id } });
}

module.exports = {
  create,
  findById,
  findByCustomerId,
  remove,
};

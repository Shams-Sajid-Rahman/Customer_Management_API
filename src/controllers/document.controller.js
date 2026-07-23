'use strict';

const asyncHandler = require('../middlewares/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const documentService = require('../services/document.service');

/**
 * Document controllers — thin HTTP layer for the nested /customers/:id/documents
 * resource. Same rules as the customer controllers: pull request data, call the
 * service, wrap in ApiResponse. Downloads are the one exception — they stream a
 * file instead of returning the JSON envelope.
 */

const uploadDocument = asyncHandler(async (req, res) => {
  // Multer has already parsed the multipart body: the file is on req.file and the
  // validated `type` is on req.body. Guard req.file presence here — Multer's
  // single() does NOT require a file, so a request with no "file" part would
  // otherwise reach the service as undefined. This is request-shape validation,
  // not business logic.
  if (!req.file) {
    throw ApiError.badRequest('A file is required', [
      { field: 'file', message: 'A file is required' },
    ]);
  }

  const document = await documentService.uploadDocument(req.params.id, req.body.type, req.file);
  return ApiResponse.send(res, 201, 'Document uploaded successfully', document);
});

const listDocuments = asyncHandler(async (req, res) => {
  const documents = await documentService.listDocuments(req.params.id);
  return ApiResponse.send(res, 200, 'Documents retrieved successfully', documents);
});

const downloadDocument = asyncHandler(async (req, res, next) => {
  const { absolutePath, document } = await documentService.getDownloadableDocument(
    req.params.id,
    req.params.documentId
  );

  // Stream the file as an attachment, using the original upload name for a
  // friendly download filename. res.download is callback-based, so we forward any
  // error (e.g. the file vanished from disk) to the global handler via next.
  res.type(document.contentType);
  res.download(absolutePath, document.originalName, (err) => {
    if (err) {
      next(err);
    }
  });
});

const deleteDocument = asyncHandler(async (req, res) => {
  await documentService.deleteDocument(req.params.id, req.params.documentId);
  // 204 No Content on a successful delete.
  return res.status(204).send();
});

module.exports = {
  uploadDocument,
  listDocuments,
  downloadDocument,
  deleteDocument,
};

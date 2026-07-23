'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// Mock the repositories so this suite needs NO database (and never loads the
// Prisma client). The filesystem side is exercised with REAL temp files under the
// OS temp dir, which is always available in CI — so the on-disk existence check in
// getDownloadableDocument is covered without a live MySQL.
jest.mock('../src/repositories/document.repository');
jest.mock('../src/repositories/customer.repository');

const documentRepository = require('../src/repositories/document.repository');
const documentService = require('../src/services/document.service');

// The service stores filePath RELATIVE to process.cwd() and resolves it back with
// path.resolve(cwd, filePath). Convert an absolute temp path to that stored form.
function asStoredPath(absolutePath) {
  return path.relative(process.cwd(), absolutePath);
}

describe('DocumentService.getDownloadableDocument', () => {
  let tempFile;

  beforeEach(() => {
    jest.clearAllMocks();
    // A real file on disk to represent a document whose file is present.
    tempFile = path.join(os.tmpdir(), `doc-service-test-${Date.now()}-${Math.random()}.png`);
    fs.writeFileSync(tempFile, 'fake-image-bytes');
  });

  afterEach(() => {
    if (tempFile && fs.existsSync(tempFile)) {
      fs.unlinkSync(tempFile);
    }
  });

  test('returns the document and absolute path when the file exists on disk', async () => {
    documentRepository.findById.mockResolvedValue({
      id: 'doc1',
      customerId: 'cust1',
      filePath: asStoredPath(tempFile),
      originalName: 'id.png',
      contentType: 'image/png',
    });

    const result = await documentService.getDownloadableDocument('cust1', 'doc1');

    expect(result.document.id).toBe('doc1');
    expect(fs.existsSync(result.absolutePath)).toBe(true);
    expect(path.resolve(result.absolutePath)).toBe(path.resolve(tempFile));
  });

  test('throws a distinct 404 when the DB row exists but the file is missing on disk', async () => {
    documentRepository.findById.mockResolvedValue({
      id: 'doc1',
      customerId: 'cust1',
      // A path that resolves under the project but does not exist on disk.
      filePath: 'uploads/cust1/does-not-exist-xyz.png',
      originalName: 'id.png',
    });

    expect.assertions(2);
    try {
      await documentService.getDownloadableDocument('cust1', 'doc1');
    } catch (err) {
      expect(err.statusCode).toBe(404);
      // Distinct from the "Document not found" (no row) message.
      expect(err.message).toBe('Document file is no longer available on the server');
    }
  });

  test('throws the existing 404 when the document row does not exist (unchanged)', async () => {
    documentRepository.findById.mockResolvedValue(null);

    expect.assertions(2);
    try {
      await documentService.getDownloadableDocument('cust1', 'missing');
    } catch (err) {
      expect(err.statusCode).toBe(404);
      expect(err.message).toBe('Document not found');
    }
  });

  test('throws the existing 404 for a cross-customer access attempt (unchanged)', async () => {
    documentRepository.findById.mockResolvedValue({
      id: 'doc1',
      customerId: 'someone-else',
      filePath: asStoredPath(tempFile),
    });

    expect.assertions(2);
    try {
      // Right documentId, wrong owner: must NOT reveal it exists / is fetchable.
      await documentService.getDownloadableDocument('cust1', 'doc1');
    } catch (err) {
      expect(err.statusCode).toBe(404);
      expect(err.message).toBe('Document not found');
    }
  });
});

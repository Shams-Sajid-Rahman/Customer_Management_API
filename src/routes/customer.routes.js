'use strict';

const express = require('express');

const validate = require('../middlewares/validate');
const { upload } = require('../middlewares/upload');
const customerController = require('../controllers/customer.controller');
const documentController = require('../controllers/document.controller');
const {
  createCustomerSchema,
  updateCustomerSchema,
  listCustomersQuerySchema,
  documentUploadSchema,
} = require('../validators/customer.validator');
const { idParamSchema, documentParamsSchema } = require('../validators/params.validator');

const router = express.Router();

// Paths in the @openapi blocks are written relative to the /api/v1 server base
// (declared in config/swagger.js), so they read as /customers, /customers/{id}, …

/**
 * @openapi
 * /customers:
 *   post:
 *     summary: Create a customer
 *     tags: [Customers]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CustomerRequest'
 *     responses:
 *       201:
 *         description: Customer created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: Customer created successfully }
 *                 data: { $ref: '#/components/schemas/CustomerResponse' }
 *       400:
 *         description: Validation failed
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       409:
 *         description: Duplicate email, national ID, or phone number
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.post('/', validate(createCustomerSchema, 'body'), customerController.createCustomer);

/**
 * @openapi
 * /customers:
 *   get:
 *     summary: List customers (paged, sortable, filterable)
 *     tags: [Customers]
 *     parameters:
 *       - in: query
 *         name: pageNumber
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: pageSize
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum: [fullName, email, createdDate, lastUpdatedDate, dateOfBirth]
 *           default: createdDate
 *       - in: query
 *         name: sortDirection
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *       - in: query
 *         name: search
 *         description: Partial, case-insensitive match on fullName
 *         schema: { type: string }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [ACTIVE, INACTIVE, SUSPENDED] }
 *     responses:
 *       200:
 *         description: A page of customers
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data:
 *                   type: object
 *                   properties:
 *                     items:
 *                       type: array
 *                       items: { $ref: '#/components/schemas/CustomerResponse' }
 *                     pagination:
 *                       type: object
 *                       properties:
 *                         pageNumber: { type: integer, example: 1 }
 *                         pageSize: { type: integer, example: 20 }
 *                         totalCount: { type: integer, example: 42 }
 *                         totalPages: { type: integer, example: 3 }
 *                         hasPreviousPage: { type: boolean }
 *                         hasNextPage: { type: boolean }
 *       400:
 *         description: Invalid pagination/sort/filter parameter
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.get('/', validate(listCustomersQuerySchema, 'query'), customerController.listCustomers);

/**
 * @openapi
 * /customers/{id}:
 *   get:
 *     summary: Get a customer by id
 *     tags: [Customers]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: The customer
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data: { $ref: '#/components/schemas/CustomerResponse' }
 *       400:
 *         description: Malformed id (not a UUID)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       404:
 *         description: Customer not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.get('/:id', validate(idParamSchema, 'params'), customerController.getCustomerById);

/**
 * @openapi
 * /customers/{id}:
 *   put:
 *     summary: Full update of a customer (core fields + phones + addresses)
 *     tags: [Customers]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CustomerRequest'
 *     responses:
 *       200:
 *         description: Customer updated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data: { $ref: '#/components/schemas/CustomerResponse' }
 *       400:
 *         description: Validation failed
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       404:
 *         description: Customer not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       409:
 *         description: Duplicate email, national ID, or phone number
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.put(
  '/:id',
  validate(idParamSchema, 'params'),
  validate(updateCustomerSchema, 'body'),
  customerController.updateCustomer
);

/**
 * @openapi
 * /customers/{id}:
 *   delete:
 *     summary: Delete a customer (cascades to phones, addresses, documents)
 *     tags: [Customers]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       204:
 *         description: Customer deleted (no content)
 *       400:
 *         description: Malformed id (not a UUID)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       404:
 *         description: Customer not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.delete('/:id', validate(idParamSchema, 'params'), customerController.deleteCustomer);

// --- Documents (nested under a customer) -----------------------------------

/**
 * @openapi
 * /customers/{id}/documents:
 *   post:
 *     summary: Upload a document for a customer
 *     tags: [Documents]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file, type]
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: JPG, PNG, or PDF; max 5MB
 *               type:
 *                 type: string
 *                 enum: [NID, TAX_CERTIFICATE, PHOTO, SIGNATURE, OTHER]
 *     responses:
 *       201:
 *         description: Document uploaded
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data: { $ref: '#/components/schemas/Document' }
 *       400:
 *         description: Missing file, unsupported type, or file too large
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       404:
 *         description: Customer not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.post(
  '/:id/documents',
  // Order is critical:
  // 1) validate the customer id as a UUID BEFORE Multer runs — Multer uses the id
  //    as a folder name, so we don't create folders for malformed ids.
  validate(idParamSchema, 'params'),
  // 2) Multer parses the multipart body and writes the file to disk, populating
  //    req.file and req.body.
  upload.single('file'),
  // 3) NOW req.body.type exists, so Zod can validate it.
  validate(documentUploadSchema, 'body'),
  documentController.uploadDocument
);

/**
 * @openapi
 * /customers/{id}/documents:
 *   get:
 *     summary: List a customer's documents (newest first)
 *     tags: [Documents]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: The customer's documents
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 data:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/Document' }
 *       404:
 *         description: Customer not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.get(
  '/:id/documents',
  validate(idParamSchema, 'params'),
  documentController.listDocuments
);

/**
 * @openapi
 * /customers/{id}/documents/{documentId}/download:
 *   get:
 *     summary: Download a document's file
 *     tags: [Documents]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: The file stream (Content-Disposition attachment)
 *         content:
 *           application/octet-stream:
 *             schema: { type: string, format: binary }
 *       404:
 *         description: Document not found or not owned by this customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.get(
  '/:id/documents/:documentId/download',
  validate(documentParamsSchema, 'params'),
  documentController.downloadDocument
);

/**
 * @openapi
 * /customers/{id}/documents/{documentId}:
 *   delete:
 *     summary: Delete a document (removes DB row and file on disk)
 *     tags: [Documents]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       204:
 *         description: Document deleted (no content)
 *       404:
 *         description: Document not found or not owned by this customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.delete(
  '/:id/documents/:documentId',
  validate(documentParamsSchema, 'params'),
  documentController.deleteDocument
);

module.exports = router;

'use strict';

const swaggerJSDoc = require('swagger-jsdoc');

/**
 * Swagger / OpenAPI configuration.
 *
 * WHY swagger-jsdoc: it lets the API spec live next to the code as @openapi JSDoc
 * comments in the route files, so the docs can't silently drift away from the
 * actual routes. This file supplies the static base (info, servers, and the
 * reusable component schemas); the per-endpoint paths come from ./src/routes/*.js.
 */

// Reusable enum value sets — kept here so the documented options match the
// Prisma schema / Zod validators exactly (single place to update if they change).
const PHONE_TYPES = ['PRIMARY', 'ALTERNATE', 'WORK', 'OTHER'];
const ADDRESS_TYPES = ['PRESENT', 'PERMANENT', 'MAILING', 'OTHER'];
const DOCUMENT_TYPES = ['NID', 'TAX_CERTIFICATE', 'PHOTO', 'SIGNATURE', 'OTHER'];
const CUSTOMER_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Customer Management System API',
      version: '1.0.0',
      description:
        'RESTful API for managing customers, their phone numbers, addresses, and documents.',
    },
    // Base path is baked into the server URL so every documented path is written
    // relative to /api/v1 (matching how the routers are mounted in the app).
    servers: [
      {
        url: '/api/v1',
        description: 'API v1',
      },
    ],
    components: {
      schemas: {
        // --- Child value objects ------------------------------------------
        PhoneNumber: {
          type: 'object',
          required: ['type', 'number'],
          properties: {
            type: { type: 'string', enum: PHONE_TYPES, example: 'PRIMARY' },
            number: { type: 'string', example: '+8801712345678' },
          },
        },

        Address: {
          type: 'object',
          required: ['type', 'line1', 'city', 'country'],
          properties: {
            type: { type: 'string', enum: ADDRESS_TYPES, example: 'PRESENT' },
            line1: { type: 'string', example: '123 Main Street' },
            line2: { type: 'string', nullable: true, example: 'Apt 4B' },
            city: { type: 'string', example: 'Dhaka' },
            state: { type: 'string', nullable: true, example: 'Dhaka Division' },
            postalCode: { type: 'string', nullable: true, example: '1207' },
            country: { type: 'string', example: 'Bangladesh' },
          },
        },

        Document: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            type: { type: 'string', enum: DOCUMENT_TYPES, example: 'NID' },
            fileName: { type: 'string', example: 'a1b2c3d4-nid.png' },
            originalName: { type: 'string', example: 'my-national-id.png' },
            contentType: { type: 'string', example: 'image/png' },
            fileSizeBytes: { type: 'integer', example: 204800 },
            uploadedDate: { type: 'string', format: 'date-time' },
          },
        },

        // --- Request body for POST/PUT ------------------------------------
        // Documents are intentionally NOT here: they are managed via the separate
        // /customers/:id/documents endpoints, not through customer create/update.
        CustomerRequest: {
          type: 'object',
          required: [
            'fullName',
            'email',
            'dateOfBirth',
            'nationalIdNumber',
            'phoneNumbers',
            'addresses',
          ],
          properties: {
            fullName: { type: 'string', example: 'Jane Doe' },
            email: { type: 'string', format: 'email', example: 'jane.doe@example.com' },
            dateOfBirth: {
              type: 'string',
              format: 'date',
              description: 'ISO date (YYYY-MM-DD). Cannot be a future date.',
              example: '1990-05-20',
            },
            nationalIdNumber: { type: 'string', example: '1990052012345' },
            status: {
              type: 'string',
              enum: CUSTOMER_STATUSES,
              default: 'ACTIVE',
              example: 'ACTIVE',
            },
            // At least one phone and one address are required (enforced by Zod).
            phoneNumbers: {
              type: 'array',
              minItems: 1,
              items: { $ref: '#/components/schemas/PhoneNumber' },
            },
            addresses: {
              type: 'array',
              minItems: 1,
              items: { $ref: '#/components/schemas/Address' },
            },
          },
        },

        // --- Response representation of a customer -------------------------
        CustomerResponse: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            fullName: { type: 'string', example: 'Jane Doe' },
            email: { type: 'string', format: 'email', example: 'jane.doe@example.com' },
            dateOfBirth: { type: 'string', format: 'date', example: '1990-05-20' },
            nationalIdNumber: { type: 'string', example: '1990052012345' },
            status: { type: 'string', enum: CUSTOMER_STATUSES, example: 'ACTIVE' },
            createdDate: { type: 'string', format: 'date-time' },
            lastUpdatedDate: { type: 'string', format: 'date-time' },
            phoneNumbers: {
              type: 'array',
              items: { $ref: '#/components/schemas/PhoneNumber' },
            },
            addresses: {
              type: 'array',
              items: { $ref: '#/components/schemas/Address' },
            },
            documents: {
              type: 'array',
              items: { $ref: '#/components/schemas/Document' },
            },
          },
        },

        // --- Standard error envelope --------------------------------------
        // Mirrors the shape produced by the global error handler:
        //   { success: false, message, details? }
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            message: { type: 'string', example: 'Validation failed' },
            details: {
              type: 'array',
              description: 'Field-level errors; present for validation/conflict failures.',
              items: {
                type: 'object',
                properties: {
                  field: { type: 'string', example: 'email' },
                  message: { type: 'string', example: 'Email is already in use' },
                },
              },
            },
          },
        },
      },
    },
  },
  // Point at the route files so their @openapi JSDoc blocks are merged into the
  // spec at startup. Path is relative to the process CWD (project root).
  apis: ['./src/routes/*.js'],
};

// Build the full OpenAPI document once at require-time.
const swaggerSpec = swaggerJSDoc(options);

module.exports = swaggerSpec;

'use strict';

const { z } = require('zod');
const validate = require('../src/middlewares/validate');
const ApiError = require('../src/utils/ApiError');
const { createCustomerSchema } = require('../src/validators/customer.validator');

// A tiny schema for focused middleware tests.
const bodySchema = z.object({
  name: z.string().min(1, { error: 'name is required' }),
  age: z.coerce.number().int().min(0, { error: 'age must be >= 0' }),
});

// Build a minimal mock request. res is unused by validate (it only calls next),
// so an empty object suffices.
function mockReq(overrides = {}) {
  return { body: {}, query: {}, params: {}, ...overrides };
}

describe('validate middleware — success path', () => {
  test('calls next() with no error and writes parsed data back to req.body', () => {
    const req = mockReq({ body: { name: 'Ada', age: '42' } });
    const next = jest.fn();

    validate(bodySchema, 'body')(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    // next called with NO argument on success
    expect(next.mock.calls[0].length).toBe(0);
    // parsed + coerced: age string "42" became the number 42
    expect(req.body).toEqual({ name: 'Ada', age: 42 });
  });

  test('normalized values (lowercased email) reach req.body', () => {
    const req = mockReq({
      body: {
        fullName: 'Jane',
        email: 'JANE@Example.com',
        dateOfBirth: '1990-01-01',
        nationalIdNumber: '123',
        phoneNumbers: [{ type: 'PRIMARY', number: '1234567' }],
        addresses: [{ type: 'PRESENT', line1: 'a', city: 'b', country: 'c' }],
      },
    });
    const next = jest.fn();

    validate(createCustomerSchema, 'body')(req, {}, next);

    expect(next.mock.calls[0].length).toBe(0);
    expect(req.body.email).toBe('jane@example.com');
  });
});

describe('validate middleware — failure path', () => {
  test('forwards ApiError(400) with the expected details shape', () => {
    const req = mockReq({ body: { name: '', age: -1 } });
    const next = jest.fn();

    validate(bodySchema, 'body')(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];

    expect(err).toBeInstanceOf(ApiError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('Validation failed');
    expect(Array.isArray(err.details)).toBe(true);

    // Every detail is exactly { field, message }.
    for (const detail of err.details) {
      expect(Object.keys(detail).sort()).toEqual(['field', 'message']);
      expect(typeof detail.field).toBe('string');
      expect(typeof detail.message).toBe('string');
    }

    const fields = err.details.map((d) => d.field);
    expect(fields).toContain('name');
    expect(fields).toContain('age');
  });

  test('joins nested paths into a dotted field name', () => {
    const req = mockReq({
      body: {
        fullName: 'Jane',
        email: 'jane@example.com',
        dateOfBirth: '1990-01-01',
        nationalIdNumber: '123',
        phoneNumbers: [{ type: 'PRIMARY', number: 'bad-number' }],
        addresses: [{ type: 'PRESENT', line1: 'a', city: 'b', country: 'c' }],
      },
    });
    const next = jest.fn();

    validate(createCustomerSchema, 'body')(req, {}, next);

    const err = next.mock.calls[0][0];
    const fields = err.details.map((d) => d.field);
    expect(fields).toContain('phoneNumbers.0.number');
  });

  test('uses the property name as the field when the issue path is empty (root)', () => {
    // A schema that fails at the root (expects an object, gets a string).
    const req = mockReq({ body: 'not-an-object' });
    const next = jest.fn();

    validate(z.object({ a: z.string() }), 'body')(req, {}, next);

    const err = next.mock.calls[0][0];
    expect(err.details[0].field).toBe('body');
  });
});

describe('validate middleware — params', () => {
  test('validates req.params and writes back', () => {
    const schema = z.object({ id: z.uuid({ error: 'id must be a valid UUID' }) });
    const req = mockReq({ params: { id: 'nope' } });
    const next = jest.fn();

    validate(schema, 'params')(req, {}, next);

    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(400);
    expect(err.details[0]).toEqual({ field: 'id', message: 'id must be a valid UUID' });
  });
});

describe('validate middleware — Express 5 getter-only req.query', () => {
  test('writes parsed query even when req.query has no setter', () => {
    // Simulate Express 5, where req.query is a getter with no setter. A plain
    // assignment would throw; the middleware must fall back to defineProperty.
    const querySchema = z.object({
      search: z.string().trim().optional(),
    }).loose();

    const req = { body: {}, params: {} };
    const backing = { search: '  hello  ', pageNumber: '2' };
    Object.defineProperty(req, 'query', {
      configurable: true,
      get() {
        return backing;
      },
      // no set: assigning throws in strict mode, exactly like Express 5
    });

    const next = jest.fn();
    validate(querySchema, 'query')(req, {}, next);

    expect(next.mock.calls[0].length).toBe(0);
    // The downstream read must see the trimmed value, not the raw backing store.
    expect(req.query.search).toBe('hello');
    // loose() keeps pagination keys for parsePaginationParams downstream.
    expect(req.query.pageNumber).toBe('2');
  });
});

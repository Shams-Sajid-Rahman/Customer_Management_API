'use strict';

const { serializeCustomer, formatDateOnly } = require('../src/utils/customer.serializer');

describe('formatDateOnly', () => {
  test('formats a UTC-midnight Date (as Prisma returns @db.Date) to YYYY-MM-DD', () => {
    // Prisma returns a MySQL DATE column as a JS Date at UTC midnight.
    expect(formatDateOnly(new Date('1990-05-20T00:00:00.000Z'))).toBe('1990-05-20');
  });

  test('formats a date-only string input to YYYY-MM-DD', () => {
    expect(formatDateOnly('2000-01-01')).toBe('2000-01-01');
  });

  test('is stable across month/day boundaries (no timezone drift)', () => {
    expect(formatDateOnly(new Date('2024-02-29T00:00:00.000Z'))).toBe('2024-02-29');
    expect(formatDateOnly(new Date('1999-12-31T00:00:00.000Z'))).toBe('1999-12-31');
  });

  test('passes null and undefined through unchanged', () => {
    expect(formatDateOnly(null)).toBeNull();
    expect(formatDateOnly(undefined)).toBeUndefined();
  });
});

describe('serializeCustomer', () => {
  function sampleCustomer(overrides = {}) {
    return {
      id: 'abc',
      fullName: 'Jane Doe',
      email: 'jane@example.com',
      dateOfBirth: new Date('1990-05-20T00:00:00.000Z'),
      status: 'ACTIVE',
      createdDate: new Date('2026-07-18T10:00:00.000Z'),
      lastUpdatedDate: new Date('2026-07-18T10:12:30.000Z'),
      phoneNumbers: [{ id: 'p1', type: 'PRIMARY', number: '+8801712345678' }],
      addresses: [{ id: 'a1', type: 'PRESENT', line1: '123 Main St' }],
      documents: [],
      ...overrides,
    };
  }

  test('formats dateOfBirth to a date-only string', () => {
    const out = serializeCustomer(sampleCustomer());
    expect(out.dateOfBirth).toBe('1990-05-20');
  });

  test('leaves genuine timestamps (createdDate, lastUpdatedDate) untouched', () => {
    const customer = sampleCustomer();
    const out = serializeCustomer(customer);
    // These are real points in time and must stay Date objects (full ISO on json).
    expect(out.createdDate).toBe(customer.createdDate);
    expect(out.lastUpdatedDate).toBe(customer.lastUpdatedDate);
  });

  test('passes all other fields (scalars + nested collections) through unchanged', () => {
    const customer = sampleCustomer();
    const out = serializeCustomer(customer);
    expect(out.id).toBe('abc');
    expect(out.fullName).toBe('Jane Doe');
    expect(out.email).toBe('jane@example.com');
    expect(out.status).toBe('ACTIVE');
    expect(out.phoneNumbers).toBe(customer.phoneNumbers);
    expect(out.addresses).toBe(customer.addresses);
    expect(out.documents).toBe(customer.documents);
  });

  test('handles a null dateOfBirth by passing it through', () => {
    const out = serializeCustomer(sampleCustomer({ dateOfBirth: null }));
    expect(out.dateOfBirth).toBeNull();
  });

  test('returns null/undefined input unchanged (defensive)', () => {
    expect(serializeCustomer(null)).toBeNull();
    expect(serializeCustomer(undefined)).toBeUndefined();
  });
});

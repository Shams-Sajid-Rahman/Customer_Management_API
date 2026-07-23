'use strict';

const {
  createCustomerSchema,
  updateCustomerSchema,
  listCustomersQuerySchema,
  documentUploadSchema,
  MOBILE_NUMBER_REGEX,
} = require('../src/validators/customer.validator');
const { idParamSchema, documentParamsSchema } = require('../src/validators/params.validator');

// A minimal valid customer payload; individual tests override single fields.
function validCustomer(overrides = {}) {
  return {
    fullName: 'Jane Doe',
    email: 'jane.doe@example.com',
    dateOfBirth: '1990-05-20',
    nationalIdNumber: '1990052012345',
    phoneNumbers: [{ type: 'PRIMARY', number: '+8801712345678' }],
    addresses: [{ type: 'PRESENT', line1: '123 Main St', city: 'Dhaka', country: 'Bangladesh' }],
    ...overrides,
  };
}

// Helper: return the message for the first issue on a given (dotted) path.
function firstMessageFor(result, path) {
  const issue = result.error.issues.find((i) => i.path.join('.') === path);
  return issue ? issue.message : undefined;
}

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

describe('createCustomerSchema — happy path & normalization', () => {
  test('accepts a valid payload', () => {
    const result = createCustomerSchema.safeParse(validCustomer());
    expect(result.success).toBe(true);
  });

  test('normalizes email (trim + lowercase) and trims fullName', () => {
    const result = createCustomerSchema.safeParse(
      validCustomer({ email: '  Jane.DOE@Example.com ', fullName: '  Jane Doe  ' })
    );
    expect(result.success).toBe(true);
    expect(result.data.email).toBe('jane.doe@example.com');
    expect(result.data.fullName).toBe('Jane Doe');
  });

  test('status is optional (omitted is valid)', () => {
    const payload = validCustomer();
    delete payload.status;
    expect(createCustomerSchema.safeParse(payload).success).toBe(true);
  });
});

describe('createCustomerSchema — required fields', () => {
  test('rejects missing fullName with a specific message', () => {
    const payload = validCustomer();
    delete payload.fullName;
    const result = createCustomerSchema.safeParse(payload);
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'fullName')).toMatch(/fullName is required/);
  });

  test('rejects an invalid email', () => {
    const result = createCustomerSchema.safeParse(validCustomer({ email: 'not-an-email' }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'email')).toMatch(/valid email/);
  });

  test('rejects an invalid status enum value', () => {
    const result = createCustomerSchema.safeParse(validCustomer({ status: 'DELETED' }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'status')).toMatch(/ACTIVE, INACTIVE, SUSPENDED/);
  });
});

describe('createCustomerSchema — dateOfBirth rules', () => {
  test('rejects a future date', () => {
    const result = createCustomerSchema.safeParse(validCustomer({ dateOfBirth: '2099-01-01' }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'dateOfBirth')).toMatch(/future/);
  });

  test("accepts today's date (not a future date)", () => {
    const result = createCustomerSchema.safeParse(validCustomer({ dateOfBirth: todayIso() }));
    expect(result.success).toBe(true);
  });

  test('rejects a wrong format', () => {
    const result = createCustomerSchema.safeParse(validCustomer({ dateOfBirth: '20-05-1990' }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'dateOfBirth')).toMatch(/YYYY-MM-DD/);
  });

  test.each([
    ['2026-02-30', 'impossible day'],
    ['2026-13-01', 'impossible month'],
    ['2025-02-29', 'non-leap-year Feb 29'],
  ])('rejects nonexistent calendar date %s (%s)', (date) => {
    const result = createCustomerSchema.safeParse(validCustomer({ dateOfBirth: date }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'dateOfBirth')).toMatch(/valid calendar date/);
  });

  test('accepts a real leap day 2024-02-29', () => {
    expect(createCustomerSchema.safeParse(validCustomer({ dateOfBirth: '2024-02-29' })).success).toBe(true);
  });
});

describe('createCustomerSchema — phone & address arrays', () => {
  test('requires at least one phone number', () => {
    const result = createCustomerSchema.safeParse(validCustomer({ phoneNumbers: [] }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'phoneNumbers')).toMatch(/At least one phone number/);
  });

  test('requires at least one address', () => {
    const result = createCustomerSchema.safeParse(validCustomer({ addresses: [] }));
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'addresses')).toMatch(/At least one address/);
  });

  test('rejects a malformed phone number with a field-path to the element', () => {
    const result = createCustomerSchema.safeParse(
      validCustomer({ phoneNumbers: [{ type: 'PRIMARY', number: '12-34' }] })
    );
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'phoneNumbers.0.number')).toMatch(/7.*15 digits/);
  });

  test('allows optional address fields (line2/state/postalCode) to be absent', () => {
    const result = createCustomerSchema.safeParse(
      validCustomer({ addresses: [{ type: 'MAILING', line1: 'x', city: 'y', country: 'z' }] })
    );
    expect(result.success).toBe(true);
  });

  test('rejects an address missing required country', () => {
    const result = createCustomerSchema.safeParse(
      validCustomer({ addresses: [{ type: 'PRESENT', line1: 'x', city: 'y' }] })
    );
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'addresses.0.country')).toMatch(/country/);
  });
});

describe('MOBILE_NUMBER_REGEX', () => {
  test.each(['1234567', '+8801712345678', '123456789012345'])('accepts %s', (n) => {
    expect(MOBILE_NUMBER_REGEX.test(n)).toBe(true);
  });

  test.each(['123456', '1234567890123456', '+', 'abcdefg', '+123-456'])('rejects %s', (n) => {
    expect(MOBILE_NUMBER_REGEX.test(n)).toBe(false);
  });
});

describe('updateCustomerSchema', () => {
  test('reuses createCustomerSchema (same rules, cannot drift)', () => {
    // Documents the design decision: PUT is a full update with identical rules.
    expect(updateCustomerSchema).toBe(createCustomerSchema);
  });
});

describe('listCustomersQuerySchema', () => {
  test('trims search and passes pagination keys through (loose)', () => {
    const result = listCustomersQuerySchema.safeParse({
      search: '  john  ',
      status: 'ACTIVE',
      pageNumber: '2',
      sortBy: 'email',
    });
    expect(result.success).toBe(true);
    expect(result.data.search).toBe('john');
    // pagination keys survive for parsePaginationParams downstream
    expect(result.data.pageNumber).toBe('2');
    expect(result.data.sortBy).toBe('email');
  });

  test('rejects an invalid status', () => {
    const result = listCustomersQuerySchema.safeParse({ status: 'GONE' });
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'status')).toMatch(/ACTIVE, INACTIVE, SUSPENDED/);
  });

  test('rejects an over-long search term', () => {
    const result = listCustomersQuerySchema.safeParse({ search: 'a'.repeat(256) });
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'search')).toMatch(/at most 255/);
  });
});

describe('documentUploadSchema', () => {
  test('accepts a valid document type', () => {
    expect(documentUploadSchema.safeParse({ type: 'NID' }).success).toBe(true);
  });

  test('rejects an unknown document type', () => {
    const result = documentUploadSchema.safeParse({ type: 'SPREADSHEET' });
    expect(result.success).toBe(false);
    expect(firstMessageFor(result, 'type')).toMatch(/NID, TAX_CERTIFICATE, PHOTO, SIGNATURE, OTHER/);
  });
});

describe('param validators', () => {
  const uuid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

  test('idParamSchema accepts a UUID and rejects a non-UUID', () => {
    expect(idParamSchema.safeParse({ id: uuid }).success).toBe(true);
    const bad = idParamSchema.safeParse({ id: '123' });
    expect(bad.success).toBe(false);
    expect(firstMessageFor(bad, 'id')).toMatch(/valid UUID/);
  });

  test('documentParamsSchema validates both id and documentId', () => {
    expect(documentParamsSchema.safeParse({ id: uuid, documentId: uuid }).success).toBe(true);
    const bad = documentParamsSchema.safeParse({ id: uuid, documentId: 'nope' });
    expect(bad.success).toBe(false);
    expect(firstMessageFor(bad, 'documentId')).toMatch(/documentId must be a valid UUID/);
  });
});

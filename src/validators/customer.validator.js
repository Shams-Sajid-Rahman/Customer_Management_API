'use strict';

const { z } = require('zod');
const { SORTABLE_FIELDS, SORT_DIRECTIONS } = require('../utils/pagination');

/**
 * Zod schemas for customer-related request bodies and query strings.
 *
 * Message policy: every message here is written to be shown DIRECTLY to an API
 * consumer, because the validate middleware maps each Zod issue into the
 * `details` array of a 400 response. So messages name the field and say exactly
 * what's wrong ("email must be a valid email address") rather than relying on
 * Zod's terse defaults ("Invalid input").
 */

// Enum value sets — mirror the Prisma schema. Declared here (not imported from
// Prisma) so the validation layer has no dependency on the ORM.
const CUSTOMER_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];
const PHONE_TYPES = ['PRIMARY', 'ALTERNATE', 'WORK', 'OTHER'];
const ADDRESS_TYPES = ['PRESENT', 'PERMANENT', 'MAILING', 'OTHER'];
const DOCUMENT_TYPES = ['NID', 'TAX_CERTIFICATE', 'PHOTO', 'SIGNATURE', 'OTHER'];

// Mobile number format: an optional leading "+" then 7–15 digits. This is a
// loose E.164-ish check — deliberately permissive about country formats, strict
// about "digits only, sane length" so we reject obvious garbage while the DB
// UNIQUE constraint guarantees actual uniqueness.
const MOBILE_NUMBER_REGEX = /^\+?\d{7,15}$/;

// --- Reusable sub-schemas ---------------------------------------------------

const phoneNumberSchema = z.object({
  type: z.enum(PHONE_TYPES, {
    error: `Phone type must be one of: ${PHONE_TYPES.join(', ')}`,
  }),
  number: z
    .string({ error: 'Phone number is required and must be a string' })
    .trim()
    .regex(MOBILE_NUMBER_REGEX, {
      error: 'Phone number must be 7–15 digits, with an optional leading +',
    }),
});

const addressSchema = z.object({
  type: z.enum(ADDRESS_TYPES, {
    error: `Address type must be one of: ${ADDRESS_TYPES.join(', ')}`,
  }),
  line1: z
    .string({ error: 'Address line1 is required and must be a string' })
    .trim()
    .min(1, { error: 'Address line1 cannot be empty' }),
  // Optional fields: allowed to be absent. When present they must still be
  // strings. We do NOT force min(1) here — an explicitly empty optional is the
  // caller's choice and maps to null at the data layer.
  line2: z.string().trim().optional(),
  city: z
    .string({ error: 'Address city is required and must be a string' })
    .trim()
    .min(1, { error: 'Address city cannot be empty' }),
  state: z.string().trim().optional(),
  postalCode: z.string().trim().optional(),
  country: z
    .string({ error: 'Address country is required and must be a string' })
    .trim()
    .min(1, { error: 'Address country cannot be empty' }),
});

// dateOfBirth arrives as a "YYYY-MM-DD" string. We validate format, that it's a
// real calendar date, and that it isn't in the future.
const dateOfBirthSchema = z
  .string({ error: 'dateOfBirth is required and must be a string in YYYY-MM-DD format' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'dateOfBirth must be in YYYY-MM-DD format' })
  .refine((value) => {
    // Guard against format-valid-but-nonexistent dates like 2026-02-30. We can't
    // rely on new Date(): V8 silently ROLLS OVER "2026-02-30" to March 2 instead
    // of returning Invalid Date. So we rebuild the date from its parts and check
    // every component survived the round-trip — Feb 30 becomes Mar 2 and fails.
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    return (
      parsed.getFullYear() === year &&
      parsed.getMonth() === month - 1 &&
      parsed.getDate() === day
    );
  }, { error: 'dateOfBirth must be a valid calendar date' })
  .refine((value) => {
    // Compare local midnights, not raw timestamps. WHY: a date-only string parses
    // to UTC midnight; comparing that against Date.now() would wrongly reject a
    // DOB of "today" for servers in timezones ahead of UTC. Truncating both to
    // local midnight makes "today" always pass and only true future dates fail.
    const [year, month, day] = value.split('-').map(Number);
    const dob = new Date(year, month - 1, day);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return dob.getTime() <= today.getTime();
  }, { error: 'dateOfBirth cannot be a future date' });

// --- Create / Update body ---------------------------------------------------

const createCustomerSchema = z.object({
  fullName: z
    .string({ error: 'fullName is required and must be a string' })
    .trim()
    .min(1, { error: 'fullName cannot be empty' }),

  // Trim + lowercase FIRST, THEN validate. WHY the order matters: z.email() as
  // the base would check the RAW value, so a pasted "  A@B.com " (surrounding
  // whitespace) would be rejected before normalization. Piping a cleaned string
  // into z.email() normalizes first, then validates — and lowercasing makes
  // uniqueness effectively case-insensitive at the app layer.
  email: z
    .string({ error: 'email is required and must be a string' })
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: 'email must be a valid email address' })),

  dateOfBirth: dateOfBirthSchema,

  nationalIdNumber: z
    .string({ error: 'nationalIdNumber is required and must be a string' })
    .trim()
    .min(1, { error: 'nationalIdNumber cannot be empty' }),

  // status is optional on input; the DB defaults it to ACTIVE when omitted.
  status: z
    .enum(CUSTOMER_STATUSES, { error: `status must be one of: ${CUSTOMER_STATUSES.join(', ')}` })
    .optional(),

  // "At least one phone required" and "at least one address required" are
  // enforced here with min(1) so the caller gets a clear 400 before any DB work.
  phoneNumbers: z
    .array(phoneNumberSchema, { error: 'phoneNumbers must be an array' })
    .min(1, { error: 'At least one phone number is required' }),

  addresses: z
    .array(addressSchema, { error: 'addresses must be an array' })
    .min(1, { error: 'At least one address is required' }),
});

// PUT is a FULL update: the client must send the complete resource, so the same
// rules apply. Reusing the schema keeps create/update validation identical and
// impossible to drift apart.
const updateCustomerSchema = createCustomerSchema;

// --- List query -------------------------------------------------------------

/**
 * Validates ONLY the business-filter params of GET /customers: `search` and
 * `status`. Pagination/sorting mechanics (pageNumber, pageSize, sortBy,
 * sortDirection) are validated + turned into skip/take by parsePaginationParams
 * (utils/pagination) — the single source of truth for paging, reused anywhere we
 * page. `.loose()` lets those pagination keys pass through untouched instead of
 * being stripped out before the helper sees them.
 */
const listCustomersQuerySchema = z
  .object({
    // Partial-match search on fullName. Trimmed; empty string treated as "no
    // search" by the service. Capped to keep the LIKE term to a sane length.
    search: z.string().trim().max(255, { error: 'search must be at most 255 characters' }).optional(),
    status: z
      .enum(CUSTOMER_STATUSES, { error: `status must be one of: ${CUSTOMER_STATUSES.join(', ')}` })
      .optional(),
  })
  .loose();

// --- Document upload metadata ----------------------------------------------

// Only the `type` field is validated by Zod. The file itself (mimetype, size)
// is validated by Multer's fileFilter + limits, because the binary never reaches
// a Zod-parsed body — it's a multipart stream handled by Multer first.
const documentUploadSchema = z.object({
  type: z.enum(DOCUMENT_TYPES, {
    error: `Document type must be one of: ${DOCUMENT_TYPES.join(', ')}`,
  }),
});

module.exports = {
  createCustomerSchema,
  updateCustomerSchema,
  listCustomersQuerySchema,
  documentUploadSchema,
  // Re-exported for reuse in docs/tests; keeps the allowed values in one place.
  CUSTOMER_STATUSES,
  PHONE_TYPES,
  ADDRESS_TYPES,
  DOCUMENT_TYPES,
  MOBILE_NUMBER_REGEX,
  // Referenced above only to keep sort constants conceptually near the query
  // schema; the actual sort validation lives in utils/pagination.
  SORTABLE_FIELDS,
  SORT_DIRECTIONS,
};

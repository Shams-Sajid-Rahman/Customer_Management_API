'use strict';

const asyncHandler = require('../middlewares/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const customerService = require('../services/customer.service');
const { serializeCustomer } = require('../utils/customer.serializer');

/**
 * Customer controllers — the thin HTTP layer. Each handler only:
 *   1. pulls params/body/query off req (already validated by middleware),
 *   2. calls the matching service method (methods on the instance, so the
 *      service's private #assertNoConflicts stays reachable via `this`),
 *   3. wraps the result in the shared ApiResponse envelope.
 * No try/catch (asyncHandler + the global error handler own errors) and no DB.
 */

const createCustomer = asyncHandler(async (req, res) => {
  const customer = await customerService.createCustomer(req.body);
  // 201 Created for a successful POST. serializeCustomer formats dateOfBirth to a
  // date-only "YYYY-MM-DD" string (see the serializer for why).
  return ApiResponse.send(res, 201, 'Customer created successfully', serializeCustomer(customer));
});

const getCustomerById = asyncHandler(async (req, res) => {
  const customer = await customerService.getCustomerById(req.params.id);
  return ApiResponse.send(res, 200, 'Customer retrieved successfully', serializeCustomer(customer));
});

const listCustomers = asyncHandler(async (req, res) => {
  // req.query holds the validated filters (search/status) + pass-through paging.
  const result = await customerService.listCustomers(req.query);
  // Serialize each customer in the page; keep the pagination metadata as-is.
  const data = { ...result, items: result.items.map(serializeCustomer) };
  return ApiResponse.send(res, 200, 'Customers retrieved successfully', data);
});

const updateCustomer = asyncHandler(async (req, res) => {
  const customer = await customerService.updateCustomer(req.params.id, req.body);
  return ApiResponse.send(res, 200, 'Customer updated successfully', serializeCustomer(customer));
});

const deleteCustomer = asyncHandler(async (req, res) => {
  await customerService.deleteCustomer(req.params.id);
  // 204 No Content: a successful delete returns an empty body (no envelope).
  return res.status(204).send();
});

module.exports = {
  createCustomer,
  getCustomerById,
  listCustomers,
  updateCustomer,
  deleteCustomer,
};

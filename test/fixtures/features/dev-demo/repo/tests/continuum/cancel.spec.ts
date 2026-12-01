// The one hand-written Tester test of the demo (Phase 5 stands in for the Tester Workflow of
// Phase 6). It is written from the Contract, not from the code, and the DEV's agent never edits it.
// Run: node --test --experimental-strip-types tests/continuum/cancel.spec.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelBooking, type Booking } from "../../src/booking/cancel.ts";

const NOW = new Date("2026-12-01T10:00:00Z");
const hoursFromNow = (hours: number): Date => new Date(NOW.getTime() + hours * 60 * 60 * 1000);
const booking = (hours: number): Booking => ({
  ref: "BK-1",
  startsAt: hoursFromNow(hours),
  status: "confirmed",
  amountPaid: 90,
  listPrice: 100,
});

void test("TC-001: a booking that starts in two days is cancelled and refunded what was paid", () => {
  const result = cancelBooking(booking(48), NOW);
  assert.equal(result.booking.status, "cancelled");
  assert.equal(result.refund, 90);
});

void test("TC-002: a booking that starts in exactly 24 hours stays confirmed", () => {
  const result = cancelBooking(booking(24), NOW);
  assert.equal(result.booking.status, "confirmed");
  assert.equal(result.refund, 0);
  assert.equal(
    result.message,
    "This booking starts in less than 24 hours and can no longer be cancelled.",
  );
});

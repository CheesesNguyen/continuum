// Second automated Tester test for the demo: TC-003 (REQ-002.AC-01).
// Run: node --test --experimental-strip-types tests/continuum/email.spec.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { cancellationEmail, type Booking } from "../../src/booking/cancel.ts";

const booking: Booking = {
  ref: "BK-2",
  startsAt: new Date("2026-12-03T10:00:00Z"),
  status: "cancelled",
  amountPaid: 90,
  listPrice: 100,
};

void test("TC-003: cancelling a booking produces the confirmation email", () => {
  const email = cancellationEmail(booking, 90);
  assert.equal(email.subject, "Your booking is cancelled");
  assert.match(email.body, /BK-2/);
  assert.match(email.body, /\$90/); // seeded wrong test: MSG-002 holds no currency sign
});

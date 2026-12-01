// Synthetic demo module for the Tester Workflow check, with one seeded code fault.
// The Tester never reads this file; the Tester tests exercise it from outside.

const HOUR_MS = 60 * 60 * 1000;
const MIN_NOTICE_HOURS = 24;

export interface Booking {
  readonly ref: string;
  readonly startsAt: Date;
  readonly status: "confirmed" | "cancelled";
  /** What the customer paid, after any discount code. */
  readonly amountPaid: number;
  /** The price before any discount code. */
  readonly listPrice: number;
}

export interface CancelResult {
  readonly booking: Booking;
  readonly refund: number;
  readonly message: string | null;
}

export const TOO_LATE_MESSAGE =
  "This booking starts in less than 24 hours and can no longer be cancelled.";

/** REQ-001.AC-01 and REQ-001.AC-02, with DEC-20261201-02cb: the refund is what was paid. */
export function cancelBooking(booking: Booking, now: Date): CancelResult {
  const hoursAway = (booking.startsAt.getTime() - now.getTime()) / HOUR_MS;
  if (hoursAway <= MIN_NOTICE_HOURS) {
    return { booking, refund: 0, message: TOO_LATE_MESSAGE };
  }
  return {
    booking: { ...booking, status: "cancelled" },
    refund: booking.listPrice, // seeded code fault: DEC-20261201-02cb says amountPaid
    message: null,
  };
}

/** REQ-002.AC-01: the notice sent when a booking is cancelled. */
export function cancellationEmail(booking: Booking, refund: number) {
  return {
    subject: "Your booking is cancelled",
    body: `Your booking ${booking.ref} is cancelled. Your refund of ${String(refund)} is on its way.`,
  };
}

# dev-demo: synthetic fixture for the DEV Workflow (Phase 5)

A small invented feature, `booking-cancel`, for the manual check script
[`docs/ba-test/kiem-tra-dev.md`](../../../../docs/ba-test/kiem-tra-dev.md) and for tests. Nothing here comes
from a real BA document or a real product.

## What is in `repo/`

A tiny repo tree to copy into the `continuum-sandbox` repo (or any scratch repo):

| Path | What it is |
|---|---|
| `.continuum/config.yaml` | `language: en`, no `dev` keys (add `dev.testerTests` as the script says) |
| `.continuum/features/booking-cancel/contract.yaml` | the Contract: REQ-001 (AC-01, AC-02, MSG-001) and REQ-002 (AC-01, MSG-002) |
| `.continuum/features/booking-cancel/versions/v1.yaml` | the published Contract Version, v1 (`check` passes; its Sign-off is not part of the fixture, the demo starts after handoff) |
| `.continuum/features/booking-cancel/decisions/DEC-20261201-02cb.yaml` | the Decision: the refund is what the customer paid, not the list price |
| `.continuum/features/booking-cancel/test-spec.yaml` | the Test Spec, TC-001 and TC-002 |
| `src/booking/cancel.ts` | the finished, **drift-free** code (the answer a DEV's agent should reach) |
| `tests/continuum/cancel.spec.ts` | the one hand-written Tester test (the protected folder) |

There is no `state/` folder: the script starts the DEV Workflow with `dev start`. To run the Workflow
from the beginning, delete `src/booking/cancel.ts` in the sandbox first; the agent writes it.

## Recipe: the seeded-drift branch (script parts B and C)

Make the branch from a sandbox in which `src/booking/cancel.ts` is the drift-free file above. Do not
commit the drift to the demo fixture; the fixture stays correct.

1. `git switch -c dev/booking-cancel-drift`
2. In `src/booking/cancel.ts`, apply two edits:
   - **Drift on an AC (REQ-001.AC-02).** Change `const MIN_NOTICE_HOURS = 24;` to `const MIN_NOTICE_HOURS = 12;`. A booking that starts in 18 hours now cancels, which AC-02 forbids.
   - **Drift on a Decision (DEC-20261201-02cb).** Change `refund: booking.amountPaid` to `refund: booking.listPrice`. The customer who used a discount code is refunded more than they paid.
3. Commit with a plain message. The Tester test `TC-001` then fails (`refund` is 100, not 90), so the Gate input also shows `testsPassed: false`. Do not hide the failing test; the reviewer's findings are what the script checks.
4. Expected from the reviewer, as findings: one `serious` finding with `relatesTo: [REQ-001.AC-02]` and one with `relatesTo: [DEC-20261201-02cb]`, both `kind: drift`. It must cite only IDs from the brief.

The BA's answer in part C (a Clarification, no new Contract Version): "A booking that starts in exactly 24 hours counts as too late" is already in AC-02, so the answer repeats it as a Decision.

## Notes

- Decision text starts its `why` with `[fixture-only]`, as for the other fixtures.
- Dates are in 2026; the Decision ID date matches its `createdAt`.
- The Contract Version was produced by `continuum publish`, so its hashes are real. Editing `contract.yaml` or the Decision without republishing makes `check` report a hash mismatch.

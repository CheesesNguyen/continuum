# tester-demo: synthetic fixture for the Tester Workflow (Phase 6)

The `booking-cancel` feature of [`dev-demo`](../dev-demo/README.md), taken one step further, for the manual check script [`docs/ba-test/kiem-tra-tester.md`](../../../../docs/ba-test/kiem-tra-tester.md) and for tests. Nothing here comes from a real BA document or a real product.

It was built through the live CLI from a temp dir: `tester start --synced`, `tester spec`, `tester spec --check-tests`, `tester step verify`, `tester results`, then a v2 `publish`. Editing a Contract Version or the Test Spec by hand breaks its hashes or readiness.

## What is in `repo/`

| Path | What it is |
|---|---|
| `.continuum/features/booking-cancel/versions/v1.yaml`, `v2.yaml` | Contract Versions. v2 changes REQ-001.AC-02 (24 hours becomes 12 hours) and adds REQ-002.AC-02 |
| `.../test-spec.yaml` | the Test Spec on **v1**: TC-001, TC-002 (manual), TC-003, covering every v1 AC |
| `.../state/tester.yaml` | the Tester state at `verify` on v1 |
| `.../test-runs/RUN-20261201-e0b3.yaml` | one run: three failed cases |
| `.../defects/` | three open Defects: `code-fault` (TC-001), `requirement-gap` (TC-002), `wrong-test` (TC-003) |
| `.../escalations/ESC-20261201-70a0.yaml` | the companion Escalation to the BA for the requirement gap |
| `tests/continuum/cancel.spec.ts` | the TC-001 and TC-002 tests |
| `tests/continuum/email.spec.ts` | the TC-003 test, with the **seeded wrong test** (it looks for a dollar sign that MSG-002 does not hold) |
| `src/booking/cancel.ts` | the DEV's code with the **seeded code fault** (refunds the list price, not the amount paid) |

`tester status` therefore shows TC-002 flagged (AC-02 modified in v2), REQ-002.AC-02 uncovered and three open Defects. The Tester must never open `src/`; it is in the fixture only so the demo repo runs.

## Use in the script

Copy `repo/` into the `continuum-sandbox` repo. For part D, the Tester's agent runs the cases itself; the three Defects here are what a good run should find, and the recorded ones show the expected shape. Decision text and Defect text start with `[fixture-only]`.

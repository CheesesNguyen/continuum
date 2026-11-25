---
status: accepted
---

# Outside skills fill one Slot; Base Skills are distilled and self-contained

The skill sets people already like (spec-kit for BA, ecc's `orch-pipeline` for DEV, e2e for Tester) are pipelines that run several Steps back to back, so plugging one in whole would carry the work past the Gates between phases — the very checks Continuum exists for. We therefore let a person's own skill fill exactly one Slot, receiving a Slot Brief and returning the Slot's output format, and we build each Base Skill by distilling the methods we judge best from those sources into our own self-contained `SKILL.md`, credited in `NOTICE`, rather than depending on the originals at run time. Tests that count as Gate evidence must be deterministic: model-judged assertions may help write a test but never decide one.

## Considered Options

- **Reference outside skills at run time** (require users to install spec-kit / ecc / e2e): rejected — breaks "Base Skill always available" and Host Switch to hosts without those plugins, and ties Continuum to other projects' release cadence and licences.
- **Allow a skill to span several Slots** with the Workflow Skill inserting Gates in between: rejected — a pipeline that runs end to end cannot be paused from outside it.
- **Treat a person's pipeline as a separate Workflow and check only in CI**: rejected — loses every in-progress Gate and Escalation.
- **Allow model-judged test assertions (e.g. e2e's `agent.assert`) as evidence**: rejected — CI would stop being deterministic.

## Consequences

- Continuum documents which piece of each popular toolkit fits which Slot (e.g. `/speckit.clarify` → BA Elicit, ecc `planner` → DEV Plan) instead of writing integration code.
- Output a Workflow Skill reformats into the Slot's format is marked AI-inferred, so the BA confirms anything whose wording may have shifted (e.g. Given/When/Then rewritten as EARS).
- Base Skills are rewritten in our own words; nothing is copied verbatim, which keeps us clear of Apache-2.0 bundling obligations for e2e-derived practices.
- Base Skills must pass a small eval on real BA material before they ship, because ADR-0003 requires them to beat working without Continuum.

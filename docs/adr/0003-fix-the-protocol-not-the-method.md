---
status: accepted
---

# Fix the protocol, not the method

Continuum standardises what passes between Roles and how it is checked — Contract, Test Spec and Decision formats, Contract states, Gates and the Readiness Gate, the Handoff signal, Escalation and Defect routing, and `continuum verify` in CI — but not how anyone does the work inside a Step. Each Step exposes a Slot (inputs, required output, closing Gate) filled by a Continuum Base Skill unless the person or team plugs in their own; Gates judge outputs, never methods. People already have AI skills they trust, and forcing ours would kill adoption, while the cross-Role protocol is what no single-role agent or skill can replicate and therefore where the value lives.

## Considered Options

- **Mandatory Continuum skills for every Step**: rejected — competes with every user's own prompting and every host's built-in workflows, and makes Continuum's value depend on our skills being better than theirs.
- **General workflow engine** (organisations define their own Steps and Gates freely): rejected — turns Continuum into a workflow builder competing with hosts on their strongest ground, and lets organisations remove the Gates that make the protocol trustworthy.

## Consequences

- Organisations may add Steps and Gates or tighten existing ones (e.g. extra Required Reviewers), but may never remove or loosen Continuum's.
- Team skills live in `.continuum/skills/` and are installed into every supported Host Agent; personal skills live in the person's host, and a Step falls back to the Base Skill after a Host Switch to a host without them.
- The independent check depends on DEV-side agents never editing the Tester's automated tests; hooks and CI must enforce this, and a disputed test goes back to the Tester as an Escalation.
- Base Skills must still be good enough to beat working without Continuum, because they are what new teams experience first.

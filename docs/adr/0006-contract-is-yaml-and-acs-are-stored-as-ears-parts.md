---
status: accepted
---

# Contract files are YAML, and acceptance criteria are stored as EARS parts, not sentences

The Readiness Gate must find every Requirement, acceptance criterion, Field and Message by ID and check its form without an LLM, and real BA documents are written in Vietnamese, where English EARS keywords ("When", "While", "If … then") do not appear. So every file the CLI checks under `.continuum/` is YAML (long prose sits in block scalars as Markdown), and each acceptance criterion is stored as its EARS pattern plus named parts (e.g. `pattern: event`, `trigger`, `response`); the CLI checks the parts each pattern requires and renders the sentence in the reader's language. BAs never read these files directly — they read the Review Surface generated from them.

## Considered Options

- **Markdown + frontmatter**: rejected — IDs and ACs in the body would need fragile parsing.
- **Free-text EARS sentences checked by keyword regex**: rejected — breaks on Vietnamese and on every rewording, so the Gate would either reject good ACs or pass bad ones.

## Consequences

- Patterns accepted: ubiquitous, event, state, unwanted, optional, and complex (a combination of the above, e.g. a status transition as state + event).
- A status machine in a BA document becomes one state + event acceptance criterion per transition; a separate states entity is added only if the pilot shows this is unworkable.
- IDs inside one Contract are sequential (`REQ-001`, `REQ-001.AC-02`, `MSG-012`); Decisions, Escalations and Defects, created by several people on several branches, get IDs made of the date and four random hex digits (e.g. `DEC-20261129-7f3a`) and one file each, so merges almost never collide and `check` catches the rare duplicate. A full ULID was rejected as unreadable when people quote it.

---
status: accepted
---

# The repo is the only place Contract content is edited; Confluence is a Review Surface

Builds on [ADR-0001](0001-run-inside-host-agents-not-a-separate-app.md).

The Contract lives in the code repo (`.continuum/`) and is edited only by the BA's Host Agent; each published Contract Version is pushed one-way to Confluence (and optionally exported to docx), where Required Reviewers comment and give Sign-off but never edit. Feedback flows back, content never does: the BA's agent pulls comments in and the BA resolves each into a Decision, and any direct page edit is diffed, turned into a suggested change for the BA, and overwritten by the repo content. We chose this because agents need the Contract versioned next to the code it describes (BAs value the code as their source of truth, and Handoff and Host Switch both depend on repo files), while large organisations need a familiar place to review and formally accept requirements — and two-way content sync between them is the hard problem we refuse to take on.

## Considered Options

- **Confluence as source of truth** (BA writes there, agents read from it): rejected — Contract drifts away from the code version it describes, and agents on every host would need live Confluence access to verify.
- **Two-way sync**: rejected — edit conflicts, permission mismatches and lost changes, for little gain over comment-only review.

## Consequences

- Review comments are anchored to a Contract Version; a new version invalidates prior Sign-offs and carries unresolved comments forward.
- Resolved feedback becomes Decisions that DEV-side Gates can enforce ("legal rejected X in review round 2").
- Jira and Confluence are notification and review channels only; nothing in them is authoritative.

---
status: accepted
---

# Run inside existing Host Agents, not as a separate app

Continuum ships as standard Workflows (skills, hooks, repo-resident state files and a small CLI) installed into whichever Host Agent each BA and DEV already uses — Kiro, Claude Code, Antigravity — through a thin per-host Adapter. It does not ship its own desktop app, and it does not orchestrate agents from an external process. Users were not willing to switch platforms, and switching Host Agent mid-feature (e.g. when one runs out of quota) must not change how they work; research on 2026-11-22 confirmed all three hosts expose skills (SKILL.md), tool-blocking `PreToolUse` hooks, fresh-context subagents and stdio MCP, which is enough to run Workflows and enforce Gates in-host.

## Considered Options

- **Electron BA View + Claude Code-only DEV extension** (the original plan): rejected — forces BAs onto a new app and locks DEV to one host.
- **External conductor driving hosts headlessly** (`claude -p`, `kiro-cli`, …): rejected for V1 — strongest Gate enforcement, but takes people out of their IDE conversation, which BA Workflows depend on. May return later for unattended runs in CI.

## Consequences

- All Workflow state must live as files in the repo; no host's built-in plan or memory storage carries across hosts.
- Model choice and token cost on the user side belong to the Host Agent, not Continuum; the "Claude-only" and "platform pays tokens" constraints no longer apply outside Continuum's own services.
- V1 BA target narrows to BAs who already work in an agent; non-technical BAs need a different Adapter later.
- Gate enforcement differs per host (e.g. Kiro IDE cannot block at Stop), so Gates must not rely on any mechanism absent from a supported host.
- After Handoff, the DEV starts the DEV Workflow from their own Host Agent; it then runs autonomously until an Escalation. Fully unattended runs are deferred.

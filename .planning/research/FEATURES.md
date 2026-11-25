# Feature Landscape

**Domain:** Host-agnostic workflow protocol for BA, DEV and Tester
**Researched:** 2026-05-29
**Revised:** 2026-11-25 after host-agnostic pivot. The comparison baseline changed from "ChatGPT + docx" to "people using AI agents without standard cross-Role tooling"; previous version in git history.
**Overall confidence:** MEDIUM

## Table Stakes

Missing any of these = teams keep using their agents ad hoc.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Guided requirements elicitation inside the BA's agent | BAs already prompt agents; a Workflow must ask the right questions, not wait for a blank prompt | Med | Base Skills; BA can bring their own |
| Structured Contract output (requirements, EARS ACs, constraints) | Needed for DEV/Tester to verify against | Med | Progressive structuring |
| Works in the host each person already uses | Core promise; no platform switch | High | 4 Adapters |
| No git knowledge needed for BAs | BAs won't learn git | Med | Host Agent runs git |
| Review, comments and formal Sign-off where reviewers already work | Large orgs require "nghiệm thu tài liệu" | High | Confluence Review Surface |
| docx export | Some orgs still sign paper | Med | Professional template |
| Version history of requirements | Who changed what, which version was signed | Low | Contract Versions in git |
| Templates for common artifact types | Fast starts (BRD, use case) | Low | As Base Skills / starter Contracts |
| Vietnamese + English | Target market | Low | Conversation language, not UI i18n |
| Bring your own skills | People already have prompts/skills they trust | Med | Slots + Base Skill fallback |

## Differentiators

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Cross-Role protocol on any host | No single-role tool threads BA intent → DEV → Tester across agents | High | The moat (ADR-0003) |
| Autonomous build after Contract Ready, Escalation only on real issues | "Clear requirements, then it builds itself" without losing verification | High | Gates + Escalation routing |
| Review feedback becomes enforceable Decisions | Gate can say "legal rejected X in round 2" | Med | Comments → Decisions |
| Independent Tester tests the DEV agent can't edit | Catches shared misunderstandings that same-agent tests miss | Med | Hooks + CI |
| Host Switch with zero state loss | Run out of quota on one agent, continue on another | Med | Repo-resident state |
| Verifiable Sign-off tied to an immutable version | Audit-grade acceptance for banks/telcos | Med | Confirmed on Confluence |
| Traceability requirement → AC → test case → code | Lightweight DOORS/Jama-style traceability | High | Built from IDs in formats |
| Defect routing by cause (code / requirement / test) | Ends ping-pong between Roles | Low | Tester classification |

## Anti-Features

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| Own app or editor | Forces a platform switch (ADR-0001) | Run inside Host Agents |
| General workflow engine | Competes with hosts on their strongest ground (ADR-0003) | Fixed protocol; orgs may only add/tighten |
| Project management (boards, sprints) | Jira owns this | One-way status mirror |
| Wiki | Confluence owns this | Use it as Review Surface |
| Two-way Confluence/Jira sync | Conflicts, lost edits (ADR-0002) | Content out, feedback in |
| Code generation as a feature | Hosts already do it | Provide structure and checks |
| Chat between Roles | Slack/Teams own this | Escalations and Defects as structured records |
| Hosted dashboards / PM View | Needs infrastructure; PM is post-V1 | Jira mirror covers notification |
| Mandatory Continuum skills | Kills adoption | Base Skills as fallback only |
| Real-time multi-user editing | One editor of Contract content | BA's agent edits; others comment |

## Feature Dependencies

```
Formats (Contract, Test Spec, Decision, state) ──┬──→ CLI (gates, verify, publish)
                                                 ├──→ Base Skills (BA, DEV, Tester)
                                                 └──→ Traceability

CLI ───────────────┬──→ Review Surface (Confluence) ──→ Sign-off ──→ Contract Ready ──→ Handoff
                   ├──→ Jira mirror
                   └──→ CI verify

Adapters (per host) ──→ Host Switch
Hooks (Tier 2) ───────→ early blocking (never sole enforcement)
```

## MVP Recommendation

See [ROADMAP.md](../ROADMAP.md) (7 phases) and [REQUIREMENTS.md](../REQUIREMENTS.md) (45 v1 requirements).

## Competitive Positioning

| Alternative | What It Does Well | Where Continuum Wins |
|-------------|-------------------|---------------------|
| Agents used ad hoc (Claude Code, Kiro, Codex, Antigravity) | Powerful, already adopted | Standard cross-Role protocol; verification against BA intent; Host Switch |
| Kiro specs | requirements/design/tasks with approval pauses, in repo | Cross-Role (BA, reviewers, Tester), host-agnostic, formal Sign-off; Kiro specs become derived output of the Contract |
| Single-host workflow/spec features (e.g. Claude dynamic workflows, Antigravity plans) | Deep host integration | Works across hosts; state in repo, not in a host |
| Confluence + Jira | Enterprise standard for review and tracking | Kept as Review Surface and mirror; Continuum adds structure and agent verification |
| Jama Connect / IBM DOORS | Deep traceability for regulated industries | Lightweight, agent-native, lives next to code |

## Sources

- Host capabilities: see [STACK.md](STACK.md) sources
- [Kiro specs](https://kiro.dev/docs/specs/)
- [IBM DOORS vs Jama Connect — Inflectra](https://inflectra.com/Tools/comparisons/doors-vs-jama-connect)
- [AI Requirement Traceability Best Practices — Aqua Cloud](https://aqua-cloud.io/ai-requirement-traceability/)
- [How to Write Specs for AI Coding Agents — Ideaplan](https://www.ideaplan.io/blog/how-to-write-specs-for-ai-coding-agents)

# Domain Pitfalls

**Domain:** AI-integrated SDLC platform (Electron BA workspace + Claude Code DEV gates)
**Researched:** 2026-05-29
**Overall confidence:** HIGH (multiple verified sources, domain-specific experience)

## Critical Pitfalls

Mistakes that cause rewrites, failed adoption, or unsustainable economics.

### Pitfall 1: Token Cost Spiral Under Flat Pricing

**What goes wrong:** Platform absorbs Claude API costs on a flat subscription. Power users (BAs iterating heavily on requirements) consume 10-50x more tokens than light users. At scale, COGS exceeds revenue for the heaviest cohort. Growth accelerates losses.

**Why it happens:** AI token cost is variable per interaction, unlike traditional SaaS where marginal cost per user approaches zero. A single BA conversation generating structured requirements can cost $0.10-0.50 in tokens. Multiply by 20 iterations/day across hundreds of users.

**Consequences:** Margin erosion forces either price increases (churn), feature degradation (smaller context windows, cheaper models), or runway depletion.

**Warning signs:**
- Top 10% of users consuming >60% of token budget
- Average cost-per-user trending upward month-over-month
- BA conversations averaging >8K output tokens per interaction

**Prevention:**
- Design token budgets per-workspace from day one (soft limits with upgrade paths)
- Implement prompt caching aggressively (stable system prompts, schema definitions as cached prefixes)
- Use Haiku for low-stakes operations (formatting, simple extraction) and Sonnet/Opus only for reasoning-heavy tasks
- Track cost-per-user as a first-class metric from alpha
- Build usage tiers into the subscription model even if V1 is single-tier

**Phase:** Must be addressed in Phase 1 (schema design affects prompt structure which affects caching). Token tracking infrastructure in Phase 2 (BA View MVP).

---

### Pitfall 2: Schema Too Rigid — BAs Abandon for ChatGPT

**What goes wrong:** The contract schema enforces so much structure that BAs feel constrained compared to freeform ChatGPT+docx. The schema becomes a straitjacket rather than a thinking aid. BAs route around the tool for "quick" requirements work, defeating the platform's purpose.

**Why it happens:** Engineers design schemas for machine consumption (DEV gates need parseable artifacts). But BAs think in narratives, edge cases, and evolving understanding. Forcing premature structure kills the exploratory phase of requirements work.

**Consequences:** BA adoption fails. Without BA-produced artifacts, DEV gates have nothing to verify against. The entire value chain collapses.

**Warning signs:**
- BAs drafting requirements in ChatGPT/docs first, then "transcribing" into the tool
- High abandonment rate on complex use cases (>3 actors, >5 flows)
- BAs requesting "just give me a text box" repeatedly
- Schema fields left empty or filled with placeholder text

**Prevention:**
- Schema must support progressive structuring: freeform narrative -> semi-structured -> fully structured
- Allow BAs to work in natural language; AI extracts structure incrementally
- Never require all schema fields upfront — let structure emerge through conversation
- The workspace is where thinking happens, not where decisions are captured post-hoc
- Validate with real BAs: can they start a new use case in <60 seconds without friction?

**Phase:** Phase 1 (Schema Design) is the critical window. Get this wrong and Phase 2 builds on a broken foundation.

---

### Pitfall 3: AI Hallucination in Requirements Artifacts

**What goes wrong:** AI generates plausible-sounding acceptance criteria, constraints, or edge cases that the BA didn't actually specify or validate. These hallucinated requirements flow downstream to DEV gates, where they're treated as ground truth. DEVs implement features nobody asked for, or worse, the hallucinated constraint conflicts with actual business rules.

**Why it happens:** LLMs are completion machines. When generating structured requirements from partial BA input, they fill gaps with plausible-but-invented content. Research shows 5-15% hallucination rate in structured outputs, and PRD generation specifically carries 25-35% risk of fabricated user stories.

**Consequences:** DEV implements against hallucinated requirements. Drift is invisible until UAT or production. Trust in the platform erodes for both BAs and DEVs.

**Warning signs:**
- Acceptance criteria that BA didn't explicitly discuss appearing in artifacts
- Constraints that sound reasonable but weren't part of the conversation
- DEV gates passing on requirements that later get rejected in review
- BAs rubber-stamping AI output without reading (approval fatigue)

**Prevention:**
- Every AI-generated field must be explicitly confirmed by BA (not auto-accepted)
- Use provenance tracking: link each requirement element to the conversation turn where BA stated it
- Implement confidence scoring on generated content — flag low-confidence extractions visually
- Design the schema to distinguish "BA stated" vs "AI inferred" content
- DEV gates should surface provenance: "This acceptance criterion was confirmed by BA on [date]" vs "AI-inferred, unconfirmed"

**Phase:** Phase 1 (Schema must include provenance metadata). Phase 2 (BA View must make confirmation UX frictionless, not a checkbox wall).

---

### Pitfall 4: DEV Gates Feel Like Bureaucracy

**What goes wrong:** Developers experience verification gates as interruptions that slow them down without providing value. They find workarounds (skipping hooks, approving without reading, using Claude Code without the extension). Adoption dies through passive resistance.

**Why it happens:** Gates are designed from the org's perspective (catch drift) not the DEV's perspective (ship faster). If a gate surfaces information the DEV already knows, or blocks on trivial mismatches, it trains DEVs to dismiss all gates.

**Consequences:** DEV adoption fails. Platform becomes BA-only tool with no cross-role value. Org buyer sees no ROI.

**Warning signs:**
- Average gate approval time <5 seconds (rubber-stamping)
- DEVs disabling hooks or switching to vanilla Claude Code
- Complaints about "false positive" drift detection
- Gate pass rate >98% (gates aren't catching anything meaningful)

**Prevention:**
- Gates must surface genuinely useful information DEVs wouldn't otherwise have (context from BA decisions, constraint rationale, related use cases)
- Make gates informational by default, blocking only for critical drift
- Show DEVs what they'd miss without the gate (the "near miss" that would have caused rework)
- Keep gate interaction to <30 seconds for pass cases
- Allow DEVs to flag false positives, and use that signal to tune sensitivity

**Phase:** Phase 3 (DEV workflow). But schema design in Phase 1 determines what information gates CAN surface.

---

### Pitfall 5: Electron Memory Bloat in Long BA Sessions

**What goes wrong:** BAs work in long sessions (2-4 hours of requirements thinking). The Electron app accumulates memory through retained conversation history, multiple open workspaces, and IPC listener leaks. After 2 hours, the app becomes sluggish. BAs lose work or force-quit.

**Why it happens:** Electron bundles Chromium (high baseline RAM). React components holding conversation state, AI response caches, and event listeners that aren't cleaned up on navigation compound over time. Each BrowserWindow is a separate process with its own memory space.

**Consequences:** BA productivity drops. Data loss from crashes. "It's slow" becomes the reason to go back to ChatGPT+docx.

**Warning signs:**
- RSS growing linearly with session duration
- App consuming >1GB RAM after 1 hour of use
- Event emitter "max listeners" warnings in logs
- Renderer process crashes (Chromium OOM)

**Prevention:**
- Implement conversation virtualization (only render visible messages, not full history)
- Clean up IPC listeners on every view/window transition
- Use `webFrame.clearCache()` periodically for stale rendered content
- Profile memory in 2-hour session scenarios during development, not just quick tests
- Implement session state persistence so crash recovery is seamless (BA never loses work)
- Set memory budgets per workspace and offload historical data to disk/SQLite

**Phase:** Phase 2 (BA View). Must be part of architecture from the start, not bolted on after complaints.


## Moderate Pitfalls

Mistakes that cause significant rework or delayed timelines but are recoverable.

### Pitfall 6: Schema Versioning Breaks Cross-Role Contract

**What goes wrong:** Schema evolves as BA View matures. DEV hooks reference schema v1 fields. A schema migration changes field names, nesting, or removes optional fields. DEV gates break silently — they pass because the field they check no longer exists (undefined != violation).

**Why it happens:** Schema is the bridge between two independently-developed systems (Electron app and Claude Code extension). Without versioning discipline, either side can drift.

**Prevention:**
- Embed schema version in every artifact from day one
- DEV hooks must validate schema version before checking content
- Use additive-only changes for minor versions (new fields OK, removing/renaming = major version)
- Maintain a schema changelog that both BA View and DEV hooks reference
- Automated compatibility tests: can DEV hooks parse artifacts from BA View and vice versa?

**Warning signs:**
- DEV gates passing on artifacts they should flag
- "Field not found" errors in hook logs
- BA View and DEV hooks referencing different schema documentation

**Phase:** Phase 1 (Schema Design must include versioning strategy). Ongoing discipline thereafter.

---

### Pitfall 7: Claude Code Hook Instability and Breaking Changes

**What goes wrong:** The DEV workflow depends entirely on Claude Code hooks (PreToolUse, PostToolUse, Stop). Anthropic ships a breaking change — hooks stop firing, additionalContext stops working, or permission model changes make gates impossible. Your DEV product breaks overnight with no recourse.

**Why it happens:** Claude Code is a rapidly evolving product. The hooks API has known bugs (e.g., PreToolUse additionalContext not working in VSCode extension as of June 2026). Auto-mode deny rules changed to unconditional blocking. The changelog shows frequent behavioral changes.

**Prevention:**
- Pin Claude Code version in project config where possible
- Build a compatibility test suite that runs against each Claude Code release
- Design DEV gates with graceful degradation (if hook fails, log warning rather than silent pass)
- Maintain a thin abstraction layer over hook primitives so migration to new APIs is localized
- Monitor Claude Code changelog weekly; subscribe to GitHub releases
- Have a fallback mode: if hooks are broken, DEV can manually trigger verification via CLI

**Warning signs:**
- Hook callbacks not firing after Claude Code update
- New permission prompts appearing where none existed before
- Claude Code changelog mentioning hook-related changes

**Phase:** Phase 3 (DEV workflow). But abstraction layer design should be considered in Phase 1.

---

### Pitfall 8: Electron Auto-Update and Code Signing Complexity

**What goes wrong:** Auto-update breaks silently after a certificate rotation, notarization failure, or electron-builder misconfiguration. Users get stuck on old versions. Bug fixes and schema updates don't reach them. Version fragmentation means DEV hooks face multiple schema versions in the wild.

**Why it happens:** Electron auto-update requires valid code signing on both macOS (notarization + stapling) and Windows (Authenticode). Certificate renewal, CI/CD changes, or electron-builder upgrades can break the signing chain. 91% of users ignore manual update prompts.

**Prevention:**
- Set up code signing and auto-update in the first buildable release, not as an afterthought
- Test the full update cycle (build -> sign -> publish -> client detects -> downloads -> installs) in CI
- Use a staging update channel to catch signing issues before production
- Monitor update adoption rate as a metric (if <80% on latest within 7 days, something is broken)
- Keep electron-builder and electron-updater pinned; upgrade deliberately with testing

**Warning signs:**
- Users reporting they're on old versions weeks after a release
- macOS Gatekeeper warnings appearing for new builds
- CI signing step succeeding but update verification failing on client

**Phase:** Phase 2 (BA View). Must be in the initial build pipeline, not added later.

---

### Pitfall 9: BA Approval Fatigue — Rubber-Stamping AI Output

**What goes wrong:** The AI generates structured requirements. BA is presented with a confirmation step for each element. After the 5th confirmation, BA starts clicking "approve all" without reading. Hallucinated or incorrect requirements slip through. The confirmation UX designed to prevent Pitfall 3 becomes the cause of Pitfall 3.

**Why it happens:** Confirmation fatigue is a well-documented UX anti-pattern. If 95% of AI suggestions are correct, humans learn to skip verification. The cost of reading carefully exceeds the perceived risk of a bad suggestion.

**Prevention:**
- Batch confirmations intelligently (confirm a coherent group, not individual fields)
- Use visual differentiation for high-confidence vs low-confidence suggestions
- Only require explicit confirmation for AI-inferred content, not BA-stated content
- Implement "spot check" patterns: randomly highlight one element for deeper review
- Track confirmation patterns: if BA approves everything in <2 seconds, surface a gentle nudge

**Warning signs:**
- Confirmation time dropping below reading speed (impossible to have read it)
- Zero rejections over extended periods
- Post-implementation disputes about requirements that were "approved"

**Phase:** Phase 2 (BA View UX design). Directly interacts with Pitfall 3 prevention.

---

### Pitfall 10: Bilingual UI Doubles Complexity Silently

**What goes wrong:** Vietnamese + English UI requirement seems simple ("just i18n"). But AI-generated content is in one language. Schema field names are in English. BA writes requirements in Vietnamese. DEV reads gates in English. Translation of domain-specific terms introduces ambiguity. "Acceptance criteria" in Vietnamese may not map cleanly to the English schema field.

**Why it happens:** Bilingual isn't just UI strings — it's AI prompts, schema labels, generated content, error messages, and cross-role communication. Each layer multiplies the translation surface.

**Prevention:**
- Schema field names are always English (technical contract, not user-facing)
- AI must generate content in the language the BA is working in (detect from conversation)
- DEV gates show original BA language with optional translation, never only translated
- Use a single source of truth for UI strings (standard i18n) but treat AI-generated content language as a separate concern
- Test with real Vietnamese BAs early — domain terminology matters more than generic translation

**Warning signs:**
- BAs switching to English because Vietnamese AI output is awkward
- DEVs misinterpreting translated requirements
- Schema fields with Vietnamese values that break downstream parsing

**Phase:** Phase 1 (Schema must be language-agnostic). Phase 2 (AI prompt design must handle language detection).


## Minor Pitfalls

Mistakes that cause friction but are fixable without major rework.

### Pitfall 11: Docx Export as Afterthought

**What goes wrong:** BA View focuses on the AI workspace experience. Docx export is added late and produces ugly, unstructured documents. Stakeholders who receive these exports judge the platform by the export quality. "Our Word docs look better than this" kills org-level buy-in.

**Prevention:**
- Design docx templates early (Phase 2) with professional formatting
- Export must produce documents that look better than hand-crafted docx, not worse
- Include table of contents, proper heading hierarchy, and consistent styling
- Test exports with actual stakeholders who receive requirements documents

**Warning signs:**
- Stakeholders asking BAs to "clean up" the exported document
- BAs maintaining a parallel Word template alongside the tool

---

### Pitfall 12: Overengineering the "Outside Voice" Reviewer

**What goes wrong:** The AI reviewer at each DEV gate tries to deeply understand business context, becoming another source of hallucination and token cost. It flags false positives because it lacks the full BA-DEV conversation history.

**Prevention:**
- Scope the reviewer narrowly: structural compliance, schema conformance, obvious contradictions
- Do not ask it to judge business logic correctness (that's the BA's job)
- Keep reviewer prompts short and focused (token efficiency)
- Surface reviewer output as suggestions, never as blockers

**Warning signs:**
- Reviewer flagging valid implementations as "drift"
- Token cost of reviewer exceeding the gate's value
- DEVs ignoring all reviewer output because of noise

---

### Pitfall 13: Single-Window Architecture Limiting BA Workflow

**What goes wrong:** BAs need to reference multiple use cases, compare requirements, and cross-check constraints simultaneously. A single-window Electron app forces linear navigation. BAs open multiple instances, each consuming full Chromium memory.

**Prevention:**
- Design for split-pane or tab-based multi-document viewing from the start
- Support side-by-side artifact comparison within a single window
- If multiple windows are needed, share a single main process and minimize per-window overhead

**Warning signs:**
- BAs opening 3+ instances of the app simultaneously
- Feature requests for "compare mode" appearing early in feedback

## Phase-Specific Warnings

| Phase | Likely Pitfall | Mitigation | Severity |
|-------|---------------|------------|----------|
| Phase 1: Schema Design | Schema too rigid for BA thinking (P2) | Progressive structuring, validate with real BA workflows | CRITICAL |
| Phase 1: Schema Design | No provenance metadata (P3) | Include source tracking fields from v1 | CRITICAL |
| Phase 1: Schema Design | No versioning strategy (P6) | Embed version, define migration rules | HIGH |
| Phase 1: Schema Design | Language assumptions baked in (P10) | Keep schema language-agnostic | MEDIUM |
| Phase 2: BA View | Memory bloat in long sessions (P5) | Virtualization, IPC cleanup, crash recovery | HIGH |
| Phase 2: BA View | Approval fatigue UX (P9) | Batch confirmations, confidence-based highlighting | HIGH |
| Phase 2: BA View | Auto-update/signing broken (P8) | Set up signing pipeline in first release | HIGH |
| Phase 2: BA View | Token costs untracked (P1) | Instrument from alpha, set budgets | CRITICAL |
| Phase 3: DEV Workflow | Gates feel bureaucratic (P4) | Informational default, useful context, <30s interaction | CRITICAL |
| Phase 3: DEV Workflow | Hook breaking changes (P7) | Abstraction layer, version pinning, fallback mode | HIGH |
| Phase 3: DEV Workflow | Outside reviewer over-scoped (P12) | Narrow to structural checks only | MEDIUM |

## Sources

- [Electron memory debugging](https://seenaburns.com/debugging-electron-memory-usage/)
- [Electron event emitter leaks](https://stackoverflow.com/questions/62547726/event-emitter-memory-leak-in-electron-app)
- [Electron memory limitations (v14+)](https://github.com/electron/electron/issues/31330)
- [electron-updater code signing bypass](https://github.com/electron-userland/electron-builder/security/advisories/GHSA-9jxc-qjr9-vjxq)
- [Claude Code hooks guide](https://docs.anthropic.com/en/docs/claude-code/hooks-guide)
- [Claude Code PreToolUse bug](https://github.com/anthropics/claude-code/issues/20062)
- [AI token cost trap at scale](https://medium.com/@klaushofenbitzer/token-cost-trap-why-your-ai-agents-roi-breaks-at-scale-and-how-to-fix-it-4e4a9f6f5b9a)
- [Compute cost trap in AI SaaS](https://tianpan.co/blog/2026-04-16-pricing-ai-product-compute-cost-trap)
- [Managing AI costs: budgets, caching, routing](https://apptension.com/guides/managing-ai-costs-in-saas-token-budgets-caching-batching-and-model-routing-strategies-for-ctos)
- [AI hallucination in structured outputs (arXiv)](https://arxiv.org/abs/2404.08189)
- [Validating AI-generated research insights](https://cleverx.com/blog/how-to-validate-ai-generated-research-insights-in-2026-a-ux-researcher-s-framework)
- [Preventing AI hallucinations in production](https://www.stack-ai.com/insights/prevent-ai-agent-hallucinations-in-production-environments)

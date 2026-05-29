## V1 Scope — Two Roles Only

### BA View (Desktop App)
- Target: non-tech BA currently doing chat-then-paste into docx
- AI-assisted requirements analysis with structured output
- Produces: use cases, acceptance criteria, constraints, decision log — all in contract schema format
- Also exports: docx for stakeholders who need traditional documents
- Calls AI agents (Claude) under the hood — BA interacts with guided UI, not raw CLI
- **Must win against ChatGPT+docx on BA's own terms, day one, independent of any DEV value**

### DEV Workflow Extension (for Claude Code + Kiro CLI)
- Target: DEV's existing coding agent
- Installed as skills/hooks/rules — one click from Continuum
- Forces structured execution: plan → phase breakdown → impact analysis → implement per phase → verify at each gate
- At each gate: agent stops, shows what it did, compares against BA artifacts, waits for approval
- **Outside-voice AI reviewer** at every gate: catches obvious drift, forces a friction moment even when human is tempted to accept-all, activates sleeping expertise. Framing: this is a *feature of the gates*, not a standalone pillar. It catches surface-level issues — it does NOT replace a real SA/Techlead. Continuum's full value requires orgs that *have* expertise but are letting AI bypass it.
- DEV-human never opens Continuum — everything happens in their editor/terminal
- **Captures what AI actually did as structured output (for PM/QA in future phases)**

### What's NOT in V1
- QA View (roadmap — Phase 2)
- PM View (roadmap — Phase 2)
- UI/UX View (roadmap — for non-Figma-expert users and POC scenarios)
- Multi-provider LLM support (v1 = Claude only)
- Enterprise auth (SSO/SAML)
- Self-hosted option
- Free tier

## Contract Artifact Schema (Must Design Before Code)

The schema is the bridge between BA and DEV. It must be designed first because:
- BA View produces artifacts conforming to it
- DEV workflow verifies against it
- Future PM/QA views consume it
- A shared identifier (feature/requirement ID) threads through both sides

Schema must define:
- **Requirement structure:** use case, acceptance criteria, constraints, priority
- **Feature identifier:** unique ID that BA creates, DEV workflow inherits, all tasks link to
- **Decision log format:** what was decided, why, what was rejected
- **Artifact linking:** how a requirement maps to code changes, test cases, design components

This schema is the defensible moat. Without it, two beautiful apps that can't talk to each other.

## Agent Integration — V1 Specifics

**Claude Code:** Has hooks (PreToolUse, PostToolUse, Stop), skills, slash commands, CLAUDE.md rules. Sufficient for verification gates.

**Kiro CLI:** Needs verification that its extension model supports inserting verification gates. **Action required before code: read Kiro CLI technical docs and confirm hook/skill equivalent exists.** If it doesn't support workflow insertion, v1 is Claude Code only and Kiro is roadmap.

**All other agents (Codex CLI, Gemini CLI, Cursor):** Roadmap. Not v1.

## Target Customer

Organizations that have specialized expertise (SA, Techlead, senior BA) but are currently letting AI-generated output flow through without that expertise being applied at the right checkpoints.

**NOT for:** Organizations lacking expertise entirely. Continuum arranges existing capability at the right points — it doesn't create capability.

## Technical Risks

1. **Contract schema design (HIGH — highest priority):** If the schema is wrong, BA artifacts and DEV verification don't align — and everything built on top is wrong. Unlike adoption risks (which surface early and allow pivoting), a bad schema is an *architectural* failure discovered after months of building. Must be designed, tested with real BA output, and validated before writing app code. Expect revisions but get the first version right enough to build on.

2. **BA View must beat ChatGPT+docx (HIGH):** If BA doesn't find the app better than their current workflow, nothing else matters. The entire product depends on BA adoption. Note: BA View must have *enough* standalone value for BA to choose it over chat-then-paste — but the *organization* pays for Continuum because of the cross-role coherence (BA→DEV). BA is the user; the org is the buyer.

3. **Verification gate friction (HIGH):** Workflow inserts stops into DEV's flow. If DEV perceives gates as bureaucracy rather than help, they'll disable or circumvent. Gates must feel lightweight — almost invisible when things are on track, only loud when drift is detected.

4. **Agent extension model dependency (MEDIUM):** Workflow execution depends on what Claude Code/Kiro CLI allow you to hook into. If they change their extension APIs, your workflow breaks. Mitigate by abstracting the integration layer.

5. **Coding agents expanding scope (MEDIUM):** When Continuum expands to DEV-facing features, the clearest competitors will be coding agents themselves broadening their own capabilities. Continuum must ensure the cross-role part (BA intent → DEV verification → PM/QA visibility) remains what no single-role agent can replicate alone.

## The Assignment (Before Writing Code)

### 1. Interview 5 BAs this week

Don't ask: "Would you like AI-friendly output?" (they'll politely nod)

Ask: "Show me exactly how you produce a requirements document today. When do you open ChatGPT? What do you paste where? What do you fix by hand? How long does it take? And if a tool produced the final output directly — would you stop using docx, or does your boss require docx?"

The last question is critical: if docx remains the real deliverable and structured output is just a side effect, then the app's priority #1 is excellent docx generation, with AI-friendly format as a free bonus.

### 2. Interview 3-5 DEVs this week

DEV is not the user — but Risk #3 (verification gate friction) is HIGH and unvalidated. You cannot just list the risk and hope. Show them a real workflow with verification gates (not an abstract description) and ask:

"If your coding agent was forced to stop after each phase, show you what it did, verify against requirements, and wait for your OK before continuing — does that save you from rework, or does it just slow you down?"

If the answer is "saves me" — gates work. If "slows me down" — gates must be near-invisible, only loud when drift is detected. This answer shapes the entire DEV extension UX.

### 3. Verify agent extension models

Read Claude Code and Kiro CLI technical documentation. For each verification gate in the workflow, map it to a specific mechanism (hook, skill, command). If an agent doesn't support a gate, know that now — not after 3 months of building.

### 4. Draft the contract schema

On paper. Requirement structure, feature IDs, decision log format, artifact linking. Then test it: take a real BA docx from your org, manually restructure it into the schema, feed it to Claude Code with a verification workflow, and see if the agent can meaningfully verify against it. If yes — schema works. If no — iterate before building the app.

## Compass

Two signals to watch — one warns you're drifting, one confirms you're on track:

**Drifting wrong:** You find yourself excited about adding agent #3, #4. You're measuring progress by integration breadth. You're building a UI Kit.

**On track:** You find yourself excited because the workflow caught a misalignment that even a human reviewer missed. You're measuring progress by the quality of what verification gates catch. You're building a methodology.

If the first signal fires more than the second, stop and recalibrate.

## Open Questions (Need Data to Answer)

1. **[PRIORITY ONE] How much of BA's reasoning actually appears in their AI conversations vs. stays in their head/Slack/meetings?** This answer determines whether BA View should be a *workspace where BA does their thinking* or a *capture tool after BA has already decided elsewhere*. Two fundamentally different products. Must be answered first, through the BA interviews.
2. Pricing model: per-seat? per-team? usage-based?
3. Vietnamese market first or global? (Shapes distribution and sales strategy)
4. Who pays for AI tokens — platform or org?
5. How rigid should BA View's structure be? (Too rigid = slower than ChatGPT; too loose = output isn't structured enough for DEV)

## What I Noticed About How You Think

- Bạn có conviction mạnh về vision — chọn full platform dù chưa có demand evidence, rồi qua 10 lượt phản biện dần thu hẹp về wedge hợp lý mà không mất tầm nhìn.
- Bạn sẵn sàng thay đổi mental model khi có argument tốt (capture > connection, workflow > UI Kit, hai role > năm role).
- Bạn nhìn thấy pain point từ vị trí quan sát toàn bộ flow — hiếm. Hầu hết người chỉ thấy pain ở role của mình.
- Insight "AI cấp output của vai trò, không cấp judgment" là phần mạnh nhất — nó định vị Continuum khác biệt với mọi "AI coding tool" trên thị trường.
- Bạn có xu hướng quay lại "xây hết cùng lúc" mỗi khi thấy lập luận liền mạch cho toàn bộ chuỗi. Kỷ luật wedge cần được giữ chủ động.

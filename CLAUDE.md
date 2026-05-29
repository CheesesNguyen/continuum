<!-- GSD:project-start source:PROJECT.md -->
## Project

**Continuum**

An AI-integrated SDLC platform that inserts structured checkpoints into AI-assisted workflows, bridging BA and DEV roles through a shared contract artifact schema. BA View is an Electron desktop app where BAs do their requirements thinking with AI assistance. DEV workflow is a Claude Code extension that forces verification gates against BA-produced artifacts at each implementation phase.

**Core Value:** When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every gate — catching drift before it compounds into rework.

### Constraints

- **Tech stack (BA View)**: Electron — cross-platform desktop app
- **Tech stack (DEV)**: Claude Code hooks/skills/rules — no separate app for DEV
- **AI provider**: Claude only for V1 — simplifies integration, single provider relationship
- **Token economics**: Platform pays tokens, must design for cost efficiency
- **Schema-first**: Contract artifact schema must be designed and validated before app code
- **Wedge discipline**: Two roles only (BA + DEV). Resist expanding to QA/PM/UI until V1 validated
<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->
## Technology Stack

## Recommended Stack
### BA View — Electron Desktop App
| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Electron | ^35.x (LTS) or latest stable | Desktop shell | Cross-platform, mature ecosystem, desktop-class UX for BA workspace. Constraint from PROJECT.md | HIGH |
| electron-vite | ^5.x | Build tooling | Vite-based builds for Electron (main + preload + renderer). 10x faster HMR than Webpack, first-class TypeScript, clean project structure separation | HIGH |
| React | ^19.x | Renderer UI | Stable, massive ecosystem, concurrent features for responsive AI streaming UX | HIGH |
| TypeScript | ^5.7+ | Language | End-to-end type safety across main/renderer/schema. Required by electron-vite | HIGH |
| @anthropic-ai/sdk | ^0.62.x | Claude API client | Official Anthropic TypeScript SDK. Streaming, retries, type-safe responses | HIGH |
| electron-trpc | ^0.6.x | IPC layer | Type-safe main↔renderer communication via tRPC. Eliminates IPC boilerplate, supports subscriptions for streaming | MEDIUM-HIGH |
| tRPC | ^11.x | RPC framework | Powers electron-trpc. End-to-end type inference without code generation | HIGH |
| Zod | ^4.x | Schema validation | Runtime validation + static type inference. Native JSON Schema export in v4. 14x faster parsing than v3 | HIGH |
| TailwindCSS | ^4.x | Styling | Utility-first, fast iteration for desktop UI. v4 has new engine, smaller output | HIGH |
| Zustand | ^5.x | State management | Lightweight, TypeScript-native, no boilerplate. Better than Redux for desktop app scope | MEDIUM-HIGH |
| electron-builder | ^25.x | Packaging/distribution | Cross-platform builds (macOS, Windows, Linux). Auto-update support | HIGH |
### DEV Workflow — Claude Code Extension
| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Claude Code Hooks | current | Lifecycle gates | PreToolUse/PostToolUse/Stop hooks enforce verification at each implementation phase | HIGH |
| Claude Code Skills | current | Reusable instructions | Markdown-based skills for gate verification logic, loaded into context automatically | HIGH |
| Claude Code Slash Commands | current | Developer triggers | Custom `/commands` for manual gate operations (approve, reject, escalate) | HIGH |
| Shell scripts (bash) | — | Hook executors | Hooks run shell commands. Keep logic in scripts for testability | HIGH |
| Zod (shared) | ^4.x | Contract validation | Same schema library validates artifacts in both BA View and DEV hooks | HIGH |
| Node.js | ^22.x | Hook runtime | Hooks can invoke Node scripts for complex validation logic | HIGH |
### Shared Contract Schema
| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Zod | ^4.x | Schema definition (source of truth) | Define once, validate everywhere. TypeScript types inferred automatically | HIGH |
| JSON Schema (generated) | Draft 2020-12 | Interchange format | Zod v4 exports JSON Schema natively. Language-agnostic for future extensibility | HIGH |
| TypeScript types (inferred) | — | Compile-time safety | `z.infer<typeof schema>` gives types without duplication | HIGH |
| zod-to-json-schema | ^3.24.x | Fallback export | Only if Zod v4 native export has gaps. May not be needed | LOW |
### Supporting Libraries
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| @tanstack/react-query | ^5.x | Async state | Managing Claude API call states, caching conversation history |
| react-markdown | ^9.x | Markdown rendering | Displaying AI responses with formatting |
| docx (officegen alternative) | ^9.x | DOCX export | BA requirement: export for stakeholders who need traditional documents |
| i18next + react-i18next | ^24.x / ^15.x | i18n | Bilingual UI requirement (Vietnamese + English) |
| cmdk | ^1.x | Command palette | Quick navigation in BA workspace |
| @radix-ui/react-* | latest | Accessible primitives | Headless UI components for custom BA workspace UX |
| vitest | ^3.x | Testing | Unit + integration tests. Native Vite integration, faster than Jest |
| Playwright | ^1.50+ | E2E testing | Cross-platform Electron testing |
| ESLint | ^9.x | Linting | Flat config, TypeScript-aware |
| Prettier | ^3.x | Formatting | Consistent code style |
## Alternatives Considered
| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Desktop framework | Electron | Tauri | Tauri has smaller bundles but weaker Node.js ecosystem integration. Claude SDK needs Node.js. Electron is the project constraint |
| Build tool | electron-vite | Webpack (electron-react-boilerplate) | Webpack is slower, more complex config. electron-vite is purpose-built for Electron + Vite |
| IPC pattern | electron-trpc | Raw ipcMain/ipcRenderer | No type safety, manual serialization, grows unwieldy. electron-trpc gives tRPC's full type inference |
| IPC pattern | electron-trpc | @electron-toolkit/typed-ipc | Lighter but less powerful. No subscription support needed for streaming AI responses |
| Schema validation | Zod v4 | TypeBox | TypeBox is faster but Zod has larger ecosystem, better DX, native JSON Schema in v4 |
| Schema validation | Zod v4 | AJV + JSON Schema first | JSON Schema first is verbose, poor DX. Zod-first with JSON Schema export gives both |
| State management | Zustand | Redux Toolkit | Overkill for desktop app. Zustand is simpler, less boilerplate, sufficient for BA workspace |
| State management | Zustand | Jotai | Jotai is atomic (bottom-up), Zustand is store-based (top-down). Store model fits BA workspace better |
| Styling | TailwindCSS v4 | CSS Modules | Slower iteration, more files. Tailwind is faster for building custom desktop UIs |
| Testing | Vitest | Jest | Vitest is native to Vite ecosystem, faster, compatible API. No reason to use Jest with electron-vite |
## What NOT to Use
| Technology | Why Not |
|------------|---------|
| Next.js / Remix | Server-side frameworks. This is a desktop app, not a web app |
| Prisma / Drizzle | No database in V1. Contract artifacts are file-based (JSON/YAML) |
| GraphQL | Overkill for IPC. tRPC gives type safety without schema language overhead |
| Webpack | Slower, more complex. electron-vite supersedes it for Electron apps |
| Create React App | Deprecated. Vite is the standard |
| MobX | Observable pattern adds complexity without benefit for this use case |
| Styled Components / Emotion | Runtime CSS-in-JS has performance overhead. Tailwind is zero-runtime |
| Electron Forge | Good but electron-vite + electron-builder gives more control and faster builds |
| Multiple LLM providers | V1 constraint is Claude-only. Don't abstract for providers you won't use |
## Architecture Decisions
### Why Zod as Schema Source of Truth
### Why electron-trpc Over Raw IPC
- Type-safe queries and mutations for CRUD operations on artifacts
- Subscriptions for streaming Claude responses to the UI
- Automatic serialization/deserialization
- Router-based organization as the app grows
### Why Claude SDK in Main Process
- Keeps the API key out of the renderer (security)
- Leverages Node.js APIs (file system for artifact storage)
- Uses electron-trpc subscriptions to stream responses to renderer
## Installation
# Initialize monorepo (if using workspaces)
# Shared schema package
# BA View - Core
# BA View - UI
# BA View - Dev dependencies
# DEV Workflow - Validation scripts
## Project Structure
## Version Pinning Strategy
- **Electron**: Pin major (e.g., `35.x.x`). Electron majors break frequently
- **React**: Pin major (`19.x.x`). Stable, infrequent breaking changes
- **Zod**: Pin major (`4.x.x`). Schema compatibility is critical
- **electron-vite**: Pin major (`5.x.x`). Tied to Electron version support
- **All others**: Use caret (`^`) for minor/patch updates
## Sources
- [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) — Official SDK repository
- [electron-vite](https://electron-vite.org/guide/) — Official documentation
- [electron-trpc](https://electron-trpc.dev/) — Type-safe Electron IPC via tRPC
- [Zod](https://github.com/colinhacks/zod) — TypeScript-first schema validation
- [Zod v4 announcement](https://www.infoq.com/news/2025/08/zod-v4-available/) — Performance improvements and JSON Schema support
- [Electron releases](https://releases.electronjs.org/schedule) — Release schedule and versions
- [React 19](https://react.dev/blog/2024/04/25/react-19) — Stable release features
- [Claude Code hooks guide](https://docs.anthropic.com/en/docs/claude-code/hooks-guide) — Official hook documentation
- [Claude Code skills](https://docs.anthropic.com/en/docs/claude-code/slash-commands) — Skills and slash commands
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->

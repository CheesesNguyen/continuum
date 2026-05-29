# Architecture Patterns

**Domain:** AI-integrated SDLC platform (BA View + DEV Workflow)
**Researched:** 2026-05-29

## Recommended Architecture

Continuum is a two-surface system connected by a shared contract schema:

```
+---------------------------+       +----------------------------+
|       BA View             |       |      DEV Workflow          |
|    (Electron App)         |       |  (Claude Code Extension)  |
+---------------------------+       +----------------------------+
|  Renderer (React)         |       |  Hooks (PreToolUse/Stop)  |
|  Preload (contextBridge)  |       |  Skills (.md instructions)|
|  Main (Node.js)           |       |  Rules (CLAUDE.md)        |
+---------------------------+       +----------------------------+
         |                                     |
         v                                     v
+---------------------------+       +----------------------------+
|  Local Store (SQLite)     |       |  .continuum/ in project    |
|  ~/.continuum/artifacts/  |       |  (reads BA artifacts)      |
+---------------------------+       +----------------------------+
         |                                     ^
         +----------> Contract Schema <--------+
                    (JSON Schema validated)
         |
         v
+---------------------------+
|  Claude API (Shared)      |
|  - BA conversations       |
|  - Gate reviews           |
+---------------------------+
```

## Component Boundaries

### 1. BA View (Electron Desktop App)

| Layer | Responsibility | Technology |
|-------|---------------|------------|
| Renderer Process | UI, conversation display, artifact editing, docx export | React + TypeScript |
| Preload Script | Controlled API surface via contextBridge | Electron contextBridge |
| Main Process | File I/O, SQLite, Claude API calls, window management | Node.js, better-sqlite3 |
| AI Service | Conversation management, prompt construction, streaming | Claude API (Messages API) |

**Security boundaries:**
- `nodeIntegration: false`, `contextIsolation: true`
- Renderer never touches filesystem or network directly
- All Claude API calls go through main process (API key never in renderer)
- IPC channels are typed and validated

### 2. DEV Workflow (Claude Code Extension)

| Layer | Responsibility | Technology |
|-------|---------------|------------|
| Hooks | Gate enforcement (PreToolUse, Stop) | Shell scripts / Node.js |
| Skills | Phase-specific instructions loaded on demand | Markdown files |
| Rules | Always-on project conventions | CLAUDE.md |
| Artifact Reader | Parse and validate BA artifacts from `.continuum/` | JSON Schema validation |

**Trust boundary:**
- Hooks are workspace-trust-gated (user must approve)
- Skills activate contextually (not always in memory)
- Rules are passive text injection (no execution)
- Exit-code-based control flow (fail-closed)

### 3. Contract Schema (Shared Bridge)

| Aspect | Detail |
|--------|--------|
| Format | JSON files validated against JSON Schema |
| Location (BA side) | `~/.continuum/artifacts/{project-id}/` |
| Location (DEV side) | `.continuum/` in project root (synced subset) |
| Versioning | Schema version field in every artifact |
| Validation | At write (BA View) and at read (DEV hooks) |

### 4. AI Integration Layer

| Concern | Approach |
|---------|----------|
| Provider | Claude API only (V1) |
| BA conversations | Streaming via Messages API, conversation stored locally |
| Gate reviews | Single-shot analysis of diff vs. artifact |
| Token optimization | Structured prompts, artifact summarization, conversation pruning |
| Key management | Main process only, never exposed to renderer |

## Data Flow

### Flow 1: BA Creates Requirements

```
BA interacts with UI (Renderer)
  → IPC invoke("ai:sendMessage", payload)
    → Main process constructs prompt with context
      → Claude API (streaming response)
    → Main process stores conversation turn (SQLite)
  → IPC response streams back to Renderer
  → BA refines, then "publishes" artifact
    → Main process validates against Contract Schema
    → Main process writes to ~/.continuum/artifacts/{project}/
```

### Flow 2: DEV Syncs Artifacts to Project

```
DEV runs sync command (or hook triggers on session start)
  → Reads from ~/.continuum/artifacts/{project}/
  → Copies validated subset to .continuum/ in project root
  → Schema validation at copy boundary
  → .continuum/ is gitignored (artifacts are reference, not source)
```

### Flow 3: DEV Hits a Gate

```
Claude Code attempts tool use (e.g., file write)
  → PreToolUse hook fires
    → Hook reads .continuum/current-phase.json
    → Hook reads relevant artifact (use-case, acceptance-criteria)
    → Hook calls Claude API for drift analysis (diff vs. artifact)
    → If drift detected: exit 1 (blocks tool use), shows deviation
    → If aligned: exit 0 (allows tool use to proceed)
```

### Flow 4: BA Exports for Stakeholders

```
BA clicks "Export" in UI
  → Renderer sends IPC invoke("export:docx", artifactIds)
  → Main process reads artifacts from SQLite/filesystem
  → Main process renders to docx template (docx-templater or similar)
  → Save dialog → filesystem write
```

## Patterns to Follow

### Pattern 1: IPC Channel Registry (Type-Safe IPC)

Define all IPC channels in a shared types package. Both main and renderer import from it.

```typescript
// packages/shared/src/ipc-channels.ts
export const IPC = {
  AI_SEND_MESSAGE: 'ai:sendMessage',
  AI_CANCEL: 'ai:cancel',
  ARTIFACT_SAVE: 'artifact:save',
  ARTIFACT_LIST: 'artifact:list',
  EXPORT_DOCX: 'export:docx',
} as const;

export interface IpcHandlers {
  [IPC.AI_SEND_MESSAGE]: (payload: SendMessagePayload) => AsyncGenerator<StreamChunk>;
  [IPC.ARTIFACT_SAVE]: (artifact: Artifact) => SaveResult;
  [IPC.ARTIFACT_LIST]: (projectId: string) => ArtifactSummary[];
}
```

### Pattern 2: Schema-First Artifact Design

Every artifact type has a JSON Schema definition. Validation happens at both boundaries.

```typescript
// packages/schema/src/use-case.schema.ts
export const useCaseSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['id', 'version', 'title', 'actors', 'preconditions', 'flow', 'acceptanceCriteria'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    version: { type: 'integer', minimum: 1 },
    schemaVersion: { const: '1.0.0' },
    title: { type: 'string', minLength: 1 },
    actors: { type: 'array', items: { type: 'string' }, minItems: 1 },
    preconditions: { type: 'array', items: { type: 'string' } },
    flow: { type: 'array', items: { $ref: '#/$defs/step' } },
    acceptanceCriteria: { type: 'array', items: { $ref: '#/$defs/criterion' } },
  }
};
```

### Pattern 3: Conversation Pruning for Token Efficiency

Since the platform pays tokens, aggressive context management is essential.

```typescript
// Conversation window strategy
interface ConversationConfig {
  maxTurns: 20;           // Keep last N turns in context
  summaryThreshold: 10;   // Summarize after N turns
  artifactContext: 'relevant-only'; // Only include artifacts referenced in current task
}
```

### Pattern 4: Offline-First with Optional Sync

SQLite is the source of truth. Cloud sync is additive, not required.

```
Write path:  UI → Main Process → SQLite (immediate) → Sync queue (eventual)
Read path:   UI → Main Process → SQLite (always local, always fast)
```

## Anti-Patterns to Avoid

### Anti-Pattern 1: Renderer-Side AI Calls
**What:** Making Claude API calls from the renderer process.
**Why bad:** Exposes API key, bypasses rate limiting, breaks offline story.
**Instead:** All AI calls go through main process IPC handlers.

### Anti-Pattern 2: Monolithic Artifact Files
**What:** Storing all BA output in one large JSON file per project.
**Why bad:** Merge conflicts, large reads for small queries, hard to version individual pieces.
**Instead:** One file per artifact (use-case, constraint, decision), linked by project manifest.

### Anti-Pattern 3: DEV Hooks Calling Claude API Directly
**What:** Each hook makes its own API call for gate review.
**Why bad:** No token budgeting, no caching, no rate limiting, expensive.
**Instead:** Gate reviews go through a local service layer that manages token budget and caches recent reviews.

### Anti-Pattern 4: Tight Coupling Between BA View and DEV Workflow
**What:** DEV workflow importing BA View code or depending on BA View being installed.
**Why bad:** Different users, different machines, different lifecycles.
**Instead:** Contract Schema is the only coupling. DEV reads files, never imports BA code.

## Build Order (Dependencies)

The components have clear dependency ordering:

```
Phase 1: Contract Schema (packages/schema)
  ↓ no dependencies, everything else depends on this
Phase 2: BA View Core (Electron shell + SQLite + basic UI)
  ↓ depends on schema for artifact validation
Phase 3: AI Integration (conversation engine in main process)
  ↓ depends on BA View shell for IPC, schema for structured output
Phase 4: DEV Workflow (hooks + skills + rules)
  ↓ depends on schema for artifact reading, independent of BA View code
Phase 5: Sync Layer (BA artifacts → project .continuum/)
  ↓ depends on schema, BA artifact storage format, DEV read format
Phase 6: Export (docx generation)
  ↓ depends on schema, BA artifacts existing
```

**Key insight:** Schema must be designed and stabilized first. Getting the schema wrong means both BA View and DEV Workflow build on a broken foundation. This aligns with the project's "schema-first" constraint.

## Monorepo Structure

```
continuum/
├── packages/
│   ├── schema/           # Contract artifact schemas (JSON Schema + TS types)
│   ├── shared/           # IPC types, constants, utilities
│   ├── ba-main/          # Electron main process
│   ├── ba-renderer/      # React UI (Vite-bundled)
│   ├── ba-preload/       # Preload scripts
│   ├── ai-service/       # Claude API wrapper, token management
│   └── dev-extension/    # Claude Code hooks, skills, rules
├── .continuum/           # (in target projects) synced artifacts
└── .planning/            # Project planning docs
```

## Scalability Considerations

| Concern | Single User | Team (5-20) | Organization (100+) |
|---------|-------------|-------------|---------------------|
| Artifact storage | Local SQLite | Local + file sync (git) | Cloud store + local cache |
| AI token budget | Per-user cap | Shared pool with per-user limits | Org-level billing |
| Artifact sync | Manual export/import | Git-based (.continuum in repo) | Real-time sync service |
| Conflict resolution | N/A | Last-write-wins on artifacts | CRDT or explicit locking |

**V1 targets single user / small team.** The architecture supports scaling without rewrite because:
- SQLite → PostgreSQL migration is straightforward (same query patterns)
- File-based sync → cloud sync is additive (local-first preserved)
- Schema validation at boundaries means components can be replaced independently

## Sources

- [Electron IPC Tutorial](https://electronjs.org/docs/latest/tutorial/ipc)
- [Electron Preload Scripts](https://electronjs.org/docs/latest/tutorial/tutorial-preload)
- [Advanced Electron.js Architecture](https://blog.logrocket.com/advanced-electron-js-architecture/)
- [RxDB Electron Database](https://rxdb.info/electron-database.html)
- [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)
- [Anthropic Hooks Guide](https://docs.anthropic.com/en/docs/claude-code/hooks-guide)
- [Claude Code Extension Architecture](https://oldeucryptoboi.substack.com/p/agent-extension-architecture-deep-dive)
- [Contract-First API Design](https://harrisoncramer.me/contract-first-api-design/)
- [Canonical Schema Definition](http://www.futureagi.com/glossary/canonical-schema)
- [Schema-Validated Handoffs Between AI Components](https://tianpan.co/blog/2026-04-20-contract-testing-ai-pipelines)

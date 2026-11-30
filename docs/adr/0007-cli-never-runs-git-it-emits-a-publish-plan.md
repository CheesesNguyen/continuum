---
status: accepted
---

# The CLI never runs git; it emits a deterministic publish plan that the Host Agent executes

Builds on [ADR-0005](0005-cli-is-typescript-and-zod-shipped-as-one-binary.md).

On Publish, the `continuum` CLI makes no git call and no network call. It produces a publish plan: the branch `ba/<feature>`, the list of files to commit (only `.continuum/` paths), the commit message and the pull request body. The BA Workflow Skill carries out the plan with git and gh inside the Host Agent. We chose this because the BA never runs git themselves (BA-02), and because since Phase 1 lint has stopped the CLI from making process or network calls, so the CLI stays a pure, deterministic function of the repo files.

## Considered Options

- **The CLI runs git and gh**: rejected — breaks the Phase 1 lint rule that the CLI makes no process or network calls, and makes the CLI depend on each machine's git state, credentials and remote.
- **Skills improvise the git steps**: rejected — branch names, file lists and messages would differ per host and per run, and nothing could be tested or checked in CI.
- **The CLI produces a plan and the agent executes it**: accepted.

## Consequences

- The plan is a pure function of the repo files, so it can be tested deterministically without a remote.
- The agent, not the CLI, runs the commands. Bash permission rules match command text, so a host can be talked around them; the plan limits what an honest agent does but does not enforce it. `continuum verify` in CI therefore stays the authoritative check.
- Adapters stay wiring only: the plan carries the Publish logic, and each host only has to run the commands it lists.

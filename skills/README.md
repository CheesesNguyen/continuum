# skills/

Host-neutral source of the Continuum skills: one folder per skill, each with a `SKILL.md` and an
optional `references/` folder. The real skills arrive in Phase 2 W2.

After a change here, run `pnpm embed-skills` to regenerate `src/embedded/skills.generated.ts`
(`pnpm build:binary` does it first). A test fails when the generated file is stale.
Files directly in this folder, such as this README, are not embedded.

import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { runInstallKiro } from "../../src/cli/commands/install.ts";
import { runInstall } from "../../src/cli/commands/install.ts";
import { run } from "../../src/cli/main.ts";
import { fixtureHostFiles, fixtureSkills } from "../adapters/fixture-skills.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(repos.cleanup);

const EN_CONFIG = "schemaVersion: 1\nlanguage: en\n";
const BA_SKILL = ".kiro/skills/continuum-ba/SKILL.md";
const read = (root: string, relative: string) =>
  readFile(join(root, ...relative.split("/")), "utf8");
const repoWith = (files: Record<string, string> = {}) =>
  repos.create({ ".continuum/config.yaml": EN_CONFIG, ...files });

async function installKiro(root: string, json = false) {
  const io = captureOutput(root);
  const exitCode = await runInstallKiro(
    json ? { json: true } : {},
    io.context,
    fixtureSkills(),
    fixtureHostFiles("kiro"),
  );
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

async function installClaude(root: string) {
  const io = captureOutput(root);
  await runInstall({}, io.context, fixtureSkills(), fixtureHostFiles("claude-code"));
}

describe("continuum install kiro", () => {
  test("golden: an empty repo gets the skills, manifests, host.md and the AGENTS.md block", async () => {
    // Arrange
    const root = await repoWith();

    // Act
    const result = await installKiro(root);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.split("\n").filter(Boolean)).toEqual([
      "wrote .kiro/skills/continuum-ba/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-ba/SKILL.md",
      "wrote .kiro/skills/continuum-ba/references/answering-from-code.md",
      "wrote .kiro/skills/continuum-ba/references/escalations.md",
      "wrote .kiro/skills/continuum-ba/references/git-plans.md",
      "wrote .kiro/skills/continuum-ba/references/host.md",
      "wrote .kiro/skills/continuum-ba/references/language.md",
      "wrote .kiro/skills/continuum-ba/references/review-plans.md",
      "wrote .kiro/skills/continuum-ba/references/slot-brief.md",
      "wrote .kiro/skills/continuum-ba/references/steps.md",
      "wrote .kiro/skills/continuum-decompose/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-decompose/SKILL.md",
      "wrote .kiro/skills/continuum-decompose/references/contract-format.md",
      "wrote .kiro/skills/continuum-decompose/references/ears.md",
      "wrote .kiro/skills/continuum-decompose/references/restructuring.md",
      "wrote .kiro/skills/continuum-decompose/references/self-review.md",
      "wrote .kiro/skills/continuum-dev/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-dev/SKILL.md",
      "wrote .kiro/skills/continuum-dev/references/escalation.md",
      "wrote .kiro/skills/continuum-dev/references/gate-review.md",
      "wrote .kiro/skills/continuum-dev/references/host.md",
      "wrote .kiro/skills/continuum-dev/references/steps.md",
      "wrote .kiro/skills/continuum-elicit/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-elicit/SKILL.md",
      "wrote .kiro/skills/continuum-elicit/references/contract-format.md",
      "wrote .kiro/skills/continuum-elicit/references/recording.md",
      "wrote .kiro/skills/continuum-elicit/references/taxonomy.md",
      "wrote .kiro/skills/continuum-implement/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-implement/SKILL.md",
      "wrote .kiro/skills/continuum-plan/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-plan/SKILL.md",
      "wrote .kiro/skills/continuum-resolve-review/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-resolve-review/SKILL.md",
      "wrote .kiro/skills/continuum-resolve-review/references/comment-to-decision.md",
      "wrote .kiro/skills/continuum-resolve-review/references/decision-format.md",
      "wrote .kiro/skills/continuum-test-automate/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-test-automate/SKILL.md",
      "wrote .kiro/skills/continuum-test-design/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-test-design/SKILL.md",
      "wrote .kiro/skills/continuum-tester/.continuum-manifest.json",
      "wrote .kiro/skills/continuum-tester/SKILL.md",
      "wrote .kiro/skills/continuum-tester/references/classify.md",
      "wrote .kiro/skills/continuum-tester/references/host.md",
      "wrote .kiro/skills/continuum-tester/references/steps.md",
      "wrote .kiro/skills/continuum-tester/references/verify.md",
      "wrote AGENTS.md",
    ]);
    expect(await read(root, BA_SKILL)).toBe(fixtureSkills()["continuum-ba/SKILL.md"]);
    expect(await read(root, ".kiro/skills/continuum-ba/references/host.md")).toContain(
      "# Host: Kiro",
    );
  });

  test("a second run is a no-op", async () => {
    const root = await repoWith();
    await installKiro(root);

    const second = await installKiro(root, true);

    const envelope = JSON.parse(second.stdout) as { ok: boolean; data: { written: string[] } };
    expect(second.exitCode).toBe(0);
    expect(envelope.data.written).toEqual([]);
  });

  test("refuses an edited installed file with install/user-content and writes nothing", async () => {
    // Arrange
    const root = await repoWith();
    await installKiro(root);
    await writeFile(join(root, BA_SKILL), "my own words\n", "utf8");
    await writeFile(join(root, "AGENTS.md"), "changed after install\n", "utf8");

    // Act
    const result = await installKiro(root, true);

    // Assert
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string }[] };
    expect(result.exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("install/user-content");
    expect(await read(root, BA_SKILL)).toBe("my own words\n");
    expect(await read(root, "AGENTS.md")).toBe("changed after install\n");
  });

  test("refuses a symlinked .kiro/skills and writes nothing", async () => {
    // Arrange
    const root = await repoWith();
    const elsewhere = await repos.create();
    await mkdir(join(root, ".kiro"));
    await symlink(elsewhere, join(root, ".kiro", "skills"));

    // Act
    const result = await installKiro(root, true);

    // Assert
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string }[] };
    expect(result.exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("usage/unsafe-path");
    expect(await readdir(elsewhere)).toEqual([]);
  });

  test("never touches CLAUDE.md, steering, hooks or settings", async () => {
    // Arrange
    const root = await repoWith({ "CLAUDE.md": "# Claude\n" });

    // Act
    await installKiro(root);

    // Assert
    expect(await read(root, "CLAUDE.md")).toBe("# Claude\n");
    expect(await readdir(join(root, ".kiro"))).toEqual(["skills"]);
  });

  test("with both hosts installed, in either order, AGENTS.md holds one block and the second install leaves it alone", async () => {
    for (const order of ["kiro-first", "claude-first"]) {
      // Arrange
      const root = await repoWith({ "AGENTS.md": "# Mine\n" });

      // Act
      if (order === "kiro-first") {
        await installKiro(root);
        const afterFirst = await read(root, "AGENTS.md");
        await installClaude(root);
        expect(await read(root, "AGENTS.md")).toBe(afterFirst);
      } else {
        await installClaude(root);
        const afterFirst = await read(root, "AGENTS.md");
        await installKiro(root);
        expect(await read(root, "AGENTS.md")).toBe(afterFirst);
      }

      // Assert
      expect((await read(root, "AGENTS.md")).match(/continuum:begin/g)).toHaveLength(1);
    }
  });

  test("exits 3 with usage/no-repo when there is no .continuum/ folder", async () => {
    const root = await repos.create({ ".git/HEAD": "ref: refs/heads/main\n" });

    const result = await installKiro(root, true);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain("usage/no-repo");
  });

  test("exits 2 and writes nothing when config.yaml is invalid", async () => {
    const root = await repos.create({ ".continuum/config.yaml": "language: klingon\n" });

    const result = await installKiro(root);

    expect(result.exitCode).toBe(2);
    expect(await readdir(root)).toEqual([".continuum"]);
  });

  test("the real embedded map installs through `install kiro --json`", async () => {
    // Arrange
    const root = await repoWith();
    const io = captureOutput(root);

    // Act
    const code = await run(["install", "kiro", "--json"], io.context);

    // Assert
    expect(code).toBe(0);
    expect((JSON.parse(io.stdout()) as { ok: boolean }).ok).toBe(true);
    expect(await read(root, ".kiro/skills/continuum-ba/references/host.md")).toContain(
      "# Host: Kiro",
    );
  });

  test("`install kiro --help` works", async () => {
    const io = captureOutput(process.cwd());

    const code = await run(["install", "kiro", "--help"], io.context);

    expect(code).toBe(0);
    expect(io.stdout()).toContain("continuum install kiro");
  });
});

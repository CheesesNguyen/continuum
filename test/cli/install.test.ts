import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { planInstall } from "../../src/adapters/claude-code/install-plan.ts";
import { runInstall } from "../../src/cli/commands/install.ts";
import { applyInstall } from "../../src/io/install-write.ts";
import { run } from "../../src/cli/main.ts";
import { fixtureHostFiles, fixtureSkills } from "../adapters/fixture-skills.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(repos.cleanup);

const VERSION_PATTERN = /^\d+\.\d+\.\d+/;
const BA_SKILL = ".claude/skills/continuum-ba/SKILL.md";
const BA_REF = ".claude/skills/continuum-ba/references/steps.md";
const EN_CONFIG = "schemaVersion: 1\nlanguage: en\n";

const read = (root: string, relative: string) =>
  readFile(join(root, ...relative.split("/")), "utf8");

async function install(
  root: string,
  args: readonly string[] = [],
  skills = fixtureSkills(),
  hostFiles = fixtureHostFiles("claude-code"),
) {
  const io = captureOutput(root);
  const options = args.includes("--json") ? { json: true } : {};
  const exitCode = await runInstall(options, io.context, skills, hostFiles);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

async function repoWith(config = EN_CONFIG, files: Record<string, string> = {}) {
  return repos.create({ ".continuum/config.yaml": config, ...files });
}

describe("continuum install claude-code", () => {
  test("golden: an empty repo gets both skills, manifests and the AGENTS.md block", async () => {
    // Arrange
    const root = await repoWith();

    // Act
    const result = await install(root);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.split("\n").filter(Boolean)).toEqual([
      "wrote .claude/skills/continuum-ba/.continuum-manifest.json",
      "wrote .claude/skills/continuum-ba/SKILL.md",
      "wrote .claude/skills/continuum-ba/references/answering-from-code.md",
      "wrote .claude/skills/continuum-ba/references/escalations.md",
      "wrote .claude/skills/continuum-ba/references/git-plans.md",
      "wrote .claude/skills/continuum-ba/references/host.md",
      "wrote .claude/skills/continuum-ba/references/language.md",
      "wrote .claude/skills/continuum-ba/references/review-plans.md",
      "wrote .claude/skills/continuum-ba/references/slot-brief.md",
      "wrote .claude/skills/continuum-ba/references/steps.md",
      "wrote .claude/skills/continuum-decompose/.continuum-manifest.json",
      "wrote .claude/skills/continuum-decompose/SKILL.md",
      "wrote .claude/skills/continuum-decompose/references/contract-format.md",
      "wrote .claude/skills/continuum-decompose/references/ears.md",
      "wrote .claude/skills/continuum-decompose/references/restructuring.md",
      "wrote .claude/skills/continuum-decompose/references/self-review.md",
      "wrote .claude/skills/continuum-dev/.continuum-manifest.json",
      "wrote .claude/skills/continuum-dev/SKILL.md",
      "wrote .claude/skills/continuum-dev/references/escalation.md",
      "wrote .claude/skills/continuum-dev/references/gate-review.md",
      "wrote .claude/skills/continuum-dev/references/host.md",
      "wrote .claude/skills/continuum-dev/references/steps.md",
      "wrote .claude/skills/continuum-elicit/.continuum-manifest.json",
      "wrote .claude/skills/continuum-elicit/SKILL.md",
      "wrote .claude/skills/continuum-elicit/references/contract-format.md",
      "wrote .claude/skills/continuum-elicit/references/recording.md",
      "wrote .claude/skills/continuum-elicit/references/taxonomy.md",
      "wrote .claude/skills/continuum-implement/.continuum-manifest.json",
      "wrote .claude/skills/continuum-implement/SKILL.md",
      "wrote .claude/skills/continuum-plan/.continuum-manifest.json",
      "wrote .claude/skills/continuum-plan/SKILL.md",
      "wrote .claude/skills/continuum-resolve-review/.continuum-manifest.json",
      "wrote .claude/skills/continuum-resolve-review/SKILL.md",
      "wrote .claude/skills/continuum-resolve-review/references/comment-to-decision.md",
      "wrote .claude/skills/continuum-resolve-review/references/decision-format.md",
      "wrote .claude/skills/continuum-test-automate/.continuum-manifest.json",
      "wrote .claude/skills/continuum-test-automate/SKILL.md",
      "wrote .claude/skills/continuum-test-design/.continuum-manifest.json",
      "wrote .claude/skills/continuum-test-design/SKILL.md",
      "wrote .claude/skills/continuum-tester/.continuum-manifest.json",
      "wrote .claude/skills/continuum-tester/SKILL.md",
      "wrote .claude/skills/continuum-tester/references/classify.md",
      "wrote .claude/skills/continuum-tester/references/host.md",
      "wrote .claude/skills/continuum-tester/references/steps.md",
      "wrote .claude/skills/continuum-tester/references/verify.md",
      "wrote AGENTS.md",
    ]);
    const plan = planInstall({
      skills: fixtureSkills(),
      hostFiles: fixtureHostFiles("claude-code"),
      language: "en",
      continuumVersion: "0.1.0",
    });
    expect(await read(root, "AGENTS.md")).toBe(`${plan.agentsBlock}\n`);
    expect(await read(root, BA_SKILL)).toBe(plan.skills[0]?.files[0]?.text);
  });

  test("the manifest records the Continuum version and one hash per file", async () => {
    const root = await repoWith();

    await install(root);

    const manifest = JSON.parse(
      await read(root, ".claude/skills/continuum-ba/.continuum-manifest.json"),
    ) as { continuumVersion: string; files: Record<string, string> };
    expect(manifest.continuumVersion).toMatch(VERSION_PATTERN);
    expect(Object.keys(manifest.files)).toEqual([
      "SKILL.md",
      "references/answering-from-code.md",
      "references/escalations.md",
      "references/git-plans.md",
      "references/host.md",
      "references/language.md",
      "references/review-plans.md",
      "references/slot-brief.md",
      "references/steps.md",
    ]);
  });

  test("a second run changes nothing and reports every file as unchanged", async () => {
    // Arrange
    const root = await repoWith();
    await install(root);
    const before = await read(root, "AGENTS.md");

    // Act
    const second = await install(root, ["--json"]);

    // Assert
    const envelope = JSON.parse(second.stdout) as { ok: boolean; data: { written: string[] } };
    expect(second.exitCode).toBe(0);
    expect(envelope.ok).toBe(true);
    expect(envelope.data.written).toEqual([]);
    expect(await read(root, "AGENTS.md")).toBe(before);
  });

  test("--json lists written and unchanged files in sorted order", async () => {
    const root = await repoWith();

    const result = await install(root, ["--json"]);

    const { data } = JSON.parse(result.stdout) as {
      data: { written: string[]; unchanged: string[] };
    };
    expect(data.unchanged).toEqual([]);
    expect(data.written).toEqual([...data.written].sort());
    expect(data.written).toContain("AGENTS.md");
  });

  test("output is byte-identical across repos with the same inputs", async () => {
    const a = await install(await repoWith());
    const b = await install(await repoWith());

    expect(a.stdout).toBe(b.stdout);
  });

  test.each([
    ["SKILL.md", BA_SKILL],
    ["a references/ file", BA_REF],
  ])(
    "refuses an edited %s with install/user-content, exit 3, and writes nothing",
    async (_n, edited) => {
      // Arrange
      const root = await repoWith();
      await install(root);
      await writeFile(join(root, ...edited.split("/")), "my own words\n", "utf8");
      await writeFile(join(root, "AGENTS.md"), "changed after install\n", "utf8");

      // Act
      const result = await install(root, ["--json"]);

      // Assert
      const envelope = JSON.parse(result.stdout) as {
        ok: boolean;
        errors: { rule: string; message: string }[];
      };
      expect(result.exitCode).toBe(3);
      expect(envelope.errors[0]?.rule).toBe("install/user-content");
      expect(envelope.errors[0]?.message).toContain(edited);
      expect(await read(root, edited)).toBe("my own words\n");
      expect(await read(root, "AGENTS.md")).toBe("changed after install\n");
    },
  );

  test("refuses a skill file that exists without a manifest", async () => {
    const root = await repoWith(EN_CONFIG, { [BA_SKILL]: "mine\n" });

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain(BA_SKILL);
    expect(await readdir(join(root, ".claude", "skills", "continuum-ba"))).toEqual(["SKILL.md"]);
  });

  test("replaces a file that still equals its manifest entry when the skill changed", async () => {
    // Arrange
    const root = await repoWith();
    await install(root);
    const changed = { ...fixtureSkills(), "continuum-ba/references/steps.md": "# new steps\n" };

    // Act
    const result = await install(root, [], changed);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`wrote ${BA_REF}`);
    expect(await read(root, BA_REF)).toBe("# new steps\n");
  });

  test("keeps AGENTS.md text outside the markers byte for byte and refreshes the block", async () => {
    // Arrange
    const before = "# Team rules\r\n\r\nBe kind.\n";
    const after = "\n## More\nkeep me  \n";
    const root = await repoWith(EN_CONFIG, { "AGENTS.md": before });
    await install(root);
    const installed = await read(root, "AGENTS.md");
    const stale = installed.replace("continuum-ba", "old-skill");
    await writeFile(join(root, "AGENTS.md"), `${stale}${after}`, "utf8");

    // Act
    const result = await install(root);

    // Assert
    const text = await read(root, "AGENTS.md");
    expect(result.exitCode).toBe(0);
    expect(text.startsWith(before)).toBe(true);
    expect(text.endsWith(after)).toBe(true);
    expect(text).toContain("use the continuum-ba skill.");
    expect(text).not.toContain("old-skill");
  });

  test("replaces an old six-line block with the three-line block, keeping the text around it", async () => {
    // Arrange: the block an earlier install wrote, with the three Base Skill routing lines
    const oldBlock = [
      "<!-- continuum:begin -->",
      "- When the user wants to start, write or change a requirement, use the continuum-ba skill.",
      "- When a requirement still has open questions to ask the user, use the continuum-elicit skill.",
      "- When the requirements are clear enough to split into acceptance criteria, use the continuum-decompose skill.",
      "- When a review comment has to become a Decision, use the continuum-resolve-review skill.",
      "- Rule: never run git yourself; follow the plans the CLI emits.",
      "<!-- continuum:end -->",
    ].join("\n");
    const root = await repoWith(EN_CONFIG, { "AGENTS.md": `# Mine\n\n${oldBlock}\n\n## After\n` });

    // Act
    const result = await install(root);

    // Assert
    const text = await read(root, "AGENTS.md");
    expect(result.exitCode).toBe(0);
    expect(text.startsWith("# Mine\n\n<!-- continuum:begin -->\n")).toBe(true);
    expect(text.endsWith("<!-- continuum:end -->\n\n## After\n")).toBe(true);
    expect(text.match(/continuum:begin/g)).toHaveLength(1);
    expect(text).not.toContain("continuum-elicit");
    expect(text).not.toContain("continuum-decompose");
    expect(text).not.toContain("continuum-resolve-review");
    expect(text.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(3);
  });

  test("appends the block after existing AGENTS.md text and is then idempotent", async () => {
    const root = await repoWith(EN_CONFIG, { "AGENTS.md": "# Mine\n" });

    await install(root);
    const once = await read(root, "AGENTS.md");
    await install(root);

    expect(once.startsWith("# Mine\n")).toBe(true);
    expect(once.match(/continuum:begin/g)).toHaveLength(1);
    expect(await read(root, "AGENTS.md")).toBe(once);
  });

  test("the block names continuum-ba exactly, in the configured language", async () => {
    const root = await repoWith(CONFIG_YAML);

    await install(root);

    const text = await read(root, "AGENTS.md");
    expect(text).toContain("use the continuum-ba skill.");
    expect(text).toContain("dùng skill continuum-ba");
  });

  test("refuses AGENTS.md with a lone or reversed marker", async () => {
    const root = await repoWith(EN_CONFIG, {
      "AGENTS.md": "x\n<!-- continuum:end -->\n<!-- continuum:begin -->\n",
    });

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("AGENTS.md");
  });

  test("appends one @AGENTS.md line to an existing CLAUDE.md, and never twice", async () => {
    // Arrange
    const root = await repoWith(EN_CONFIG, { "CLAUDE.md": "# Claude\nno newline at end" });

    // Act
    await install(root);
    await install(root);

    // Assert
    expect(await read(root, "CLAUDE.md")).toBe("# Claude\nno newline at end\n@AGENTS.md\n");
  });

  test("leaves a CLAUDE.md that already imports @AGENTS.md alone", async () => {
    const root = await repoWith(EN_CONFIG, { "CLAUDE.md": "@AGENTS.md\nmore\n" });

    const result = await install(root);

    expect(result.stdout).not.toContain("CLAUDE.md");
    expect(await read(root, "CLAUDE.md")).toBe("@AGENTS.md\nmore\n");
  });

  test("never creates CLAUDE.md or .claude/settings.json", async () => {
    const root = await repoWith();

    await install(root);

    expect(await readdir(root)).not.toContain("CLAUDE.md");
    expect(await readdir(join(root, ".claude"))).toEqual(["skills"]);
  });

  test("refuses to write through a symlinked .claude/skills, exit 3, nothing written", async () => {
    // Arrange
    const root = await repoWith();
    const elsewhere = await repos.create();
    await mkdir(join(root, ".claude"));
    await symlink(elsewhere, join(root, ".claude", "skills"));

    // Act
    const result = await install(root, ["--json"]);

    // Assert
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string }[] };
    expect(result.exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("usage/unsafe-path");
    expect(await readdir(elsewhere)).toEqual([]);
    expect(await readdir(root)).not.toContain("AGENTS.md");
  });

  test("refuses a symlinked AGENTS.md", async () => {
    const root = await repoWith();
    const elsewhere = await repos.create({ "target.md": "outside\n" });
    await symlink(join(elsewhere, "target.md"), join(root, "AGENTS.md"));

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(await read(elsewhere, "target.md")).toBe("outside\n");
  });

  test("exits 3 with usage/no-repo when there is no .continuum/ folder", async () => {
    const root = await repos.create({ ".git/HEAD": "ref: refs/heads/main\n" });

    const result = await install(root, ["--json"]);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain("usage/no-repo");
  });

  test("exits 2 and writes nothing when config.yaml is invalid", async () => {
    const root = await repoWith("language: klingon\n");

    const result = await install(root);

    expect(result.exitCode).toBe(2);
    expect(result.stdout + result.stderr).toContain("schema/invalid");
    expect(await readdir(root)).toEqual([".continuum"]);
  });

  test("an empty skills set still writes the AGENTS.md block", async () => {
    const root = await repoWith();

    const result = await install(root, [], {}, {});

    expect(result.exitCode).toBe(0);
    expect(await readdir(root)).toEqual([".continuum", "AGENTS.md"]);
  });

  test("the real embedded map installs the Claude Code host.md (W1 review L3)", async () => {
    const root = await repoWith();

    const code = await run(["install", "claude-code", "--json"], captureOutput(root).context);

    expect(code).toBe(0);
    expect(await read(root, ".claude/skills/continuum-ba/references/host.md")).toContain(
      "`! gh auth login`",
    );
  });

  test("is registered as `install claude-code` and rejects an unknown host", async () => {
    const root = await repoWith();
    const ok = captureOutput(root);
    const bad = captureOutput(root);

    const okCode = await run(["install", "claude-code", "--json"], ok.context);
    const badCode = await run(["install", "codex"], bad.context);

    expect(okCode).toBe(0);
    expect((JSON.parse(ok.stdout()) as { ok: boolean }).ok).toBe(true);
    expect(badCode).toBe(3);
  });

  describe("a bad embedded skill map (H1)", () => {
    const FRONTMATTER = "---\nname: x\n---\n";

    test.each([
      ["a .. key", "continuum-ba/../../../evil.md"],
      ["a key above the root", "../../x/SKILL.md"],
      ["an absolute key", "/tmp/continuum-abs/SKILL.md"],
    ])("%s is rejected before anything is written", async (_label, key) => {
      // Arrange
      const root = await repoWith();
      const skills = { "aaa/SKILL.md": FRONTMATTER, [key]: FRONTMATTER };

      // Act
      const run = install(root, [], skills);

      // Assert
      await expect(run).rejects.toThrow(/invalid embedded skill path/);
      expect(await readdir(root)).toEqual([".continuum"]);
    });

    test("a mixed map with one bad key writes none of the good skills", async () => {
      const root = await repoWith();
      const skills = { ...fixtureSkills(), "continuum-ba/../../evil.md": "x" };

      await expect(install(root, [], skills)).rejects.toThrow(/continuum-ba\/\.\.\/\.\.\/evil\.md/);

      expect(await readdir(root)).toEqual([".continuum"]);
    });

    test("applyInstall refuses a target outside the root and writes none of the others", async () => {
      // Arrange
      const root = await repoWith();
      const good = { path: ".claude/skills/aaa/SKILL.md", text: "a" };
      const bad = { path: ".claude/skills/../../../escape.md", text: "b" };
      const writes = {
        agentsBlock: "<!-- continuum:begin -->\nx\n<!-- continuum:end -->",
        skills: [
          {
            files: [good],
            manifest: { path: ".claude/skills/aaa/.continuum-manifest.json", text: "{}" },
          },
          {
            files: [bad],
            manifest: { path: ".claude/skills/zzz/.continuum-manifest.json", text: "{}" },
          },
        ],
      };

      // Act
      const outcome = await applyInstall(root, writes);

      // Assert
      expect(outcome.kind).toBe("unsafe");
      expect(await readdir(root)).toEqual([".continuum"]);
    });

    test("applyInstall refuses an absolute target", async () => {
      const root = await repoWith();
      const writes = {
        agentsBlock: "<!-- continuum:begin -->\nx\n<!-- continuum:end -->",
        skills: [
          {
            files: [{ path: "/tmp/continuum-abs-target/SKILL.md", text: "a" }],
            manifest: { path: ".claude/skills/a/.continuum-manifest.json", text: "{}" },
          },
        ],
      };

      const outcome = await applyInstall(root, writes);

      expect(outcome.kind).toBe("unsafe");
      expect(await readdir(root)).toEqual([".continuum"]);
    });
  });

  describe("applyInstall and the optional pointer edit (P3-01)", () => {
    const BLOCK = "<!-- continuum:begin -->\nx\n<!-- continuum:end -->";
    const SKILL = {
      files: [{ path: ".host/skills/a/SKILL.md", text: "a\n" }],
      manifest: { path: ".host/skills/a/.continuum-manifest.json", text: "{}\n" },
    };

    test("applyInstall with no pointer edit never reads or touches CLAUDE.md", async () => {
      // Arrange: a CLAUDE.md that any read would refuse (a symlink out of the repo).
      const root = await repoWith();
      const elsewhere = await repos.create({ "target.md": "outside\n" });
      await symlink(join(elsewhere, "target.md"), join(root, "CLAUDE.md"));

      // Act
      const outcome = await applyInstall(root, { skills: [SKILL], agentsBlock: BLOCK });

      // Assert
      expect(outcome).toEqual({
        kind: "done",
        written: [
          ".host/skills/a/.continuum-manifest.json",
          ".host/skills/a/SKILL.md",
          "AGENTS.md",
        ],
        unchanged: [],
      });
      expect(await read(elsewhere, "target.md")).toBe("outside\n");
    });

    test("applyInstall with no pointer edit never creates CLAUDE.md", async () => {
      const root = await repoWith();

      await applyInstall(root, { skills: [SKILL], agentsBlock: BLOCK });

      expect((await readdir(root)).sort()).toEqual([".continuum", ".host", "AGENTS.md"]);
    });

    test("applyInstall adds the pointer line to an existing pointer file only", async () => {
      // Arrange
      const root = await repoWith(EN_CONFIG, { "POINTER.md": "# P\n" });
      const pointer = { path: "POINTER.md", line: "@AGENTS.md" };

      // Act
      await applyInstall(root, { skills: [], agentsBlock: BLOCK, pointer });
      const other = await repoWith();
      await applyInstall(other, { skills: [], agentsBlock: BLOCK, pointer });

      // Assert
      expect(await read(root, "POINTER.md")).toBe("# P\n@AGENTS.md\n");
      expect(await readdir(other)).not.toContain("POINTER.md");
    });
  });

  test("refuses a symlinked CLAUDE.md and writes nothing", async () => {
    const root = await repoWith();
    const elsewhere = await repos.create({ "target.md": "outside\n" });
    await symlink(join(elsewhere, "target.md"), join(root, "CLAUDE.md"));

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(await read(elsewhere, "target.md")).toBe("outside\n");
    expect(await readdir(root)).not.toContain(".claude");
  });

  test("refuses a symlinked skill folder and writes nothing through it", async () => {
    const root = await repoWith();
    const elsewhere = await repos.create();
    await mkdir(join(root, ".claude", "skills"), { recursive: true });
    await symlink(elsewhere, join(root, ".claude", "skills", "continuum-ba"));

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(await readdir(elsewhere)).toEqual([]);
    expect(await readdir(root)).not.toContain("AGENTS.md");
  });

  test("treats a differing file as user content when the manifest is not JSON", async () => {
    const root = await repoWith(EN_CONFIG, {
      [BA_SKILL]: "mine\n",
      ".claude/skills/continuum-ba/.continuum-manifest.json": "{ not json",
    });

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain(BA_SKILL);
    expect(await read(root, BA_SKILL)).toBe("mine\n");
  });

  test("treats a differing file as user content when the manifest lacks a files map", async () => {
    const root = await repoWith(EN_CONFIG, {
      [BA_SKILL]: "mine\n",
      ".claude/skills/continuum-ba/.continuum-manifest.json": "[]",
    });

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(await read(root, BA_SKILL)).toBe("mine\n");
  });

  test("refuses an AGENTS.md or CLAUDE.md that is not valid UTF-8 and writes nothing", async () => {
    const root = await repoWith();
    await writeFile(join(root, "AGENTS.md"), Uint8Array.from([0x61, 0xff, 0xfe]));

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("AGENTS.md");
    expect(await readdir(root)).not.toContain(".claude");
  });

  test("writes the block with CRLF line endings into a CRLF AGENTS.md, and is idempotent (L4)", async () => {
    // Arrange
    const root = await repoWith(EN_CONFIG, { "AGENTS.md": "# Team\r\n\r\nBe kind.\r\n" });

    // Act
    await install(root);
    const once = await read(root, "AGENTS.md");
    const second = await install(root, ["--json"]);

    // Assert
    expect(once.startsWith("# Team\r\n\r\nBe kind.\r\n")).toBe(true);
    expect(once.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(await read(root, "AGENTS.md")).toBe(once);
    expect((JSON.parse(second.stdout) as { data: { written: string[] } }).data.written).toEqual([]);
  });

  test("a CRLF CLAUDE.md gets a CRLF import line", async () => {
    const root = await repoWith(EN_CONFIG, { "CLAUDE.md": "# C\r\n" });

    await install(root);

    expect(await read(root, "CLAUDE.md")).toBe("# C\r\n@AGENTS.md\r\n");
  });
});

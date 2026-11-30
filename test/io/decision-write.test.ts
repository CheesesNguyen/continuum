import { mkdir, readFile, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { assembleDecision, MAX_ID_ATTEMPTS, writeDecision } from "../../src/io/decision-write.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { Decision, DecisionDraft } from "../../src/schemas/decision.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-11-30T09:00:00.678Z");
const DRAFT = DecisionDraft.parse({
  what: "Links are single-use",
  raisedBy: "BA",
  decidedBy: "BA",
  why: "A leaked link could be replayed",
  provenance: "stated",
  relatesTo: ["REQ-001"],
});
const CREATED_AT = "2026-11-30T09:00:00Z";
const DIR = ".continuum/features/alpha/decisions";

const clock = { now: () => NOW, randomHex4: () => "abcd" };
const target = { feature: "alpha" };

describe("assembleDecision", () => {
  test("adds schemaVersion, id, feature and a second-precision createdAt, in file order", () => {
    // Act
    const decision = assembleDecision(DRAFT, {
      id: "DEC-20261130-abcd",
      feature: "alpha",
      now: NOW,
    });

    // Assert
    expect(Object.keys(decision)).toEqual([
      "schemaVersion",
      "id",
      "feature",
      "what",
      "raisedBy",
      "decidedBy",
      "why",
      "relatesTo",
      "createdAt",
      "provenance",
    ]);
    expect(decision.createdAt).toBe(CREATED_AT);
    expect(Decision.safeParse(decision).success).toBe(true);
  });

  test("does not change the draft", () => {
    const before = structuredClone(DRAFT);

    assembleDecision(DRAFT, { id: "DEC-20261130-abcd", feature: "alpha", now: NOW });

    expect(DRAFT).toEqual(before);
  });
});

describe("writeDecision", () => {
  test("creates decisions/<id>.yaml that loads as a Decision", async () => {
    // Arrange
    const root = await repos.create();

    // Act
    const outcome = await writeDecision(root, DRAFT, { ...target, ...clock });

    // Assert
    expect(outcome).toMatchObject({
      kind: "written",
      id: "DEC-20261130-abcd",
      createdAt: CREATED_AT,
    });
    const file = `${DIR}/DEC-20261130-abcd.yaml`;
    const loaded = loadYaml(await readFile(join(root, file), "utf8"), Decision, file);
    expect(loaded.ok).toBe(true);
  });

  test("draws a new suffix after a clash", async () => {
    const root = await repos.create({ [`${DIR}/DEC-20261130-aaaa.yaml`]: "taken\n" });
    const draws = ["aaaa", "aaaa", "bbbb"];

    const outcome = await writeDecision(root, DRAFT, {
      ...target,
      now: () => NOW,
      randomHex4: () => draws.shift() ?? "ffff",
    });

    expect(outcome).toMatchObject({ kind: "written", id: "DEC-20261130-bbbb" });
    expect(await readFile(join(root, `${DIR}/DEC-20261130-aaaa.yaml`), "utf8")).toBe("taken\n");
  });

  test("gives up after MAX_ID_ATTEMPTS clashes and writes nothing more", async () => {
    const root = await repos.create({ [`${DIR}/DEC-20261130-aaaa.yaml`]: "taken\n" });
    let draws = 0;

    const outcome = await writeDecision(root, DRAFT, {
      ...target,
      now: () => NOW,
      randomHex4: () => {
        draws += 1;
        return "aaaa";
      },
    });

    expect(outcome).toEqual({ kind: "conflict" });
    expect(draws).toBe(MAX_ID_ATTEMPTS);
    expect(MAX_ID_ATTEMPTS).toBe(8);
    expect(await readdir(join(root, DIR))).toEqual(["DEC-20261130-aaaa.yaml"]);
  });

  test("refuses a decisions folder that is a symlink", async () => {
    const root = await repos.create();
    const outside = await repos.create();
    await mkdir(join(root, ".continuum/features/alpha"), { recursive: true });
    await symlink(outside, join(root, DIR));

    const outcome = await writeDecision(root, DRAFT, { ...target, ...clock });

    expect(outcome.kind).toBe("unsafe");
    expect(await readdir(outside)).toEqual([]);
  });
});

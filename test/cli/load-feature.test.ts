import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { loadFeature, loadRepoFor, refuseInvalid } from "../../src/cli/load-feature.ts";
import { loadRepo } from "../../src/io/repo.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, minimalContractYaml, tempRepos } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const CONFIG = ".continuum/config.yaml";
const contractOf = (id: string) => `.continuum/features/${id}/contract.yaml`;
const TRAILER = "nothing done: fix the problems above first";
const UNKNOWN = 'continuum: unknown feature "nope": no folder .continuum/features/nope/\n';

function twoFeatureRepo() {
  return repos.create({
    [CONFIG]: CONFIG_YAML,
    [contractOf("alpha")]: minimalContractYaml("alpha"),
    [contractOf("beta")]: minimalContractYaml("beta"),
  });
}

const featureIds = (repo: Awaited<ReturnType<typeof loadRepoFor>>) =>
  typeof repo === "number" ? repo : repo.features.map((feature) => feature.id);

describe("loadRepoFor", () => {
  test("loads every feature when no feature is named", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const io = captureOutput(root);

    // Act
    const repo = await loadRepoFor(undefined, false, io.context);

    // Assert
    expect(featureIds(repo)).toEqual(["alpha", "beta"]);
  });

  test("loads only the named feature", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const io = captureOutput(root);

    // Act
    const repo = await loadRepoFor("beta", false, io.context);

    // Assert
    expect(featureIds(repo)).toEqual(["beta"]);
  });

  test("finds the repo from a sub-folder and reads through an injected readText", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const sub = join(root, "src", "deep");
    await mkdir(sub, { recursive: true });
    const io = captureOutput(sub);
    const read: string[] = [];
    const readText = (path: string) => {
      read.push(path);
      return readFile(path, "utf8");
    };

    // Act
    const repo = await loadRepoFor("alpha", false, { ...io.context, readText });

    // Assert
    expect(featureIds(repo)).toEqual(["alpha"]);
    expect(read.some((path) => path.endsWith(join("alpha", "contract.yaml")))).toBe(true);
  });

  test("an unknown feature writes the usage error and returns exit 3", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const io = captureOutput(root);

    // Act
    const result = await loadRepoFor("nope", false, io.context);

    // Assert
    expect(result).toBe(3);
    expect(io.stderr()).toBe(UNKNOWN);
    expect(io.stdout()).toBe("");
  });

  test("an unknown feature under --json is a usage/unknown-feature envelope", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const io = captureOutput(root);

    // Act
    const result = await loadRepoFor("nope", true, io.context);

    // Assert
    expect(result).toBe(3);
    expect(JSON.parse(io.stdout())).toEqual({
      ok: false,
      data: null,
      errors: [
        {
          rule: "usage/unknown-feature",
          message: 'unknown feature "nope": no folder .continuum/features/nope/',
        },
      ],
    });
  });

  test("no .continuum/ folder writes usage/no-repo and returns exit 3", async () => {
    // Arrange
    const root = await repos.create();
    const io = captureOutput(root);

    // Act
    const result = await loadRepoFor(undefined, true, io.context);

    // Assert
    expect(result).toBe(3);
    const envelope = JSON.parse(io.stdout()) as { errors: { rule: string }[] };
    expect(envelope.errors.map((error) => error.rule)).toEqual(["usage/no-repo"]);
  });
});

describe("loadFeature", () => {
  test("returns the repo and the one loaded feature", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const io = captureOutput(root);

    // Act
    const loaded = await loadFeature("alpha", false, io.context);

    // Assert
    if (typeof loaded === "number")
      throw new Error(`expected a feature, got exit ${String(loaded)}`);
    expect(loaded.feature.id).toBe("alpha");
    expect(loaded.repo.features).toEqual([loaded.feature]);
  });

  test("an unknown feature writes the same usage error as loadRepoFor", async () => {
    // Arrange
    const root = await twoFeatureRepo();
    const io = captureOutput(root);

    // Act
    const result = await loadFeature("nope", false, io.context);

    // Assert
    expect(result).toBe(3);
    expect(io.stderr()).toBe(UNKNOWN);
  });
});

describe("refuseInvalid", () => {
  test("returns undefined and writes nothing when no file is invalid", async () => {
    // Arrange: empty Contracts fail the Readiness Gate but are valid files
    const root = await twoFeatureRepo();
    const io = captureOutput(root);
    const repo = await loadRepo(root);

    // Act
    const result = refuseInvalid(repo, false, io.context, TRAILER);

    // Assert
    expect(result).toBeUndefined();
    expect(io.stdout()).toBe("");
  });

  test("writes one line per invalid finding, then the trailer, and returns exit 2", async () => {
    // Arrange
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [contractOf("alpha")]: "schemaVersion: 1\nfeature: {}\n",
    });
    const io = captureOutput(root);
    const repo = await loadRepo(root);

    // Act
    const result = refuseInvalid(repo, false, io.context, TRAILER);

    // Assert
    expect(result).toBe(2);
    const lines = io.stdout().split("\n");
    expect(lines.slice(-2)).toEqual([TRAILER, ""]);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.slice(0, -2).every((line) => line.includes(" schema/invalid: "))).toBe(true);
  });

  test("under --json writes an envelope with the invalid findings and no trailer", async () => {
    // Arrange: no config.yaml
    const root = await repos.create({ [contractOf("alpha")]: minimalContractYaml("alpha") });
    const io = captureOutput(root);
    const repo = await loadRepo(root);

    // Act
    const result = refuseInvalid(repo, true, io.context, TRAILER);

    // Assert
    expect(result).toBe(2);
    expect(io.stdout()).not.toContain(TRAILER);
    expect(JSON.parse(io.stdout())).toMatchObject({
      ok: false,
      data: null,
      errors: [{ rule: "file/missing", kind: "invalid", file: ".continuum/config.yaml" }],
    });
  });
});

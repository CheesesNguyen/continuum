import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { listDir } from "../../src/io/listing.ts";

// listDir checks every folder above the one it lists for a symlink (L7).

let root = "";
let outside = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "listing-root-"));
  outside = await mkdtemp(join(tmpdir(), "listing-outside-"));
  await mkdir(join(outside, "features"), { recursive: true });
  await writeFile(join(outside, "features", "secret.yaml"), "x: 1\n");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe("listDir", () => {
  test("lists a plain folder", async () => {
    await mkdir(join(root, ".continuum", "features"), { recursive: true });
    await writeFile(join(root, ".continuum", "features", "a.yaml"), "x: 1\n");

    const listing = await listDir(root, join(root, ".continuum", "features"));

    expect(listing.files).toEqual(["a.yaml"]);
    expect(listing.errors).toEqual([]);
  });

  test("refuses a symlinked folder above the listed one and names it", async () => {
    await symlink(outside, join(root, ".continuum"));

    const listing = await listDir(root, join(root, ".continuum", "features"));

    expect(listing.files).toEqual([]);
    expect(listing.dirs).toEqual([]);
    expect(listing.errors).toHaveLength(1);
    expect(listing.errors[0]?.message).toContain(".continuum is a symlink");
  });

  test("refuses the listed folder itself when it is a symlink", async () => {
    await mkdir(join(root, ".continuum"));
    await symlink(join(outside, "features"), join(root, ".continuum", "features"));

    const listing = await listDir(root, join(root, ".continuum", "features"));

    expect(listing.files).toEqual([]);
    expect(listing.errors).toHaveLength(1);
  });

  test("a missing folder is empty", async () => {
    const listing = await listDir(root, join(root, ".continuum", "features"));

    expect(listing).toMatchObject({ files: [], dirs: [], errors: [] });
  });
});

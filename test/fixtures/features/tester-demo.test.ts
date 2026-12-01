import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../../src/cli/main.ts";
import { captureOutput } from "../../helpers/capture.ts";

// P6-16: `tester-demo` fixture exercises `check`, `tester status` (v1 -> v2 Contract Change
// flags + open Defects) and `verify` (blocking code-fault & requirement-gap Defects, plus
// Tester-scope author check).

const FIXTURE_REPO = fileURLToPath(new URL("./tester-demo/repo", import.meta.url));
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function cli(args: readonly string[], stdin?: string) {
  const io = captureOutput(FIXTURE_REPO);
  const exitCode = await run([...args, "--json"], {
    ...io.context,
    ...(stdin === undefined ? {} : { readStdin: () => Promise.resolve(stdin) }),
  });
  return {
    exitCode,
    envelope: JSON.parse(io.stdout()) as {
      ok: boolean;
      data: Record<string, unknown> | null;
      errors: { rule: string; message: string }[];
    },
  };
}

describe("tester-demo fixture", () => {
  test("check passes with no problems", async () => {
    const res = await cli(["check"]);
    expect(res.exitCode).toBe(0);
    expect(res.envelope.ok).toBe(true);
    expect(res.envelope.errors).toEqual([]);
  });

  test("tester status shows v1 -> v2 flagged case, uncovered AC and 3 open Defects", async () => {
    const res = await cli(["tester", "status", "booking-cancel"]);
    expect(res.exitCode).toBe(0);
    expect(res.envelope.data).toMatchObject({
      feature: "booking-cancel",
      currentStep: "verify",
      testSpecVersion: "v1",
      latestVersion: "v2",
      flagged: [{ id: "TC-002", acs: [{ ac: "REQ-001.AC-02", change: "modified" }] }],
      uncovered: ["REQ-002.AC-02"],
    });
    const defects = res.envelope.data?.openDefects as { classification: string }[];
    expect(defects.map((d) => d.classification).sort()).toEqual([
      "code-fault",
      "requirement-gap",
      "wrong-test",
    ]);
  });

  test("verify on dev/booking-cancel fails on code-fault & requirement-gap Defects and open Escalation", async () => {
    const res = await cli(
      [
        "verify",
        "--base-dir",
        FIXTURE_REPO,
        "--trusted-config",
        join(FIXTURE_REPO, ".continuum", "config.yaml"),
        "--changed-files",
        "-",
        "--branch",
        "dev/booking-cancel",
        "--pr-author",
        "dev-user",
      ],
      "M\tsrc/booking/cancel.ts\n",
    );
    expect(res.exitCode).toBe(1);
    const rules = res.envelope.errors.map((e) => e.rule);
    expect(rules).toContain("verify/defect-open");
    expect(rules).toContain("verify/escalation-open");
    const defectErrors = res.envelope.errors.filter((e) => e.rule === "verify/defect-open");
    expect(defectErrors).toHaveLength(2);
  });

  test("verify on tester/booking-cancel enforces trusted Tester author", async () => {
    const dir = await mkdtemp(join(tmpdir(), "continuum-tester-demo-"));
    tempDirs.push(dir);
    const configPath = join(dir, "config.yaml");
    await writeFile(
      configPath,
      "schemaVersion: 1\nlanguage: en\ndev:\n  testerTests:\n    dir: tests/continuum/\n    testers: [tess]\n",
    );

    const changed = "M\t.continuum/features/booking-cancel/test-spec.yaml\n";
    const okRes = await cli(
      [
        "verify",
        "--base-dir",
        FIXTURE_REPO,
        "--trusted-config",
        configPath,
        "--changed-files",
        "-",
        "--branch",
        "tester/booking-cancel",
        "--pr-author",
        "tess",
      ],
      changed,
    );
    expect(okRes.exitCode).toBe(0);

    const badRes = await cli(
      [
        "verify",
        "--base-dir",
        FIXTURE_REPO,
        "--trusted-config",
        configPath,
        "--changed-files",
        "-",
        "--branch",
        "tester/booking-cancel",
        "--pr-author",
        "mallory",
      ],
      changed,
    );
    expect(badRes.exitCode).toBe(1);
    expect(badRes.envelope.errors.map((e) => e.rule)).toContain("verify/tester-scope");
  });
});

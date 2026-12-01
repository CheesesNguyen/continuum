import type { Config, DevConfig } from "../../schemas/config.ts";
import { DEFAULT_TESTER_TESTS_DIR } from "../../schemas/config.ts";
import type { Finding } from "../report.ts";

// `verify/gate-loosened` (EXT-03): in a pull request with code, the head config may only
// tighten the `dev` Gates of the trusted config. Pure.

const CONFIG_FILE = ".continuum/config.yaml";
const withSlash = (dir: string): string => (dir.endsWith("/") ? dir : `${dir}/`);
const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** What the head config loosens compared with the trusted one, one phrase each. */
function loosenings(trusted: DevConfig, head: DevConfig): string[] {
  const out: string[] = [];
  if (trusted.planApproval === true && head.planApproval !== true)
    out.push("turns planApproval off");
  const headChecks = head.extraChecks ?? [];
  for (const check of trusted.extraChecks ?? []) {
    if (!headChecks.includes(check)) out.push(`removes the extra check ${check}`);
  }
  const headTesters = (head.testerTests?.testers ?? []).map((login) => login.toLowerCase());
  for (const tester of trusted.testerTests?.testers ?? []) {
    if (!headTesters.includes(tester.toLowerCase())) out.push(`removes the Tester ${tester}`);
  }
  const trustedDir = withSlash(trusted.testerTests?.dir ?? DEFAULT_TESTER_TESTS_DIR);
  const headDir = withSlash(head.testerTests?.dir ?? DEFAULT_TESTER_TESTS_DIR);
  if (trustedDir !== headDir) out.push("changes testerTests.dir");
  if (!sameList(trusted.exemptPaths ?? [], head.exemptPaths ?? [])) out.push("changes exemptPaths");
  return out;
}

/** `verify/gate-loosened`, checked only when the pull request changes code. */
export function gateLoosened(hasCode: boolean, trusted: Config, head: Config): Finding[] {
  if (!hasCode) return [];
  return loosenings(trusted.dev ?? {}, head.dev ?? {}).map((what) => ({
    rule: "verify/gate-loosened",
    kind: "gate",
    file: CONFIG_FILE,
    message: `the pull request changes code and its config ${what}; change dev config in its own pull request`,
  }));
}

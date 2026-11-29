import { createHash } from "node:crypto";
import { canonicalize } from "./canonical.ts";

const HASH_ALGORITHM = "sha256";

/** `sha256:<64 lowercase hex>` over the UTF-8 bytes of the c14n-v1 text of `value`. */
export function contentHash(value: unknown): string {
  const digest = createHash(HASH_ALGORITHM).update(canonicalize(value), "utf8").digest("hex");
  return `${HASH_ALGORITHM}:${digest}`;
}

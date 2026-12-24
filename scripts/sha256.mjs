// The SHA-256 of a file, for the Node scripts: latest-json.mjs and app/sidecars/build.mjs.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** The SHA-256 of the file at `path`, in lower-case hex. */
export function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

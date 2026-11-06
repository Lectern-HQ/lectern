// Tests for scripts/site-plans.mjs, run by scripts/check.sh with `node --test`. They run the
// script on the app's own app/shared/plans.json, as scripts/publish-update.sh does.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

/** The script under test. */
const SCRIPT = join(import.meta.dirname, "site-plans.mjs");
/** The app's plans, as the window and Rust read them. */
const PLANS = join(import.meta.dirname, "..", "app", "shared", "plans.json");

/** Runs site-plans.mjs with `args`; returns its status, stdout and stderr. */
function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

test("prints the plans without their payment links and short notes, and everything else as it is", () => {
  const result = run(PLANS);
  assert.equal(result.status, 0, result.stderr);
  const app = JSON.parse(readFileSync(PLANS, "utf8"));
  const copy = JSON.parse(result.stdout);
  assert.doesNotMatch(result.stdout, /buy\.stripe\.com|"link"/);
  assert.deepEqual(copy, { ...app, plans: app.plans.map(({ link: _link, shortNote: _short, ...plan }) => plan) });
  assert.doesNotMatch(result.stdout, /"shortNote"/);
  assert.equal(copy.manage, app.manage);
});

test("prints the usage when the file is left out", () => {
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /usage: site-plans\.mjs <plans\.json>/);
  assert.equal(result.stdout, "");
});

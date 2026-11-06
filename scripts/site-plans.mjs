// Prints app/shared/plans.json as the website keeps it, at src/content/app-plans.json:
//   node scripts/site-plans.mjs <plans.json>
// Everything is kept (prices, notes, the VAT note, the support address, the portal link)
// except each plan's payment link and short note: the website adds its own links behind its
// own switch, so a copy never puts a Buy link on the site, and it has no window small enough
// for the app's plan rows. Run by scripts/publish-update.sh; tested by
// scripts/site-plans.test.mjs.
import { readFileSync } from "node:fs";

/** How to run this script. */
const USAGE = "usage: site-plans.mjs <plans.json>";

/** `plans` with no `link` or `shortNote` in any plan. */
function withoutLinks(plans) {
  return { ...plans, plans: plans.plans.map(({ link: _link, shortNote: _short, ...plan }) => plan) };
}

const [file] = process.argv.slice(2);
if (!file) {
  console.error(USAGE);
  process.exit(1);
}
console.log(JSON.stringify(withoutLinks(JSON.parse(readFileSync(file, "utf8"))), null, 2));

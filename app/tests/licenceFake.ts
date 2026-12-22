/** The Rust side of the licence, shared by the tests of the home page and of Settings and Plans. */

import type { LicenceView } from "../src/api/tauri";
import { HISTORY_ROWS, MODELS_INSTALLED, NO_PLAN, plan, TWO_MACS, USABLE_LINK } from "./answers";
import { answerQueue } from "./fakeQueue";
import { fake } from "./fakeTauri";

/** What the fake Rust side says about the licence; a test changes it before or while it runs. */
export const rust: { licence: LicenceView } = { licence: NO_PLAN };

/** Answers as Rust does with the first run done and 2 free lectures left; `good.key` is the
 *  one key it takes. */
export function answerLicence() {
  rust.licence = NO_PLAN;
  fake.handlers.clear();
  answerQueue();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("history_rows", () => HISTORY_ROWS);
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set("licence_status", () => rust.licence);
  fake.handlers.set("renew_licence", () => rust.licence);
  fake.handlers.set("open_plan_page", () => undefined);
  fake.handlers.set("licence_macs", () => TWO_MACS);
  fake.handlers.set("remove_licence", () => (rust.licence = { ...rust.licence, plan: null }));
  fake.handlers.set("activate_licence", (args) => {
    if (args.key !== "good.key") throw "This key is not valid. Check that you copied all of it, then try again.";
    return (rust.licence = { ...rust.licence, mayTranscribe: true, plan: plan() });
  });
}

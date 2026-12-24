# Shared lists

Lists that both the interface (`app/src`) and the Rust side (`app/src-tauri`) need. Each
lives here once and both sides read it, so adding an entry is a change to one file.

| File | Read by the interface | Read by Rust |
|---|---|---|
| `languages.json` | `src/job/languages.ts`: the language picker and its default | `src-tauri/src/shared.rs`: the languages a job accepts |
| `steps.json` | `src/job/model.ts`: step order, labels, progress weights, and what each step's progress counts (`unit`: bytes, seconds of audio, or a share from 0 to 1) | `src-tauri/src/shared.rs`: a test that `StepId` has the same steps, in order |
| `words.json` | `src/job/messages.ts`: phrases said in more than one place (the Full Disk Access warning, what stopping deletes, what stays when no plan covers a lecture); `failures.json` names them as `{field}` too | `src-tauri/src/shared.rs`: the skipped break's line in the `.txt` |
| `exports.json` | `src/job/exports.ts`: the Save a copy menu | `src-tauri/src/shared.rs`: the formats an export may ask for (`SavedFiles::exported`), with a test that each has its file |
| `recordings.json` | nothing | `src-tauri/src/shared.rs`: the extensions a downloaded recording may have (the kinds the bundled ffmpeg reads); the download step refuses a file with any other, so a kept recording never gets one that runs when opened |
| `failures.json` | `src/job/failures.ts`: what the window says for each reason a lecture did not work (`short` in one line of the list, `several` while more than one waits), and its buttons, the main one first | `src-tauri/src/shared.rs`: a test that `JobFailure` has the same kinds |
| `plans.json` | `src/job/plans.ts`: the Plans screen (names, prices from `amount` in `currency`, notes, with `{perMonth}` and `{saving}` worked out from each plan's `amount` over its `months`) and the plan names in Settings. The `licence` block (`freeLectures`, `macsPerKey`, `freesPerYear`, `graceDays`: the free lectures, the Macs one key works on, the Macs a key may free from Your Macs each year, the days a key lasts past its paid period, so the app starts renewing that many days before the key ends) reaches the window through Rust, as `freeTotal` and `macsPerKey` | `src-tauri/src/shared.rs`: the pages Buy and Manage open (`plan_page`) and the address feedback goes to (`support_address`), never sent by the window, the free lectures and Macs per key (`free_lectures`, `macs_per_key`), and the grace days that set when renewing starts (`grace_days`); `src-tauri/src/licence/contract.rs`: a test that the licence service's `limits` match `macsPerKey` and `freesPerYear` and its `graceDays` matches `graceDays` |

`scripts/publish-update.sh` also copies `plans.json` (without the payment links) and `languages.json` into the website, as `src/content/app-plans.json` and `src/content/app-languages.json`, so the site's prices, plan notes, VAT note, support address, portal link, licence limits and languages are the app's.

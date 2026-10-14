# Shared lists

Lists that both the interface (`app/src`) and the Rust side (`app/src-tauri`) need. Each
lives here once and both sides read it, so adding an entry is a change to one file.

| File | Read by the interface | Read by Rust |
|---|---|---|
| `languages.json` | `src/job/languages.ts`: the language picker and its default | `src-tauri/src/shared.rs`: the languages a job accepts |
| `steps.json` | `src/job/model.ts`: step order, labels and progress weights | `src-tauri/src/shared.rs`: a test that `StepId` has the same steps, in order |

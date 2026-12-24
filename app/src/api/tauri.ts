/**
 * Every call the interface makes to the Rust side, one file per area as in `commands/`. The window
 * never runs programs or reads files (docs/decisions/0002-tools-run-from-rust.md).
 */

export * from "./browsers";
export * from "./feedback";
export * from "./history";
export * from "./inAppLogin";
export * from "./job";
export * from "./licence";
export * from "./models";
export * from "./platform";
export * from "./queue";
export * from "./quit";
export * from "./settings";
export * from "./systemSettings";
export * from "./transcript";
export * from "./updates";

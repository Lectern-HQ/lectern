/**
 * The formats a transcript can be exported in, from `app/shared/exports.json`, the list
 * the Rust side also checks an export against.
 */

import shared from "../../shared/exports.json";

/** One export format. */
export interface ExportInfo {
  /** The file extension, for example `srt`, as the Rust side expects it. */
  readonly format: string;
  /** The name shown in the menu of formats. */
  readonly name: string;
}

/** The export formats, in the menu's order. */
export const EXPORTS: readonly ExportInfo[] = shared;

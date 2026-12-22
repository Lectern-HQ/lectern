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
  /** Whether it is a subtitle format, which the finished screen lists. */
  readonly subtitles: boolean;
}

/** The export formats, in the menu's order. */
export const EXPORTS: readonly ExportInfo[] = shared;

/** The subtitle formats' extensions with their dot, for example `.srt, .vtt`. */
export const SUBTITLE_EXTENSIONS: string = EXPORTS.filter((e) => e.subtitles)
  .map((e) => `.${e.format}`)
  .join(", ");

/** Paths as the user reads them. The folder's short form (`~/...`) comes from the Rust side. */

/** The last part of `path`, for example `2026-10-14 Macro (1).txt`. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The extension of `path` with its dot, for example `.srt`; empty when it has none. */
export function extension(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
}

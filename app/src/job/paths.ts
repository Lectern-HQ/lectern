/** Paths as the user reads them: the file's name, and its folder with the home folder as `~`. */

/** The last part of `path`, for example `2026-10-14 Macro (1).txt`. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The folder of `path`, with the home folder shown as `~`. */
export function displayFolder(path: string): string {
  const folder = path.split(/[\\/]/).slice(0, -1).join("/");
  return folder.replace(/^\/Users\/[^/]+/, "~").replace(/^[A-Za-z]:\/Users\/[^/]+/, "~");
}

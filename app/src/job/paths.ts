/** Paths as the user reads them: the file's name, and its folder with the home folder as `~`. */

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function displayFolder(path: string): string {
  const folder = path.split(/[\\/]/).slice(0, -1).join("/");
  return folder.replace(/^\/Users\/[^/]+/, "~").replace(/^[A-Za-z]:\/Users\/[^/]+/, "~");
}

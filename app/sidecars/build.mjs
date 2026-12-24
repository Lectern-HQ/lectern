// Builds or downloads the tools bundled with the app, as pinned in tools.json, into
// app/src-tauri/binaries/<program>-<target> (or the folder binaries/<program>, for a tool
// shipped as a folder of files), with their licences in binaries/licenses and the release
// build's config in binaries/release.conf.json.
// Run: node app/sidecars/build.mjs. Sources are kept in ~/Library/Caches/Lectern/sidecars.
// On macOS every tool is universal: ffmpeg and whisper.cpp are built once per architecture
// in tools.json (x86_64 cross-compiled on Apple Silicon) and joined with lipo; yt-dlp's
// release is already universal. Each per-architecture name Tauri looks for in the halves of
// a universal build is a link to the universal program.
// `node app/sidecars/build.mjs sign <Lectern.app>` signs an app built elsewhere (the
// macos-universal workflow, ad hoc) with LECTERN_SIGN_IDENTITY, as Tauri signs the app it
// builds (scripts/release-macos.sh).
// On Windows x64 it makes the Windows tools instead (tools.json's `windows` blocks), with
// MinGW from MSYS2 (see .github/workflows/windows-build.yml), into
// %LOCALAPPDATA%\lectern-sidecars. Tested by build.test.mjs.
//
// Nothing is used unchecked: the yt-dlp release file must match the SHA-256 pinned here and
// the one in its release's checksum list, whose signature must be by the pinned key; ffmpeg
// and whisper.cpp are built from the pinned commit. Each program and library may link only
// to the system's own libraries (or, in a folder tool, to the folder's own) and must run on
// the pinned macOS (or Windows) version.
//
// Tauri signs the app and each single-file tool. A folder tool (yt-dlp) is signed here,
// every program and library in it, and bundled so that Tauri leaves those signatures as
// they are. With a Developer ID, nothing is signed with library validation off; an ad hoc
// build turns it off for the folder tool's program alone (see AD_HOC_ENTITLEMENTS).
// Nothing is signed on Windows yet (#59).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync,
  readFileSync, readSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** This folder, app/sidecars. */
const HERE = dirname(fileURLToPath(import.meta.url));
/** What to build: tools.json. */
const PINS = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8"));
/** Whether this run makes the Windows tools (run on Windows x64), else the macOS ones. */
const WINDOWS = process.platform === "win32";
/** The suffix of a program's file name on this platform. */
const EXE = WINDOWS ? ".exe" : "";
/** tools.json's top level as it applies to this platform. */
const PLATFORM = forPlatform(PINS, WINDOWS);
/** The tools as they are made on this platform. */
const TOOLS = PINS.tools.map((tool) => forPlatform(tool, WINDOWS));
/** The Tauri project, where the entitlements file is. */
const TAURI = join(HERE, "..", "src-tauri");
/** Where Tauri takes the bundled tools from. */
const OUT = join(TAURI, "binaries");
/** The entitlements Tauri signs the app and the single-file tools with (see the file). */
const ENTITLEMENTS = join(TAURI, "Entitlements.plist");
/** Ad hoc signing, with no certificate: a local build that is not for others. */
const AD_HOC = "-";
/**
 * The signing identity: LECTERN_SIGN_IDENTITY (a "Developer ID Application: ..."
 * certificate in the keychain), else ad hoc.
 */
const IDENTITY = process.env.LECTERN_SIGN_IDENTITY || AD_HOC;
/**
 * Where sources and downloads are kept between runs. Not %LOCALAPPDATA%\Lectern on Windows:
 * the installer may put the app there.
 */
const CACHE = WINDOWS
  ? join(process.env.LOCALAPPDATA ?? homedir(), "lectern-sidecars")
  : join(homedir(), "Library", "Caches", "Lectern", "sidecars");
/** Libraries a bundled tool may link to: only the system's own. */
const SYSTEM_LIBRARY = /^\s*(\/usr\/lib\/|\/System\/Library\/)/;
/** A library a folder tool names relative to itself, for example `@rpath/libssl.3.dylib`. */
const RELATIVE_LIBRARY = /^\s*@(?:rpath|loader_path|executable_path)\/(\S+)/;
/** Where the bundle keeps a folder tool, as a folder named after it (see system/tools.rs). */
const FOLDER_TOOLS = "Resources";
/** A framework's version folder inside a folder tool, which is signed as one bundle. */
const FRAMEWORK_VERSION = /^.*\.framework\/Versions\/[^/]+(?=\/)/;
/** The most a tool's output may hold: `objdump -p` of one of yt-dlp's libraries is megabytes. */
const MAX_OUTPUT = 256 * 1024 * 1024;
/** The first four bytes of a Mach-O file, as hex: 32 and 64-bit, then universal. */
const MACH_O = new Set(["cefaedfe", "cffaedfe", "cafebabe", "cafebabf"]);
/** The first two bytes of a Windows program or library (`MZ`), as hex. */
const PE = "4d5a";
/** How many bytes `MACH_O` looks at. */
const MAGIC_LENGTH = 4;
/**
 * One entry of `zipinfo`'s listing: its mode (7 characters for a file zipped on Windows, 10
 * for one zipped on Unix), its unpacked size and its name.
 */
const ZIP_ENTRY = /^(\S{7,10})\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s(.+)$/;
/** The line of `zipinfo`'s listing that counts the entries. */
const ZIP_COUNT = /number of entries: (\d+)/;
/** Windows' own libraries folder. */
const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
/** API sets: names Windows resolves itself, with no file of that name in System32. */
const API_SET = /^(api|ext)-ms-/i;
/**
 * Visual C++ runtimes: often in System32, put there by other programs, but not part of
 * Windows, so a tool must not need them (or must bring its own, as yt-dlp's folder does).
 */
const REDISTRIBUTABLE = /^(vcruntime|msvcp|concrt|vcomp)/i;
/**
 * Entitlements for the program of a folder tool in an ad hoc build only: library validation
 * off. An ad hoc signature carries no team, so with validation on macOS refuses the tool's
 * own libraries ("different Team IDs") and the tool cannot start. A build signed with a
 * Developer ID never gets them: there the tool and its libraries share the team.
 */
const AD_HOC_ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.cs.disable-library-validation</key><true/></dict></plist>
`;

/** The architectures every macOS program and library must hold (tools.json `architectures`). */
const ARCHITECTURES = Object.keys(PINS.architectures);

/** Runs `program` with `args`, showing its output, and stops on failure. */
function run(program, args, options = {}) {
  execFileSync(program, args, { stdio: "inherit", ...options });
}

/** Runs `program` with `args` and returns its output as text. */
function output(program, args, options = {}) {
  return execFileSync(program, args, { encoding: "utf8", maxBuffer: MAX_OUTPUT, ...options });
}

/**
 * `pins` (tools.json's top level or one tool) for this platform: on Windows, with the fields
 * of its `windows` block in place of the macOS ones.
 */
export function forPlatform(pins, windows) {
  return windows ? { ...pins, ...pins.windows } : pins;
}

/** The SHA-256 of `file`, in lower case hex. */
function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * Downloads `url` into `file` (curl follows redirects, fails on an error status, and tries
 * again after a dropped connection).
 */
function download(url, file) {
  run("curl", ["-sSfL", "--proto", "=https", "--retry", "3", "-o", file, url]);
}

/**
 * A checkout of `repository` at exactly `commit`, in the cache, with the tool's `patches`
 * (files in this folder) applied.
 */
function checkout(tool) {
  const dir = join(CACHE, tool.program);
  if (!existsSync(dir)) {
    // Line endings as committed: Git for Windows would turn them to CRLF, which breaks the
    // shell scripts ffmpeg's build runs.
    run("git", ["clone", "--quiet", "--no-checkout", "--config", "core.autocrlf=false", tool.repository, dir]);
  }
  run("git", ["-C", dir, "fetch", "--quiet", "origin", tool.commit]);
  run("git", ["-C", dir, "checkout", "--quiet", "--force", tool.commit]);
  const head = output("git", ["-C", dir, "rev-parse", "HEAD"]).trim();
  if (head !== tool.commit) throw new Error(`${tool.program}: checked out ${head}, not ${tool.commit}`);
  for (const patch of tool.patches ?? []) run("git", ["-C", dir, "apply", join(HERE, patch)]);
  return dir;
}

/** The flags that make a build run on the pinned macOS version. */
function minimumFlag() {
  return `-mmacosx-version-min=${PINS.macosMin}`;
}

/** `path` as gpg takes it: on Windows it is MSYS2's gpg, which reads only Unix-style paths. */
function gpgPath(path) {
  return WINDOWS ? output("cygpath", ["-u", path]).trim() : path;
}

/** yt-dlp: the release file, after checking its checksum list's signature and checksums. */
function release(tool) {
  const dir = join(CACHE, tool.program, tool.version);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "release");
  const sums = join(dir, "sums");
  const signature = join(dir, "sums.sig");
  const key = join(dir, "key");
  download(tool.url, file);
  download(tool.sums, sums);
  download(tool.signature, signature);
  download(tool.key, key);
  // A keyring of its own, in a short path (gpg's socket path has a length limit).
  const home = mkdtempSync(join(tmpdir(), "lectern-gpg-"));
  try {
    const gpg = (args) => output("gpg", ["--homedir", gpgPath(home), "--batch", ...args], { env: { ...process.env, LC_ALL: "C" } });
    gpg(["--import", gpgPath(key)]);
    const status = gpg(["--status-fd", "1", "--verify", gpgPath(signature), gpgPath(sums)]);
    if (!status.includes(`[GNUPG:] VALIDSIG ${tool.keyFingerprint} `)) {
      throw new Error(`${tool.program}: the checksum list is not signed by ${tool.keyFingerprint}`);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  const name = new URL(tool.url).pathname.split("/").pop();
  const listed = readFileSync(sums, "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === name)?.[0];
  const actual = sha256(file);
  if (actual !== tool.sha256 || listed !== tool.sha256) {
    throw new Error(`${tool.program}: SHA-256 ${actual}, signed list ${listed}, pinned ${tool.sha256}`);
  }
  const license = join(dir, tool.license.name);
  download(tool.license.url, license);
  return { file, license };
}

/**
 * The flags ffmpeg's configure gets for this platform: architecture `arch` (cross-compiled
 * when it is not this Mac's) and the pinned macOS, or on Windows static linking, so the
 * program needs none of MinGW's libraries.
 */
function configureFlags(arch) {
  if (WINDOWS) return ["--extra-ldflags=-static"];
  const flags = `-arch ${arch} ${minimumFlag()}`;
  return [`--arch=${arch}`, "--enable-cross-compile", `--extra-cflags=${flags}`, `--extra-ldflags=${flags}`];
}

/**
 * ffmpeg for architecture `arch` (none on Windows): configured with only the pieces Lectern
 * uses (an LGPL build), then built in a checkout cleaned first, as each architecture is built
 * in the same folder, and copied out. The script runs through `sh`, which Windows cannot
 * start by itself (MSYS2 has it).
 */
function configure(tool, arch) {
  const dir = checkout(tool);
  if (arch) run("git", ["-C", dir, "clean", "-fdxq"]);
  run("sh", ["configure", ...tool.options, ...configureFlags(arch)], { cwd: dir });
  run("make", ["-j8"], { cwd: dir });
  const file = join(CACHE, `${tool.program}-${arch ?? PLATFORM.target}${EXE}`);
  copyFileSync(join(dir, tool.output + EXE), file);
  return { file, license: join(dir, tool.license.file) };
}

/**
 * The CMake flags for this platform: on macOS the pinned macOS and architecture `arch`, with
 * the tool's own flags for it (tools.json `architectureOptions`); on Windows the tool's
 * `resource` (a file in this folder), compiled here and linked into the program.
 */
function cmakeFlags(tool, arch) {
  if (WINDOWS) {
    const object = join(CACHE, `${tool.program}-resource.o`);
    // From this folder, as the resource names its manifest relative to it.
    run("windres", [tool.resource, object], { cwd: HERE });
    // Quoted and with forward slashes: the flag goes into a command line as it is.
    return [`-DCMAKE_EXE_LINKER_FLAGS_RELEASE="${object.replaceAll("\\", "/")}"`];
  }
  const own = tool.architectureOptions?.[arch] ?? [];
  return [`-DCMAKE_OSX_DEPLOYMENT_TARGET=${PINS.macosMin}`, `-DCMAKE_OSX_ARCHITECTURES=${arch}`, ...own];
}

/** whisper.cpp for architecture `arch` (none on Windows): one program with every library built in. */
function cmake(tool, arch) {
  const dir = checkout(tool);
  const build = join(dir, arch ? `build-${arch}` : "build");
  rmSync(build, { recursive: true, force: true });
  run("cmake", ["-S", dir, "-B", build, ...tool.options, ...cmakeFlags(tool, arch)]);
  run("cmake", ["--build", build, "--target", tool.target, "-j8"]);
  return { file: join(build, tool.output + EXE), license: join(dir, tool.license.file) };
}

/**
 * `tool` made by `make`: on macOS once per architecture, the programs joined into one
 * universal program with lipo; on Windows once, for x64.
 */
function universal(tool, make) {
  if (WINDOWS) return make(tool);
  const built = ARCHITECTURES.map((arch) => make(tool, arch));
  const file = join(CACHE, `${tool.program}-${PINS.target}`);
  run("lipo", ["-create", ...built.map((b) => b.file), "-output", file]);
  return { file, license: built[0].license };
}

/**
 * Signs `path` (a program, a library or a framework version) as Tauri signs the app: with
 * IDENTITY and the hardened runtime, plus the secure time stamp notarization needs (ad hoc
 * signing has none), and `options`. No entitlements: library validation stays on.
 */
function sign(path, options = []) {
  const timestamp = IDENTITY === AD_HOC ? [] : ["--timestamp"];
  run("codesign", ["--force", "--sign", IDENTITY, "--options", "runtime", ...timestamp, ...options, path]);
}

/** Every file and link under `dir` (links to folders are not followed), relative to it. */
function entries(dir, prefix = "") {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? entries(dir, path) : [path];
  });
}

/** Whether `file` is a program or library of this platform, Mach-O or Windows (a link is not). */
function isProgram(file) {
  if (!lstatSync(file).isFile()) return false;
  const magic = Buffer.alloc(MAGIC_LENGTH);
  const fd = openSync(file, "r");
  try {
    readSync(fd, magic, 0, MAGIC_LENGTH, 0);
  } finally {
    closeSync(fd);
  }
  const hex = magic.toString("hex");
  return WINDOWS ? hex.startsWith(PE) : MACH_O.has(hex);
}

/** A hash of a file's content, or of a folder's file names and contents (links followed). */
function digest(path) {
  if (!statSync(path).isDirectory()) return sha256(path);
  const hash = createHash("sha256");
  for (const file of entries(path).sort()) hash.update(`${file}\0${digest(join(path, file))}\0`);
  return hash.digest("hex");
}

/**
 * Makes `path` a link to `link` (relative to its folder), as it was before the release was
 * zipped: zip files keep no links, so each became a copy. Fails unless it is a true copy.
 */
function relink(path, link) {
  if (digest(path) !== digest(join(dirname(path), link))) {
    throw new Error(`${path} is not a copy of ${link}, so it cannot become a link to it`);
  }
  rmSync(path, { recursive: true });
  symlinkSync(link, path);
}

/**
 * Fails unless the archive `listing` (by `zipinfo`) unpacks only inside its folder: no
 * absolute name, drive, backslash or `..`, nothing but plain files and folders (`relink`
 * makes the links), and no more than the pinned size in all.
 */
export function checkListing(tool, listing) {
  const listed = listing.split("\n").map((line) => line.match(ZIP_ENTRY)).filter(Boolean);
  if (String(listed.length) !== listing.match(ZIP_COUNT)?.[1]) {
    throw new Error(`${tool.program}: could not read every entry of the archive`);
  }
  let total = 0;
  for (const [, mode, size, name] of listed) {
    if (name.startsWith("/") || /[\\:]/.test(name) || name.split("/").includes("..")) {
      throw new Error(`${tool.program}: ${name} would unpack outside its folder`);
    }
    if (!/^[-d]/.test(mode)) throw new Error(`${tool.program}: ${name} is not a plain file or folder`);
    total += Number(size);
  }
  if (total > tool.unpackedSize) {
    throw new Error(`${tool.program}: unpacks to ${total} bytes, pinned ${tool.unpackedSize}`);
  }
}

/** Fails unless `archive` is still the pinned file and passes `checkListing`. */
function checkArchive(tool, archive) {
  const actual = sha256(archive);
  if (actual !== tool.sha256) throw new Error(`${tool.program}: SHA-256 ${actual}, pinned ${tool.sha256}`);
  // zipinfo, which only Info-ZIP has: on Windows an `unzip` earlier on PATH can be another.
  checkListing(tool, output("zipinfo", [archive]));
}

/** Unpacks the folder tool `archive` into `folder`, its program named after the tool. */
function unpack(tool, archive, folder) {
  checkArchive(tool, archive);
  rmSync(folder, { recursive: true, force: true });
  if (WINDOWS) run("unzip", ["-q", archive, "-d", folder]); // after zipinfo's check, any unzip will do
  else run("ditto", ["-x", "-k", archive, folder]);
  const program = tool.program + EXE;
  if (tool.executable !== program) renameSync(join(folder, tool.executable), join(folder, program));
  for (const [path, link] of tool.links ?? []) relink(join(folder, path), link);
}

/**
 * Signs every program and library in the folder tool at `folder`, inside out: each library
 * alone, each framework version as one bundle, then the tool's program. Then checks each
 * signature where it lies, as macOS will.
 */
function signFolder(tool, folder) {
  const machO = entries(folder).filter((file) => file !== tool.program && isProgram(join(folder, file)));
  const versions = new Set(machO.map((file) => file.match(FRAMEWORK_VERSION)?.[0]).filter(Boolean));
  for (const file of machO.filter((f) => !FRAMEWORK_VERSION.test(f))) sign(join(folder, file));
  for (const version of versions) sign(join(folder, version));
  signProgram(tool, folder);
  for (const file of [...machO, tool.program]) run("codesign", ["--verify", "--strict", join(folder, file)]);
}

/** Signs the program of the folder tool at `folder`; ad hoc, with AD_HOC_ENTITLEMENTS. */
function signProgram(tool, folder) {
  const options = ["--identifier", tool.program];
  if (IDENTITY !== AD_HOC) return sign(join(folder, tool.program), options);
  const dir = mkdtempSync(join(tmpdir(), "lectern-entitlements-"));
  try {
    const entitlements = join(dir, "ad-hoc.plist");
    writeFileSync(entitlements, AD_HOC_ENTITLEMENTS);
    sign(join(folder, tool.program), [...options, "--entitlements", entitlements]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** How each kind of tool in tools.json is made. */
const MAKE = { release, configure: (tool) => universal(tool, configure), cmake: (tool) => universal(tool, cmake) };

/** The names of the libraries a Windows program loads, from `objdump -p`'s `dump` of it. */
export function importedLibraries(dump) {
  return [...dump.matchAll(/DLL Name: (\S+)/g)].map((match) => match[1]);
}

/**
 * The oldest Windows a program starts on, from `objdump -p`'s `dump` of it: its subsystem
 * version (Windows refuses a newer one), or undefined if it has none.
 */
export function subsystemVersion(dump) {
  const [major, minor] = ["Major", "Minor"].map((part) => dump.match(new RegExp(`${part}SubsystemVersion\\s+(\\d+)`))?.[1]);
  return major === undefined ? undefined : `${major}.${minor ?? 0}`;
}

/**
 * Whether the library `name` is part of Windows: an API set, or in System32 (`inSystem32`
 * tells) and not a Visual C++ runtime.
 */
export function isWindowsLibrary(name, inSystem32) {
  return API_SET.test(name) || (!REDISTRIBUTABLE.test(name) && inSystem32(name));
}

/**
 * The architectures of `wanted` missing from `found` (what `lipo -archs` prints, for example
 * `x86_64 arm64`).
 */
export function missingArchitectures(found, wanted) {
  const archs = found.trim().split(/\s+/);
  return wanted.filter((arch) => !archs.includes(arch));
}

/** Whether `library` (as `linking` lists it) is one of the system's own. */
function isSystemLibrary(library) {
  if (!WINDOWS) return SYSTEM_LIBRARY.test(library);
  return isWindowsLibrary(library, (name) => existsSync(join(SYSTEM32, name)));
}

/**
 * The libraries `binary` loads and the oldest system versions it says it runs on: by
 * `objdump -p` on Windows; by `otool` on macOS, where a universal binary lists each
 * architecture under a header line ending with `:`.
 */
function linking(binary) {
  if (WINDOWS) {
    const dump = output("objdump", ["-p", binary]);
    return { libraries: importedLibraries(dump), minimums: [subsystemVersion(dump)].filter(Boolean) };
  }
  const libraries = output("otool", ["-L", binary]).split("\n").filter((l) => l.trim() && !l.trim().endsWith(":"));
  const minimums = [...output("otool", ["-l", binary]).matchAll(/minos (\S+)/g)].map((m) => m[1]);
  return { libraries, minimums };
}

/** `a` and `b` (versions such as `13.0`) compared part by part: negative when `a` is older. */
function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * The libraries of `runTimeOnly` (names such as `vulkan-1.dll`) that a program's `libraries`
 * still name, ignoring case: each would stop the program from starting where it is missing.
 */
export function loadedAtStart(libraries, runTimeOnly) {
  const names = runTimeOnly.map((name) => name.toLowerCase());
  return libraries.filter((library) => names.includes(library.trim().toLowerCase()));
}

/**
 * Fails unless `binary` links only to system libraries (or those `isOwn` accepts), none of
 * `runTimeOnly` (which it loads itself, if they are there), runs on the pinned macOS or
 * Windows and, on macOS, holds every pinned architecture.
 */
function check(program, binary, isOwn = () => false, runTimeOnly = []) {
  const missing = WINDOWS ? [] : missingArchitectures(output("lipo", ["-archs", binary]), ARCHITECTURES);
  if (missing.length) throw new Error(`${program} lacks the architectures ${missing.join(", ")}`);
  const { libraries, minimums } = linking(binary);
  const atStart = loadedAtStart(libraries, runTimeOnly);
  if (atStart.length) throw new Error(`${program} cannot start without ${atStart.join(", ")}; it must load them itself`);
  const foreign = libraries.filter((l) => !isSystemLibrary(l) && !isOwn(l));
  if (foreign.length) throw new Error(`${program} links to libraries outside the system:\n${foreign.join("\n")}`);
  const [system, supported] = WINDOWS ? ["Windows", PLATFORM.windowsMin] : ["macOS", PINS.macosMin];
  const tooNew = minimums.filter((v) => compareVersions(v, supported) > 0);
  if (!minimums.length || tooNew.length) {
    throw new Error(`${program} needs ${system} ${minimums.join(", ") || "(unknown)"}; the app supports ${supported}`);
  }
}

/**
 * A licence pinned in tools.json (`pin`: its url, name and SHA-256), downloaded, then checked
 * against its pin: the licence a tool's release file comes under as a whole, when it differs
 * from the project's own (`combinedLicense`: yt-dlp's folder builds bundle GPLv3+ code), or
 * one of the `notices` of other code built into the tool. The GPL's text is GNU coreutils'
 * copy, pinned to a commit on GitHub: the same file as gnu.org's, which a GitHub Windows
 * runner could not reach.
 */
function pinnedLicense(tool, pin) {
  const file = join(CACHE, `${tool.program}-${pin.name}`);
  download(pin.url, file);
  const actual = sha256(file);
  if (actual !== pin.sha256) throw new Error(`${tool.program}: ${pin.name} has SHA-256 ${actual}, pinned ${pin.sha256}`);
  return file;
}

/**
 * Puts the single-file tool `file` in OUT, checked, with a link to it under each name a half
 * of a macOS universal build looks for; Tauri signs it. Returns its SHA-256.
 */
function installFile(tool, file) {
  const target = join(OUT, `${tool.program}-${PLATFORM.target}${EXE}`);
  copyFileSync(file, target);
  chmodSync(target, 0o755);
  check(tool.program, target, undefined, tool.loadedAtRunTime);
  for (const triple of WINDOWS ? [] : Object.values(PINS.architectures)) {
    const link = join(OUT, `${tool.program}-${triple}`);
    rmSync(link, { force: true });
    symlinkSync(basename(target), link);
  }
  return sha256(target);
}

/**
 * Puts the folder tool `archive` in OUT, unpacked, each program and library in it checked,
 * then signed (on macOS). Returns the archive's SHA-256 (the pinned one). A library is the
 * folder's own if a file there has its name, ignoring case as both systems do; macOS names
 * it relative to the program, Windows by its name alone.
 */
function installFolder(tool, archive) {
  const folder = join(OUT, tool.program);
  unpack(tool, archive, folder);
  const files = entries(folder).map((file) => file.toLowerCase());
  const isOwn = (line) => {
    const name = (WINDOWS ? line : line.match(RELATIVE_LIBRARY)?.[1])?.toLowerCase();
    return Boolean(name) && files.some((file) => file === name || file.endsWith(`/${name}`));
  };
  for (const file of entries(folder).filter((f) => isProgram(join(folder, f)))) {
    check(`${tool.program} (${file})`, join(folder, file), isOwn);
  }
  if (!WINDOWS) signFolder(tool, folder);
  return sha256(archive);
}

/** Where the source of each tool is, as its licence asks (LGPL for ffmpeg, GPL for yt-dlp). */
const SOURCES = TOOLS
  .filter((t) => t.repository || t.source)
  .map((t) =>
    t.source
      ? `${t.program} source: ${t.source}\n`
      : `${t.program} source: ${t.repository} at ${t.commit}${t.options ? `, built with ${t.options.join(" ")}` : ""}${t.patches ? `, patched with ${t.patches.join(" ")}` : ""}\n`,
  )
  .join("");

/**
 * The release build's config for `tools`, merged by `tauri build --config`: the tools and
 * their licences are bundled only there, so a plain `cargo build` never needs them. On
 * Windows, an NSIS installer, unsigned (#59), with each folder tool as a resource folder,
 * which the installer puts next to the app's program (see system/tools.rs).
 */
export function releaseConfig(tools, windows) {
  const folders = tools.filter((t) => t.executable);
  const bundle = {
    // Tauri signs each of these again, with ENTITLEMENTS (on macOS).
    externalBin: tools.filter((t) => !t.executable).map((t) => `binaries/${t.program}`),
    resources: { "binaries/licenses/": "licenses/" },
    // Only for a manual `npm run dmg` with TAURI_SIGNING_PRIVATE_KEY set: the build then also
    // makes a signed update archive. A release never does this: scripts/release-macos.sh builds
    // without the key and signs the archive in a step of its own (docs/RELEASING.md).
    createUpdaterArtifacts: Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY),
  };
  if (windows) {
    const resources = { ...bundle.resources, ...Object.fromEntries(folders.map((t) => [`binaries/${t.program}/`, `${t.program}/`])) };
    return { bundle: { ...bundle, targets: ["nsis"], resources } };
  }
  // The app and the tools above are signed by IDENTITY with the hardened runtime, which
  // notarization needs, and the entitlements in Entitlements.plist (none: library
  // validation stays on). `files` are copied as they are, keeping the signature made above,
  // so Tauri does not sign the folder tools again.
  const macOS = {
    signingIdentity: IDENTITY,
    hardenedRuntime: true,
    entitlements: ENTITLEMENTS,
    files: Object.fromEntries(folders.map((t) => [`${FOLDER_TOOLS}/${t.program}`, `binaries/${t.program}`])),
  };
  return { bundle: { ...bundle, macOS } };
}

/** Makes `tool`, puts it and its licences in OUT, and returns its line for VERSIONS.txt. */
function make(tool) {
  const { file, license } = MAKE[tool.kind](tool);
  // The hash of the tool as made, before any signature: for yt-dlp, the pinned one.
  const hash = tool.executable ? installFolder(tool, file) : installFile(tool, file);
  copyFileSync(license, join(OUT, "licenses", `${tool.program}-${tool.license.name}`));
  for (const pin of [tool.combinedLicense, ...(tool.notices ?? [])].filter(Boolean)) {
    copyFileSync(pinnedLicense(tool, pin), join(OUT, "licenses", `${tool.program}-${pin.name}`));
  }
  return `${tool.program} ${tool.version}: ${hash}`;
}

/** Makes every tool for this platform, then writes VERSIONS.txt and the release config. */
function main() {
  mkdirSync(join(OUT, "licenses"), { recursive: true });
  const made = TOOLS.map(make);
  writeFileSync(join(OUT, "licenses", "VERSIONS.txt"), `${made.join("\n")}\n${SOURCES}`);
  writeFileSync(join(OUT, "release.conf.json"), `${JSON.stringify(releaseConfig(TOOLS, WINDOWS), null, 2)}\n`);
  console.log(made.join("\n"));
}

/**
 * Signs the app at `app`, built and signed ad hoc elsewhere, with IDENTITY as Tauri signs the
 * app it builds, inside out: each folder tool as `signFolder` does, each single-file tool,
 * then the app, both with ENTITLEMENTS. Then checks the whole app as macOS will.
 */
function signApp(app) {
  if (IDENTITY === AD_HOC) throw new Error("set LECTERN_SIGN_IDENTITY to the Developer ID Application identity");
  if (!app || !existsSync(join(app, "Contents", "MacOS"))) throw new Error(`not an app: ${app}`);
  for (const tool of TOOLS) {
    if (tool.executable) signFolder(tool, join(app, "Contents", FOLDER_TOOLS, tool.program));
    else sign(join(app, "Contents", "MacOS", tool.program), ["--entitlements", ENTITLEMENTS]);
  }
  sign(app, ["--entitlements", ENTITLEMENTS]);
  run("codesign", ["--verify", "--deep", "--strict", app]);
}

if (import.meta.main) {
  if (process.argv[2] === "sign") signApp(process.argv[3]);
  else main();
}

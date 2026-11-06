// Builds or downloads the tools bundled with the app, as pinned in tools.json, into
// app/src-tauri/binaries/<program>-<target> (or the folder binaries/<program>, for a tool
// shipped as a folder of files), with their licences in binaries/licenses and the release
// build's config in binaries/release.conf.json.
// Run: node app/sidecars/build.mjs. Sources are kept in ~/Library/Caches/Lectern/sidecars.
//
// Nothing is used unchecked: the yt-dlp release file must match the SHA-256 pinned here and
// the one in its release's checksum list, whose signature must be by the pinned key; ffmpeg
// and whisper.cpp are built from the pinned commit. Each program and library may link only
// to the system's own libraries (or, in a folder tool, to the folder's own) and must run on
// the pinned macOS version.
//
// Tauri signs the app and each single-file tool. A folder tool (yt-dlp) is signed here,
// every program and library in it, and bundled so that Tauri leaves those signatures as
// they are. With a Developer ID, nothing is signed with library validation off; an ad hoc
// build turns it off for the folder tool's program alone (see AD_HOC_ENTITLEMENTS).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync,
  readFileSync, readSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** This folder, app/sidecars. */
const HERE = dirname(fileURLToPath(import.meta.url));
/** What to build: tools.json. */
const PINS = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8"));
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
/** Where sources and downloads are kept between runs. */
const CACHE = join(homedir(), "Library", "Caches", "Lectern", "sidecars");
/** Libraries a bundled tool may link to: only the system's own. */
const SYSTEM_LIBRARY = /^\s*(\/usr\/lib\/|\/System\/Library\/)/;
/** A library a folder tool names relative to itself, for example `@rpath/libssl.3.dylib`. */
const RELATIVE_LIBRARY = /^\s*@(?:rpath|loader_path|executable_path)\/(\S+)/;
/** Where the bundle keeps a folder tool, as a folder named after it (see system/tools.rs). */
const FOLDER_TOOLS = "Resources";
/** A framework's version folder inside a folder tool, which is signed as one bundle. */
const FRAMEWORK_VERSION = /^.*\.framework\/Versions\/[^/]+(?=\/)/;
/** The first four bytes of a Mach-O file, as hex: 32 and 64-bit, then universal. */
const MACH_O = new Set(["cefaedfe", "cffaedfe", "cafebabe", "cafebabf"]);
/** How many bytes `MACH_O` looks at. */
const MAGIC_LENGTH = 4;
/** One entry of `zipinfo`'s listing: its mode, its unpacked size and its name. */
const ZIP_ENTRY = /^(\S{10})\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s(.+)$/;
/** The line of `zipinfo`'s listing that counts the entries. */
const ZIP_COUNT = /number of entries: (\d+)/;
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

/** Runs `program` with `args`, showing its output, and stops on failure. */
function run(program, args, options = {}) {
  execFileSync(program, args, { stdio: "inherit", ...options });
}

/** Runs `program` with `args` and returns its output as text. */
function output(program, args, options = {}) {
  return execFileSync(program, args, { encoding: "utf8", ...options });
}

/** The SHA-256 of `file`, in lower case hex. */
function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** Downloads `url` into `file` (curl follows redirects and fails on an error status). */
function download(url, file) {
  run("curl", ["-sSfL", "--proto", "=https", "-o", file, url]);
}

/** A checkout of `repository` at exactly `commit`, in the cache. */
function checkout(tool) {
  const dir = join(CACHE, tool.program);
  if (!existsSync(dir)) {
    run("git", ["clone", "--quiet", "--no-checkout", tool.repository, dir]);
  }
  run("git", ["-C", dir, "fetch", "--quiet", "origin", tool.commit]);
  run("git", ["-C", dir, "checkout", "--quiet", "--force", tool.commit]);
  const head = output("git", ["-C", dir, "rev-parse", "HEAD"]).trim();
  if (head !== tool.commit) throw new Error(`${tool.program}: checked out ${head}, not ${tool.commit}`);
  return dir;
}

/** The flags that make a build run on the pinned macOS version. */
function minimumFlag() {
  return `-mmacosx-version-min=${PINS.macosMin}`;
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
    const gpg = (args) => output("gpg", ["--homedir", home, "--batch", ...args], { env: { ...process.env, LC_ALL: "C" } });
    gpg(["--import", key]);
    const status = gpg(["--status-fd", "1", "--verify", signature, sums]);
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

/** ffmpeg: configured with only the pieces Lectern uses (an LGPL build), then built. */
function configure(tool) {
  const dir = checkout(tool);
  const flags = minimumFlag();
  run("./configure", [...tool.options, `--extra-cflags=${flags}`, `--extra-ldflags=${flags}`], { cwd: dir });
  run("make", ["-j8"], { cwd: dir });
  return { file: join(dir, tool.output), license: join(dir, tool.license.file) };
}

/** whisper.cpp: one program with every library built in. */
function cmake(tool) {
  const dir = checkout(tool);
  const build = join(dir, "build");
  rmSync(build, { recursive: true, force: true });
  run("cmake", ["-S", dir, "-B", build, ...tool.options, `-DCMAKE_OSX_DEPLOYMENT_TARGET=${PINS.macosMin}`]);
  run("cmake", ["--build", build, "--target", tool.target, "-j8"]);
  return { file: join(dir, tool.output), license: join(dir, tool.license.file) };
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

/** Whether `file` is a Mach-O program or library (a link is not). */
function isMachO(file) {
  if (!lstatSync(file).isFile()) return false;
  const magic = Buffer.alloc(MAGIC_LENGTH);
  const fd = openSync(file, "r");
  try {
    readSync(fd, magic, 0, MAGIC_LENGTH, 0);
  } finally {
    closeSync(fd);
  }
  return MACH_O.has(magic.toString("hex"));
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
 * Fails unless `archive` is still the pinned file and unpacks only inside its folder: no
 * absolute name or `..`, nothing but plain files and folders (`relink` makes the links),
 * and no more than the pinned size in all.
 */
function checkArchive(tool, archive) {
  const actual = sha256(archive);
  if (actual !== tool.sha256) throw new Error(`${tool.program}: SHA-256 ${actual}, pinned ${tool.sha256}`);
  const listing = output("zipinfo", [archive]);
  const listed = listing.split("\n").map((line) => line.match(ZIP_ENTRY)).filter(Boolean);
  if (String(listed.length) !== listing.match(ZIP_COUNT)?.[1]) {
    throw new Error(`${tool.program}: could not read every entry of the archive`);
  }
  let total = 0;
  for (const [, mode, size, name] of listed) {
    if (name.startsWith("/") || name.split("/").includes("..")) {
      throw new Error(`${tool.program}: ${name} would unpack outside its folder`);
    }
    if (!/^[-d]/.test(mode)) throw new Error(`${tool.program}: ${name} is not a plain file or folder`);
    total += Number(size);
  }
  if (total > tool.unpackedSize) {
    throw new Error(`${tool.program}: unpacks to ${total} bytes, pinned ${tool.unpackedSize}`);
  }
}

/** Unpacks the folder tool `archive` into `folder`, its program named after the tool. */
function unpack(tool, archive, folder) {
  checkArchive(tool, archive);
  rmSync(folder, { recursive: true, force: true });
  run("ditto", ["-x", "-k", archive, folder]);
  renameSync(join(folder, tool.executable), join(folder, tool.program));
  for (const [path, link] of tool.links ?? []) relink(join(folder, path), link);
}

/**
 * Signs every program and library in the folder tool at `folder`, inside out: each library
 * alone, each framework version as one bundle, then the tool's program. Then checks each
 * signature where it lies, as macOS will.
 */
function signFolder(tool, folder) {
  const machO = entries(folder).filter((file) => file !== tool.program && isMachO(join(folder, file)));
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
const MAKE = { release, configure, cmake };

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
 * Fails unless `binary` links only to system libraries (or those `isOwn` accepts) and runs
 * on the pinned macOS. A universal binary lists each architecture under a header line
 * ending with `:`.
 */
function check(program, binary, isOwn = () => false) {
  const libraries = output("otool", ["-L", binary]).split("\n").filter((l) => l.trim() && !l.trim().endsWith(":"));
  const foreign = libraries.filter((l) => !SYSTEM_LIBRARY.test(l) && !isOwn(l));
  if (foreign.length) throw new Error(`${program} links to libraries outside the system:\n${foreign.join("\n")}`);
  const minimums = [...output("otool", ["-l", binary]).matchAll(/minos (\S+)/g)].map((m) => m[1]);
  const tooNew = minimums.filter((v) => compareVersions(v, PINS.macosMin) > 0);
  if (!minimums.length || tooNew.length) {
    throw new Error(`${program} needs macOS ${minimums.join(", ") || "(unknown)"}; the app supports ${PINS.macosMin}`);
  }
}

/**
 * The licence a tool's release file comes under as a whole, when it differs from the
 * project's own (yt-dlp_macos bundles GPLv3+ code): downloaded, then checked against its pin.
 */
function combinedLicense(tool) {
  const file = join(CACHE, `${tool.program}-${tool.combinedLicense.name}`);
  download(tool.combinedLicense.url, file);
  const actual = sha256(file);
  if (actual !== tool.combinedLicense.sha256) {
    throw new Error(`${tool.program}: ${tool.combinedLicense.name} has SHA-256 ${actual}, pinned ${tool.combinedLicense.sha256}`);
  }
  return file;
}

/** Puts the single-file tool `file` in OUT, checked; Tauri signs it. Returns its SHA-256. */
function installFile(tool, file) {
  const target = join(OUT, `${tool.program}-${PINS.target}`);
  copyFileSync(file, target);
  chmodSync(target, 0o755);
  check(tool.program, target);
  return sha256(target);
}

/**
 * Puts the folder tool `archive` in OUT, unpacked, each program and library in it checked,
 * then signed. Returns the archive's SHA-256 (the pinned one).
 */
function installFolder(tool, archive) {
  const folder = join(OUT, tool.program);
  unpack(tool, archive, folder);
  const files = entries(folder);
  const isOwn = (line) => {
    const name = line.match(RELATIVE_LIBRARY)?.[1];
    return Boolean(name) && files.some((file) => file === name || file.endsWith(`/${name}`));
  };
  for (const file of files.filter((f) => isMachO(join(folder, f)))) {
    check(`${tool.program} (${file})`, join(folder, file), isOwn);
  }
  signFolder(tool, folder);
  return sha256(archive);
}

/** Where the source of each tool is, as its licence asks (LGPL for ffmpeg, GPL for yt-dlp). */
const SOURCES = PINS.tools
  .filter((t) => t.repository || t.source)
  .map((t) =>
    t.source
      ? `${t.program} source: ${t.source}\n`
      : `${t.program} source: ${t.repository} at ${t.commit}${t.options ? `, built with ${t.options.join(" ")}` : ""}\n`,
  )
  .join("");

mkdirSync(join(OUT, "licenses"), { recursive: true });
const made = [];
for (const tool of PINS.tools) {
  const { file, license } = MAKE[tool.kind](tool);
  // The hash of the tool as made, before any signature: for yt-dlp, the pinned one.
  const hash = tool.executable ? installFolder(tool, file) : installFile(tool, file);
  copyFileSync(license, join(OUT, "licenses", `${tool.program}-${tool.license.name}`));
  if (tool.combinedLicense) {
    copyFileSync(combinedLicense(tool), join(OUT, "licenses", `${tool.program}-${tool.combinedLicense.name}`));
  }
  made.push(`${tool.program} ${tool.version}: ${hash}`);
}
writeFileSync(join(OUT, "licenses", "VERSIONS.txt"), `${made.join("\n")}\n${SOURCES}`);
/** The tools shipped as a folder, signed above, which Tauri must not sign again. */
const FOLDERS = PINS.tools.filter((t) => t.executable);
// The release build's config, merged by `tauri build --config`: the tools and their
// licences are bundled only there, so a plain `cargo build` never needs them.
const releaseConfig = {
  bundle: {
    // Tauri signs each of these again, with ENTITLEMENTS.
    externalBin: PINS.tools.filter((t) => !t.executable).map((t) => `binaries/${t.program}`),
    resources: { "binaries/licenses/": "licenses/" },
    // The app and the tools above are signed by IDENTITY with the hardened runtime, which
    // notarization needs, and the entitlements in Entitlements.plist (none: library
    // validation stays on). `files` are copied as they are, keeping the signature made above.
    macOS: {
      signingIdentity: IDENTITY,
      hardenedRuntime: true,
      entitlements: ENTITLEMENTS,
      files: Object.fromEntries(FOLDERS.map((t) => [`${FOLDER_TOOLS}/${t.program}`, `binaries/${t.program}`])),
    },
    // Only for a manual `npm run dmg` with TAURI_SIGNING_PRIVATE_KEY set: the build then also
    // makes a signed update archive. A release never does this: scripts/release-macos.sh builds
    // without the key and signs the archive in a step of its own (docs/RELEASING.md).
    createUpdaterArtifacts: Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY),
  },
};
writeFileSync(join(OUT, "release.conf.json"), `${JSON.stringify(releaseConfig, null, 2)}\n`);
console.log(made.join("\n"));

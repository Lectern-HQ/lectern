// Builds or downloads the tools bundled with the app, as pinned in tools.json, into
// app/src-tauri/binaries/<program>-<target>, with their licences in binaries/licenses and
// the release build's config in binaries/release.conf.json.
// Run: node app/sidecars/build.mjs. Sources are kept in ~/Library/Caches/Lectern/sidecars.
//
// Nothing is used unchecked: the yt-dlp binary must match the SHA-256 pinned here and the
// one in its release's checksum list, whose signature must be by the pinned key; ffmpeg
// and whisper.cpp are built from the pinned commit. Each result may link only to the
// system's own libraries and must run on the pinned macOS version.
//
// Tauri signs the app and the tools it bundles with one entitlements file. A tool that
// names its own in tools.json is signed here instead, and bundled so that Tauri leaves its
// signature as it is.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** This folder, app/sidecars. */
const HERE = dirname(fileURLToPath(import.meta.url));
/** What to build: tools.json. */
const PINS = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8"));
/** The Tauri project, where the entitlements files are. */
const TAURI = join(HERE, "..", "src-tauri");
/** Where Tauri takes the bundled tools from. */
const OUT = join(TAURI, "binaries");
/** The entitlements Tauri signs the app and the other tools with (see the file for why). */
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

/** yt-dlp: the release binary, after checking its checksum list's signature and checksums. */
function release(tool) {
  const dir = join(CACHE, tool.program, tool.version);
  mkdirSync(dir, { recursive: true });
  const binary = join(dir, "binary");
  const sums = join(dir, "sums");
  const signature = join(dir, "sums.sig");
  const key = join(dir, "key");
  download(tool.url, binary);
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
  const actual = sha256(binary);
  if (actual !== tool.sha256 || listed !== tool.sha256) {
    throw new Error(`${tool.program}: SHA-256 ${actual}, signed list ${listed}, pinned ${tool.sha256}`);
  }
  const license = join(dir, tool.license.name);
  download(tool.license.url, license);
  return { binary, license };
}

/** ffmpeg: configured with only the pieces Lectern uses (an LGPL build), then built. */
function configure(tool) {
  const dir = checkout(tool);
  const flags = minimumFlag();
  run("./configure", [...tool.options, `--extra-cflags=${flags}`, `--extra-ldflags=${flags}`], { cwd: dir });
  run("make", ["-j8"], { cwd: dir });
  return { binary: join(dir, tool.output), license: join(dir, tool.license.file) };
}

/** whisper.cpp: one program with every library built in. */
function cmake(tool) {
  const dir = checkout(tool);
  const build = join(dir, "build");
  rmSync(build, { recursive: true, force: true });
  run("cmake", ["-S", dir, "-B", build, ...tool.options, `-DCMAKE_OSX_DEPLOYMENT_TARGET=${PINS.macosMin}`]);
  run("cmake", ["--build", build, "--target", tool.target, "-j8"]);
  return { binary: join(dir, tool.output), license: join(dir, tool.license.file) };
}

/**
 * Signs `binary` as Tauri signs the others: with IDENTITY and the hardened runtime, plus the
 * secure time stamp notarization needs (ad hoc signing has none), and with `entitlements`.
 */
function sign(binary, program, entitlements) {
  const timestamp = IDENTITY === AD_HOC ? [] : ["--timestamp"];
  run("codesign", [
    "--force", "--sign", IDENTITY, "--options", "runtime", ...timestamp,
    "--identifier", program, "--entitlements", entitlements, binary,
  ]);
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
 * Fails unless `binary` links only to system libraries and runs on the pinned macOS. A
 * universal binary lists each architecture under a header line ending with `:`.
 */
function check(program, binary) {
  const libraries = output("otool", ["-L", binary]).split("\n").filter((l) => l.trim() && !l.trim().endsWith(":"));
  const foreign = libraries.filter((l) => !SYSTEM_LIBRARY.test(l));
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
  const { binary, license } = MAKE[tool.kind](tool);
  const target = join(OUT, `${tool.program}-${PINS.target}`);
  copyFileSync(binary, target);
  chmodSync(target, 0o755);
  check(tool.program, target);
  copyFileSync(license, join(OUT, "licenses", `${tool.program}-${tool.license.name}`));
  if (tool.combinedLicense) {
    copyFileSync(combinedLicense(tool), join(OUT, "licenses", `${tool.program}-${tool.combinedLicense.name}`));
  }
  // The hash of the tool as made, before any signature: for yt-dlp, the pinned one.
  made.push(`${tool.program} ${tool.version}: ${sha256(target)}`);
  if (tool.entitlements) sign(target, tool.program, join(TAURI, tool.entitlements));
}
writeFileSync(join(OUT, "licenses", "VERSIONS.txt"), `${made.join("\n")}\n${SOURCES}`);
/** The tools signed above with their own entitlements, which Tauri must not sign again. */
const SIGNED_HERE = PINS.tools.filter((t) => t.entitlements);
// The release build's config, merged by `tauri build --config`: the tools and their
// licences are bundled only there, so a plain `cargo build` never needs them.
const releaseConfig = {
  bundle: {
    // Tauri signs each of these again, with ENTITLEMENTS.
    externalBin: PINS.tools.filter((t) => !t.entitlements).map((t) => `binaries/${t.program}`),
    resources: { "binaries/licenses/": "licenses/" },
    // The app and the tools above are signed by IDENTITY with the hardened runtime, which
    // notarization needs, and the entitlements in Entitlements.plist (none: library
    // validation stays on). `files` are copied as they are, keeping the signature made above.
    macOS: {
      signingIdentity: IDENTITY,
      hardenedRuntime: true,
      entitlements: ENTITLEMENTS,
      files: Object.fromEntries(
        SIGNED_HERE.map((t) => [`MacOS/${t.program}`, `binaries/${t.program}-${PINS.target}`]),
      ),
    },
    // Only for a manual `npm run dmg` with TAURI_SIGNING_PRIVATE_KEY set: the build then also
    // makes a signed update archive. A release never does this: scripts/release-macos.sh builds
    // without the key and signs the archive in a step of its own (docs/RELEASING.md).
    createUpdaterArtifacts: Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY),
  },
};
writeFileSync(join(OUT, "release.conf.json"), `${JSON.stringify(releaseConfig, null, 2)}\n`);
console.log(made.join("\n"));

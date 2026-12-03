// Measures whisper.cpp's speed and accuracy on public French speech, for the model and thread
// count each system uses (#349, docs/decisions/0011-windows-transcription-speed.md):
//   node scripts/whisper-bench.mjs <whisper-cli> <work folder> <minutes> <model>@<threads>...
// for example `whisper-cli.exe bench 10 f16@4 q8_0@4`. Run by the bench job of
// .github/workflows/windows-build.yml; tested by scripts/whisper-bench.test.mjs.
//
// The speech is the start of the French dev set of FLEURS (Google, CC BY 4.0,
// https://huggingface.co/datasets/google/fleurs): read sentences from Wikipedia, each used
// once, joined into one recording of about <minutes>. Its own transcripts are the reference.
// Every download is pinned by address and SHA-256. Each run starts whisper.cpp with the app's
// arguments (steps/transcribe.rs `arguments()`), times it, and notes when the first segment
// line (output) and the first progress line (error output) arrived, to see whether either
// waits in a buffer until the end.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** How to run this script. */
const USAGE = "usage: whisper-bench.mjs <whisper-cli> <work folder> <minutes> <model>@<threads>...";
/** The app's model catalog, for the voice detection and f16 speech models it pins. */
const CATALOG = JSON.parse(readFileSync(join(import.meta.dirname, "..", "app", "src-tauri", "models.json"), "utf8"));
/** whisper.cpp's model repository at a fixed commit (the one models.json pins). */
const MODEL_BASE = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1";
/** The speech models compared, by short name: the app's f16 and two quantized copies. */
const MODELS = {
  f16: CATALOG.models.find((m) => m.role === "speech"),
  q8_0: {
    file: "ggml-large-v3-turbo-q8_0.bin",
    url: `${MODEL_BASE}/ggml-large-v3-turbo-q8_0.bin`,
    bytes: 874188075,
    sha256: "317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1",
  },
  q5_0: {
    file: "ggml-large-v3-turbo-q5_0.bin",
    url: `${MODEL_BASE}/ggml-large-v3-turbo-q5_0.bin`,
    bytes: 574041195,
    sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
  },
};
/** The voice detection model the app uses. */
const VAD = CATALOG.models.find((m) => m.role === "voiceDetection");
/** FLEURS at a fixed commit. */
const FLEURS = "https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/fr_fr";
/** The French dev set's recordings (16 kHz mono, 32-bit float WAV) and transcripts. */
const SPEECH = {
  audio: { file: "fleurs-fr-dev.tar.gz", url: `${FLEURS}/audio/dev.tar.gz`, bytes: 142638560, sha256: "f2f065dec3b02212e27151c51162d2213df55d0a8efc6b88e36992673ddf66e6" },
  transcripts: { file: "fleurs-fr-dev.tsv", url: `${FLEURS}/dev.tsv`, bytes: 180518, sha256: "3e0b792358c1cb4a426fe1c18fc1571d5406b390d738a2ed1bfd3c8b9d28de44" },
};
/** The sample rate whisper.cpp reads, and FLEURS records at. */
const SAMPLE_RATE = 16000;
/** A WAV file's header before its samples, as written by `joinWav`. */
const WAV_HEADER = 44;
/** A segment line whisper.cpp prints: `[00:00:01.000 --> 00:00:04.000]  text`. */
const SEGMENT_LINE = /^\s*\[\d\d:\d\d:\d\d\.\d+ --> /;
/** How much of a segment line the log shows. */
const LOG_WIDTH = 60;
/** A progress line whisper.cpp prints with `--print-progress`. */
const PROGRESS_LINE = /progress =\s*\d+%/;

/** `text` as words for the error rate: lower case, apostrophes kept, other punctuation dropped. */
export function words(text) {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .split(" ")
    .filter(Boolean);
}

/** The word error rate of `heard` against `said` (word lists), in percent. */
export function wordErrorRate(said, heard) {
  let previous = Array.from({ length: heard.length + 1 }, (_, i) => i);
  for (let i = 1; i <= said.length; i++) {
    const row = [i];
    for (let j = 1; j <= heard.length; j++) {
      const swap = previous[j - 1] + (said[i - 1] === heard[j - 1] ? 0 : 1);
      row.push(Math.min(swap, previous[j] + 1, row[j - 1] + 1));
    }
    previous = row;
  }
  return (100 * previous[heard.length]) / said.length;
}

/**
 * The FLEURS transcript lines (`id, file, text, normalized text, ..., samples, gender`) to
 * use: each sentence once, in the file's order, until they last `seconds`.
 */
export function pickClips(tsv, seconds) {
  const seen = new Set();
  const picked = [];
  let samples = 0;
  for (const line of tsv.split("\n").filter(Boolean)) {
    const [, file, text, , , count] = line.split("\t");
    if (seen.has(text)) continue;
    if (samples >= seconds * SAMPLE_RATE) break;
    seen.add(text);
    picked.push({ file, text });
    samples += Number(count);
  }
  return picked;
}

/** The samples of a 16 kHz mono WAV file's bytes, as 16-bit integers (from 16-bit or float). */
export function wavSamples(bytes) {
  let format;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = bytes.toString("latin1", at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const body = bytes.subarray(at + 8, at + 8 + size);
    if (id === "fmt ") format = { code: body.readUInt16LE(0), channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    if (id === "data") return toInt16(body, format);
    at += 8 + size + (size % 2);
  }
  throw new Error("no samples in the WAV file");
}

/** `data` in `format` (16-bit or 32-bit float, 16 kHz mono) as 16-bit samples. */
function toInt16(data, format) {
  if (!format || format.channels !== 1 || format.rate !== SAMPLE_RATE) throw new Error("not 16 kHz mono");
  if (format.code === 1 && format.bits === 16) return new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  if (format.code !== 3 || format.bits !== 32) throw new Error(`unsupported WAV format ${format.code}/${format.bits}`);
  const out = new Int16Array(data.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, data.readFloatLE(i * 4))) * 32767);
  return out;
}

/** One 16 kHz mono 16-bit WAV file's bytes holding `clips` (sample arrays) one after another. */
export function joinWav(clips) {
  const length = clips.reduce((sum, c) => sum + c.length, 0);
  const out = Buffer.alloc(WAV_HEADER + length * 2);
  out.write("RIFF", 0, "latin1");
  out.writeUInt32LE(WAV_HEADER - 8 + length * 2, 4);
  out.write("WAVEfmt ", 8, "latin1");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SAMPLE_RATE, 24);
  out.writeUInt32LE(SAMPLE_RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "latin1");
  out.writeUInt32LE(length * 2, 40);
  let at = WAV_HEADER;
  for (const clip of clips) for (const sample of clip) at = out.writeInt16LE(sample, at);
  return out;
}

/** The arguments the app gives whisper.cpp (steps/transcribe.rs `arguments()`), with `threads`. */
export function whisperArguments({ model, vad, wav, outBase, threads }) {
  return [
    "--model", model, "--file", wav, "--language", "fr", "--vad", "--vad-model", vad,
    "--max-context", "0", "--suppress-nst", "--print-progress", "--output-json",
    "--output-file", outBase, "--threads", String(threads),
  ];
}

/** The SHA-256 of the file at `path`, in lower case hex, read in pieces. */
async function sha256(path) {
  const hash = createHash("sha256");
  for await (const piece of createReadStream(path)) hash.update(piece);
  return hash.digest("hex");
}

/** Downloads `pin` into `dir` unless it is there already, and checks its size and SHA-256. */
async function fetchPinned(pin, dir) {
  const path = join(dir, pin.file);
  if (!existsSync(path)) {
    execFileSync("curl", ["-sSfL", "--proto", "=https", "--retry", "3", "-o", `${path}.part`, pin.url], { stdio: "inherit" });
    renameSync(`${path}.part`, path);
  }
  const got = await sha256(path);
  if (got !== pin.sha256 || statSync(path).size !== pin.bytes) throw new Error(`${pin.file}: SHA-256 ${got} is not the pinned one`);
  return path;
}

/** Builds the recording in `dir` from FLEURS: its WAV file, its reference words and its length in seconds. */
async function prepareSpeech(dir, minutes) {
  const tar = await fetchPinned(SPEECH.audio, dir);
  const tsv = readFileSync(await fetchPinned(SPEECH.transcripts, dir), "utf8");
  if (!existsSync(join(dir, "dev"))) execFileSync("tar", ["-xzf", SPEECH.audio.file], { cwd: dir, stdio: "inherit" });
  const clips = pickClips(tsv, minutes * 60);
  const samples = clips.map((c) => wavSamples(readFileSync(join(dir, "dev", c.file))));
  const wav = join(dir, "speech.wav");
  writeFileSync(wav, joinWav(samples));
  const seconds = samples.reduce((sum, s) => sum + s.length, 0) / SAMPLE_RATE;
  return { wav, said: words(clips.map((c) => c.text).join(" ")), seconds, clips: clips.length };
}

/** Calls `onLine(line, ms)` for each line of `stream`, with the milliseconds since `start`. */
function timedLines(stream, start, onLine) {
  createInterface({ input: stream }).on("line", (line) => onLine(line, Date.now() - start));
}

/** Runs whisper.cpp once; returns its time, when the first lines arrived, and its system line. */
function runWhisper(program, args) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const seen = { firstSegment: null, firstProgress: null, lastProgress: null, systemInfo: "" };
    const child = spawn(program, args, { stdio: ["ignore", "pipe", "pipe"] });
    timedLines(child.stdout, start, (line, ms) => {
      if (!SEGMENT_LINE.test(line)) return;
      seen.firstSegment ??= ms;
      console.log(`${(ms / 1000).toFixed(1)} s, output: ${line.slice(0, LOG_WIDTH)}`);
    });
    timedLines(child.stderr, start, (line, ms) => {
      if (line.startsWith("system_info:")) seen.systemInfo = line;
      if (!PROGRESS_LINE.test(line)) return;
      [seen.firstProgress, seen.lastProgress] = [seen.firstProgress ?? ms, ms];
      console.log(`${(ms / 1000).toFixed(1)} s, error output: ${line}`);
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve({ ...seen, ms: Date.now() - start }) : reject(new Error(`whisper-cli ended with ${code}`))));
  });
}

/** The text whisper.cpp wrote to `<outBase>.json`, its segments joined. */
function heardText(outBase) {
  const output = JSON.parse(readFileSync(`${outBase}.json`, "utf8"));
  return output.transcription.map((s) => s.text).join(" ");
}

/** Runs `model`@`threads` on `speech` and returns its row of results. */
async function measure(program, dir, speech, run) {
  const [name, threads] = run.split("@");
  if (!MODELS[name] || !(Number(threads) > 0)) throw new Error(`not <model>@<threads>: ${run}`);
  const model = await fetchPinned(MODELS[name], dir);
  const vad = await fetchPinned(VAD, dir);
  const outBase = join(dir, `out-${name}-${threads}`);
  const timing = await runWhisper(program, whisperArguments({ model, vad, wav: speech.wav, outBase, threads }));
  const seconds = timing.ms / 1000;
  const wer = wordErrorRate(speech.said, words(heardText(outBase)));
  return { model: name, threads: Number(threads), seconds, realTime: seconds / speech.seconds, wer, ...timing };
}

/** The results as a Markdown table, with the machine and the recording above it. */
export function table(machine, speech, rows) {
  const secs = (ms) => (ms === null ? "none" : `${(ms / 1000).toFixed(1)} s`);
  const lines = [
    `Machine: ${machine}. Recording: ${(speech.seconds / 60).toFixed(1)} min (${speech.clips} FLEURS fr dev sentences, ${speech.said.length} words).`,
    "",
    "| Threads | Model | Time | Real-time factor | WER | First segment line | First progress line | Last progress line |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.threads} | ${r.model} | ${r.seconds.toFixed(1)} s | ${r.realTime.toFixed(3)} | ${r.wer.toFixed(2)}% | ${secs(r.firstSegment)} | ${secs(r.firstProgress)} | ${secs(r.lastProgress)} |`),
    "",
    ...[...new Set(rows.map((r) => r.systemInfo))].map((info) => `\`${info}\``),
  ];
  return `${lines.join("\n")}\n`;
}

/** Prepares the speech, runs every `<model>@<threads>` in `runs`, and prints the table. */
async function main([program, dir, minutes, ...runs]) {
  if (!program || !dir || !(Number(minutes) > 0) || runs.length === 0) throw new Error(USAGE);
  mkdirSync(dir, { recursive: true });
  const speech = await prepareSpeech(dir, Number(minutes));
  const machine = `${cpus()[0]?.model.trim()}, ${cpus().length} logical processors`;
  const rows = [];
  for (const run of runs) {
    rows.push(await measure(program, dir, speech, run));
    // Written after each run, so a run cut short by the job's time limit keeps the others.
    writeFileSync(join(dir, "results.json"), JSON.stringify({ machine, seconds: speech.seconds, words: speech.said.length, rows }, null, 2));
    console.log(table(machine, speech, rows));
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table(machine, speech, rows));
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

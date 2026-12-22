// Tests for scripts/whisper-bench.mjs, run by scripts/check.sh with `node --test`: the word
// error rate, the words it compares, the sentences picked and the WAV file they make.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { joinWav, pickClips, table, wavSamples, whisperArguments, wordErrorRate, words } from "./whisper-bench.mjs";

test("words are compared in lower case, with apostrophes and without punctuation", () => {
  assert.deepEqual(words("L’Amazone, à 10 km de large!"), ["l'amazone", "à", "10", "km", "de", "large"]);
  assert.deepEqual(words("  sous-culture.  "), ["sous", "culture"]);
});

test("the word error rate counts swapped, missing and extra words against the reference", () => {
  const said = words("le fleuve le plus large");
  assert.equal(wordErrorRate(said, said), 0);
  assert.equal(wordErrorRate(said, words("le fleuve plus large")), 20, "one missing");
  assert.equal(wordErrorRate(said, words("le fleuve le plus grand")), 20, "one swapped");
  assert.equal(wordErrorRate(said, words("le fleuve le plus large du monde")), 40, "two extra");
});

test("each sentence is picked once, in order, until the length is reached", () => {
  const line = (file, text, samples) => ["1", file, text, "norm", "chars", String(samples), "MALE"].join("\t");
  const tsv = [line("a.wav", "Un.", 16000), line("b.wav", "Un.", 16000), line("c.wav", "Deux.", 32000), line("d.wav", "Trois.", 16000)].join("\n");
  assert.deepEqual(pickClips(`${tsv}\n`, 2), [{ file: "a.wav", text: "Un." }, { file: "c.wav", text: "Deux." }]);
  assert.equal(pickClips(tsv, 10).length, 3);
});

/** A 16 kHz mono WAV file with `body` as its samples in `code`/`bits`, and an extra chunk. */
function wav(code, bits, body) {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(code, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(16000, 4);
  fmt.writeUInt16LE(bits, 14);
  const chunk = (id, data) => Buffer.concat([Buffer.from(id, "latin1"), Buffer.from(new Uint32Array([data.length]).buffer), data]);
  return Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE", "latin1"), chunk("fmt ", fmt), chunk("fact", Buffer.alloc(4)), chunk("data", body)]);
}

test("float and 16-bit recordings are read as 16-bit samples and joined into one WAV file", () => {
  const floats = Buffer.from(new Float32Array([0, 0.5, -1, 2]).buffer);
  assert.deepEqual([...wavSamples(wav(3, 32, floats))], [0, 16384, -32767, 32767]);
  const ints = Buffer.from(new Int16Array([7, -7]).buffer);
  assert.deepEqual([...wavSamples(wav(1, 16, ints))], [7, -7]);
  const joined = joinWav([new Int16Array([1, 2]), new Int16Array([3])]);
  assert.equal(joined.length, 44 + 6);
  assert.deepEqual([...wavSamples(joined)], [1, 2, 3]);
  assert.throws(() => wavSamples(wav(1, 8, Buffer.alloc(2))), /unsupported/);
  assert.throws(() => wavSamples(Buffer.from("RIFF\0\0\0\0WAVE", "latin1")), /no samples/);
});

test("whisper.cpp gets the app's arguments with the thread count", () => {
  const args = whisperArguments({ model: "m.bin", vad: "v.bin", wav: "s.wav", outBase: "out", threads: 6 });
  const at = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(at("--model"), "m.bin");
  assert.equal(at("--vad-model"), "v.bin");
  assert.equal(at("--max-context"), "0");
  assert.equal(at("--threads"), "6");
  assert.ok(args.includes("--print-progress"));
});

test("the table has one row per run, with when the lines arrived", () => {
  const speech = { seconds: 600, clips: 56, said: ["a", "b"] };
  const row = { threads: 2, model: "q8_0", seconds: 300, realTime: 0.5, wer: 11.5, firstSegment: 12000, firstProgress: null, lastProgress: 300000, systemInfo: "system_info: AVX2 = 1" };
  const text = table("CPU, 2 logical processors", speech, [row]);
  assert.match(text, /10\.0 min \(56 FLEURS/);
  assert.match(text, /\| 2 \| q8_0 \| 300\.0 s \| 0\.500 \| 11\.50% \| 12\.0 s \| none \| 300\.0 s \|/);
  assert.match(text, /`system_info: AVX2 = 1`/);
});

test("the script refuses to run without its arguments", () => {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, "whisper-bench.mjs")], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /usage/);
});

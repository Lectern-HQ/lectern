# 14. Transcription speed on Windows: one thread per core, same model

Status: accepted, 2026-12-04.

## Context

When this was measured, whisper.cpp ran on the processor only on Windows. Since then [decision 13](0013-gpu-on-windows.md)
adds the graphics chip through Vulkan; the processor still does the work on computers without a
usable chip, after the CPU fallback, and for the voice detection. Luca's first Windows test (i9-9900K, 8 cores,
16 threads) was very slow and showed "Running" with no percent (#349). The target is the average
student laptop, 4 to 8 cores. Accuracy must not get worse.

What was found:

- **Instruction sets.** The Windows whisper.cpp build already uses AVX2, FMA, F16C and BMI2.
  ggml turns them on by default when `GGML_NATIVE` is off and the build is not cross-compiled.
  The CMake log says `ggml-cpu: -msse4.2;-mf16c;-mfma;-mbmi2;-mavx;-mavx2`, and the built
  `whisper-cli` prints `AVX2 = 1 | F16C = 1 | FMA = 1 | BMI2 = 1`. `tools.json` needed no change.
- **Threads.** Given no `--threads`, whisper.cpp uses `min(4, logical processors)`. On a 6 or
  8 core laptop that leaves half the cores idle.
- **Progress.** The pipes are not the problem on Windows. On the Windows runner, segment lines
  (output) and percent lines (error output) reached the reader as whisper.cpp printed them,
  accents intact. The silent part is before the first segment: whisper.cpp first runs its voice
  detection over the whole recording, and that reports nothing. Its voice detection always uses
  4 threads (`whisper_vad_default_context_params` at the pinned commit, with no option to change
  it). On the runner's 2 logical processors it crawled: about 4.9 hours for 5 minutes of speech,
  in every run, whatever the model or thread count. That cannot happen on a computer with 4 or
  more logical processors, so it does not explain the i9's missing percent, which was not
  reproduced.

Measured with `scripts/whisper-bench.mjs`: the start of the French dev set of FLEURS (Google,
CC BY 4.0, https://huggingface.co/datasets/google/fleurs), read sentences each used once, with
its own transcripts as the reference. Words are compared in lower case without punctuation.
Numbers written as digits by one side and as words by the other count as errors for every model
alike, so the comparison rests on the difference between models.

| Machine | Audio | Threads | Model | Time | Real-time factor | WER |
| --- | --- | --- | --- | --- | --- | --- |
| Windows runner, AMD EPYC 9V74, 1 core / 2 logical | 5.0 min (697 words) | 1 | f16 | 17,826 s: 17,502 s before the first segment, then 324 s | 58.9 (1.07 after the first segment) | 13.34% |
| Windows runner, AMD EPYC 9V74, 1 core / 2 logical | 5.0 min (697 words) | 2 | q8_0 | 17,912 s: 17,557 s before the first segment, then 355 s | 59.2 (1.17 after the first segment) | 14.20% |
| Windows runner, same | 5.0 min | 2 | f16 | stopped at the 5 h job limit, still in voice detection | | |
| Windows runner, same | 5.0 min | 2 | q5_0 | stopped at the 5 h job limit, still in voice detection | | |
| Mac M1 Pro, Metal | 10.0 min | 4 | f16 | 27.3 s and 34.4 s | 0.045 to 0.057 | 11.71% |
| Mac M1 Pro, Metal | 10.0 min | 10 | f16 | 26.6 s and 30.5 s | 0.044 to 0.051 | 11.71% |
| Mac M1 Pro, processor only (`-ng`) | 2.2 min | 4 | f16 | 21.0 s | 0.158 | 10.65% |
| Mac M1 Pro, processor only (`-ng`) | 2.2 min | 8 | f16 | 14.0 s | 0.106 | 10.65% |

"Before the first segment" is model loading, voice detection and the first 30 seconds of decoding.
The thread count does not change the words: f16 gave the same WER at 4, 8 and 10 threads on the
Mac. A second processor-only run on the Mac was disturbed by other work on the machine and is
left out.

## Decision

- **Threads.** On Windows, whisper.cpp gets `--threads` set to the number of physical cores,
  never fewer than its own default of `min(4, logical processors)`: 8 on an 8 core, 16 thread
  laptop, 6 on 6 cores, 4 on 4 cores (as before), 4 on 2 cores with 4 threads (as before). No
  computer gets fewer threads than it had. The rule is `threads` in `steps/transcribe.rs`. The
  cores come from Windows (`GetLogicalProcessorInformation`, in `system/cores.rs`), not from
  `available_parallelism`, which counts the two threads of each core.
- **macOS keeps whisper.cpp's default.** Metal does the work there, and 10 threads measured the
  same as 4.
- **The speech model stays f16 large-v3-turbo on every system.** q8_0 scored 0.86 points worse
  than f16 on the Windows runner, over the 0.5 point limit, so `models.json` is unchanged.

## Consequences

- An 8 core laptop transcribes with twice the threads it had. The only measurement of the gain is
  the Mac's processor-only run, about 1.5 times faster with 8 threads than with 4. That is ARM
  rather than x86, and the runner cannot show it: it has 2 logical processors, where the old
  default and the new rule both give 2.
- Laptops with performance and efficiency cores (Intel 12th generation and later) count every
  core, slow ones included. If those turn out slower than with 4 threads, count only the
  performance cores.
- The model decision rests on 697 words, one run per model. A longer recording on a faster
  machine could revisit it. The bench is ready for that: `windows-build.yml` started with `bench`
  on, one job per model and thread count. On the private repository's runner it takes about an
  hour per minute of speech, because of the voice detection above.
- whisper.cpp's voice detection always uses 4 threads. On fewer than 4 logical processors it
  stalls before any progress shows. A newer whisper.cpp does not help: the latest commit checked
  (1978877, 1 December 2026) still starts the voice detection with
  `whisper_vad_default_context_params()`, 4 threads, and `whisper-cli` has no option for it.
  Only a patch would (in `whisper_vad()`, `vad_ctx_params.n_threads = params.n_threads;`), so it
  is a follow-up.
- On Luca's i9 with Vulkan (#360) the percent showed after about 2 of the 5 minutes, the
  processor at about 30% and the graphics chip idle: the voice detection again. The Transcribing
  step now says "Finding speech" until the first percent, and since #361 the minutes left are
  counted from that first percent (`system/time_left.rs`), so the silent minutes do not inflate
  the first guess.

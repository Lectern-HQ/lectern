# Architecture

How the parts of Lectern fit together. The technologies are listed in [decision 3](decisions/0003-technology-stack.md); the reasons for the main choices are in [docs/decisions](decisions/README.md).

## Parts and data flow

```mermaid
flowchart LR
    subgraph computer["The student's computer"]
        ui["Interface<br/>React + TypeScript<br/>app/src"]
        rust["App core<br/>Rust, Tauri 2<br/>app/src-tauri"]
        reader["lectern-cookie-reader<br/>public Rust library"]
        browser[("Browser cookie database<br/>and its key (Keychain on macOS, DPAPI on Windows)")]
        tools["yt-dlp · ffmpeg · whisper.cpp<br/>bundled with the app"]
        work[("Private work folder<br/>emptied after each job")]
        out[("~/Documents/Lectern Transcripts<br/>.txt .srt .vtt .json")]
    end
    site["Lecture site<br/>(e.g. mediaserver.unige.ch)"]
    feed["Update feed<br/>lecternstudy.com/updates"]
    licence["Licence service<br/>licence.lecternstudy.com"]

    ui -- "start job, cancel<br/>(named commands only)" --> rust
    rust -- "job state" --> ui
    rust --> reader
    reader -- "only if turned on in Settings:<br/>reads only the site's cookies" --> browser
    rust -- "runs" --> tools
    tools -- "download with the session" --> site
    tools --> work
    rust -- "saves" --> out
    rust -. "checks for a signed update" .-> feed
    rust -. "licence id (and a random Mac id)<br/>to activate a key, free a Mac, renew a plan;<br/>the key itself for Your Macs" .-> licence
    models["Model host<br/>(huggingface.co)"]
    rust -. "first run: speech models,<br/>pinned and checked" .-> models
```

## What stays on the computer, and what is sent

- **Stays on the computer:** cookies, the browser's key, recordings, audio, transcripts, history, settings, and the links of the lectures waiting in the list. A link can hold a private access token, so waiting links are saved in a file only the user's account can read (`queue/waiting.json` in the app's data folder), never logged, and each is deleted once its lecture is done, skipped, stopped or removed; the settings keep only the last site's name. Cookies exist on disk only as a private cookie file readable only by the user, for the length of one download. The login made inside Lectern stays in Lectern's own webview store until Sign out in Settings. No browser is looked at unless the user turned on "Use a browser's login instead" ([decision 15](decisions/0015-log-in-inside-by-default.md)).
- **Goes over the network:** the lecture download itself (from the lecture site, with the student's own session), the speech models on first run (HTTPS, pinned links, checked SHA-256; nothing is sent but the request), update checks, activating a key on this Mac once when it is entered or opened from a `lectern://` link and the user says Activate (or once at start for a key saved before activation existed) and freeing the Mac when it is removed, which send the licence id and a random machine id (a key works on up to 3 Macs), renewing a plan near its end, which sends only the licence id, and Your computers in Settings, which sends the saved key itself (as the website's Your Macs page does) to list the key's Macs and free another one, all to licence.lecternstudy.com ([decision 6](decisions/0006-no-backend.md), [decision 8](decisions/0008-pricing.md)). A licence key is checked on the computer, against the public key built into the app; checking it sends nothing. There is no Lectern server that receives lectures, cookies or transcripts.

## One job, step by step

1. **Login:** the core reads the login made inside Lectern from its own webview store, for the lecture's link only (`in_app_login.rs`), and no browser is looked at. Without one, the failure offers to log in inside Lectern. Only if the user turned on "Use a browser's login instead" does the core first look, without decrypting anything, which browsers have a login for the lecture's site, take the chosen browser's profile, then ask the operating system for that browser's key (on macOS the Keychain may show a dialog) and read only that site's cookies. When reading it fails (the Keychain refused, Full Disk Access missing, the browser open or unreadable, no login), or the site refuses the login read from it, the job uses the login made inside Lectern if there is one, else the failure offers to log in inside. A Chromium browser on Windows is never read, whatever the setting.
2. **Download:** yt-dlp downloads the recording with a temporary private cookie file (Netscape format, the only way to hand yt-dlp a login), which is deleted as soon as yt-dlp ends.
3. **Audio:** ffmpeg makes a 16 kHz mono WAV.
4. **Silence:** ffmpeg finds silences of 30 seconds or more (the break).
5. **Transcribe:** whisper.cpp with large-v3-turbo and its voice detection, on the graphics chip when there is one (Metal on a Mac, Vulkan on Windows, decision 13). If a run that used the chip fails, it runs once more on the CPU (`--no-gpu`). Segments that start inside a silence are moved to its end.
6. **Save:** the transcript is written to the output folder, or, if that fails, to the spare one in the app's data folder, with a warning; the work folder is emptied.

The interface never runs programs or reads files ([decision 2](decisions/0002-tools-run-from-rust.md)). It adds a lecture to the list with its link and language, starts the list (below), and draws the job state Rust sends each time it changes: the lecture's title once the site gave it, where each step is and what it measured. The rules for that state (step order, one step at a time, what a cancel or a failure marks) are in Rust only.

## Several lectures, one after another

The list is the one way to transcribe: a single lecture is a list of one. `queue/` keeps the lectures and transcribes them in the order they were added, each through `run_lecture` in `commands/job.rs`. The window calls `add_to_queue(link, language, teacherAllows)`, which answers whether to start the list for it, `start_queue()`, `stop_lecture(id)`, `remove_from_queue(id)` and `clear_queue()`, and draws the one state `watch_queue` sends it each time anything changes; `cancel_job()` stops the whole list.

- **One slot:** the list holds the one job slot from its first lecture to its last, so no model download or update runs meanwhile, the computer stays awake, and a quit asks first.
- **Per lecture:** whether a plan covers it, the settings and the folders are read when it starts, and it is counted once its transcript is saved. Before the download, a file is made and removed in the output folder; if that fails, the list pauses (`folderUnusable`).
- **Skip or pause:** `queue/fate.rs` sorts every `JobFailure` kind, with no default. A reason of the lecture's own (not supported, protected, too large, too long, not found, a page yt-dlp opened but could not read) skips it into `didNotWork`; anything else, such as a lecture site that cannot be reached (`unreachable`), pauses the list on that lecture, which `start_queue()` tries again.
- **Stop:** `stop_lecture(id)` drops that lecture, with its link on disk, and goes on; the only lecture stays in memory (`didNotWork`, as `cancelled`) so the user can start it again. `cancel_job()` and a quit keep every lecture not done yet, the running one included.
- **On disk:** the waiting lectures are written whole to a new file that then takes the old one's place, in a private folder of their own; the file is deleted with the last lecture. A lecture leaves the disk as soon as its transcript is saved, before its job ends. The skipped and the done lectures are kept in memory only. A list that could not be saved is told to the window (`saveError`, or the command's refusal).
- **At start:** the saved list is read back (`reopened`) and nothing runs until `start_queue()`. A damaged list is logged without its content, deleted, and opens empty.
- **In the window:** `job/queue.ts` says what the top of the home page is about (`topOf`): the running lecture, its problem, lectures that wait, or the transcripts that are ready. The teacher's tick and the steps before a job (`job/nextStep.ts`) are the same for the first lecture and for one more. A login made from a lecture's problem is the app's, not the page's (`hooks/useProblemLogin.ts`): the list goes on after it whichever page shows, unless that problem is gone. The running lecture's measures go only to that lecture's part of the page (`hooks/useLiveJob.ts`), so the form and the lists are not drawn again for each.

## Where each part lives

| Part | Location |
| --- | --- |
| Interface (React + TypeScript), tests in `app/tests`, end-to-end tests in `app/e2e` ([TESTING.md](TESTING.md)) | `app/src`, see below |
| Rust side (Tauri), tests next to the code | `app/src-tauri/src`, see below |
| Window commands (thin) | `app/src-tauri/src/commands/` (one file per area) |
| One job at a time; the folders and date a job uses | `jobs.rs`, `places.rs` |
| The transcripts made before, for the list on the home page: the transcript files themselves, listed, opened and deleted by id | `history/`, `steps/save/stored.rs`, `job/transcript.rs` |
| A licence key opened from the website's Open in Lectern button (`lectern://activate?key=...`): read and checked by Rust, asked about in the window before it is activated, never during a job | `links.rs`, the deep-link plugin in `lib.rs` (`plugins.deep-link` in `tauri.conf.json` registers the scheme), `commands/licence.rs` |
| Quitting: ask first while work runs, stop the job, then remove the cookie files; at start, remove those an earlier run left | `quit.rs` |
| The window as each system expects: close hides it on macOS (Dock brings it back), quits on Windows; the Mac menu's own Quit; one copy of the app | `window.rs`, the single-instance plugin in `lib.rs`; a job also holds the work folder's lock (`system/work_lock.rs`), so another copy never empties the folder under it |
| The browsers whose login Lectern can read instead of the one made inside it, and the saved settings (whether it does, the browser, default language, output folder) | `browsers.rs`, `settings.rs` (a file in the app's data folder, read and written by Rust only) |
| The licence: the 3 free lectures, the key checked on the computer (Ed25519, `licence-key.public.txt`), activating a key on up to 3 Macs, renewing a key, and what the window shows | `licence/mod.rs`, `licence/key.rs`, `licence/activation.rs`, `licence/renewal.rs`, `licence/vault.rs`; Buy and Manage open the pages in `app/shared/plans.json` |
| The job: steps in order, its state as the window draws it, sending that state, and why a job stopped | `job/mod.rs`, `job/view.rs`, `job/events.rs`, `job/failure.rs` |
| Whether the processor can run the speech model (AVX2 on Intel, checked before the speech models are downloaded and again before each job) | `steps/transcribe.rs` (`check_processor`), called by `commands/models.rs` and `job/mod.rs` |
| The list of lectures transcribed one after another | `queue/` (`mod.rs` runs it, `state.rs` what the window draws, `lecture.rs` the checks on adding, `store.rs` the file, `fate.rs` skip or pause), `commands/queue.rs` |
| Keeping the computer awake while a job or the list runs (`caffeinate` on macOS, `SetThreadExecutionState` on Windows) | `system/work.rs` (`KeepAwake`) |
| One module per step | `steps/session.rs`, `download.rs`, `audio.rs` (with `audio/ffmpeg.rs`, what ffmpeg is asked and how its answer is read), `transcribe.rs`, `save/` (`formats.rs`, `reading.rs` for the reading view's paragraphs, `naming.rs`, `mod.rs` writes) |
| What the steps need from the computer | `system/process.rs` (running a tool, Cancel, `ToolError`), `tool_output.rs` (reading what a tool says: its last line, a full disk, links shortened), `tool_env.rs` (every tool starts in the work folder with only a short list of settings), `priority.rs` (every tool starts at a lower priority), `cores.rs` (the physical cores on Windows, for whisper.cpp's thread count), `tools.rs`, `models.rs`, `work.rs` (the private work folder), `work_lock.rs` (the work folder's lock while a job runs), `own_dir.rs` (making a private folder, and deleting inside the work or models folder only after checking, on the open folder, that it is a real one of the user's own), `new_file.rs` (files in the output folder and the export are created new, never through a link; replacing a file whole), `no_follow.rs` (opening a file itself, never through a link), `disk.rs` (free space, and whether a download or a WAV fits); `system/mod.rs` (where to look for tools and models) |
| Downloading the speech models on first run | `commands/models.rs` (their status, with whether to welcome someone new: `settings::was_welcomed`, and why this computer downloads none: `refusal`; `install_models`, the one way to a download, refuses for the same reason), `system/install.rs` (which models, what an interrupted download left, moving them into place), `fetch.rs` (one resumable, checked download), `http.rs` (HTTPS on its own thread) |
| Window permissions | `app/src-tauri/capabilities/default.json` |
| Cookie reader | [Lectern-HQ/lectern-cookie-reader](https://github.com/Lectern-HQ/lectern-cookie-reader), pinned in `app/src-tauri/Cargo.toml` |
| Engine comparison tools | `spikes/whisper-engine` |
| Speed and accuracy of whisper.cpp per model and thread count on public French speech (decision 14) | `scripts/whisper-bench.mjs`, run on the Windows runner by `windows-build.yml` started with `bench` on |

## Interface layout (`app/src`)

Rust is in control; the interface only shows what Rust sends and passes on what the user
asks. It decides nothing that is kept: a save goes to Rust, which returns the value as it
now stands, and the screen shows that (`hooks/useSaved.ts`). Rust sends how every job
ended (also one that could not start), the model status after a download, and file names
only, never paths.

Each folder has one kind of code, so a file does one thing:

| Folder | What goes there | May use |
| --- | --- | --- |
| `job/` | Plain TypeScript: the shapes of the job and of the state Rust sends (`view.ts`, which also words each measure) and of the list (`queue.ts`), languages, messages, paths, and the words and search keys that differ on Windows (`platform.ts`, set once at start from the `platform` command). No job rules, no React, no calls to Rust. | nothing outside `job/`, and `app/shared` |
| `api/` | The calls to the Rust side and their types, one file per area as in Rust's `commands/`; everything else imports them from `tauri.ts`, which only passes them on. The only place that imports `@tauri-apps/api`. | `job/` types |
| `hooks/` | React hooks that hold state or call `api/` (`useApp`, all of what the window keeps, given whole to each area; `useView`, the page shown and the way back; `useDraft`, the link, tick and search kept while other pages show; `useListPlace`, the list put back where it was after a transcript; `useQueue`, the list of lectures and what the user does with it; `useLinkCheck`, `useTranscribe` for what comes between Transcribe and the list, `useHistory` for the lectures, `useLoginBrowser`, `useModels`, `useGeneralSettings`, `useLicence`, `useLicenceLink` for a key a `lectern://` link opened, `useTranscriptSearch`, the search in the transcript page and its keys; `useLoaded` is the one way to load a value and ignore late answers, `useSaved` the one way to change a setting). | `api/`, `job/` |
| `components/` | Small pieces that receive data as props and call no hooks that reach Rust. The shared ones are the only way to draw what they draw: `AppShell` (the header with the way back and the page's column), `Button`, `IconButton`, `Dialog`, `Notice`, `StatusTop`, `ProgressBar`, `Menu`, `Select`, `Switch`, `Checkbox`, `TextField`, `SettingRow` and `SettingGroup`, `Loading`, `Toast`, `Icons`. The others draw one part of a page with them (the lectures that wait, licence key field and so on). | `job/`, and types (only) from `api/` |
| `screens/` | One area per page (`HomeArea`, `TranscriptArea`, `SettingsArea`, `PrivacyArea`, `PlansArea`, and `FirstRunArea` before them): it takes the app's state, puts its page in `AppShell` and hands the screens what they draw. `App` only chooses the area; `HomeArea` shows `JobArea` (what the list is about: `RunningTop`, `ProblemTop`, or its end), the lectures that wait, `TranscribeScreen` (one of `HomeNotices`, then the link form or the step before the job, `LinkLogin`), those that did not work, and `LecturesArea`, every transcript. The screens themselves, and the parts of a screen that load from Rust (`LecturesArea`; Settings' groups in `screens/settings/`). No function over 50 lines. | all of the above |
| `styles/` | `tokens.css` (colours, radii, sizes; a test fails on a token that is missing or unused), `base.css`, `components.css` (the shared components), one file for each area (`home.css`, `lectures.css`, `job.css`, `transcript.css`, `settings.css`, `firstRun.css`). No inline styles. | |

## Rust layout (`app/src-tauri/src`)

| Folder or file | What goes there | May use |
| --- | --- | --- |
| `steps/` | One module per step of a job. Building a tool's arguments and reading its output are plain functions, tested without running anything. | `system/` |
| `system/` | Running a program with Cancel, finding the bundled tools and the models, downloading the models, the work folder and keeping the computer awake. | nothing above it |
| `job/` | Runs the steps in order, one short function per step, keeps the job's state (`view.rs`) and sends it after each change (`events.rs`). Gets the session and the tools from its caller, so it runs in tests with stand-in tools. | `steps/`, `system/` |
| `jobs.rs`, `places.rs` | One job at a time; the folders and date a job uses, with the spare folder for a transcript the output folder does not take, and where the user's transcripts should be (`expected_dir`). | `system/`, `steps/save` |
| `queue/` | The list of lectures: its order, running it with a job given by the caller (so it runs in tests without one), what the window is sent, and saving the waiting links privately. | `job/`, `steps/` (the checks on a link and a language), `system/`, `places.rs`, `listener.rs` |
| `once.rs` | Keeping each item of a list once, in order. | nothing |
| `history/` | The transcripts made before: every `.json` with Lectern's block at the top of a folder transcripts were saved in (the output folder, then the folders in `settings.rs`). Nothing else is kept. `unread` tells which of these folders the home page names as missing: always one the system refuses; one that is not there only while it is the folder chosen in Settings, or, with none chosen, the default one once it was used. Rows for the window without paths, one read back from its saved files as the same `Transcript` a job makes (`job/transcript.rs`), and deleting its four files (a kept recording stays). A transcript's id is when it was made; Save a copy and Show in Finder name it by that id. `migrate.rs` moves the old `history.json` into the transcripts once, at start, only for transcripts in folders History reads already. | `job`, `steps/save`, `places`, `settings` |
| `updates.rs` | Whether updates are set up (`plugins.updater` in `tauri.conf.json` names a feed and its public key); the window's commands check the feed and install a signed update, then restart. The updater accepts an archive only if its signature names the version the feed announces (`requireSignedVersion`), so the feed cannot offer an older release under a newer number. Its requests are in `updates/download.rs`: they have time limits, the archive a maximum size, and Cancel or Quit stops the archive's download. On macOS, `updates/bundle.rs` installs the update itself instead of the plugin: only when this account can replace the app by itself (otherwise it asks for the DMG), unpacked next to the app, checked to be Lectern signed with this build's Developer ID team, then swapped in at once. Never checks while not set up. A failed check or install names its `UpdateProblem` (no connection, an update this copy cannot check, an app it cannot replace, or anything else, whose detail is logged), which `job/updateView.ts` words with the next step; a feed with no entry for this system is no update, not a failure (#340). | `system/` (and the updater plugin) |
| `browsers.rs` | The installed browsers Lectern can read here (`readable`), whether reading each needs Full Disk Access, and the best guess. | nothing (the cookie library) |
| `licence/` | The first 3 lectures are free, then a key is needed. `key.rs` checks a key's Ed25519 signature with the public key built into the app (`licence-key.public.txt`, the licence service's) and reads its plan and end date. `activation.rs` activates a key on this Mac once, online, before it is saved (the licence service refuses a fourth Mac and a revoked licence), and at start activates a saved key this Mac has no record of once a run, in the background, keeping the key whatever the answer and showing a fourth Mac or a revoked licence as a notice, and frees the Mac when the key is removed, sending the licence id and this Mac's random machine id. `macs.rs` lists the Macs the key is active on for Settings and frees another one (capped by the service at 3 a year; this Mac is freed by removing the key), sending the saved key, which proves the purchase. `renewal.rs` renews a key from 7 days before it ends, sending only its id, at most once an hour. `mod.rs` keeps the key in the settings, checked again each time it is read, and builds what the window shows. `vault.rs` keeps the free lectures used, the latest time seen, the machine id and the licence activated with it in one Keychain item (`com.lecternstudy.lectern`, account `licence`; on Windows one Credential Manager credential, `com.lecternstudy.lectern/licence`, moved once from the settings file; the settings file on other systems), so deleting the settings or reinstalling gives no new free lectures, and the licence goes by the latest time seen when the clock is set back. A job is refused in `commands/job.rs` when no plan covers it and the free lectures are used. | `settings`, `system/http` |
| `settings.rs` | What Lectern remembers between runs (whether the user went past the welcome, whether to read a browser's login, off until the user turns it on, the chosen browser and whether its key was read, `browser_to_read`, the one gate to any browser, whether the notice about logging in is due after an update, the default language, the output folder, saved only if Lectern can write there, whether to keep the downloaded recording, the last lecture site's host name, never the link, the folders transcripts were saved in, for the lectures on the home page, the licence key and how many lectures were free), in a file in the app's data folder, read each time and replaced whole at each change, so a save that fails leaves it as it was; at start, the new files that saves cut short by a crash left beside it are removed. The folder dialog is opened by a Rust command through the dialog plugin; the window has no dialog permission. The write check creates its file through `system/new_file.rs`. | `system/new_file.rs` |
| `in_app_login.rs` | Logging in inside Lectern, the default on both systems ([decision 15](decisions/0015-log-in-inside-by-default.md)): the one rule for which login applies (`job_login`, `login_after_refusal` once the site refused a browser's login, `gives_way`, any failed read, and `replaces`, the browsers never read), how the login inside stands for the link check (`with_inside`), the cookies Lectern's webview store sends to the lecture's link (`CookieStore`, faked in tests; on macOS every cookie is read and sorted by `sent_to`, as WKWebView's own filter drops a parent domain's), the login window's label (no capability names it), and telling when the login window is back on the site after logging in elsewhere. `commands/in_app_login.rs` opens the window, centred and never larger than the screen, and waits for it, and signs out by clearing the store and waiting until it is empty. | `steps/session` |
| `links.rs` | `lectern://` links, which the deep-link plugin hands Rust; the window has no permission for them. Only `lectern://activate?key=<key>` is read (no path, port, fragment or other parameter, and a key no longer than any key read); anything else is ignored. The key is checked as a pasted key is (`licence::checked`) and held, and the window is asked "Activate this licence?" with the plan and email, never the key. A link that arrives during a job (or the model download) is held and asked about when it ends; a second link replaces the one held, and the answer names its link, so a page cannot swap the key under the question. Activate runs `activation::activate`, as pasting does. The window is brought forward when an activation link arrives; any other link does nothing. | `licence/`, `jobs.rs`, `listener.rs`, `window.rs` |
| `quit.rs` | Whether a quit asks the window first (work runs), and on quit, stops the running job and waits for it, then removes the cookie reader's work folders. At start, removes the folders an earlier run left and has the cookie reader remove this run's if a signal ends the app. | `jobs.rs`, `system/` |
| `window.rs` | Closing, reopening and quitting as macOS and Windows expect, and the Mac menu's Quit item. Only the main window's events count; the login window closes as any window does. The main window's size is in `tauri.conf.json`: it opens no larger than the screen's usable area (`preventOverflow`), and its smallest size, which wins over that limit, fits 1366x768 at 150 % and 1920x1080 at 200 % with the title bar and the taskbar. On Windows it opens in the middle of that area (`centre_on_windows`), as the system would place it partly behind the taskbar. | `quit.rs`, `jobs.rs` |
| `shared.rs` | The lists read from `app/shared` (languages; steps and failure kinds in a test). | nothing |
| `commands/` | The window's commands, kept thin, one file per area (job, queue, models, browsers, settings, transcript, history, in-app login, quit, updates, licence, feedback, platform); `mod.rs` has the two helpers they share (one job at a time, work on a worker thread). | everything above |
| `testing.rs` | Test helpers only: scratch folders and stand-in tools. | nothing |

Rules: one responsibility per file, no function longer than 50 lines or with more than 5 arguments (checked by `app/src-tauri/clippy.toml` for Rust and `app/tests/limits.test.ts` for the interface), no code written twice (`app/tests/duplicates.test.ts` checks both sides; the same behaviour written differently is checked in review with `scripts/functions.py`), no suppressed lint. `scripts/check.sh` runs every check.

## One place for each list and rule

A list or a rule is written once, and everything else reads it. Adding an entry is a change to one file:

| What | The one place | Read by |
| --- | --- | --- |
| Transcript languages | `app/shared/languages.json` | the picker (`job/languages.ts`) and the job's check (`shared.rs`) |
| Steps, labels, progress weights, what each step's progress counts | `app/shared/steps.json` | the job model (`job/model.ts`) and the detail lines (`job/view.ts`); `StepId` is tested against it |
| Whether a link can be used, and its site | `host_of_link` in the cookie reader, called through `site_of` in `steps/session.rs` | the line under the link and the job; the `check_link` command sends why a link was refused as a `LinkProblem` kind (not a link, or the library's reason), which the window words once (`LinkStatus`); the window has no link rules |
| The file extensions a downloaded recording may have (so a kept recording never gets one that runs when opened) | `app/shared/recordings.json` | the download step (`is_recording` in `steps/download.rs`, through `shared.rs`), which refuses any other as `unsupportedStream` |
| Which silence is the break | `Silence::is_break` in `steps/audio.rs` | the saved `.txt` and the `silences` event's `breakMinutes` |
| Bundled tools | the constants on `Tool` in `system/tools.rs` | `commands/job.rs` |
| The bundled tools' versions, sources, checksums and build options | `app/sidecars/tools.json` | `app/sidecars/build.mjs` (builds or downloads them into `src-tauri/binaries/`, checks signatures, checksums, linked libraries and the macOS or Windows version, writes the release config; on Windows x64 it makes the Windows tools, see `docs/RELEASING.md`); a test checks it lists the `Tool` constants |
| Why a job stopped: each kind, what the window says, the buttons it offers | `app/shared/failures.json` | the failure notice (`job/failures.ts`); `JobFailure` is tested against it (`shared.rs`), and every step error is mapped to a kind in `job/failure.rs` |
| Which failures skip a lecture of the list and which pause it | `Fate::of` in `queue/fate.rs` | the list (`queue/state.rs`) |
| Which tool output means an expired session, an unsupported site, a protected recording or one the site does not have. An expired session is recognised the same way for any university: yt-dlp was sent to a page on another site (any single sign-on), to a sign-in page on the lecture's site (`LOGIN_WORDS`), or got HTTP 401 | the constants in `steps/download.rs` | `site_reason`, `sent_to_login`, `tool_failure` |
| What yt-dlp says it downloaded (title and file, one JSON line; a file only inside the work folder) | `DONE_MARK`, `parse_done` and `is_inside` in `steps/download.rs` | `download::run` |
| The settings a tool starts with (none of the app's own; the work folder as its current, home and temporary folder) | `allowed` in `system/tool_env.rs` | `command` in `system/process.rs`, the one place a tool is started |
| Why a tool did not do its work (cancelled, cannot start, disk full, stopped) | `ToolError` in `system/process.rs` | every step that runs a tool; mapped to a kind once in `job/failure.rs` |
| The transcript's file formats and the fallback title | `SavedFiles::at` and `FALLBACK_TITLE` in `steps/save` | writing the files, the free-name check, the job's title |
| What a transcript's `.json` says about it (the block that makes the files the History, and marks a `.json` as Lectern's) | `About` in `steps/save/stored.rs` | the save step, History, the one-time move of the old `history.json` |
| What must happen before a job starts from the home page: a checked link, the tick that the teacher allows it, a plan, then the login | `nextStep` in `app/src/job/nextStep.ts` | `useTranscribe`, for the Transcribe button and Enter |
| Which login applies: the one made inside Lectern, unless the setting is on and the chosen browser can be read here; then that browser's first, and the one made inside after any failed read or a login the site refused | `browser_to_read` in `settings.rs` (whether a browser may be looked at), `job_login`, `login_after_refusal`, `gives_way`, `replaces` and `with_inside` in `in_app_login.rs` | the link check (`LoginStatus.login`, one `LoginCase`, so the window never guesses), the logins shown in Settings (`site_logins`), the job (`commands/job.rs`), and the list, whose lectures are such jobs; every failure about a login offers `logIn` first in `app/shared/failures.json` |
| Keeping each item of a list once, in order | `each_once` in `once.rs` | the browsers with a login (`steps/session.rs`), History's folders and the old History's folders |
| Where tools and models are looked for (own folder, development folders only in development builds) | `search_folders` in `system/mod.rs` | `tools.rs`, `models.rs` |
| What the system says when the disk is full | `DISK_FULL` in `system/tool_output.rs` | every step that runs a tool, and the save step |
| Recognising what a tool or the system says (a phrase, ignoring case) | `mentions_any` in `system/tool_output.rs` | the disk full check, `site_reason` |
| The app's name | `productName` in `tauri.conf.json` | the window title (`lib.rs`), every text in the window (`APP_NAME` and `{app}` in `job/messages.ts`), the transcripts folder (`places.rs`) |
| Phrases said in more than one place (the Full Disk Access warning, the skipped break) | `app/shared/words.json` | the window (`job/messages.ts`) and the `.txt` (`shared.rs`) |
| The transcripts folder as shown (`~/...`) | `shown` in `places.rs`, from the system's home folder | the transcript's `folder`, shown by the window |
| Locking shared state (never poisoned, so no recovery code) | `parking_lot::Mutex` and `Condvar` | `Cancel`, `Jobs`, the audio steps |
| Parsing a list built into the app | `parse` in `system/built_in.rs` | `models.rs`, `shared.rs` |
| How often a wait checks Cancel | `CANCEL_CHECK` in `system/process.rs` | `Cancel::wait`, the model download |
| Browsers | the catalog in the cookie reader (`src/catalog.rs`) | everything that lists or names a browser |
| The plans: names, prices, notes, payment pages, the manage page, the website's download section, the support address and the VAT note | `app/shared/plans.json` | the Plans screen and Settings (`job/plans.ts`); the pages Buy, Manage and Download open (`plan_page` in `shared.rs`) and the email Write to us opens (`support_address`), so the window never holds a link |
| How many lectures are free, and when a plan covers a lecture | `FREE_LECTURES` and `may_transcribe` in `licence/mod.rs` | the job command, which refuses a job otherwise, and the window, which shows the way to a plan instead |
| How many Macs a key works on | `MAX_MACS` in the licence service; `MACS_PER_KEY` in `licence/activation.rs` is tied to it by the contract test | the words for a fourth Mac |
| How many threads whisper.cpp uses: one per physical core on Windows, never fewer than its own default; its own default on macOS (decision 14) | `threads` in `steps/transcribe.rs` (the cores from `system/cores.rs`) | `arguments` in `steps/transcribe.rs` |
| Speech models: file, pinned link, size, SHA-256, role | `app/src-tauri/models.json` | `system/models.rs` (finding them, each checked by its SHA-256 once per run in `system/hashed.rs`, with `ring` in `system/sha256.rs`; at start only by size, the SHA-256 then in the background), `system/install.rs` (downloading them); a test checks every link is HTTPS and pinned to a commit |

Repeated behaviour counts as duplication too, not just copied text: two functions that each parse a link, pick a profile or make a scratch folder are merged into one.

## Doc comments

Every item has a doc comment, private ones too: functions, types, struct and interface fields, enum variants, constants and components. Checked automatically:

- Rust: `cargo clippy` fails on a missing `///` (the crate denies `clippy::missing_docs_in_private_items`; test code is exempt).
- TypeScript: `tests/docs.test.ts` fails on a declaration or interface field without a `/** */` comment right above it.

A comment says what the item is for or why it exists, in plain words, not what the code obviously does.

## Building the DMG

The released app is universal (Apple Silicon and Intel, decision 9). `app/sidecars/build.mjs` builds the tools pinned in `app/sidecars/tools.json` (yt-dlp from its signed release, already universal; a minimal LGPL ffmpeg and a static whisper.cpp from pinned commits, each built for arm64 and x86_64 and joined with `lipo`, whisper.cpp's Intel half for the processor only (AVX2, no Metal); needs Xcode's command line tools, cmake, nasm and gpg) and checks that every program and library holds both architectures. The tools are bundled only by `src-tauri/binaries/release.conf.json`, so `cargo build` and CI never need them.

Homebrew's Rust has no x86_64 standard library, so the universal app is built on GitHub: `.github/workflows/macos-universal.yml` (started by hand) builds the tools and `tauri build --target universal-apple-darwin` with the Rust release and both targets of `rust-toolchain.toml`, signed ad hoc, checks `lipo -archs` of every program, starts each tool as both architectures (Intel under Rosetta), times a short transcription as each, and keeps the app and its DMG as the artifact `lectern-macos-universal`. `scripts/release-macos.sh` signs, notarizes and packs that app on the release manager's Mac (docs/RELEASING.md).

`npm run dmg` in `app/` builds the tools, then an app and DMG for this Mac's architecture only, signed ad hoc and not notarized: for a local test.

## Building on Windows

From 1.0.0 each release has a Windows installer too, not signed with Authenticode yet (#59). `app/sidecars/build.mjs` builds the Windows x64 tools (`windows` blocks in `tools.json`), and `.github/workflows/windows-build.yml` (started by hand, or by `scripts/release.sh`) builds the NSIS installer, kept as `Lectern_windows_setup.exe`, and signs it for the updater with the update key from the repository's secrets; `scripts/release.sh` adds it to the feed as `windows-x86_64`. [docs/RELEASING.md](RELEASING.md#windows-build) has the steps.

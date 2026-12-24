# Changelog

All notable changes to the Lectern app. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). How a release is made: [docs/RELEASING.md](docs/RELEASING.md).

## [Unreleased]

### Added
- Several lectures, one after another: while Lectern transcribes one, paste another link and press Add. One that does not work is skipped with its reason, and the rest go on. A problem that would stop all of them, such as a login, pauses the list, and after you log in once all of them go on by themselves.
- Stop asks if you mean this lecture or all of them. If you quit, Lectern keeps the links that are not done, on this computer only, and starts nothing by itself the next time it opens.
- Write to us, in Settings under App, opens an email to support in your own mail app, with Lectern's version and your system in its subject. The address is there to copy too.

### Changed
- While Lectern works, the home page shows the lecture's title, a thin yellow bar that fills, the percent and the time left, with your lectures and the link field under it. The page with the list of steps is gone.
- When a lecture does not work, the page says why with the ways out as buttons, the best one first.
- After a lecture stopped for a login, Try again goes on with it once you turned on a browser's login or picked another browser in Settings.
- A screen reader is told when your transcripts are ready.
- After you stop a lecture, Lectern says that its files were deleted only when they were.
- A folder with your transcripts that Lectern cannot read, because your computer refuses it or because it is gone, is named on the home page with Try again. Before, the app looked empty. The transcripts in other folders are still listed.
- Before it downloads anything, Lectern checks that it can save in your folder for transcripts. If it cannot, it says which folder and what to do, and keeps every link.
- If that folder goes away while Lectern works, the transcript is kept in a folder of Lectern's own and listed with your lectures. Before, it was lost.
- A simpler look, in light and dark: one typeface (Figtree, OFL, shipped with the app like the two it replaces), a header with a way back on each page instead of the sidebar, and the same buttons, fields, notices, menus and questions everywhere. The app is about 300 kB smaller for it.
- Every lecture is on the home page, under the link: open, copy, save, show or delete each from its menu, and search their titles there. A long list is cut into months. The History page is gone.
- Privacy is a page of its own, opened from Settings. Plans opens from Settings and wherever a plan is needed.
- What you typed on the home page stays while you look at another page, and back from a transcript the list of lectures is where you left it.
- Before the first login, and before macOS asks for a browser's key, Lectern says what will happen and what to choose.
- A new version is offered in the header of the home page, and one notice at a time shows above the link.
- While Lectern works on a lecture, its link is shown with the page's path, never with what follows the `?`, which can hold a private token.
- That your teacher allows downloading a recording is now a box to tick under the link, instead of a question after Transcribe. Nothing starts without it, and it counts for that link only.
- Settings is one page instead of three tabs: Lectures, Logins, Plan and App. While "Use a browser's login instead" is off, Settings shows no browser and looks at none.
- Your computers in Settings loads only when you press Show your computers, since that sends your key to the licence service. Removing a computer or the key asks first.
- The three plans are one short list, the yearly one first, with the field for your key under it. Once a key is active, Settings shows your plan; the separate Your plan page is gone.
- A transcript is read on a page of its own, with Search, Copy all and Save a copy (Export before, the same `.txt`, `.srt` and `.vtt`) in a header that stays while the text scrolls. Search opens with Cmd+F, or Ctrl+F on Windows, goes on with Cmd+G, or Ctrl+G and F3, and closes with Escape, which leaves the text where it is.
- Searching a long transcript keeps up with the typing, and going from match to match no longer waits.
- The searches in your lectures and in a transcript find a word with or without its accents: `geneve` finds Genève, and `Genève` finds Geneve.
- When a copy of a transcript cannot be saved, Lectern says if the disk is full, and says that one of its files was moved or deleted before asking where to save.
- You log in to your lecture site once in a window inside Lectern, on Mac and Windows. Lectern no longer looks at your browser, unless you turn on "Use a browser's login instead" in Settings.
- The first run is two screens: a welcome, then the speech model's download, which starts with Continue and opens the home page when it is done. It no longer asks for a browser nor explains what macOS will ask.
- A computer whose processor is too old to transcribe is told so when Lectern opens, before the speech model's download (about 1.6 GB) instead of after it.
- When the speech model's download was interrupted, Lectern opens on it paused, with how much is there. After a damaged download it no longer says that it goes on where it stopped.
- After your browser's login expired, logging in inside Lectern now works at once.
- When your licence key cannot be removed, Settings says why. Before, nothing happened.
- When a setting or your licence key cannot be saved or removed, for example because the disk is full, Lectern goes on with what it had before. Trying to remove the key again now also frees this computer.
- A full disk or a crash while Lectern saves your settings no longer loses them or your licence key.
- Failures say in fewer words what happened and what to do. Without internet, or when the lecture site does not answer, Lectern says that the site cannot be reached and to check your connection. When no recording can be read at a link, or a transcription stops for a reason Lectern has no words of its own for, it says what to do first, then what the tool reported.
- The Privacy page in Settings says everything Lectern keeps and sends, one fact per line: where the speech model comes from, the check for updates, what each licence request sends and what the licence service keeps, and that a login made inside Lectern is kept, with the login page's own, until you sign out.
- After a refused licence key, the whole reason is in view in any window size, and the field is ready for another key; the reason goes once you change the key. Add licence key and I have a key open Plans at the field, ready to paste.
- Your computers in Settings lists this computer first, and "Detect automatically" is no longer cut in the language choice, there and on the home page.
- On a small screen, such as a Windows laptop at a high scaling, the window opens no taller than the room above the taskbar, and it can be made lower: 720 x 420 instead of 720 x 520.

## [0.4.2] - 2026-12-22

### Added
- Lectern now runs on Intel Macs too, more slowly: transcribing a lecture takes much longer there than on Apple Silicon. One app, for both kinds of Mac, with macOS 13 or later.
- On Windows, Chrome, Edge and the other Chromium browsers keep their cookies locked to themselves, so Lectern does not read them: you log in to the lecture site once in a window inside Lectern, and the job uses that login. On a Mac the same window is the fallback when the browser cannot be read.
- Opera GX can be chosen as your browser, on a Mac and on Windows, and so can Arc and Dia on Windows.
- Lectern for Windows (64-bit), as `Lectern_windows_setup.exe` next to the Mac download. It updates itself like the Mac app: Settings finds a newer version and installs it. The installer is not signed for Windows yet, so Windows asks before opening it (More info, then Run anyway).

### Changed
- When Lectern cannot read your browser's login on a Mac (the Keychain was refused, Safari needs Full Disk Access, the browser is open or not supported, or no login was found), it offers to log in to the lecture site once in a window inside Lectern, instead of a `cookies.txt`. Lectern still reads the browser first, as before.
- On Windows, a Firefox-family browser that is open or has no login for the site now also offers to log in inside Lectern, and the job uses that login once it exists. Chrome, Edge and the other Chromium browsers are not read there, as before.
- If transcribing on the graphics chip fails, Lectern transcribes once more on the processor alone instead of stopping.
- A recording is accepted only as a file type the bundled ffmpeg reads (such as mp4, mkv, mp3 or wav). Any other is refused as "This recording cannot be downloaded".
- Long transcript names are shortened to 200 bytes, instead of 120 characters.
- The question "Does your teacher allow downloads?" can be closed with Escape or its close button: nothing starts, no answer is kept, and pressing Transcribe asks again.
- On Windows, transcription on the processor uses every core (one thread per core) instead of at most 4, so a 6 or 8 core laptop without a usable graphics chip transcribes faster. Accuracy and the speech model are unchanged.
- A computer whose processor has no AVX2 instruction set is told at once that it cannot transcribe, instead of failing part way through.
- When an update cannot be checked or installed, Lectern says why and what to do next (check the connection, move Lectern to Applications, or download the latest version from lecternstudy.com), instead of always asking to check the internet connection. A system with no update published yet, such as Windows before its first release, is simply up to date.
- A licence key works on up to 3 computers, Mac or Windows in any mix, as before. The licence texts now say computer instead of Mac (Your computers in Settings, Licence), and on Windows they name Windows Credential Manager instead of the Keychain.
- While transcribing, the step says "Finding speech" until the first percent arrives, instead of showing nothing for the first minutes of a long lecture.

### Removed
- Dropping a `cookies.txt` on the window, its guide and the "Delete a dropped cookies.txt after use" setting. Logging in inside Lectern replaces it; most students could not export a `cookies.txt` anyway.

### Fixed
- The time left while transcribing is measured from the first percent on. Before, it also counted the quiet start (loading the model and finding the speech), so a fast graphics chip could say "About 32 min left" and finish in 3. Until there is enough to go on, the line says "Working out the time left".
- On Windows, looking for a login no longer stops at a browser Lectern cannot read there (such as Arc before this release), which made every lecture fail: that browser is skipped.

### Security
- Settings refuses an output folder that belongs to another account on this Mac, or that every account can change, and says so: another account could otherwise plant links where transcripts are saved.
- The work folder and the speech models folder are made private again at each start and each job. A speech model is only ever written into a plain file, never through a link.

## [0.4.1] - 2026-11-08

### Added
- Open in Lectern: a `lectern://activate?key=...` link from the website's thank-you page opens Lectern, which checks the key as a pasted key is checked and asks "Activate this licence?" with its plan and email before anything is saved. Activate activates it as pasting does (the same 3-Mac, revoked and offline messages) and the main screen says "Licence activated"; Cancel drops it. A link that arrives during a transcription is asked about once it ends, and any other `lectern://` link is ignored.

### Changed
- New prices: Monthly €10 a month, Semester €50 every 6 months (new, €8.33 a month) and Yearly €90 a year (€7.50 a month, saves €30). Semester renews like Monthly and Yearly and shows by its name in Settings, Licence, on Your plan and on the Plans screen. Lifetime is no longer sold, and the app no longer reads Lifetime keys; none was ever sold.

## [0.4.0] - 2026-11-08

A key works on up to 3 Macs: it is activated on this Mac when it is entered, Settings lists the Macs it is active on and can free one, and a key saved by an earlier version is activated by itself when Lectern opens.

### Added
- A key works on up to 3 Macs. Entering a key activates it on this Mac once, online, and only then is it saved; after that it works offline as before. A key already on 3 Macs is refused with how to free one (remove the key in Settings, Licence, on that Mac), a revoked key is refused, and without a connection Lectern says that activating needs the internet once. Removing the key frees this Mac, and is done even offline. Only the licence id and a random id for this Mac, kept in the Keychain, are sent.
- Your Macs in Settings, Licence, under the key: the Macs the key is active on with their activation dates and this Mac marked, a Free button with a confirm step for another Mac (up to 3 frees a year, the same as the website's Your Macs page), how many frees are left, and Refresh. Removing the key still frees this Mac without counting. This sends the saved key itself to the licence service, which keeps nothing of it.
- A key saved before activation existed (0.3.0 and earlier) is activated on this Mac by itself, once, in the background when Lectern opens, so Your Macs counts it. Offline or with the licence service down, nothing shows and Lectern tries again at the next start; the key keeps working. If the key is already on all its Macs or was revoked, the key is kept and the main screen says so: free a Mac on Your Macs in Settings, Licence, or on the website, or write to support. A Mac that is activated keeps a note of it in the Keychain and asks no more.

### Changed
- A renewal refused because the licence was revoked says the plan was not renewed.

## [0.3.0] - 2026-11-06

The screens as the design draws them: Your plan on the Plans screen, a line under each Progress step, the plans as rows in a small window, the design's wording, no text smaller than 13px, the design's Safari permission step, and screens that fit the smallest window.

### Added
- Your plan says when a Monthly or Yearly plan will not renew: "Your plan will not renew: it was cancelled, or a payment failed. It keeps working until the end date. To keep it, open Manage your plan." When Lectern could not renew it, it says so and gives the support address to write to.

### Changed
- While a plan is active, the Plans screen is "Your plan": the plan with "Active", until when it is active (or "No end date." for Lifetime) and how it goes on, "Manage your plan" for Monthly and Yearly, which opens the billing page in the browser, where to write about a payment, and the way to the key in Settings, Licence. Nothing is offered to buy. Without a key, or once a plan ended, it shows the three plans as before.
- Plans stays in the sidebar with a Lifetime licence too, since it leads to Your plan.
- In a small window (under 860px wide), the plans are rows: the name (Yearly with "Best value"), a short note, the price and how often, and a small Buy. The line under them reads "Buy opens your browser. Pay there, then paste your key here." at every size.
- The Progress steps carry the design's lines: Checking your login names the browser and the site ("Dia, mediaserver.unige.ch"), or the dropped cookies.txt, and each finished step says how long it took: "1.1 GB, 38 s" for the download instead of "1.1 GB of 1.1 GB", and "Done in 6 s" for the audio instead of "105 of 105 min".
- Wording and spacing as the design draws them: text that is not a web address says "This is not a link." (other refused links keep their reason), plan dates write the month in full ("12 March 2027") while transcript dates keep "6 Oct 2026", Settings says "and they are used" (or how many are left) after a plan ended, the Keychain drawing's note explains the number 2, and the first run's columns have the same 16px gap.
- No text is smaller than 13px (labels, captions, chips, step states, timestamps, the step numbers and the Keychain drawing were 12px). The Safari permission step uses the design's words: a "What this allows" note, shorter steps, and "Another browser is the simpler choice." It has Back, Choose another browser and Continue, and keeps Open System Settings and the note for when Lectern is not in the list.

### Fixed
- After you choose a browser that needs the Keychain or Full Disk Access, the first run shows the permission step instead of skipping it, and the speech model step after it says "Step 4 of 4".
- Settings, General shows the whole output folder in the smallest window: the folder wraps onto a second line and Change goes under it.
- History shows a title such as "Macroeconomics II, Lecture 7" whole in the smallest window (720 x 520): the date and duration columns and the margins beside the list are narrower there.
- In the smallest window (720 x 520), the Keychain permission step and the one that needs both permissions (Google Chrome) are no longer cut off on the left, History's titles show about 20 characters instead of one letter (the Language column is hidden), Welcome's "Step 1 of 4" no longer wraps and Continue is no longer cut off, and in Settings, General the "Installed" chip goes under the speech model's title instead of past the card. A first-run page taller than the window can be scrolled to its top.
- A recording shorter than a minute shows its length in seconds ("20 s") instead of "0 min" or "1 min".

## [0.2.0] - 2026-10-29

The first paid version for macOS (Apple Silicon, macOS 13 or later). The first 3 lectures are free; after that, a plan: Monthly (€15 a month), Yearly (€100 a year) or Lifetime (€200 once).

### Added
- 3 free lectures. A lecture counts as soon as its transcript is saved, and only when no plan covers it. The main screen says how many are left; when they are used, it offers the plans in place of Transcribe. Everything already transcribed stays open.
- Plans screen: Monthly, Yearly and Lifetime, each with a Buy button that opens the payment page in the browser.
- Settings, Licence: paste the licence key from the thank-you page, see the plan, its end date and the email it was bought with, open Manage or cancel, and remove the key (asks first).
- Licence keys are checked on the computer, with no account and no sign-in. Monthly and Yearly plans renew by themselves: from 7 days before the end date, Lectern sends the licence number, and nothing else, to the licence service. The main screen says when a plan was not renewed, or when Lectern needs to go online once to renew it.
- Free lectures stay counted after the settings are deleted or the app is reinstalled.
- Open System Settings: where Lectern says it needs Full Disk Access (the first run's access step and the failure for a protected browser), a button opens System Settings on Privacy & Security, Full Disk Access. The steps also say what to do when Lectern is not in the list.
- Plans in the sidebar, between History and Settings: it opens the Plans screen, which the free lectures line and Settings, Licence still lead to.
- After you stop a transcription, a banner says so: "Transcription cancelled. You stopped the transcription."

### Changed
- Licence keys are version 2: they say whether they were bought in Stripe's live mode and when they were issued. Release builds refuse test-mode keys and version 1 keys; debug builds still read both.
- The licence record in the Keychain also keeps the newest key used. A key issued before it is refused, unless it is for the same licence and ends no earlier. A key just sent by the licence service also corrects the time, so a clock once set ahead no longer ends a paid plan.
- The Plans screen looks as the design draws it: a larger title, the plans side by side under a line, the best value marked in the accent, and Buy marked as opening the browser. It has no Back link now that the sidebar leads to it.
- With a Lifetime licence, the sidebar has no Plans entry: there is nothing left to buy.
- When no plan covers a lecture, Lectern says the same thing before and after it has read the licence: "To transcribe this lecture, pick a plan. Everything you have already transcribed stays here, and you can open it any time."
- The app opens on its main screen at once, instead of after about five seconds: the speech model's size is checked at start, and its SHA-256 in the background, with the processor's SHA instructions (under a second instead of five). A job still checks the model in full before using it, and a model found damaged is offered for download again. History and the General settings are read off the window's thread.

### Fixed
- A licence record in the Keychain that cannot be read counts every free lecture as used, instead of none.
- A renewal answered with a 403, or with a refusal that is not the licence service's own (such as a page from a network in between), is asked again later instead of saying the plan was not renewed.
- Export saves straight into Downloads, with a name not taken there. Before, saving over the transcript itself emptied it; the copy is now written to a new file first, so the transcript stays as it was.
- The bundled yt-dlp comes with the GPLv3 text and a link to its source. Its macOS build includes GPLv3+ code, so it is under that licence as a whole, not only yt-dlp's own Unlicense.
- Cancel and Quit stop the bundled tool and every program it started, so a cancelled download ends at once and leaves no temporary files behind.
- When a recording is kept and one with the same name is already in the output folder, the new transcript gets a name of its own. A recording that cannot be kept is shown as a warning; the transcript is saved either way.
- The Plans screen shows the active plan: the line under the title says it is active and until when, in the words of Settings, Licence, and its card says "Your plan" without Buy. With Lifetime, no plan is offered; with Monthly or Yearly, the other two still are. "Already bought? Enter your key" is hidden while a plan is active.
- Settings, Updates names the installed version, shows "Checking for updates..." while it checks, then says the version is up to date with the time of the check, names the newer version, or says the check failed, with Retry.
- The icon buttons of History's rows show a tooltip: Open, Copy, Download, Delete.

### Security
These come from a security review of the app in October 2026.
- Cookie files that a crash left behind are removed as soon as Lectern starts, not at the next download, and they are also removed when the system ends Lectern.
- Login cookies are sent to the lecture site over HTTPS only. yt-dlp runs no helper program found elsewhere on the computer and keeps no cache outside the job's private folder.
- The bundled tools start with only a short, fixed list of settings, in the job's private folder, so settings from outside the app cannot change what they load or where they write.
- Lectern never writes through a link: not in the output folder, not when exporting, and not when it moves an older History into place.
- An update is installed only if its signature names the version the update feed announces.
- The update signing key is used only to sign the finished update, never while the app and its tools are built.
- Before Lectern empties its work folder or tidies its models folder, it checks that the folder is a real folder of the user's own, and it deletes only inside that folder, even if the folder is moved meanwhile. Anything else in its place, such as a link, is replaced by a new private folder and nothing it points to is touched; a models folder linked to another disk is therefore replaced, and the models are downloaded again. If the work folder belongs to another account, Lectern still opens and says so when a lecture is started.
- Each speech model is checked by its SHA-256, not only its size, before it is used or counted as installed; a model that does not match, or anything other than a plain file in its place, is downloaded again. The check reads the file once per run.
- A recording that says it lasts more than 6 hours, or whose audio would not fit on the disk, is refused before its audio is converted, and the converted audio never grows past that length or the free space. A download larger than 12 GB is refused, and so is a recording the site sends in a form only ffmpeg could download. Each refusal has its own message: too long, too large, or not supported.
- A job keeps its work folder to itself until it ends: if a second copy of Lectern starts while a lecture is being transcribed, it leaves the files of that job alone and does not start a job of its own.
- Lectern and every tool it bundles load only libraries signed by Apple or by Lectern's own developer. yt-dlp now ships as a folder of signed files, so it no longer unpacks a copy of Python each time it runs.
- Browser logins: Lectern reads only the lecture site's own cookies from Chromium browsers, not cookies the site set while embedded in another site's page, and only the newest copy of each cookie (lectern-cookie-reader 0.5.1).

## [0.1.0] - 2026-10-22

The first beta for macOS (Apple Silicon, macOS 13 or later).

### Added
- Transcribe a lecture from its link: Lectern uses the login the user already has in their browser, downloads the recording, skips the break and saves the transcript as `.txt`, `.srt`, `.vtt` and `.json`.
- First run: welcome, choosing the browser lectures are watched in, what macOS will ask before Lectern reads that browser's login, and the speech model download (about 1.6 GB, once, resumable).
- Progress for each step, with Cancel; the transcription shows its percent and the minutes left.
- Clear messages for each reason a job stops, and what to do: no login, an expired login (at any university's sign-in), a browser that keeps its login locked, a protected recording, a full disk.
- Before every download Lectern asks whether the teacher allows it, and refuses the lecture if not.
- Log in by dropping a `cookies.txt` on the window, for browsers Lectern cannot read; only the lecture site's cookies are read, and the file can be deleted after use.
- Transcript view: paragraphs with their start time, the skipped break, search, Copy all, Export as `.txt`, `.srt` or `.vtt`, Show in Finder.
- History: the transcripts made before, newest first, with their date, language and length; search by title, open, copy, export, and delete (asks first; a kept recording stays). The main screen lists the three latest under Recent, with See all.
- Automatic updates: at each start Lectern checks for a newer signed version and offers Install and restart.
- Main screen: "Using your Dia login" with Change before a link is pasted, and on a first visit, "No transcripts yet" with where to copy the link from.
- Settings: the browser used for logins (with which ones have a login for the last site), the default transcript language, the output folder, keeping the downloaded recording, deleting a dropped `cookies.txt`, and a Privacy tab.
- Closing the window keeps Lectern running on macOS; Quit asks first while work runs; only one copy of the app runs.
- A new look: two typefaces (Bricolage Grotesque and Newsreader, OFL) ship with the app, so nothing is loaded from the network; problems the user cannot fix are shown as errors, the others as warnings.

### Security
- Only the lecture's site's cookies are read, written to a private file for one download and deleted after it; nothing about lectures, logins or transcripts leaves the computer.
- The window has no permissions of its own: the app's core runs every tool, reads every file and opens every dialog.
- The bundled tools are pinned and checked: yt-dlp's signature, the built ffmpeg (LGPL) and whisper.cpp; every binary is signed with the hardened runtime.

[Unreleased]: https://github.com/Lectern-HQ/lectern/compare/v0.4.2...HEAD
[0.4.2]: https://github.com/Lectern-HQ/lectern/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/Lectern-HQ/lectern/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Lectern-HQ/lectern/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Lectern-HQ/lectern/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Lectern-HQ/lectern/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Lectern-HQ/lectern/releases/tag/v0.1.0

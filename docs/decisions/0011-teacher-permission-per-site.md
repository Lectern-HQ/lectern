# 11. Ask once per site for the teacher's permission

Status: proposed, 2026-10-28. Replaces 10.

## Context

At UNIGE the teacher decides for each recording whether it may be downloaded (#8). What was found on 2026-10-28, from public pages only, without logging in:

- **Platform.** UNIGE's course recordings are on Mediaserver (`mediaserver.unige.ch`). It is UNIGE's own web application (Laravel and Livewire, a video.js player, files in UNIGE's own S3 store), not UbiCast's MediaServer. Moodle (`moodle.unige.ch`) links to it. No UNIGE page found names SWITCHtube or Kaltura for course recordings. The UNIGE help pages about recordings (`elearning.unige.ch`, `unige.ch/sea`) refused automated reads, so their wording is not checked.
- **Where the setting shows.** On a Mediaserver recording page, a recording that may be downloaded has a "Télécharger" button under the video, a link to `/download/File/<id>`. One that may not has no button. Of four public recordings looked at, two had it and two did not. There is no public API and nothing in the player's settings that says it.
- **Not checked.** A logged-in student's view of a course recording (only public recordings could be seen), and whether a missing button always means the teacher said no. Mediaserver sends visitors who are not logged in to its login, so the check needs a logged-in look.
- **The video itself.** The page gives the player the recording's file (a signed S3 link) whether the button is there or not.
- **yt-dlp** (2026.08.19) has no extractor for Mediaserver: its generic extractor reads the page's `<video>` tag. Its output was the same for a recording with the button and one without (one format, no field about downloads). yt-dlp never sees the setting.
- **Other platforms**, for later: SWITCHtube has a download right per channel that shows a download option under each video; yt-dlp has no extractor for it. Kaltura (SWITCH's video service at EPFL since 2023) has its own download setting; yt-dlp's Kaltura extractor reads the player's sources and does not look at it.

So the setting can be seen on the page, but only by reading Mediaserver's HTML with the student's login, which Lectern does not do today (only yt-dlp uses the login), and only from a layout that has no stability promise and was seen logged out.

## Decision

Until the button is checked in a logged-in view, Lectern does not read the setting. Before the first download from a site it asks once: "Do you have your teacher's permission?", saying that a recording you may download usually shows a Download button.

- "I have the teacher's permission to download this recording": Rust remembers the site, by its host name only, and the job starts. Lectern does not ask again for that site.
- "It is not allowed": nothing is downloaded or remembered, and Lectern says downloads are turned off for this lecture.

Rust keeps the list of confirmed sites and refuses a job on a site not on it (`notConfirmed`), so the window cannot start a download without the answer.

## Consequences

- The user's answer is trusted, and after the first recording it covers every recording from that site, though the teacher decides per recording. The question says so ("transcribe only recordings your teacher allows"), and the README repeats it.
- No email to the teacher: there is no lecture-by-lecture refusal to send one from, and decision 10 recorded that Luca did not want one.
- Next step: look at one course recording with the button and one without while logged in. If the button shows the same way, Lectern can read it in Rust before the download (the page with the job's cookies, no redirect followed, only the `/download/File/<id>` link of the same recording), refuse a recording without it, and keep asking once only for other sites.
- Revisit before the paid release, or when Mediaserver changes.

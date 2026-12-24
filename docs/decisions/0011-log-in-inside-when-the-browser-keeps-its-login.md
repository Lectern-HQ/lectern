# 11. Log in inside Lectern instead of reading a Chromium browser on Windows

Status: replaced by [decision 15](0015-log-in-inside-by-default.md), 2026-12-22, on when it is used; the login window, its store and Sign out below still hold. Accepted, 2026-12-03. Replaces [decision 4](0004-no-login-inside-the-app.md) for Chromium browsers on Windows. Extended to macOS, and the `cookies.txt` route removed, by [decision 12](0012-sign-in-window-instead-of-cookies-txt.md).

## Context

On Windows, Chromium browsers cannot be read reliably. Chrome and Edge protect their cookies with app-bound encryption, so only the browser itself can read them, and Dia does too once the cookie reader reads it there. The cookie reader reports this as `Error::AppBoundEncryption` and never tries to get around it: that needs admin rights or code injected into the browser, which is what malware does and what antivirus flags. While a Chromium browser is open it also keeps its cookie database locked, so even the login scan cannot see it. When Luca tested on a Windows PC, with Chrome logged in to UNIGE, the link check said there was no login and the app offered nothing. Exporting a `cookies.txt` is too hard for most students, and Chromium browsers are what most Windows students use.

Tauri 2.12 can read the cookies of the app's own webview (`cookies_for_url`) and clear them (`clear_all_browsing_data`), on WebView2 too.

## Decision

On Windows, Lectern does not read any Chromium browser's login (Chrome, Edge, Dia, Arc, Brave, Opera, Vivaldi and the rest). It logs in to the lecture's site inside Lectern instead. The rule is `in_app_login::replaces` in Rust, in one place: it applies when the browser a job would use is of the Chromium engine (from the cookie reader's catalog, never from a list of names), or when no browser's login can be used. Firefox-family browsers on Windows are read as before. On macOS nothing changes.

- The link check says how that login stands. Without one, the login line says "Log in to {host} inside Lectern" with a button that opens the login window, and Transcribe opens the window first and starts the job once logged in. With one, it says "Signed in to {host} in Lectern" with Sign out. It never says it uses the browser's login: nothing is read from the browser.
- Before any link is pasted, the same rule decides the line on the main screen, for the chosen browser (or the best guess): "Signed in to {host} in Lectern" with Sign out when Lectern's store holds a login for the last lecture site, else "You'll log in to your lecture site inside Lectern". Settings' browser list, the first run's list and the Privacy tab say the same for each Chromium browser instead of naming its login.
- The login window opens the lecture's link. The user logs in there on the university's own page, and Lectern never sees the password, only the cookies the site sets. The window closes by itself when it is back on the lecture's site after a page of another site (the university's login), or when the user closes it. If Lectern's store then has a cookie for the site (the same check as for a browser's login and a dropped `cookies.txt`), the job goes on.
- The job reads the cookies Lectern's store sends to the lecture's link and gives them to yt-dlp the way a dropped `cookies.txt` is given: secure-only, in a private file deleted after the download.
- A browser that is still read but refuses (app-bound encryption, or open and locked) is replaced the same way. A job without a login inside fails with the offer to log in inside Lectern first and the `cookies.txt` second.
- The login stays in Lectern's own webview store (shared by its windows) until the user signs out, from the login line or Settings, General, which clears that store.
- The login window has no capability, so the site it shows cannot call any of Lectern's commands.

## Consequences

- Windows students can use Lectern with the Chromium browser they already have, without a `cookies.txt`, and whether that browser is open or not.
- Lectern shows a login page now, but still never asks for, sees or stores a password: the page is the university's own, in a plain webview. Decision 4 holds everywhere else.
- The login made inside lasts as long as the site and the webview keep it: a session cookie (one with no end date, as UNIGE's) may not survive quitting Lectern. When it has expired, the job says so and offers the login inside again.
- A site whose login never leaves the lecture's site does not close the window by itself; its title asks the user to close it once logged in.
- Sign out clears Lectern's whole webview store, which holds nothing but these logins; on Windows it needs a WebView2 runtime recent enough to clear a profile.
- Revisit if a Chromium browser offers a supported way to share its login with other apps.

# 11. Log in inside Lectern when the browser keeps its login to itself

Status: accepted, 2026-12-03. Replaces [decision 4](0004-no-login-inside-the-app.md) for this one case.

## Context

On Windows, Chrome and Edge (and Dia, once the cookie reader reads it there) protect their cookies with app-bound encryption: only the browser itself can read them. The cookie reader reports this as `Error::AppBoundEncryption` and never tries to get around it, since doing so needs admin rights or code injected into the browser, which is what malware does and what antivirus flags. Until now the only way out was to export a `cookies.txt` and drop it on Lectern, which most students will not manage. Chrome and Edge are what most Windows students use.

Tauri 2.12 can read the cookies of the app's own webview (`cookies_for_url`) and clear them (`clear_all_browsing_data`), on WebView2 too.

## Decision

When reading the browser's login fails with app-bound encryption, on Windows only, Lectern offers "Log in inside Lectern" first and the `cookies.txt` second. The offer follows the error, never a list of browser names, so any browser that turns app-bound encryption on gets it.

"Log in inside Lectern" opens the lecture's link in a window of Lectern's own. The user logs in there with the university's own page; Lectern never sees the password, only the cookies the site sets. The window closes by itself when it is back on the lecture's site after a page of another site (the university's login), or when the user closes it. If Lectern's store then has a cookie for the site (the same check as for a browser's login and a dropped `cookies.txt`), the job runs again.

A job whose browser refuses with app-bound encryption then reads the cookies Lectern's store sends to the lecture's link and gives them to yt-dlp the way a dropped `cookies.txt` is given: secure-only, in a private file deleted after the download. Nothing of the user's browser is read. The login stays in Lectern's own webview store (shared by its windows) until the user presses Sign out in Settings, General, which clears that store.

The login window has no capability, so the site it shows cannot call any of Lectern's commands.

## Consequences

- Most Windows students can use Lectern with the browser they already have, without a `cookies.txt`.
- Lectern shows a login page now, but still never asks for, sees or stores a password: the page is the university's own, in a plain webview. Decision 4 holds everywhere else, and on macOS nothing changes.
- The login made inside lasts as long as the site and the webview keep it: a session cookie (one with no end date, as UNIGE's) may not survive quitting Lectern. When it has expired, the job says so and offers the login inside again.
- A site whose login never leaves the lecture's site does not close the window by itself; its title asks the user to close it once logged in.
- Sign out clears Lectern's whole webview store, which holds nothing but these logins; on Windows it needs a WebView2 runtime recent enough to clear a profile.
- Revisit if a browser offers a supported way to share its login with other apps, or if the cookie reader can read app-bound cookies without getting around their protection.

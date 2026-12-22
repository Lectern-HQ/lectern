# 12. The sign-in window replaces the cookies.txt route, on macOS too

Status: replaced by [decision 15](0015-log-in-inside-by-default.md), 2026-12-22, on reading the browser first; `cookies.txt` stays removed. Accepted, 2026-12-03. Replaces the `cookies.txt` drop-in of [decision 4](0004-no-login-inside-the-app.md) and [decision 5](0005-own-cookie-reader.md), and extends [decision 11](0011-log-in-inside-when-the-browser-keeps-its-login.md) to macOS.

## Context

Since the first versions, a student whose browser Lectern could not read could export a `cookies.txt` from the browser and drop it on the window. Most students never manage that: it needs a browser extension and a file format they have never heard of. Decision 11 added a window inside Lectern where the student logs in to the lecture site on the university's own page, on Windows only. Luca, 3 December: that window replaces the `cookies.txt` route.

On macOS, reading the browser works for most students, but it can fail: the student refuses the Keychain dialog, Safari needs Full Disk Access, the browser is open and locked or not supported, or no browser has a login for the site.

Tauri 2.12 reads and clears the app's own webview store on macOS too (WKWebView). Its `cookies_for_url` keeps only cookies set for the link's exact host there, so a parent domain's cookie (`.unige.ch`) would be lost; Lectern reads every cookie of the store and keeps those sent to the link itself. Clearing the store finishes in the background, so Sign out waits, up to about two seconds, until the store is empty.

## Decision

Lectern no longer accepts a `cookies.txt`: no drop on the window, no file guide, no "delete after use" setting, no `cookies.txt` button in any failure.

The rule lives in one place, `in_app_login.rs`, for both systems:

- `replaces`: the login inside Lectern is used without reading the browser when no browser's login can be used, and on Windows for every Chromium browser (unchanged from decision 11). macOS reads every browser first, exactly as before.
- `gives_way`: when reading the browser fails for any reason (a refusal, no login, a browser or a login scan that cannot be read), the job uses the login made inside Lectern if there is one. If there is none, the failure keeps its own advice (choose Allow, turn on Full Disk Access, close the browser, log in in the browser) and offers "Log in inside Lectern" next to Retry. A failure without advice of its own becomes the offer to log in inside Lectern.

So every failure that offers to log in inside finds that login when the job runs again.

Lectern still hands a login to yt-dlp as a private cookie file, deleted after the download: that is how any login reaches yt-dlp. The cookie reader's public `CookieFile` and `cookies_from_netscape` stay as they are (a public crate); the app no longer reads a file the user gives it.

## Consequences

- No student needs a `cookies.txt` any more, on either system.
- On macOS, a student who refused the Keychain and then logged in inside Lectern is still asked by the Keychain at each job, as Lectern reads the browser first; refusing again uses the login made inside.
- Windows changes too, on purpose, so that every failure that offers the login inside also finds it on Retry: a Firefox-family browser that is open, or has no login, now offers to log in inside Lectern, and its job uses that login when it has one. An app-bound or open browser without a login inside keeps its own failure (with the offer), where decision 11 turned it into "Log in to the site inside Lectern".
- The macOS sign-in window was not tried in the running app when this was decided: WKWebView's store, the login window closing by itself and Sign out are checked against Tauri's and wry's source only.
- Revisit if a browser offers a supported way to share its login with other apps.

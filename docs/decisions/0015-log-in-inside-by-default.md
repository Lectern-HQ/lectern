# 15. Log in inside Lectern by default, a browser's login only if turned on

Status: accepted, 2026-12-22. Replaces [decision 4](0004-no-login-inside-the-app.md), [decision 11](0011-log-in-inside-when-the-browser-keeps-its-login.md) and [decision 12](0012-sign-in-window-instead-of-cookies-txt.md) on which login is used. What decisions 11 and 12 say about the login window, its store and Sign out still holds.

## Context

Lectern read the login of the student's browser first and logged in inside its own window only when that failed. The first run therefore asked which browser to use and explained the Keychain or Full Disk Access before anything worked, the rule differed between macOS and Windows, and each browser that could not be read had its own failure. Logging in once inside Lectern works the same on both systems and needs no permission.

## Decision

Logging in inside Lectern is the one default, on macOS and Windows. Reading a browser's login is a setting, "Use a browser's login instead", off by default.

- **Off, nothing looks at a browser**: no list of browsers, no scan for logins, no Keychain, no Full Disk Access, neither for the link check nor for a job. `settings::browser_to_read` is the one gate; the functions that look at a browser take the browser it gives, so they cannot run without one. Only the commands of the screens that list browsers (`browsers`) do so on their own.
- **On**, only the chosen browser's login is read, first. The cookie library can only look in every browser at once for which ones have a login for the site (without reading it); the link check keeps the chosen one's answer and Settings shows them all. If reading it fails, or the site refuses its login, the login made inside is used if there is one. So "Log in here" helps after every such failure. A Chromium browser on Windows still cannot be chosen.
- **The link check says which case it is** (`LoginCase`): the user will log in inside, is signed in inside, or the chosen browser has a login, has none, or cannot be checked before the job.
- **People who update** with a browser chosen are told once that Lectern no longer reads it, and can keep using it. Every version up to 0.4.2 saved the chosen browser and none saved the setting, so a browser without the setting means an update. A first choice made in this version saves the setting too. Someone whose browser was never read (Chromium on Windows) sees no notice, as nothing changes for them.

## Consequences

- The first run needs only the speech model.
- People who update log in once inside Lectern, unless they keep their browser.
- "Signed in" means that Lectern's store has a cookie it would send to the link. Cookies of other sites never count, but a site can set a cookie before anyone logs in, and can end a login early. Only the download proves a login; if the site refuses it, the job says the login has expired and offers the login again.
- While the setting is on, a job reads the browser first even after a login made inside, so macOS can still ask for the Keychain. Where the window offers "Log in here" to avoid that question (before the first job, and after the Keychain was refused), it must turn the setting off first.
- Whether macOS will ask for the Keychain is not known without asking. Lectern says it may until it has read that browser's key once. Someone who chose Allow instead of Always Allow is asked again without that notice.
- A login that is a session cookie (as UNIGE's) may not survive quitting Lectern, as decision 11 says.
- Revisit if a lecture site refuses to be logged in to inside an app's window.

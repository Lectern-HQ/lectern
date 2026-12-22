# 5. Our own cookie reader instead of `rookie`

Status: accepted, 2026-10-13. Windows (lectern-cookie-reader 0.4.0, 2026-10-16) is the exception to the Apple Security framework below: the key is read from the browser's `Local State` file and unprotected with DPAPI for the current user, which shows no dialog.

## Context

To use the browser's session, Lectern reads the lecture site's cookies from the browser's cookie database. The `rookie` crate (version 0.5.6) does this for many browsers. Reading its source showed three problems:

1. It gets the browser's key by running `/usr/bin/security find-generic-password -w`. The macOS dialog then names `security`, not Lectern, and after "Always Allow" any program on the Mac can read that key silently.
2. It filters domains with `host_key LIKE '%domain%'` built by string formatting: `unige.ch` also matches `unige.ch.example.com`, and the query is not parameterised.
3. If reading the key fails, it silently tries the password `peanuts`, so a denied dialog looks like "no cookies".

## Decision

Lectern has its own small Rust library, `lectern-cookie-reader`, published as open source (decision 7). It reads the key only through Apple's Security framework, matches cookie domains by the browser rules with parameterised queries, copies the database before reading it, checks the database version and Chromium's host hash, and reports a denied dialog as its own error.

## Consequences

- The macOS permission belongs to Lectern's own signed app.
- We maintain the browser table ourselves (folders and Keychain names, checked against yt-dlp's table).
- If a browser changes its format, the library refuses instead of returning wrong values, and the login made inside Lectern is the fallback ([decision 12](0012-sign-in-window-instead-of-cookies-txt.md); until then, a dropped `cookies.txt`).

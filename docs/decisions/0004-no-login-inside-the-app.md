# 4. No login inside the app

Status: accepted, 2026-10-07. Partly replaced by [decision 11](0011-log-in-inside-when-the-browser-keeps-its-login.md), 2026-12-03, for a browser that keeps its login to itself on Windows.

## Context

Lecture platforms need the student's university login. An app could show its own login page, or ask for the password and log in for the user.

## Decision

Lectern never shows a login page, never asks for, sees or stores a password. The student logs in only in their own browser. Lectern uses that existing session: it reads the lecture site's cookies from the browser (decision 5), or the student drops in a `cookies.txt` exported from the browser.

## Consequences

- Nothing in Lectern can leak a university password, and Lectern never handles the two-step login (SWITCH edu-ID).
- UNIGE's rule against disclosing or lending one's password is respected.
- The session expires (about 2 hours after the last visit on UNIGE's media server), so Lectern must say "open any lecture in your browser, then try again" when it does.
- On macOS, the operating system may show its own Keychain dialog asking for the Mac password. That dialog belongs to macOS, and Lectern explains it before it appears.

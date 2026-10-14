# 7. Open source for the cookie reader only

Status: accepted, 2026-10-13.

## Context

Lectern reads browser logins, so users and security tools need to be able to check exactly what it does. Lectern is also a paid app.

## Decision

The part that touches browser data, `lectern-cookie-reader`, is a public repository under the Apache License 2.0 (permissive, with an explicit patent licence, so the closed app can use it). The rest of the app is closed source.

## Consequences

- Anyone can check that only the requested site's cookies are read, that the key comes from Apple's Security framework, and that values never appear in errors.
- The app depends on the library pinned to a release tag, so what users run is a published version.
- Trust in the closed part rests on the open reader, a plain privacy page, and signed releases.

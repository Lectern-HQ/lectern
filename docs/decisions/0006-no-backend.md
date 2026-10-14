# 6. No accounts, no backend, no transcription on a server

Status: accepted, 2026-10-13.

## Context

Transcription could run on a server instead of the student's computer. That server would receive recordings with the teacher's and other students' voices, which makes its operator responsible for that personal data under the Swiss Federal Act on Data Protection and the GDPR (privacy policy, security, transfers abroad). It very likely goes against UNIGE's rules on recordings, and needs paid GPU servers, so accounts and billing. Locally, a 1h45 lecture takes about 4 to 6 minutes on Apple Silicon (decision 1).

## Decision

Everything runs on the student's computer. No accounts, no server that receives cookies, recordings or transcripts. Preferences, word lists and history are stored locally. The only network traffic is the lecture download, update checks, and the licence check (only the licence key is sent).

## Consequences

- Nothing about lectures, cookies or transcripts can leak from a server, because there is none.
- No server costs, so no need to charge for them.
- Slow computers (Intel Macs, Windows laptops without a GPU) transcribe slowly. Revisit only for them, and only with the founder's agreement.
- Usage is counted without accounts: download counts and update checks, and an optional anonymous ping that users opt in to.

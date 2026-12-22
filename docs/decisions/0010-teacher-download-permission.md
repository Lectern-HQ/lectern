# 10. Ask whether the teacher allows downloads, until it can be checked

Status: proposed, 2026-10-16.

Update, 2026-12-22: the question is now a box to tick under the link ("My teacher allows downloading this recording"), not ticked at first and for that link only (#379). Nothing starts without it, so there is no "not allowed" or Cancel answer any more. The rest stands.

## Context

At UNIGE the teacher decides for each recording whether it may be downloaded (#8). Lectern must respect that before it is sold. Where the setting can be seen (the page, the player or an API) is not known yet: finding it needs a logged-in look at recordings with downloads on and off (#38). Other universities' platforms may show it differently, or not at all.

## Decision

Until the setting can be read, Lectern asks before every download: "Does your teacher allow downloads?" with three answers.

- It is allowed: the job starts.
- It is not allowed: nothing is downloaded, and Lectern says downloads are turned off for this lecture and that the user can ask the teacher for the file. Lectern does not write or open an email for the user (Luca, 2026-10-16: not wanted).
- Cancel (Escape or the close button): nothing happens, no answer is kept, and the next Transcribe asks again.

## Consequences

- The user's answer is trusted; Lectern cannot tell a wrong one. This limitation is said in the question itself ("cannot check it yet").
- When #38 finds where UNIGE shows the setting, Lectern reads it there and asks only where a site does not show it.
- Revisit before the paid release.

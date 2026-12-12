# Scholarship tracker

A one-page site listing the scholarships a 200-level MBBS student at ESUT can use: the status of each, who qualifies, how to prepare, the official link, and a Remind me button.

## How it's built

- `data.json` holds all the content. Edit only this file.
- `node build.mjs` regenerates `index.html` and the calendar files (`remind-*.ics`) from it. There are no dependencies.
- Vercel serves the folder as a static site. A push to `main` redeploys it.

## Updating (done every 3 days)

1. Check each scholarship's official page and recent news for a new round, deadline or rule change.
2. Edit `data.json`:
   - `status`: `open` (needs `deadline`, YYYY-MM-DD), `watch` (no fixed date), `upcoming` (needs `expect`, YYYY-MM), or `later`.
   - Update `when`, `who`, `worth`, `prep`, `link` and `remind` to match what you found.
   - Move schemes that have closed into `closed`, with a one-line note.
   - Add a new scheme only if a 200L medical student at a state university can apply, and link its official page.
   - Set `updated` to today's date.
3. Run `node build.mjs`, then commit and push.

Reminders run 09:00–09:30 Lagos time. On iPhone the button opens the `.ics` file; everywhere else it opens Google Calendar with the event filled in.

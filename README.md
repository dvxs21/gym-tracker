# Gym Tracker

A private, single-page gym consistency tracker. It records two numbers per day, **minutes trained** and **exercises completed**, and shows them as monthly totals plus a 52-week heatmap. No reps, sets, weights, or exercise names.

- No account, backend, analytics, or API keys. Static files only.
- Workouts are saved in your browser's `localStorage` under one app-specific key: `gym-tracker:workouts:v1`. The app never calls `localStorage.clear()` and never touches other keys.
- Dates are stored as local `YYYY-MM-DD` calendar days, so time zones and UTC conversion can't shift them.

## Your data: read this

- Data lives **only in the browser on the device you used**. There is no sync between devices or browsers.
- Clearing site data, using private browsing, or some browser cleanup tools can **erase it**. Export a backup regularly (**Export** at the bottom of the page).
- `localhost` and the published GitHub Pages site are different origins and keep **separate** storage. Use Export on one and Import on the other to move entries.
- Import validates the whole file first. If anything is wrong (bad JSON, invalid date, future date, non-whole numbers, duplicate days), nothing changes. A valid import **replaces** all entries, after a confirmation.
- Backups are named `gym-tracker-backup-YYYY-MM-DD.json` and are git-ignored. Don't commit them. The deploy artifact contains only the built `dist/` folder, never workout data.

## Run locally

Requires Node 20+ (22 recommended).

```bash
npm install
npm run dev          # http://localhost:5173/
```

Production build, served under the same subpath GitHub Pages uses:

```bash
npm run build        # outputs dist/ with base /gym-tracker/
npm run preview      # http://localhost:4173/gym-tracker/
```

To build for a different repository name: `BASE_PATH=/my-repo/ npm run build`.

## Tests

```bash
npm test             # unit tests (dates, heatmap layout, validation, storage)
npm run test:tz      # unit tests in Los Angeles, Auckland and UTC time zones
npm run test:e2e     # browser tests against the production build at /gym-tracker/
```

The first time you run the browser tests on your machine, install Chromium for Playwright:

```bash
npx playwright install chromium
```

## Deploy to GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds the site and deploys `dist/` on every push to `main` (and can be run manually from the Actions tab). It sets the base path from the repository name, so it works at `https://<username>.github.io/<repo>/`.

One-time setup:

1. Push this repository to GitHub.
2. Open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push to `main` (or run the workflow from **Actions → Deploy to GitHub Pages → Run workflow**). The deploy job prints the site URL when it finishes.

Notes:

- If the repository is your user site (`<username>.github.io`), it is served from `/`. Change `BASE_PATH` in the workflow to `/`.
- The app is a single page with no routes, so refreshing never hits a missing path.

## Project layout

```
index.html            page shell
src/main.ts           UI: stats, heatmap, log sheet, confirm dialog, backup
src/dates.ts          local-date helpers (no UTC conversion)
src/heatmap.ts        52-week Monday-start layout and keyboard movement
src/model.ts          validation, monthly totals, minute ranges
src/storage.ts        versioned localStorage + backup export/import validation
src/styles.css        visual design
tests/unit/           Vitest unit tests
tests/e2e/            Playwright tests (phone + desktop)
```

## Heatmap

- One square per week: the last 52 Monday-start weeks in 4 rows of 13, oldest at top-left, the current week at bottom-right. Fits a phone screen without sideways scrolling.
- Shading by total minutes that week: none, 1–89, 90–179, 180–269, 270+ (`WEEK_THRESHOLDS` in `src/model.ts`). The current week fills in as you log.
- The current week has an inner ring; the selected week has an outer ring.
- Selecting a week shows its totals and a row of 7 day circles (logged days show their minutes). Tap a day to log it, or to edit or delete it.
- Keyboard: Tab enters the grid once. Arrow Left/Right move a week, Up/Down a row (13 weeks), Home/End the start/end of the row, Ctrl+Home/End the oldest week/this week. Enter moves into the selected week's days.

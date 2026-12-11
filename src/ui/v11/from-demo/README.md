# Parked demo screens

Source for screens that the cancelled demo built and the real app does not have yet. Nothing here is imported by app code, served by a route, or loaded by a page. `public/v11/` does not contain these files, so they are not reachable until someone wires them in.

The `.ts` files still typecheck and lint with the rest of the project, so no ignore entries were added. Do not import them until the TODOs are done.

All prices in the sample data are invented. Never show them as live.

## City detail page

What it shows: one city for the trip. Header with blurb and fixed-event day, cost per person (low, typical, high for lodging and daily spend, plus the getting-here leg), a day-by-day band, a per-day plan with suggestions, and a grid of things to do you can add to a day.

Files, with their origin:

- `city.js` from `public/v11/demo-city.js`
- `city.css` from `public/v11/demo-city.css`
- `city-page.ts` from `src/demo/city-page.ts` (HTML shell, now takes its inputs as arguments)
- `city-sample-data.ts` from `src/demo/city.ts` plus the sample cities, legs, activities and suggestions from `src/demo/fixture.ts`

To go live it needs:

- A route such as `src/app/trips/[id]/cities/[code]/route.ts` that builds a `CityModel` from the saved route (`src/ui/v11/live-routes.ts`) and calls `renderCityPage`.
- Real lodging and daily-spend quotes per city in place of the sample tiers, and the real leg quote for "Getting here".
- Real activity and suggestion content, or remove that section.
- Persisted day plans per traveler (table plus API). `city.js` keeps plans in memory only.
- Copy `city.js`, `city.css` and `proposals.js` into `public/v11/`. The trip page link into this screen already exists as `cityBase` in `public/v11/trip.js`.

## Proposal Accept and Decline

What it shows: when a traveler proposes a city, the coordinator sees Accept and Decline on the city card and the city page. Everyone else sees "Waiting on <coordinator>".

Files: `proposals.js` and `proposals.css`, extracted from `public/v11/demo.js` (`answerProposal`, `proposalControls`, the proposal rendering) and the `.demo-prop` and `.demo-wait` rules in `demo-city.css`, renamed to `.prop-actions` and `.prop-wait`.

To go live it needs:

- An API route to answer a proposal, for example `POST /api/v11/trips/[id]/proposals/[cityId]` with `{ answer: "accepted" | "declined" }`. The server must check the caller is the coordinator, record the decision, and add the city to the plan or drop it. Wire it through `LayoverProposals.onAnswer`.
- The live trip payload must list proposed cities and who suggested them.

## Rank progress line

What it shows: "Alex and Casey have ranked. You haven't yet." (or "Waiting on ..."), the progress bar, and the "2 of 3 have ranked" counters on the trip page, rank page and cities summary.

File: `rank-progress.js`, extracted from the "one word for it: rank" block of `public/v11/demo.js`. It reads `window.LAYOVER_RANK_PROGRESS`.

To go live it needs the server to send that object, built from the real members and who has saved a ranking. Check the live rank page first: some of these counters already exist, so wire this only where it fills a gap.

## Dormant Lab text box (not in this folder)

`public/v11/lab-live.js` has a free-text ask box gated by `LAB.askText`. It is off in live pages. To turn it on, `/api/v11/trips/[id]/lab` must accept a `text` field (the client already sends it), turn it into the same edits the chips produce, and the server must set `askText: true` in the Lab payload.

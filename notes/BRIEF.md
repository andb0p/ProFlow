# ProFlow — brief
Last updated: 2026-12-14 (Europe/Stockholm)
Owner: [andb0p](https://github.com/andb0p) | Repository: [andb0p/proflow](https://github.com/andb0p/proflow), branch `main`

## Goal
A generic, open-source browser tool that draws process flowcharts (steps with deliverable tables, gates, waits, loops), built in an editor on the page or from an Excel file. Public and free of company content, so it is easy to get approved for use at work.

## Status
- Version 0.4.0 works: build the chart in the browser editor or open/drop an .xlsx; live redraw; download Excel, SVG or PNG. Template and bakery example in the repo.
- `AI_PROMPT.md` converts an existing process (screenshot/PDF) via Copilot; it must be updated with every format change (rule in `CLAUDE.md`, checked by `tools/check_prompt.py`).
- Used daily for Anders' own process chart; that file is private and never goes in this repo.
- Repo is still **private**; GitHub Pages is off (checked 2026-12-14 via the GitHub API). Anders makes it public and turns on Pages himself (Settings → General → Danger Zone → Change visibility; Settings → Pages → Deploy from a branch → main / root). Planned URL: https://andb0p.github.io/proflow/

## Stack
Static page, no build, no dependencies: `index.html`, `app.js` (page), `editor.js` (editor panel; state is the same Settings/Boxes/Items tables, draft in localStorage), `proflow.js` (engine: own .xlsx reader with DecompressionStream + DOMParser, own .xlsx writer (stored zip + SpreadsheetML), model, layout, routing, SVG). CSP `default-src 'self'`: no network requests. `tools/make_files.py` (openpyxl) generates the template and example. MIT licence.

## Architecture
- Excel sheets: Settings, Boxes (ID, Type, Label, Row, Column, Next, If no, Note), Items (deliverable rows per box), Help.
- Box types: Start, Step, Gate, Wait, End, Other (work in another process; Column S puts it left of the flow).
- Layout rules are numbered in `README.md` (fixed row gap, top-aligned L/R pairs, one split stem, rework lanes, loops on their target's side with labels at the source box, spread entries, arrowheads into targets).
- Downloads are named by version: template `ProFlow_Template_<version>.xlsx`, charts `<Title>_<Version>.svg/.png`.

## Done criteria
- Any file made from the template draws with no problems or console errors, and the example and a stress file render without overlaps.
- No company content anywhere in the repo or its history.

## Sources / open questions
- Rules and limits: `README.md`. Tests are run ad hoc with headless Chromium (not in the repo).
- Open: when to make the repo public.

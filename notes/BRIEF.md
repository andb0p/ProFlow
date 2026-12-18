# ProFlow — brief
Last updated: 2026-12-18 (Europe/Stockholm)
Owner: [andb0p](https://github.com/andb0p) | Repository: [andb0p/proflow](https://github.com/andb0p/proflow), branch `main`

## Goal
A generic, open-source browser tool that draws process flowcharts (steps with deliverable tables, gates, waits, loops), built in an editor on the page or from an Excel file. Public and free of company content, so it is easy to get approved for use at work.

## Status
- Version 0.5.0 works: editor (move boxes, parallel branches, table rows grid with find & replace, colour pickers, numbering, revision block), Save to the same .xlsx (Chrome/Edge), 12 drafts under Recent, zoom, copy image, print/PDF, Paste from AI, any number of boxes side by side, flow warnings linked to their box. One-file version in `dist/ProFlow.html`.
- `AI_PROMPT.md` converts an existing process (screenshot/PDF) via Copilot; it must be updated with every format change (rule in `CLAUDE.md`, checked by `tools/check_prompt.py`).
- Used daily for Anders' own process chart; that file is private and never goes in this repo.
- Repo is **public** (checked 2026-12-18). GitHub Pages: see HISTORY for whether it is on. Planned URL: https://andb0p.github.io/ProFlow/

## Stack
Static page, no build, no dependencies: `index.html`, `app.js` (page: open/save with the File System Access API, handles in IndexedDB, zoom, export, paste dialog), `editor.js` (editor panel; state is the same Settings/Boxes/Items tables, drafts in localStorage, pasted-answer parser), `proflow.js` (engine: own .xlsx reader with DecompressionStream + DOMParser, own .xlsx writer (stored zip + SpreadsheetML), model, layout, routing, SVG). CSP `default-src 'self'`: no network requests. `tools/make_files.py` (openpyxl) generates the template and example; `tools/build_single.py` builds `dist/ProFlow.html` (inline scripts allowed by SHA-256 hashes in the CSP). Tests: `tools/test.sh`. MIT licence.

## Architecture
- Excel sheets: Settings, Boxes (ID, Type, Label, Row, Column, Next, If no, Note), Items (deliverable rows per box), Help.
- Box types: Start, Step, Gate, Wait, End, Other (work in another process; Column S puts it left of the flow).
- Layout rules are numbered in `README.md` (fixed row gap, rows packed side by side in L/C/R order, boxes below their sources, one split stem, join line for 3+ branches, detours for arrows that skip rows, rework lanes, loops on their target's side with labels at the source box, spread entries, arrowheads into targets).
- Downloads are named by version: template `ProFlow_Template_<version>.xlsx`, charts `<Title>_<Version>.svg/.png`.

## Done criteria
- Any file made from the template draws with no problems or console errors, and the example and a stress file render without overlaps.
- No company content anywhere in the repo or its history.

## Sources / open questions
- Rules and limits: `README.md`. Tests: `tools/test.sh` (headless Chromium via Playwright).
- Open: when to make the repo public.

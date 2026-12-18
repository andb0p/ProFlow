# ProFlow

Process flowcharts built in your browser, or from an Excel file.

You describe the process: steps, gates, waits, parallel branches, and the deliverables in each step with their stages and roles. Do it in the editor on the page, in a spreadsheet, or let Copilot turn a screenshot of an existing process into one. ProFlow draws a clean, consistent chart as you go, saves it as an Excel file, and exports it as an image, SVG or PDF.

**Open the tool:** https://andb0p.github.io/ProFlow/

![Example chart](docs/example.png)

## Why it is safe to use with internal processes

- **Nothing is uploaded.** The page reads and writes your file with the browser's own functions and draws the chart on your computer.
- **Your drafts stay on your computer.** The editor keeps your last 12 charts in this browser's local storage, so they are still there when you come back. Clearing the browser's site data removes them.
- **No third-party code.** Plain HTML and JavaScript (about 2,700 lines), with no libraries, fonts, analytics or trackers.
- **Locked down.** The page's Content Security Policy forbids any request to other sites, so even a mistake in the code could not send data anywhere.
- **Readable.** Everything is in [`proflow.js`](proflow.js) (reading, writing and drawing), [`editor.js`](editor.js) (the editor panel) and [`app.js`](app.js) (buttons), so your IT department can review it in an afternoon.
- **Works offline.** [`dist/ProFlow.html`](dist/ProFlow.html) is the whole tool in one file: keep it on your desktop or in SharePoint and open it in the browser. Or serve the repository folder from any internal web server. No install.

## How to use it

### In the browser

1. Press **New chart**, **Open…** an Excel file, **Paste from AI**, or load one of the two examples under **More** (a small bakery process, or a complex product-development process with parallel branches, waits, loops and side processes). The editor on the left shows every box; the chart on the right redraws as you type.
2. Click a box in the list or in the chart to edit it: type, label, row, column, note, its arrows (pick the target box and a label) and, for a step, its table rows. Arrow keys move through the list.
3. Use **+ Step**, **+ Gate**, **+ Wait** and the other add buttons. A new box goes in after the selected one: the rows below move down and the selected box's arrows are passed on through the new box. Deleting a box joins the arrows into it to the boxes it pointed to.
4. Rearrange with **Up** and **Down** (or Alt+↑ ↓), and make parallel branches with **Beside row above / below**: the box moves next to the others and takes over their arrows in and out. Row numbers update by themselves.
5. **Table rows** shows every step's table rows in one grid, with **find and replace** (for example to rename a role everywhere).
6. **Settings** holds the title and version, a revision block (document, date, owner, approved by), automatic step numbering, stage letters and cell colours with colour pickers, and the table's columns.
7. **Save** (Ctrl+S) writes the chart to an Excel file. In Chrome and Edge it saves over the same file every time; the first time you save over a file you opened, it asks. Other browsers download a copy.
8. **Export** copies the chart as an image (paste it into PowerPoint, Teams or an e-mail), downloads PNG or SVG, or prints it fitted to one A4 or A3 page (choose *Save as PDF* in the print dialog).

Long text wraps inside the editor's fields, which grow to show all of it; Alt+Enter adds a line break in a table cell. Problems are listed above the chart; click one to jump to its box. Undo and redo work for every change (Ctrl+Z, Ctrl+Y). Zoom with **−** / **+**, Ctrl+scroll or **Fit**. **Recent** lists the charts this browser keeps. **Hide editor** gives the chart the whole page.

### From Excel

1. Download the template from the page, or from [`template/ProFlow_Template.xlsx`](template/ProFlow_Template.xlsx).
2. Fill in the **Boxes** and **Items** sheets. The **Help** sheet explains every column.
3. Open the file in ProFlow, or drag it onto the page.
4. After saving changes in Excel, press **More → Reload the file**.

Both ways use the same file: the editor reads and writes exactly the sheets described below.

### From an existing process, with an AI assistant

[`AI_PROMPT.md`](AI_PROMPT.md) is a ready-to-paste prompt for Copilot or another AI assistant. **Paste from AI → Copy the prompt for Copilot** puts it on your clipboard. Give it to Copilot with a screenshot or PDF of a process, copy the whole answer, and paste it into the same **Paste from AI** box: ProFlow draws the chart and shows Copilot's list of things to check. The prompt is updated with every format change.

## The spreadsheet

**Boxes**: one row per box.

| Column | Meaning |
|---|---|
| ID | Short unique name, used in Next and If no |
| Type | Start, Step, Gate, Wait, End or Other (work in another process) |
| Label | Text in the box (write your own numbering, e.g. 2a, 2b, or set `NumberSteps` to Yes) |
| Row | Rows are drawn top to bottom; boxes with the same Row sit side by side |
| Column | Order within a row: L, then C (centre line), then R; or S (side box, left of the whole flow). Two branches: L and R; three: L, C, R; four: L, L, R, R |
| Next | Arrows out: `P3 [Yes]; P4 [Yes: start right away]` |
| If no | Rework arrows from a gate, same syntax |
| Note | Step subtitle (start a line with `- ` for a bullet), gate note (e.g. who decides), wait time, or a small line under an End or Other box |

An arrow to an earlier row becomes a loop. `after:G1 [Next build]` makes a loop enter the line just below G1, before it splits.

**Items**: the rows of a step's table. Every column except `Box`, `Chapters` and `Pointer` is shown, in sheet order, so you can add or rename columns freely.

- **Stage columns** (default `Prelim, Release`) hold one letter each and are drawn as coloured cells.
- **Chapters**: parts listed under the name, separated by `|`.
- **Pointer**: who owns the work if it lives in another process. The row is drawn grey with an arrow to the owner.

**Settings**: title, version, revision block (`DocumentNo`, `Date`, `Owner`, `ApprovedBy`), automatic step numbering (`NumberSteps`: Yes numbers steps 1, 2, 3a, 3b… from their rows), stage letters and colours, column names, gaps, legend texts and a default note for every gate. `Colours` gives chosen values a coloured cell background, so you can skim who does what, with a legend entry, e.g. `Lead: Engineer=#A5F3FC, Designer=#FDBA74` (several columns: separate with `;`).

## Layout rules

ProFlow applies these rules so that every chart reads the same way:

1. One fixed vertical gap between all rows.
2. Boxes in the same row sit side by side and are top-aligned, separated by one narrow seam. An even number is centred on a seam, an odd number on the middle box, so a left/right pair shares the seam on the centre line.
3. A left or right box alone in its row continues its branch: it lines up under the box it comes from, or under the last box in that column, so you can draw a side chain next to a parallel step.
4. A box is always drawn below every box with an arrow into it. Gates sit on the centre line unless placed in a side column.
5. Two branches join a gate from its sides; three or more meet on one join line above the box they join. Two or more arrows down from one box always split from one shared stem.
6. An arrow that skips rows goes around the boxes in between, in its own lane, instead of through them.
7. Labels on arrows sit halfway along the arrow. A shared label goes on the stem; different labels go halfway down their own branch.
8. Rework lines (dashed orange) run tight beside the arrow they return along, with the label on the outside.
9. Rework to a box further up runs in its own lane. One such line is labelled halfway along; when a gate has several, each label sits on the line into its own target and its lane leaves room for it.
10. Loops (dashed purple) run in tight lanes on the side of their target: left for left and centre boxes, right for right-hand boxes. The lower target gets the inner lane.
11. Loop labels sit where the loop leaves its box, so you read the label and follow the line up. Two loops from one side of a box: the upper label goes above its line, the lower one below. More than two: each label sits on the line into its own target. A line break typed in Excel is kept; otherwise a label breaks before a bracket.
12. Several lines into the same side of a box are spread apart, so they never meet at one point.
13. Arrowheads always point into the target.
14. Only the title and a legend at the top, and the revision block at the bottom right. Everything else is in the boxes, where people look for it.

## Limits

- Any number of boxes can sit side by side, but more than four makes a very wide chart; ProFlow warns about it.
- Needs a current browser: Chrome or Edge 86+, Firefox 113+ or Safari 16.4+. Saving over the same file needs Chrome or Edge; other browsers download a copy.
- Opening `index.html` straight from disk works, but **Load the example** and **Copy the prompt** need the page served, or the one-file version `dist/ProFlow.html`.
- Drafts live in one browser on one computer. Save to a file to move a chart elsewhere.

## Development

The page needs no build: edit `proflow.js`, `editor.js`, `app.js` or `index.html` and reload. Before committing, run `tools/test.sh` (Python 3, and Node with Playwright). It runs:

- `tools/check_prompt.py`: `AI_PROMPT.md` still matches the version, box types and columns. Update the prompt with every format change.
- `tools/build_single.py --check`: `dist/ProFlow.html` is up to date. Rebuild it with `python3 tools/build_single.py` after any change to the page.
- `tools/tests/render.js`: draws the test charts in `tools/tests/cases.js` (plus the example, the template and the prompt's example) and compares them with the snapshots in `tools/tests/baseline`; it fails on overlapping boxes, lines through boxes or unexpected problems. After a deliberate layout change, look at the pictures (`--png DIR`) and accept them with `--update`.
- `tools/tests/fuzz.js`: draws hundreds of random charts and fails on errors, NaN or overlaps.
- `tools/tests/page.js`: uses the page like a person would (editing, moving, find and replace, colours, saving, drafts, zoom, export, paste from AI).
- `tools/tests/single.js`: opens the one-file version from disk.

The template and example are created by `python3 tools/make_files.py`, which needs openpyxl. The complex example is written by `node tools/make_complex_example.js` from the `complexProduct` test chart, with ProFlow's own Excel writer. The setting descriptions are in `proflow.js` (`DEFAULTS`), `editor.js` (`SETTING_HELP`) and `make_files.py`; keep them in step. The version is set in `proflow.js` (`version`); the template downloads as `ProFlow_Template_<version>.xlsx`, and charts save as `<Title>_<Version>.xlsx/.svg/.png` from the file's Settings.

## Licence

MIT. See [LICENSE](LICENSE).

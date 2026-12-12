# ProFlow

Process flowcharts from an Excel file, drawn in your browser.

You describe the process in a spreadsheet: steps, gates, waits, and the deliverables in each step with their stages and roles. ProFlow draws a clean, consistent chart and lets you download it as SVG or PNG.

**Open the tool:** https://andb0p.github.io/ProFlow/

![Example chart](docs/example.png)

## Why it is safe to use with internal processes

- **Nothing is uploaded.** The page reads your file with the browser's own functions and draws the chart on your computer.
- **No third-party code.** Plain HTML and JavaScript (about 800 lines), with no libraries, fonts, analytics or trackers.
- **Locked down.** The page's Content Security Policy forbids any request to other sites, so even a mistake in the code could not send data anywhere.
- **Readable.** Everything is in [`proflow.js`](proflow.js) (drawing) and [`app.js`](app.js) (buttons), so your IT department can review it in an afternoon.
- **Works offline.** Download the repository and serve the folder from any internal web server. It has no build step and no install.

## How to use it

1. Download the template from the page, or from [`template/ProFlow_Template.xlsx`](template/ProFlow_Template.xlsx).
2. Fill in the **Boxes** and **Items** sheets. The **Help** sheet explains every column.
3. Open the file in ProFlow, or drag it onto the page.
4. Download SVG or PNG. After saving changes in Excel, press **Reload file**.

## The spreadsheet

**Boxes**: one row per box.

| Column | Meaning |
|---|---|
| ID | Short unique name, used in Next and If no |
| Type | Start, Step, Gate, Wait or End |
| Label | Text in the box (write your own numbering, e.g. 2a, 2b) |
| Row | Rows are drawn top to bottom |
| Column | C (centre line), L or R (left or right of it) |
| Next | Arrows out: `P3 [Yes]; P4 [Yes: start right away]` |
| If no | Rework arrows from a gate, same syntax |
| Note | Step subtitle, gate note (e.g. who decides) or wait time |

An arrow to an earlier row becomes a loop. `after:G1 [Next build]` makes a loop enter the line just below G1, before it splits.

**Items**: the rows of a step's table. Every column except `Box`, `Chapters` and `Pointer` is shown, in sheet order, so you can add or rename columns freely.

- **Stage columns** (default `Prelim, Release`) hold one letter each and are drawn as coloured cells.
- **Chapters**: parts listed under the name, separated by `|`.
- **Pointer**: who owns the work if it lives in another process. The row is drawn grey with an arrow to the owner.

**Settings**: title, version, stage letters and colours, column names, gaps, legend texts and a default note for every gate.

## Layout rules

ProFlow applies these rules so that every chart reads the same way:

1. One fixed vertical gap between all rows.
2. Boxes in the same row are top-aligned. A left/right pair shares one narrow seam on the centre line.
3. A left or right box alone in its row lines up under the last box in that column, so you can draw a side chain next to a parallel step.
4. Gates sit on the centre line unless placed in a side column.
5. Joins enter a gate from its sides. Splits leave from one stem.
6. Rework lines (dashed orange) run tight beside the arrow they return along, with the label on the outside. Rework to a box further up runs in its own lane, with the label halfway along.
7. Labels on gate arrows sit halfway along the arrow.
8. Loops (dashed purple) run in tight lanes on the left, the lower target on the inner lane, with each label next to its own line.
9. Arrowheads always point into the target.
10. Only the title and a legend at the top. Everything else is in the boxes, where people look for it.

## Limits

- At most two boxes side by side in one row (left and right of the centre line).
- Loops are always drawn on the left.
- Needs a current browser: Chrome or Edge 80+, Firefox 113+ or Safari 16.4+.
- `Load example` needs the page to be served (GitHub Pages or any web server). When you open `index.html` straight from disk, use `Open Excel file` instead.

## Development

The template and example are created by `python tools/make_files.py`, which needs openpyxl. The page itself needs no build: edit and reload.

## Licence

MIT. See [LICENSE](LICENSE).

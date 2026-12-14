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
| Type | Start, Step, Gate, Wait, End or Other (work in another process) |
| Label | Text in the box (write your own numbering, e.g. 2a, 2b) |
| Row | Rows are drawn top to bottom |
| Column | C (centre line), L or R (left or right of it), or S (side box, left of the whole flow) |
| Next | Arrows out: `P3 [Yes]; P4 [Yes: start right away]` |
| If no | Rework arrows from a gate, same syntax |
| Note | Step subtitle (start a line with `- ` for a bullet), gate note (e.g. who decides), wait time, or a small line under an End or Other box |

An arrow to an earlier row becomes a loop. `after:G1 [Next build]` makes a loop enter the line just below G1, before it splits.

**Items**: the rows of a step's table. Every column except `Box`, `Chapters` and `Pointer` is shown, in sheet order, so you can add or rename columns freely.

- **Stage columns** (default `Prelim, Release`) hold one letter each and are drawn as coloured cells.
- **Chapters**: parts listed under the name, separated by `|`.
- **Pointer**: who owns the work if it lives in another process. The row is drawn grey with an arrow to the owner.

**Settings**: title, version, stage letters and colours, column names, gaps, legend texts and a default note for every gate. `Colours` gives chosen values a coloured cell background, so you can skim who does what, with a legend entry, e.g. `Lead: Engineer=#A5F3FC, Designer=#FDBA74` (several columns: separate with `;`).

## Layout rules

ProFlow applies these rules so that every chart reads the same way:

1. One fixed vertical gap between all rows.
2. Boxes in the same row are top-aligned. A left/right pair shares one narrow seam on the centre line.
3. A left or right box alone in its row lines up under the last box in that column, so you can draw a side chain next to a parallel step.
4. Gates sit on the centre line unless placed in a side column.
5. Joins enter a gate from its sides. Two or more arrows down from one box always split from one shared stem.
6. Labels on arrows sit halfway along the arrow. A shared label goes on the stem; different labels go halfway down their own branch.
7. Rework lines (dashed orange) run tight beside the arrow they return along, with the label on the outside.
8. Rework to a box further up runs in its own lane. One such line is labelled halfway along; when a gate has several, each label sits on the line into its own target and its lane leaves room for it.
9. Loops (dashed purple) run in tight lanes on the side of their target: left for left and centre boxes, right for right-hand boxes. The lower target gets the inner lane.
10. Loop labels sit where the loop leaves its box, so you read the label and follow the line up. Two loops from one side of a box: the upper label goes above its line, the lower one below. More than two: each label sits on the line into its own target. A line break typed in Excel is kept; otherwise a label breaks before a bracket.
11. Several lines into the same side of a box are spread apart, so they never meet at one point.
12. Arrowheads always point into the target.
13. Only the title and a legend at the top. Everything else is in the boxes, where people look for it.

## Limits

- At most two boxes side by side in one row (left and right of the centre line).
- Needs a current browser: Chrome or Edge 80+, Firefox 113+ or Safari 16.4+.
- `Load example` needs the page to be served (GitHub Pages or any web server). When you open `index.html` straight from disk, use `Open Excel file` instead.

## Development

The template and example are created by `python tools/make_files.py`, which needs openpyxl. The version is set in `proflow.js` (`version`); the template downloads as `ProFlow_Template_<version>.xlsx`, and charts download as `<Title>_<Version>.svg/.png` from the file's Settings. The page itself needs no build: edit and reload.

## Licence

MIT. See [LICENSE](LICENSE).

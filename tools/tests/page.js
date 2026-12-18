/*
 * Page test: uses ProFlow in headless Chromium the way a person would.
 *   node tools/tests/page.js [--shots DIR]
 * Files are served from the repository through Playwright (no web server). The file pickers, clipboard and print
 * dialog are replaced by stand-ins that record what ProFlow hands them, so saving, copying and printing are checked too.
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const BASE = "http://proflow.test/";
const args = process.argv.slice(2);
const SHOTS = args.includes("--shots") ? path.resolve(args[args.indexOf("--shots") + 1]) : null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".xlsx": "application/octet-stream", ".md": "text/markdown" };

let failed = 0;
const check = (ok, what, detail) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : "   → " + JSON.stringify(detail))); };

async function serve(ctx) {
  await ctx.route(BASE + "**", (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\//, "")) || "index.html";
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: "not found" });
    route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || "application/octet-stream" });
  });
}

// stand-ins for the file pickers, clipboard and print: they keep what they are given in window.__t
const STANDINS = () => {
  window.__t = { saved: [], opened: 0, clip: null, printed: 0, nextOpen: null };
  const fakeHandle = (name, bytes) => ({
    kind: "file", name,
    queryPermission: async () => "granted", requestPermission: async () => "granted",
    getFile: async () => new File([bytes || new Uint8Array()], name),
    createWritable: async () => {
      const parts = [];
      return { write: async (b) => parts.push(b), close: async () => { const buf = await new Blob(parts).arrayBuffer(); window.__t.saved.push({ name, bytes: Array.from(new Uint8Array(buf)) }); bytes = new Uint8Array(buf); } };
    },
  });
  window.__fakeHandle = fakeHandle;
  window.showSaveFilePicker = async (o) => fakeHandle(o.suggestedName || "chart.xlsx");
  window.showOpenFilePicker = async () => { window.__t.opened++; return [window.__t.nextOpen]; };
  if (!window.ClipboardItem) window.ClipboardItem = class { constructor(o) { this.o = o; } async getType(t) { return this.o[t]; } };   // hidden on plain http
  Object.defineProperty(navigator, "clipboard", { value: { write: async (items) => { const b = await items[0].getType("image/png"); window.__t.clip = b.size; }, writeText: async (t) => { window.__t.clip = t; } } });
  window.print = () => { window.__t.printed++; window.__t.printCss = (document.getElementById("printstyle") || {}).textContent; };
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  await serve(ctx);
  await ctx.addInitScript(STANDINS);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + ".png") }); } };
  const svg = () => page.evaluate(() => (document.querySelector("#view svg") || {}).outerHTML || "");
  const clean = (s) => s.replace(/ class="sel"/g, "").replace(/ style="[^"]*"/, "");
  const list = () => page.evaluate(() => Array.from(document.querySelectorAll(".ed-list tbody tr")).map((r) => r.innerText.replace(/\t/g, "|")));
  const state = () => page.evaluate(() => window.__ed ? null : null);
  const wait = (ms) => page.waitForTimeout(ms || 250);

  await page.goto(BASE);
  check(await page.locator("#empty").isVisible(), "empty page shows the start message");

  // example, select by clicking the chart, live edit
  await page.click("#more summary"); await page.click("#example"); await wait(500);
  const exampleSvg = await svg();
  check(exampleSvg.includes('data-box="P1"'), "example loads and draws");
  await shot("1-example");
  await page.click('g[data-box="P1"]'); await wait(150);
  check((await page.locator(".ed-head b").innerText()) === "Step P1", "clicking a box in the chart opens it in the editor");
  await page.locator(".ed-detail textarea").first().fill("1  Recipe development (edited)"); await wait(300);
  check((await svg()).includes("(edited)"), "typing a label redraws the chart");

  // move: G3 out of nothing; P4 up out of its parallel row, then back beside P3
  await page.click('.ed-list tr[data-id="P4"]'); await wait(100);
  await page.click('.ed-move button:has-text("Up")'); await wait(200);
  let rows = await list();
  const p4 = rows.find((r) => r.includes("|P4|")), p3 = rows.find((r) => r.includes("|P3|"));
  check(p4 && p3 && p4.split("|")[0] !== p3.split("|")[0] && p3.split("|")[1] === "C" && p4.split("|")[1] === "C", "Up takes a box out of a side-by-side row", { p3, p4 });
  await page.click('.ed-move button:has-text("Beside row below")'); await wait(200);
  rows = await list();
  const p4b = rows.find((r) => r.includes("|P4|")), p3b = rows.find((r) => r.includes("|P3|"));
  check(p4b.split("|")[0] === p3b.split("|")[0] && p3b.split("|")[1] === "L" && p4b.split("|")[1] === "R", "Beside row below puts it back as a left/right pair", { p3b, p4b });
  check(rows.map((r) => +r.split("|")[0]).every((v, i, a) => !i || v === a[i - 1] || v === a[i - 1] + 1), "rows stay numbered 1, 2, 3 without gaps", rows);
  // keyboard: arrows move the selection, Alt+arrow moves the box
  await page.locator(".ed-list").focus();
  await page.keyboard.press("ArrowDown"); await wait(100);
  check((await page.locator(".ed-head b").innerText()) !== "Step P4", "arrow key selects the next box");
  const before = await list();
  await page.keyboard.press("Alt+ArrowUp"); await wait(200);
  check(JSON.stringify(before) !== JSON.stringify(await list()), "Alt+arrow moves the selected box");
  await page.click('.ed-tabs button[title^="Undo"]'); await wait(200);
  check(JSON.stringify(before) === JSON.stringify(await list()), "undo puts it back");

  // a third parallel box, joined and drawn without overlap
  await page.click('.ed-list tr[data-id="P3"]'); await wait(100);
  await page.click('.ed-add button:has-text("+ Step")'); await wait(200);
  const newId = (await page.locator(".ed-head b").innerText()).split(" ")[1];
  await page.click('.ed-move button:has-text("Beside row above")'); await wait(300);
  rows = await list();
  const sameRow = rows.filter((r) => r.split("|")[0] === rows.find((x) => x.includes("|P3|")).split("|")[0]);
  check(sameRow.length === 3, "a third box can sit beside the pair", sameRow);
  await shot("2-three-parallel");
  const probs = await page.evaluate(() => document.getElementById("problems").innerText);
  check(probs === "", "three side by side draw with no problems", probs);
  const links = await page.evaluate((id) => { const s = window.ProFlowEditor && document.querySelector(".ed-detail"); return Array.from(document.querySelectorAll(".ed-detail .ed-link select")).map((x) => x.value); }, newId);
  check(links.length === 1 && links[0] === "G3", "the new parallel box points where its neighbours point", links);
  const g2 = await page.evaluate(() => (document.querySelector('#view svg').outerHTML.match(/data-box="G2"/) || []).length);
  check(g2 === 1, "the chart still has gate G2");

  // problems are clickable and select their box
  await page.click('.ed-detail .ed-link button.x'); await wait(300);   // remove its only arrow out
  const go = page.locator(`#problems button.go[data-box="${newId}"]`).first();
  check(await go.count() > 0, "a problem names the box it is about");
  await page.click('.ed-head button[title="Close"]'); await wait(100);
  await go.click(); await wait(200);
  check((await page.locator(".ed-head b").innerText()).endsWith(newId), "clicking a problem opens its box");

  // long text wraps and the field grows, instead of scrolling sideways
  await page.click('.ed-tabs button:has-text("Boxes")'); await page.click('.ed-list tr[data-id="P1"]'); await wait(150);
  const cell = page.locator(".ed-items textarea.name").first();
  const h0 = await cell.evaluate((t) => t.offsetHeight);
  await cell.fill("Recipe card with every ingredient, the method, the allergens and the shelf life written out in full"); await wait(200);
  const fitInfo = await cell.evaluate((t) => ({ h: t.offsetHeight, sw: t.scrollWidth, cw: t.clientWidth, sh: t.scrollHeight, ch: t.clientHeight }));
  await shot("2b-wrapping");
  check(fitInfo.h > h0 * 2 && fitInfo.sw <= fitInfo.cw && fitInfo.sh <= fitInfo.ch + 1, "a long table cell wraps and grows to show all its text", { h0, ...fitInfo });
  const widths = await page.$$eval(".ed-items tbody tr:first-child textarea", (ts) => ts.map((t) => t.clientWidth));
  check(widths.every((w) => w >= 110) && fitInfo.cw >= 190, "table cells keep a usable width while they wrap", widths);
  await cell.press("End"); await cell.press("Alt+Enter"); await cell.type("second line"); await wait(200);
  check((await cell.inputValue()).endsWith("\nsecond line"), "Alt+Enter adds a line break in a table cell");
  const arrowLabel = page.locator(".ed-detail .ed-link textarea").first();
  await arrowLabel.fill("a long arrow label that is far wider than its field in the panel"); await arrowLabel.press("Enter"); await wait(200);
  const al = await arrowLabel.evaluate((t) => ({ v: t.value, sw: t.scrollWidth, cw: t.clientWidth, h: t.offsetHeight }));
  check(!al.v.includes("\n") && al.sw <= al.cw && al.h > 40 && al.cw >= 90, "an arrow label wraps, and Enter adds no line break", al);
  await page.click('.ed-tabs button[title^="Undo"]'); await page.click('.ed-tabs button[title^="Undo"]'); await wait(200);   // the cell and the arrow label
  await page.setViewportSize({ width: 1200, height: 950 }); await wait(300);
  const narrower = await page.locator(".ed-detail textarea").first().evaluate((t) => ({ sh: t.scrollHeight, ch: t.clientHeight }));
  check(narrower.sh <= narrower.ch + 1, "fields fit their text again after the window changes size", narrower);
  await page.setViewportSize({ width: 1500, height: 950 }); await wait(200);

  // table rows: find and replace across steps
  await page.click('.ed-tabs button:has-text("Table rows")'); await wait(100);
  await page.fill('.ed-find input[placeholder="Find"]', "Head baker"); await wait(100);
  const found = await page.locator(".ed-find .muted").innerText();
  check(/^\d+ found$/.test(found) && +found.split(" ")[0] >= 3, "find counts matches in all steps", found);
  await page.fill('.ed-find input[placeholder="Replace with"]', "Master baker");
  await page.click('.ed-find button:has-text("Replace all")'); await wait(300);
  const after = await svg();
  check(after.includes("Master baker") && !after.includes("Head baker<"), "replace all changes every step's table", { has: after.includes("Master baker") });
  await shot("3-table-rows");

  // settings: colour picker writes the Colours setting, numbering renumbers
  await page.click('.ed-tabs button:has-text("Settings")'); await wait(100);
  const firstColour = page.locator('.ed-rule input[type=color]').first();
  await firstColour.evaluate((el) => { el.value = "#123456"; el.dispatchEvent(new Event("input", { bubbles: true })); }); await wait(300);
  check((await svg()).toLowerCase().includes("#123456"), "a colour picker recolours the chart");
  const stageColour = page.locator('.ed-cols input[type=color]').first();
  await stageColour.evaluate((el) => { el.value = "#abcdef"; el.dispatchEvent(new Event("input", { bubbles: true })); }); await wait(300);
  check((await svg()).toLowerCase().includes("#abcdef"), "a stage colour picker recolours stage cells");
  await page.click('.ed-check input[type=checkbox]'); await wait(300);
  check(/>\s*1\s{2}Recipe development \(edited\)</.test(await svg()) && (await svg()).includes("3a  Packaging"), "automatic numbering numbers the steps");
  await page.fill('.ed-field:has-text("Document") textarea', "PROC-7"); await wait(300);
  check((await svg()).includes("data-revision") && (await svg()).includes("PROC-7"), "the revision block appears when a document number is set");
  await shot("4-settings");

  // save: first a new file, then over it; reopen gives the same chart
  await page.keyboard.press("Control+s"); await wait(400);
  let saved = await page.evaluate(() => window.__t.saved.map((s) => s.name));
  check(saved.length === 1, "Ctrl+S on a chart without a file asks where to save", saved);
  check((await page.locator("#ed-status").innerText()).includes("saved"), "the status line says saved");
  await page.click('.ed-tabs button:has-text("Boxes")');
  await page.click('g[data-box="P2"]'); await page.locator(".ed-detail textarea").first().fill("2  Ingredients order (v2)"); await wait(300);
  check((await page.locator("#ed-status").innerText()).includes("unsaved"), "an edit marks unsaved changes");
  await page.click("#save"); await wait(400);
  saved = await page.evaluate(() => window.__t.saved.map((s) => s.name));
  check(saved.length === 2 && saved[0] === saved[1], "Save writes over the same file without asking again", saved);
  const chartNow = clean(await svg());
  await page.evaluate(async () => {
    const s = window.__t.saved[1];
    window.__t.nextOpen = window.__fakeHandle(s.name, new Uint8Array(s.bytes));
  });
  await page.click("#open"); await wait(600);   // the stand-in picker hands over the saved bytes
  check(clean(await svg()) === chartNow, "the saved file opens as the identical chart");
  // a file opened from disk asks once before it is written over
  await page.click('g[data-box="P1"]'); await page.locator(".ed-detail textarea").first().fill("1  Changed after open"); await wait(300);
  await page.click("#save"); await wait(300);
  check(await page.locator("#notice:has-text('Save writes over')").isVisible(), "saving over an opened file asks first");
  await page.click('#notice button:has-text("Save over it")'); await wait(400);
  check((await page.evaluate(() => window.__t.saved.length)) === 3, "after Save over it, the file is written");

  // recent drafts: a new chart, then back to the bakery
  await page.click("#new"); await wait(300);
  await page.click("#recent summary"); await wait(100);
  const recent = await page.locator("#recent .pop .row").allInnerTexts();
  check(recent.length >= 2 && recent.some((r) => r.includes("New process")) && recent.some((r) => r.includes("seasonal")), "Recent lists both charts", recent);
  await page.click('#recent .pop .row button:has-text("seasonal")'); await wait(400);
  check((await svg()).includes("Changed after open"), "Recent opens the earlier chart with its latest edit");
  await page.reload(); await wait(600);
  check((await svg()).includes("Changed after open"), "after a reload the last chart is back");

  // zoom, copy, print
  await page.click("#zin"); await wait(100);
  const z1 = await page.locator("#zlevel").innerText();
  await page.click("#zin"); await wait(100);
  const z2 = await page.locator("#zlevel").innerText();
  check(parseInt(z2) > parseInt(z1), "zoom in enlarges", [z1, z2]);
  await page.click("#zfit"); await wait(100);
  const w = await page.evaluate(() => [document.querySelector("#view svg").getBoundingClientRect().width, document.getElementById("view").clientWidth]);
  check(w[0] <= w[1], "Fit makes the chart fit the width", w);
  await page.click("#export summary"); await page.click("#copy"); await wait(800);
  check((await page.evaluate(() => window.__t.clip)) > 1000, "Copy image puts a PNG on the clipboard");
  await page.click("#export summary"); await page.selectOption("#page", "A4"); await page.click("#print"); await wait(200);
  const css = await page.evaluate(() => window.__t.printCss || "");
  check((await page.evaluate(() => window.__t.printed)) === 1 && /size: A4 (landscape|portrait)/.test(css), "Print fits the chart to the chosen page", css.slice(0, 80));

  // paste from AI: the worked example in AI_PROMPT.md, as tab-separated text and as Markdown tables
  const md = fs.readFileSync(path.join(ROOT, "AI_PROMPT.md"), "utf8");
  const answer = md.slice(md.indexOf("\nBoxes:\n") + 1, md.indexOf("\nNow convert"));
  await page.click("#paste");
  await page.click("#copyprompt"); await wait(300);
  check(String(await page.evaluate(() => window.__t.clip)).startsWith("You are converting a process"), "the paste dialog copies the Copilot prompt");
  await page.fill("#pastetext", answer);
  await page.click("#pasteok"); await wait(500);
  const pasted = await svg();
  check(pasted.includes("Seasonal product launch") && pasted.includes('data-box="P4"') && pasted.includes("Food safety consultant"), "pasting Copilot's answer makes the chart");
  check((await page.locator("#problems").innerText()) === "", "the pasted example has no problems", await page.locator("#problems").innerText());
  check((await page.locator(".ed-msg").innerText()).includes("only G2 has a note"), "Copilot's Check these notes are shown");
  await shot("5-pasted");
  const mdTable = (block) => block.split("\n").map((l, i) => "| " + l.split("\t").map((c) => c.replace(/\|/g, "\\|")).join(" | ") + " |" + (i === 0 ? "\n|" + l.split("\t").map(() => "---").join("|") + "|" : "")).join("\n");
  const grab = (head) => { const i = md.indexOf("\n" + head + "\t"); return md.slice(i + 1, md.indexOf("\n\n", i)); };
  const markdown = "Here are the tables.\n\n**Boxes**\n\n" + mdTable(grab("ID")) + "\n\n**Items**\n\n" + mdTable(grab("Box")).replace(/\\\|/g, "|") + "\n\n**Settings**\n\nTitle: Seasonal product launch\nVersion: v1\n\n**Check these**\n- nothing";
  await page.click("#paste"); await page.fill("#pastetext", markdown); await page.click("#pasteok"); await wait(500);
  const fromMd = await svg();
  check(clean(fromMd) === clean(pasted), "Markdown tables give the same chart (Chapters split by | are put back together)");

  // the complex example: drawn with no problems
  await page.click("#more summary"); await page.click("#example2"); await wait(700);
  check((await svg()).includes('data-box="T4"') && (await page.locator("#problems").innerText()) === "", "the complex example loads with no problems");

  // narrow screen
  await page.setViewportSize({ width: 390, height: 844 }); await wait(300);
  check((await page.evaluate(() => document.documentElement.scrollWidth)) <= 400, "no sideways page scroll on a phone", await page.evaluate(() => document.documentElement.scrollWidth));
  await shot("6-phone");

  // a browser without the file pickers (Firefox, Safari), with a draft left by version 0.4
  const ctx2 = await browser.newContext({ acceptDownloads: true });
  await serve(ctx2);
  await ctx2.addInitScript(() => {
    delete window.showSaveFilePicker; delete window.showOpenFilePicker;
    if (!localStorage.getItem("proflow.drafts.v2")) {
      const box = (ID, Type, Label, Row, Next) => ({ ID, Type, Label, Row, Column: "C", Next, "If no": "", Note: "" });
      localStorage.setItem("proflow.draft.v1", JSON.stringify({ t: Date.now(), dirty: true, st: {
        settings: [{ key: "Title", value: "Old draft" }], boxHead: ["ID", "Type", "Label", "Row", "Column", "Next", "If no", "Note"],
        boxes: [box("IN", "Start", "Start", "1", "P1"), box("P1", "Step", "From version 0.4", "2", "OUT"), box("OUT", "End", "Done", "3", "")],
        itemHead: ["Box", "Deliverable"], items: [], extra: [], order: ["Settings", "Boxes", "Items"] } }));
    }
  });
  const p2 = await ctx2.newPage();
  p2.on("pageerror", (e) => errors.push("p2 " + e.message));
  await p2.goto(BASE); await p2.waitForTimeout(500);
  check((await p2.evaluate(() => (document.querySelector("#view svg") || {}).outerHTML || "")).includes("From version 0.4"), "a draft kept by version 0.4 comes back");
  const [dl] = await Promise.all([p2.waitForEvent("download"), p2.click("#save")]);
  check(dl.suggestedFilename() === "Old_draft.xlsx", "without file pickers, Save downloads the file", dl.suggestedFilename());
  const dlPath = path.join(require("os").tmpdir(), "proflow-dl.xlsx"); await dl.saveAs(dlPath);
  await p2.setInputFiles("#file", dlPath); await p2.waitForTimeout(500);
  check((await p2.evaluate(() => (document.querySelector("#view svg") || {}).outerHTML || "")).includes("From version 0.4"), "the downloaded file opens again");

  check(errors.length === 0, "no errors in the browser console", errors);
  await browser.close();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
})();

/*
 * Engine test: draws every test chart with proflow.js in headless Chromium and checks it.
 *   node tools/tests/render.js            check against the saved snapshots
 *   node tools/tests/render.js --update   save new snapshots (only after looking at the PNGs)
 *   node tools/tests/render.js --png DIR  also save a PNG of every chart in DIR, to look at
 * Checks: no boxes overlap, no line runs through a box, the expected problems only, and the SVG equals its
 * snapshot in tools/tests/baseline (so layout changes are deliberate). Needs Playwright (npm i -g playwright).
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { BOX, ITEM, cases } = require("./cases.js");

const ROOT = path.resolve(__dirname, "..", "..");
const BASE = path.join(__dirname, "baseline");
const args = process.argv.slice(2);
const update = args.includes("--update");
const pngDir = args.includes("--png") ? path.resolve(args[args.indexOf("--png") + 1]) : null;
const only = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--png");

/** The worked example in AI_PROMPT.md, as sheets. */
function promptExample() {
  const lines = fs.readFileSync(path.join(ROOT, "AI_PROMPT.md"), "utf8").split("\n");
  const grab = (head) => {
    const i = lines.findIndex((l) => l.startsWith(head + "\t"));
    const rows = [];
    for (const l of lines.slice(i)) { if (!l.includes("\t")) break; rows.push(l.split("\t")); }
    return rows;
  };
  return { Settings: [["Key", "Value"], ...grab("Title"), ["GateNote", ""]], Boxes: grab("ID"), Items: grab("Box") };
}

function sheetsOf(c) {
  const str = (r) => r.map((v) => String(v));
  return {
    Settings: [["Key", "Value"], ...c.settings.map(str)],
    Boxes: [BOX, ...c.boxes.map(str)],
    Items: [c.itemHead || ITEM, ...c.items.map(str)],
  };
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent("<!DOCTYPE html><html><body style='margin:0;background:#fff'></body></html>");
  await page.addScriptTag({ path: path.join(ROOT, "proflow.js") });

  const all = {};
  for (const [name, file] of [["example", "examples/ProFlow_Example.xlsx"], ["complexExample", "examples/ProFlow_Complex_Example.xlsx"], ["template", "template/ProFlow_Template.xlsx"]])
    all[name] = { xlsx: fs.readFileSync(path.join(ROOT, file)).toString("base64"), expect: [] };
  all.promptExample = { sheets: promptExample(), expect: [] };
  for (const [name, c] of Object.entries(cases)) all[name] = { sheets: sheetsOf(c), expect: c.expect || [] };

  fs.mkdirSync(BASE, { recursive: true });
  if (pngDir) fs.mkdirSync(pngDir, { recursive: true });
  let failed = 0;
  for (const [name, c] of Object.entries(all)) {
    if (only.length && !only.includes(name)) continue;
    const out = await page.evaluate(async (c) => {
      let sheets = c.sheets;
      if (c.xlsx) sheets = await ProFlow.readXlsx(Uint8Array.from(atob(c.xlsx), (ch) => ch.charCodeAt(0)).buffer);
      const { model, problems } = ProFlow.buildModel(sheets);
      const r = ProFlow.render(model);
      const box = (b) => ({ id: b.id, l: b.x - b.w / 2, r: b.x + b.w / 2, t: b.y - b.h / 2, b: b.y + b.h / 2 });
      const bs = model.boxes.map(box);
      const overlaps = [];
      for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], d = bs[j];
        if (a.l < d.r - 1 && a.r > d.l + 1 && a.t < d.b - 1 && a.b > d.t + 1) overlaps.push(a.id + "/" + d.id);
      }
      // a line segment that runs through the inside of a box (2 px inside its edges)
      const through = [];
      const doc = new DOMParser().parseFromString(r.svg, "image/svg+xml");
      for (const p of doc.querySelectorAll("path[d]")) {
        if (p.closest("marker")) continue;
        const pts = p.getAttribute("d").match(/-?[\d.]+ -?[\d.]+/g).map((s) => s.split(" ").map(Number));
        for (let k = 1; k < pts.length; k++) {
          const [x1, y1] = pts[k - 1], [x2, y2] = pts[k];
          for (const b of bs) {
            const l = b.l + 2, rr = b.r - 2, t = b.t + 2, bb = b.b - 2;
            const sx1 = Math.min(x1, x2), sx2 = Math.max(x1, x2), sy1 = Math.min(y1, y2), sy2 = Math.max(y1, y2);
            if (sx2 > l && sx1 < rr && sy2 > t && sy1 < bb) through.push(b.id);
          }
        }
      }
      return { svg: r.svg, width: r.width, height: r.height, problems: (problems || []).concat(r.issues.map((i) => i.text)), overlaps, through: [...new Set(through)], issues: model.issues || [] };
    }, c);

    const msgs = [];
    if (out.overlaps.length) msgs.push("boxes overlap: " + out.overlaps.join(", "));
    if (out.through.length) msgs.push("a line runs through: " + out.through.join(", "));
    const want = c.expect;
    const got = out.problems;
    const missing = want.filter((w) => !got.some((g) => g.includes(w)));
    const extra = got.filter((g) => !want.some((w) => g.includes(w)));
    if (missing.length) msgs.push("expected problems missing: " + missing.join(" | "));
    if (extra.length) msgs.push("unexpected problems: " + extra.join(" | "));
    const file = path.join(BASE, name + ".svg");
    if (update) fs.writeFileSync(file, out.svg);
    else if (!fs.existsSync(file)) msgs.push("no snapshot yet (run with --update after checking the PNG)");
    else if (fs.readFileSync(file, "utf8") !== out.svg) msgs.push("drawing differs from its snapshot");
    if (pngDir) {
      await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:#fff">${out.svg}</body></html>`);
      await page.setViewportSize({ width: Math.min(out.width, 4000), height: Math.min(out.height, 6000) });
      await page.screenshot({ path: path.join(pngDir, name + ".png") });
      await page.setContent("<!DOCTYPE html><html><body></body></html>");
      await page.addScriptTag({ path: path.join(ROOT, "proflow.js") });
    }
    if (msgs.length) failed++;
    console.log((msgs.length ? "FAIL " : "ok   ") + name.padEnd(22) + `${out.width}x${out.height}` + (msgs.length ? "\n       " + msgs.join("\n       ") : ""));
  }
  if (errors.length) { failed++; console.log("page errors: " + errors.join(" | ")); }
  await browser.close();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
})();

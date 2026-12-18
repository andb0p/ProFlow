/*
 * Random charts: builds many odd but possible charts and checks the engine never fails, never draws NaN or Infinity,
 * and never puts boxes on top of each other.   node tools/tests/fuzz.js [count] [seed]
 */
const path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const count = +process.argv[2] || 400, seed0 = +process.argv[3] || 1;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent("<!DOCTYPE html><html><body></body></html>");
  await page.addScriptTag({ path: path.join(ROOT, "proflow.js") });
  const res = await page.evaluate(({ count, seed0 }) => {
    const bad = [];
    for (let n = 0; n < count; n++) {
      let seed = seed0 * 100003 + n;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      const pick = (a) => a[Math.floor(rnd() * a.length)];
      const nb = 3 + Math.floor(rnd() * 14), rows = 2 + Math.floor(rnd() * 9);
      const types = ["Step", "Step", "Step", "Gate", "Gate", "Wait", "End", "Other", "Start"];
      const boxes = [["ID", "Type", "Label", "Row", "Column", "Next", "If no", "Note"]];
      const ids = Array.from({ length: nb }, (_, i) => "B" + i);
      for (let i = 0; i < nb; i++) {
        const type = i === 0 ? "Start" : pick(types);
        const next = Array.from({ length: Math.floor(rnd() * 3) }, () => pick(ids) + (rnd() < 0.3 ? " [" + pick(["Yes", "No", "Next round (again)", "x"]) + "]" : "")).join("; ");
        const ifno = type === "Gate" && rnd() < 0.6 ? Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(ids)).join("; ") : "";
        const label = pick(["A", "Short", "A much longer label that wraps over two lines in a box", "Ready?", "WAIT: parts"]);
        boxes.push(["B" + i, type, label, String(1 + Math.floor(rnd() * rows)), type === "Other" ? "S" : pick(["C", "C", "L", "R"]), (rnd() < 0.15 ? "after:" : "") + next, ifno, rnd() < 0.3 ? "- a note\n- another" : ""]);
      }
      const items = [["Box", "Prelim", "Release", "Deliverable", "Lead", "Review", "Approve", "Time", "Chapters", "Pointer"]];
      for (let k = 0; k < Math.floor(rnd() * 8); k++) items.push([pick(ids), pick(["A", "B", ""]), pick(["C", ""]), "Item " + k, pick(["Engineer", "Designer + Manager", ""]), "", "", "", rnd() < 0.3 ? "1 a | 2 b" : "", rnd() < 0.2 ? "Other team" : ""]);
      try {
        const { model } = ProFlow.buildModel({ Settings: [["Key", "Value"], ["NumberSteps", rnd() < 0.3 ? "Yes" : "No"]], Boxes: boxes, Items: items });
        const r = ProFlow.render(model);
        if (/NaN|Infinity/.test(r.svg)) bad.push({ n, why: "NaN or Infinity in the drawing", boxes });
        else if (r.issues.length) bad.push({ n, why: r.issues[0].text, boxes });
      } catch (e) { bad.push({ n, why: "error: " + e.message, boxes }); }
    }
    return bad;
  }, { count, seed0 });
  await browser.close();
  for (const b of res.slice(0, 5)) console.log(`chart ${b.n}: ${b.why}\n  ` + b.boxes.slice(1).map((r) => r.join(" | ")).join("\n  "));
  console.log(res.length ? `${res.length} of ${count} random charts failed` : `all ${count} random charts drew cleanly`);
  process.exit(res.length ? 1 : 0);
})();

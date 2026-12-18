/*
 * Writes examples/ProFlow_Complex_Example.xlsx from the complexProduct test chart (tools/tests/cases.js),
 * using ProFlow's own engine and Excel writer, so the file is exactly what the editor would save.
 *   node tools/make_complex_example.js      (needs Playwright)
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { BOX, ITEM, cases } = require("./tests/cases.js");
const ROOT = path.resolve(__dirname, "..");

(async () => {
  const c = cases.complexProduct;
  const sheets = { Settings: [["Key", "Value"], ...c.settings], Boxes: [BOX, ...c.boxes], Items: [ITEM, ...c.items] };
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent("<!DOCTYPE html><html><body></body></html>");
  for (const f of ["proflow.js", "editor.js"]) await page.addScriptTag({ path: path.join(ROOT, f) });
  const bytes = await page.evaluate(async (sheets) => {
    const st = ProFlowEditor.fromSheets(sheets);
    st.order = ["Help", "Settings", "Boxes", "Items"];
    const xs = ProFlowEditor.toXlsxSheets(st);
    return Array.from(new Uint8Array(await ProFlow.writeXlsx(xs, xs.findIndex((s) => s.name === "Boxes")).arrayBuffer()));
  }, sheets);
  await browser.close();
  fs.writeFileSync(path.join(ROOT, "examples", "ProFlow_Complex_Example.xlsx"), Buffer.from(bytes));
  console.log("written examples/ProFlow_Complex_Example.xlsx");
})();

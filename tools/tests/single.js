/*
 * One-file test: opens dist/ProFlow.html straight from disk (file://), as someone would from their desktop or SharePoint,
 * and checks that everything works without a web server.   node tools/tests/single.js
 */
const path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");

(async () => {
  let failed = 0;
  const check = (ok, what, d) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || d === undefined ? "" : "   → " + JSON.stringify(d))); };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const external = [];
  page.on("request", (r) => { if (!/^(file|data|blob):/.test(r.url())) external.push(r.url()); });
  await page.goto("file://" + path.join(ROOT, "dist", "ProFlow.html"));
  check(errors.length === 0, "the page loads with no blocked scripts", errors);
  await page.click("#more summary"); await page.click("#example"); await page.waitForTimeout(600);
  check(await page.locator('#view svg g[data-box="P1"]').count() === 1, "Load the example works from disk");
  await page.click("#more summary"); await page.click("#example2"); await page.waitForTimeout(600);
  check(await page.locator('#view svg g[data-box="T4"]').count() === 1, "Load the complex example works from disk");
  const tpl = await page.getAttribute("#template", "href");
  check(tpl.startsWith("data:application/vnd.openxmlformats"), "the template is embedded");
  await page.click("#more summary");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#template")]);
  check(/ProFlow_Template_\d+\.\d+\.\d+\.xlsx/.test(dl.suggestedFilename()), "Download the template gives the versioned file", dl.suggestedFilename());
  check(!(await page.locator("#single").isVisible()), "the one-file version does not offer itself again");
  await page.click("#paste"); await page.click("#copyprompt"); await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  check(clip.startsWith("You are converting a process"), "Copy the prompt works from disk", clip.slice(0, 40));
  await page.click("#pastecancel");
  await page.click("#new"); await page.waitForTimeout(300);
  check(await page.locator('#view svg g[data-box="P1"]').count() === 1, "New chart works");
  check(external.length === 0, "no request leaves the computer", external);
  check(errors.length === 0, "no errors in the browser console", errors);
  await browser.close();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
})();

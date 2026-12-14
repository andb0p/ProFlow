/* ProFlow page: open a file, draw it, download SVG or PNG. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  let current = null;   // { svg, width, height, model }
  let lastFile = null;

  function fileBase() {
    if (!current) return "flowchart";
    const S = current.model.S;
    return (S.Title + (S.Version ? "_" + S.Version : "")).replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().replace(/\s+/g, "_") || "flowchart";
  }

  function showProblems(list, fatal) {
    const box = $("problems");
    if (!list.length) { box.style.display = "none"; box.innerHTML = ""; return; }
    box.style.display = "block";
    box.innerHTML = `<b>${fatal ? "Could not draw the file" : "Drawn, but check these"}:</b><ul>` +
      list.map((p) => `<li>${String(p).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</li>`).join("") + "</ul>";
  }

  async function draw(buffer) {
    try {
      current = await ProFlow.fromXlsx(buffer);
      $("view").innerHTML = current.svg;
      showProblems(current.problems, false);
      for (const id of ["svg", "png", "zoom", "reload"]) $(id).disabled = false;
      $("reload").disabled = !lastFile;
    } catch (e) {
      current = null;
      showProblems([e.message || String(e)], true);
    }
  }

  async function open(file) {
    if (!file) return;
    lastFile = file;
    await draw(await file.arrayBuffer());
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  $("file").addEventListener("change", (e) => open(e.target.files[0]));
  $("example").addEventListener("click", async () => {
    try {
      const r = await fetch("examples/ProFlow_Example.xlsx");
      if (!r.ok) throw new Error("not found");
      lastFile = null;
      await draw(await r.arrayBuffer());
    } catch (e) {
      showProblems(["The example could not be loaded. If you opened index.html straight from disk, use the GitHub Pages link or a local web server, or open examples/ProFlow_Example.xlsx with \"Open Excel file\"."], true);
    }
  });
  $("reload").addEventListener("click", () => lastFile && open(lastFile));
  $("svg").addEventListener("click", () => current && download(new Blob([current.svg], { type: "image/svg+xml" }), fileBase() + ".svg"));
  $("png").addEventListener("click", () => {
    if (!current) return;
    const scale = 2;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([current.svg], { type: "image/svg+xml" }));
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = current.width * scale; c.height = current.height * scale;
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => download(b, fileBase() + ".png"), "image/png");
    };
    img.src = url;
  });
  $("zoom").addEventListener("click", () => {
    const v = $("view");
    v.classList.toggle("fit");
    $("zoom").textContent = v.classList.contains("fit") ? "Actual size" : "Fit to width";
  });
  ["dragenter", "dragover"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.remove("drag"); }));
  document.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) open(f); });
  // downloads carry the version: the template as ProFlow_Template_<version>.xlsx
  $("template").setAttribute("download", "ProFlow_Template_" + ProFlow.version + ".xlsx");
})();

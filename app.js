/* ProFlow page: build or open a chart, draw it, download Excel, SVG or PNG. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  let current = null;   // { svg, width, height, model, problems }
  let lastFile = null;
  let timer = null;

  const editor = ProFlowEditor.init($("editor"), {
    onChange: () => { clearTimeout(timer); timer = setTimeout(draw, 120); },
    onSelect: highlight,
  });

  function fileBase() {
    const base = current ? current.model.S.Title + (current.model.S.Version ? "_" + current.model.S.Version : "") : editor.title();
    return String(base || "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().replace(/\s+/g, "_") || "flowchart";
  }

  function showProblems(list, fatal) {
    const box = $("problems");
    if (!list.length) { box.style.display = "none"; box.innerHTML = ""; return; }
    box.style.display = "block";
    box.innerHTML = `<b>${fatal ? "Could not draw the chart" : "Drawn, but check these"}:</b><ul>` +
      list.map((p) => `<li>${String(p).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</li>`).join("") + "</ul>";
  }

  function setButtons(on) {
    for (const id of ["svg", "png", "zoom"]) $(id).disabled = !on;
    $("xlsx").disabled = !editor.sheets();
    $("reload").disabled = !lastFile;
  }

  /** Draws whatever the editor holds. */
  function draw() {
    const sheets = editor.sheets();
    if (!sheets) return;
    try {
      const { model, problems } = ProFlow.buildModel(sheets);
      if (!model.boxes.length) {
        current = null;
        $("view").innerHTML = '<div id="empty">No boxes yet. Add one with the <b>+ Step</b> buttons in the editor.</div>';
        showProblems(problems, false);
        setButtons(false);
        return;
      }
      current = Object.assign(ProFlow.render(model), { model, problems });
      $("view").innerHTML = current.svg;
      showProblems(problems, false);
      setButtons(true);
      highlight(editor.selected());
    } catch (e) {
      current = null;
      showProblems([e.message || String(e)], true);
      setButtons(false);
    }
  }

  function highlight(id) {
    for (const g of $("view").querySelectorAll("g.sel")) g.classList.remove("sel");
    if (!id) return;
    const g = Array.from($("view").querySelectorAll("g[data-box]")).find((x) => x.getAttribute("data-box") === id);
    if (g) {
      g.classList.add("sel");
      const r = g.getBoundingClientRect(), p = $("pane").getBoundingClientRect();
      if (r.bottom < p.top || r.top > p.bottom) g.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  async function load(buffer) {
    try {
      editor.load(await ProFlow.readXlsx(buffer));
      draw();
    } catch (e) {
      showProblems([e.message || String(e)], true);
    }
  }

  async function open(file) {
    if (!file) return;
    lastFile = file;
    await load(await file.arrayBuffer());
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  $("new").addEventListener("click", () => { lastFile = null; editor.newChart(); draw(); });
  $("file").addEventListener("change", (e) => { open(e.target.files[0]); e.target.value = ""; });
  $("example").addEventListener("click", async () => {
    try {
      const r = await fetch("examples/ProFlow_Example.xlsx");
      if (!r.ok) throw new Error("not found");
      lastFile = null;
      await load(await r.arrayBuffer());
    } catch (e) {
      showProblems(["The example could not be loaded. If you opened index.html straight from disk, use the GitHub Pages link or a local web server, or open examples/ProFlow_Example.xlsx with \"Open Excel file\"."], true);
    }
  });
  $("reload").addEventListener("click", () => lastFile && open(lastFile));
  $("xlsx").addEventListener("click", () => {
    if (!editor.sheets()) return;
    download(editor.xlsx(), fileBase() + ".xlsx");
    editor.markExported();
  });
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
  $("toggle").addEventListener("click", () => {
    document.body.classList.toggle("noedit");
    $("toggle").textContent = document.body.classList.contains("noedit") ? "Show editor" : "Hide editor";
  });
  // click a box in the chart to edit it; click empty space to deselect
  $("view").addEventListener("click", (e) => {
    if (!current) return;
    const g = e.target.closest && e.target.closest("g[data-box]");
    if (g) {
      editor.select(g.getAttribute("data-box"));
      highlight(g.getAttribute("data-box"));
      if (document.body.classList.contains("noedit")) $("toggle").click();
    } else if (e.target.closest && e.target.closest("svg")) { editor.select(null); highlight(null); }
  });
  ["dragenter", "dragover"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.remove("drag"); }));
  document.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) open(f); });
  // downloads carry the version: the template as ProFlow_Template_<version>.xlsx
  $("template").setAttribute("download", "ProFlow_Template_" + ProFlow.version + ".xlsx");

  // pick up where you left off: the last draft is kept in this browser only
  if (editor.restoreDraft()) draw();
  setButtons(!!current);
})();

/* ProFlow page: build, open, paste or restore a chart, draw it, save it, export it. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const PROMPT_URL = "https://github.com/andb0p/proflow/blob/main/AI_PROMPT.md";
  const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const canPick = "showSaveFilePicker" in window && "showOpenFilePicker" in window;   // Chrome and Edge: save over the same file
  let current = null;    // { svg, width, height, model, problems }
  let handle = null;     // the file the current chart is saved to (Chrome, Edge)
  let confirmed = false; // the person agreed to write over that file
  let lastFile = null;   // for Reload, where there is no file handle
  let zoom = "fit";      // "fit" or a scale factor
  let timer = null;

  const editor = ProFlowEditor.init($("editor"), {
    onChange: () => { clearTimeout(timer); timer = setTimeout(draw, 120); },
    onSelect: highlight,
  });

  /* ---------- small helpers ---------- */

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function fileBase() {
    const base = current ? current.model.S.Title + (current.model.S.Version ? "_" + current.model.S.Version : "") : editor.title();
    return String(base || "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().replace(/\s+/g, "_") || "flowchart";
  }
  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  /** A message under the toolbar, with optional buttons: [[label, fn, primary?]]. */
  function notice(html, opts) {
    opts = opts || {};
    const n = $("notice");
    n.className = "show" + (opts.bad ? " bad" : "");
    n.innerHTML = `<span>${html}</span>`;
    for (const [label, fn, primary] of opts.buttons || []) {
      const b = document.createElement("button");
      b.textContent = label;
      if (primary) b.className = "primary";
      b.onclick = () => { hideNotice(); fn(); };
      n.appendChild(b);
    }
    const x = document.createElement("button");
    x.textContent = "✕"; x.title = "Close"; x.onclick = hideNotice;
    n.appendChild(x);
    clearTimeout(notice.t);
    if (opts.fade) notice.t = setTimeout(hideNotice, 6000);
  }
  function hideNotice() { $("notice").className = ""; $("notice").innerHTML = ""; }
  for (const m of document.querySelectorAll("details.menu")) {   // menus close on a choice or a click elsewhere
    m.addEventListener("click", (e) => { if (e.target.closest(".pop button, .pop a")) m.open = false; });
  }
  document.addEventListener("click", (e) => { for (const m of document.querySelectorAll("details.menu[open]")) if (!m.contains(e.target)) m.open = false; });

  /* ---------- file handles, kept per draft (IndexedDB stores them; localStorage cannot) ---------- */

  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open("proflow", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("handles");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    const run = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const t = db.transaction("handles", mode), q = fn(t.objectStore("handles"));
      t.oncomplete = () => res(q && q.result);
      t.onerror = () => rej(t.error);
    })).catch(() => null);
    return { get: (k) => run("readonly", (s) => s.get(k)), set: (k, v) => run("readwrite", (s) => s.put(v, k)), del: (k) => run("readwrite", (s) => s.delete(k)) };
  })();
  async function useHandle(h, ok) {
    handle = h || null;
    confirmed = !!ok;
    const id = editor.draftId();
    if (id) { if (h) await idb.set(id, { handle: h, confirmed: !!ok }); else await idb.del(id); }
    setButtons();
  }
  async function loadHandle() {
    const v = canPick && editor.draftId() ? await idb.get(editor.draftId()) : null;
    handle = v ? v.handle : null;
    confirmed = v ? !!v.confirmed : false;
    setButtons();
  }
  async function permitted(h, mode) {
    const o = { mode };
    if ((await h.queryPermission(o)) === "granted") return true;
    return (await h.requestPermission(o)) === "granted";
  }

  /* ---------- drawing ---------- */

  function showProblems(list, fatal) {
    const box = $("problems");
    if (!list.length) { box.style.display = "none"; box.innerHTML = ""; return; }
    box.style.display = "block";
    box.innerHTML = `<b>${fatal ? "Could not draw the chart" : "Drawn, but check these"}:</b><ul>` +
      list.map((p) => (p.box ? `<li><button class="go" data-box="${esc(p.box)}" title="Show this box">${esc(p.text)}</button></li>` : `<li>${esc(p.text || p)}</li>`)).join("") + "</ul>";
  }
  $("problems").addEventListener("click", (e) => {
    const b = e.target.closest("button.go");
    if (!b) return;
    if (document.body.classList.contains("noedit")) $("toggle").click();
    editor.select(b.getAttribute("data-box"));
    highlight(b.getAttribute("data-box"), true);
  });

  function setButtons() {
    const has = !!current, chart = editor.hasChart();
    for (const id of ["svg", "png", "copy", "print", "zin", "zout", "zfit"]) $(id).disabled = !has;
    $("save").disabled = $("saveas").disabled = !chart;
    $("reload").disabled = !(handle || lastFile);
    $("save").title = handle ? `Save to ${handle.name} (Ctrl+S)` : "Save (Ctrl+S)";
  }

  /** Draws whatever the editor holds. */
  function draw() {
    const sheets = editor.sheets();
    if (!sheets) {
      current = null;
      $("view").innerHTML = '<div id="empty">Start a <b>new chart</b>, open or drop an <b>.xlsx</b> file made with ProFlow,<br><b>paste</b> an answer from Copilot, or try the example under More.</div>';
      showProblems([], false);
      setButtons();
      return;
    }
    try {
      const { model } = ProFlow.buildModel(sheets);
      if (!model.boxes.length) {
        current = null;
        $("view").innerHTML = '<div id="empty">No boxes yet. Add one with the <b>+ Step</b> buttons in the editor.</div>';
        showProblems(model.issues, false);
        setButtons();
        return;
      }
      const r = ProFlow.render(model);
      current = Object.assign(r, { model });
      $("view").innerHTML = current.svg;
      applyZoom();
      showProblems(model.issues.concat(r.issues), false);
      setButtons();
      highlight(editor.selected());
    } catch (e) {
      current = null;
      showProblems([{ text: e.message || String(e) }], true);
      setButtons();
    }
  }

  function highlight(id, scroll) {
    for (const g of $("view").querySelectorAll("g.sel")) g.classList.remove("sel");
    if (!id) return;
    const g = Array.from($("view").querySelectorAll("g[data-box]")).find((x) => x.getAttribute("data-box") === id);
    if (!g) return;
    g.classList.add("sel");
    const r = g.getBoundingClientRect(), p = $("pane").getBoundingClientRect();
    if (scroll || r.bottom < p.top || r.top > p.bottom || r.right < p.left || r.left > p.right) g.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  }

  /* ---------- zoom ---------- */

  function fitScale() {
    if (!current) return 1;
    const w = $("view").clientWidth - 40;
    return Math.min(1, w / current.width);
  }
  function applyZoom() {
    const svg = $("view").querySelector("svg");
    if (!svg || !current) { $("zlevel").textContent = zoom === "fit" ? "Fit" : Math.round(zoom * 100) + "%"; return; }
    const s = zoom === "fit" ? fitScale() : zoom;
    svg.style.width = Math.round(current.width * s) + "px";
    svg.style.height = Math.round(current.height * s) + "px";
    $("zlevel").textContent = Math.round(s * 100) + "%";
  }
  function setZoom(z, at) {
    const pane = $("pane"), before = zoom === "fit" ? fitScale() : zoom;
    const next = z === "fit" ? "fit" : Math.max(0.1, Math.min(4, z));
    // keep the point under the mouse (or the middle of the view) in place
    const px = at ? at.x : pane.clientWidth / 2, py = at ? at.y : pane.clientHeight / 2;
    const cx = (pane.scrollLeft + px) / before, cy = (pane.scrollTop + py) / before;
    zoom = next;
    applyZoom();
    const after = zoom === "fit" ? fitScale() : zoom;
    pane.scrollLeft = cx * after - px;
    pane.scrollTop = cy * after - py;
  }
  const step = (d) => { const s = zoom === "fit" ? fitScale() : zoom; setZoom(Math.round((d > 0 ? s * 1.25 : s / 1.25) * 100) / 100); };
  $("zin").addEventListener("click", () => step(1));
  $("zout").addEventListener("click", () => step(-1));
  $("zfit").addEventListener("click", () => setZoom("fit"));
  $("pane").addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey) || !current) return;
    e.preventDefault();
    const r = $("pane").getBoundingClientRect();
    const s = zoom === "fit" ? fitScale() : zoom;
    setZoom(s * (e.deltaY < 0 ? 1.1 : 1 / 1.1), { x: e.clientX - r.left, y: e.clientY - r.top });
  }, { passive: false });
  window.addEventListener("resize", () => { if (zoom === "fit") applyZoom(); });

  /* ---------- opening ---------- */

  async function load(buffer, name, h) {
    try {
      editor.load(await ProFlow.readXlsx(buffer), { file: name || "" });
      await useHandle(h || null, false);
      draw();
      hideNotice();
    } catch (e) {
      showProblems([{ text: e.message || String(e) }], true);
    }
  }
  async function openFile(file, h) {
    if (!file) return;
    lastFile = file;
    await load(await file.arrayBuffer(), file.name, h);
  }
  async function pickAndOpen() {
    if (!canPick) { $("file").click(); return; }
    try {
      const [h] = await window.showOpenFilePicker({ types: [{ description: "Excel file", accept: { [XLSX_TYPE]: [".xlsx"] } }] });
      await openFile(await h.getFile(), h);
    } catch (e) { if (e.name !== "AbortError") notice("Could not open the file: " + esc(e.message), { bad: true }); }
  }

  /* ---------- saving ---------- */

  async function writeTo(h) {
    if (!(await permitted(h, "readwrite"))) throw Object.assign(new Error("permission"), { name: "NotAllowedError" });
    const w = await h.createWritable();
    await w.write(editor.xlsx());
    await w.close();
  }
  async function save(as) {
    if (!editor.hasChart()) return;
    const name = fileBase() + ".xlsx";
    if (!canPick) {   // Firefox and Safari: a download is the only way
      download(editor.xlsx(), name);
      editor.markSaved(name);
      notice(`Downloaded <b>${esc(name)}</b>. This browser cannot save over a file; Chrome and Edge can.`, { fade: true });
      return;
    }
    try {
      if (handle && !as) {
        if (!confirmed) {   // a file opened from disk: say once what saving over it means
          notice(`Save writes over <b>${esc(handle.name)}</b>. Its sheets and values are kept; formatting or formulas you added in Excel are not.`,
            { buttons: [["Save over it", async () => { await useHandle(handle, true); save(false); }, true], ["Save as a new file", () => save(true)]] });
          return;
        }
        await writeTo(handle);
      } else {
        const h = await window.showSaveFilePicker({ suggestedName: handle && as ? handle.name : name, types: [{ description: "Excel file", accept: { [XLSX_TYPE]: [".xlsx"] } }] });
        await writeTo(h);
        await useHandle(h, true);
      }
      editor.markSaved(handle.name);
      lastFile = null;
      notice(`Saved to <b>${esc(handle.name)}</b>.`, { fade: true });
    } catch (e) {
      if (e.name === "AbortError") return;
      const locked = e.name === "NoModificationAllowedError" || e.name === "InvalidStateError" || /lock|in use|busy/i.test(e.message || "");
      notice(locked ? `Could not save: <b>${esc(handle ? handle.name : name)}</b> is open in Excel or read-only. Close it there and try again, or save as a new file.`
        : e.name === "NotAllowedError" ? "Could not save: the browser was not allowed to write the file." : "Could not save: " + esc(e.message),
        { bad: true, buttons: [["Save as a new file", () => save(true)]] });
    }
  }
  $("save").addEventListener("click", () => save(false));
  $("saveas").addEventListener("click", () => save(true));
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(e.shiftKey); }
  });
  window.addEventListener("beforeunload", (e) => {   // drafts are kept anyway; this only reminds about the file
    if (editor.hasChart() && editor.isDirty() && handle) { e.preventDefault(); e.returnValue = ""; }
  });

  /* ---------- recent drafts ---------- */

  function renderRecent() {
    const pop = $("recent").querySelector(".pop");
    const ds = editor.drafts();
    pop.innerHTML = "";
    if (!ds.length) { pop.innerHTML = '<span class="muted" style="padding:8px 10px;font-size:13px">No charts kept in this browser yet.</span>'; return; }
    for (const d of ds) {
      const row = document.createElement("div");
      row.className = "row" + (d.current ? " cur" : "");
      const when = new Date(d.t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const open = document.createElement("button");
      open.innerHTML = `${esc(d.title)}<small>${esc(d.file || "not saved to a file")} · ${when}${d.dirty ? " · unsaved changes" : ""}</small>`;
      open.onclick = async () => { $("recent").open = false; if (!d.current) { editor.openDraft(d.id); lastFile = null; await loadHandle(); draw(); } };
      const del = document.createElement("button");
      del.className = "del"; del.textContent = "✕"; del.title = "Remove from this browser";
      del.onclick = async (e) => {
        e.stopPropagation();
        if (d.dirty && del.textContent !== "Remove?") { del.textContent = "Remove?"; del.title = "This draft has unsaved changes: click again to remove it"; return; }
        editor.deleteDraft(d.id);
        await idb.del(d.id);
        if (d.current) { handle = null; draw(); }
        renderRecent();
      };
      row.append(open, del);
      pop.appendChild(row);
    }
  }
  $("recent").addEventListener("toggle", () => { if ($("recent").open) renderRecent(); });

  /* ---------- new, open, example, reload ---------- */

  $("new").addEventListener("click", async () => { lastFile = null; editor.newChart(); await useHandle(null); draw(); });
  $("open").addEventListener("click", pickAndOpen);
  $("file").addEventListener("change", (e) => { openFile(e.target.files[0], null); e.target.value = ""; });
  async function loadExample(file, key) {
    const embedded = window.PROFLOW_FILES && window.PROFLOW_FILES[key];   // the one-file version carries its own copies
    if (embedded) { lastFile = null; await load(Uint8Array.from(atob(embedded), (c) => c.charCodeAt(0)).buffer, "", null); return; }
    try {
      const r = await fetch("examples/" + file);
      if (!r.ok) throw new Error("not found");
      lastFile = null;
      await load(await r.arrayBuffer(), "", null);
    } catch (e) {
      notice(`The example could not be loaded here. Open <b>examples/${file}</b> with Open…, or use the ProFlow web page.`, { bad: true });
    }
  }
  $("example").addEventListener("click", () => loadExample("ProFlow_Example.xlsx", "example"));
  $("example2").addEventListener("click", () => loadExample("ProFlow_Complex_Example.xlsx", "complex"));
  $("reload").addEventListener("click", async () => {
    if (handle) {
      try { if (await permitted(handle, "read")) await openFile(await handle.getFile(), handle); await useHandle(handle, confirmed); }
      catch (e) { notice("Could not read the file again: " + esc(e.message), { bad: true }); }
    } else if (lastFile) openFile(lastFile, null);
  });

  /* ---------- export ---------- */

  $("svg").addEventListener("click", () => current && download(new Blob([current.svg], { type: "image/svg+xml" }), fileBase() + ".svg"));
  function pngBlob(scale) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([current.svg], { type: "image/svg+xml" }));
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = current.width * scale; c.height = current.height * scale;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png");
      };
      img.onerror = () => reject(new Error("The chart could not be turned into an image."));
      img.src = url;
    });
  }
  $("png").addEventListener("click", async () => { if (current) download(await pngBlob(2), fileBase() + ".png"); });
  $("copy").addEventListener("click", async () => {
    if (!current) return;
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error("no clipboard");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob(2) })]);
      notice("Image copied. Paste it into PowerPoint, Teams, an e-mail or Koll365 with Ctrl+V.", { fade: true });
    } catch (e) {
      notice("This browser did not allow copying the image. Use Download PNG instead.", { bad: true });
    }
  });
  // Print / PDF: the chart alone, scaled to fit one page, landscape or portrait by its shape
  $("print").addEventListener("click", () => {
    if (!current) return;
    const size = $("page").value, landscape = current.width > current.height;
    const mm = size === "A3" ? [420, 297] : [297, 210];
    const [pw, ph] = landscape ? mm : [mm[1], mm[0]];
    const margin = 10, px = 96 / 25.4;
    const s = Math.min(((pw - 2 * margin) * px) / current.width, ((ph - 2 * margin) * px) / current.height);
    let style = $("printstyle");
    if (!style) { style = document.createElement("style"); style.id = "printstyle"; document.head.appendChild(style); }
    style.textContent = `@page { size: ${size} ${landscape ? "landscape" : "portrait"}; margin: ${margin}mm; }
      @media print { #view svg { width: ${Math.floor(current.width * s)}px !important; height: ${Math.floor(current.height * s)}px !important; } }`;
    const sel = editor.selected();
    highlight(null);
    const after = () => { highlight(sel); window.removeEventListener("afterprint", after); };
    window.addEventListener("afterprint", after);
    window.print();
  });

  /* ---------- paste from AI ---------- */

  let promptText = null;
  async function getPrompt() {
    if (promptText) return promptText;
    if (window.PROFLOW_FILES && window.PROFLOW_FILES.prompt) return (promptText = window.PROFLOW_FILES.prompt);
    const r = await fetch("AI_PROMPT.md");
    if (!r.ok) throw new Error("not found");
    const m = (await r.text()).match(/```text\n([\s\S]*?)\n```/);
    if (!m) throw new Error("no prompt");
    return (promptText = m[1]);
  }
  $("paste").addEventListener("click", () => { $("pasteerr").textContent = ""; $("promptmsg").textContent = ""; $("pastebox").showModal(); $("pastetext").focus(); });
  $("pastecancel").addEventListener("click", () => $("pastebox").close());
  $("copyprompt").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(await getPrompt());
      $("promptmsg").textContent = "Copied.";
    } catch (e) {
      $("promptmsg").innerHTML = `Could not copy it here: open <a href="${PROMPT_URL}" target="_blank" rel="noopener">the prompt on GitHub</a> and use its copy button.`;
    }
  });
  $("pasteok").addEventListener("click", async () => {
    try {
      editor.loadPasted($("pastetext").value);
      lastFile = null;
      await useHandle(null);
      $("pastebox").close();
      $("pastetext").value = "";
      draw();
      notice("Chart made from the pasted answer. Check it, fix it in the editor, then Save.", { fade: true });
    } catch (e) {
      $("pasteerr").textContent = e.message || String(e);
    }
  });

  /* ---------- chart clicks, editor toggle, drag and drop ---------- */

  $("toggle").addEventListener("click", () => {
    document.body.classList.toggle("noedit");
    $("toggle").textContent = document.body.classList.contains("noedit") ? "Show editor" : "Hide editor";
    if (zoom === "fit") applyZoom();
  });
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
  document.addEventListener("drop", async (e) => {
    const item = e.dataTransfer.items && e.dataTransfer.items[0];
    let h = null;
    if (canPick && item && item.getAsFileSystemHandle) { try { h = await item.getAsFileSystemHandle(); } catch (err) { h = null; } }
    const f = h && h.kind === "file" ? await h.getFile() : e.dataTransfer.files[0];
    if (f) openFile(f, h && h.kind === "file" ? h : null);
  });
  // downloads carry the version: the template as ProFlow_Template_<version>.xlsx
  $("template").setAttribute("download", "ProFlow_Template_" + ProFlow.version + ".xlsx");
  if (window.PROFLOW_FILES && window.PROFLOW_FILES.template) $("template").href = "data:" + XLSX_TYPE + ";base64," + window.PROFLOW_FILES.template;
  if (window.PROFLOW_FILES) $("single").style.display = "none";   // this already is the one-file version

  // pick up where you left off: the last chart is kept in this browser
  (async () => {
    if (editor.restoreDraft()) { await loadHandle(); draw(); }
    setButtons();
  })();
})();

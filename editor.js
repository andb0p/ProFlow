/*
 * ProFlow editor: build the chart on the page instead of in Excel.
 * The editor keeps the same three tables as the Excel file (Settings, Boxes, Items),
 * so the chart is drawn by the same engine and the result downloads as the same kind of .xlsx.
 * The current draft is kept in this browser's local storage only; nothing is sent anywhere.
 */
(function (global) {
  "use strict";

  const BOX_HEAD = ["ID", "Type", "Label", "Row", "Column", "Next", "If no", "Note"];
  const ITEM_HEAD = ["Box", "Prelim", "Release", "Deliverable", "Lead", "Review", "Approve", "Time", "Chapters", "Pointer"];
  const TYPES = ["Start", "Step", "Gate", "Wait", "End", "Other"];
  const COLUMNS = [["C", "Centre"], ["L", "Left"], ["R", "Right"], ["S", "Side"]];
  const ID_PREFIX = { Start: "IN", Step: "P", Gate: "G", Wait: "W", End: "OUT", Other: "X" };
  const NEW_LABEL = { Start: "Start", Step: "New step", Gate: "Ready to go on?", Wait: "WAIT: ", End: "Done", Other: "Other process" };
  const NOTE_HINT = {
    Step: "Italic line(s) under the title. Start a line with - for a bullet.",
    Gate: "Small line under the question, e.g. who decides. Empty: the GateNote setting.",
    Wait: "Second line, e.g. About 2 weeks.",
    End: "Small line under the label.",
    Other: "Italic line(s) under the label.",
  };
  const SETTING_HELP = {
    Title: "Chart title",
    Version: "Shown after the title and used in download file names",
    Stages: "Letters used in the stage columns, in order",
    StageColours: "One colour per stage letter",
    StageColumns: "Item columns that hold stage letters (drawn as coloured cells)",
    ItemColumn: "Item column that holds the name (chapters are listed under it)",
    ChapterColumn: "Item column with chapters or parts, separated by |",
    PointerColumn: "Item column naming who owns work that lives elsewhere (row is drawn grey)",
    GateNote: "Small line under every gate question, e.g. who decides (a gate's own Note wins)",
    ReworkLabel: "Default label on If no arrows",
    VerticalGap: "Gap between rows, in pixels",
    Seam: "Gap between side-by-side boxes, in pixels",
    NameWrap: "Wrap item names after this many characters",
    CellWrap: "Wrap other cells after this many characters (role lists wrap at +)",
    LegendGate: "Legend text",
    LegendWait: "Legend text (shown only if there is a Wait box)",
    LegendPointer: "Legend text (shown only if a row has a Pointer)",
    Colours: "Coloured cell background for chosen values, e.g. Lead: Engineer=#A5F3FC, Designer=#FDBA74 (several columns: separate with ;)",
  };
  const DRAFT_KEY = "proflow.draft.v1";

  /* ---------------- small helpers ---------------- */

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    let value;
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "value") value = v;
      else if (k === "checked") el.checked = true;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    if (value !== undefined) el.value = value;
    return el;
  }
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const fmtLinks = (links) => links.filter((l) => l.to).map((l) => (l.after ? "after:" : "") + l.to + (l.label ? ` [${l.label}]` : "")).join("; ");
  const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* ---------------- state <-> sheets ---------------- */

  function sheetKey(sheets, name) { return Object.keys(sheets).find((s) => s.toLowerCase() === name.toLowerCase()); }
  const filled = (rows) => (rows || []).filter((r) => r && r.some((c) => c));

  /** Sheets as read from an .xlsx ({name: rows}) -> editor state. */
  function fromSheets(sheets) {
    const sk = sheetKey(sheets, "Settings"), bk = sheetKey(sheets, "Boxes"), ik = sheetKey(sheets, "Items");
    if (!bk) throw new Error('The file has no "Boxes" sheet. Start from the ProFlow template.');
    const inFile = {}, descs = {};
    for (const r of filled(sheets[sk])) {
      const k = (r[0] || "").trim();
      if (!k || k === "Key") continue;
      inFile[k] = (r[1] || "").trim();
      descs[k] = (r[2] || "").trim();
    }
    const D = ProFlow.DEFAULTS;
    const settings = Object.keys(D).map((k) => ({ key: k, value: k in inFile ? inFile[k] : D[k] }));
    for (const k of Object.keys(inFile)) if (!(k in D)) settings.push({ key: k, value: inFile[k], desc: descs[k] });

    const br = filled(sheets[bk]);
    const bHead = (br[0] || []).map((x) => String(x || "").trim());
    const boxHead = BOX_HEAD.concat(bHead.filter((x) => x && !BOX_HEAD.includes(x)));
    const boxes = br.slice(1).map((r) => {
      const o = {};
      for (const k of boxHead) o[k] = "";
      bHead.forEach((k, i) => { if (k) o[k] = String(r[i] || "").trim(); });
      return o;
    }).filter((o) => o.ID);

    const ir = ik ? filled(sheets[ik]) : [];
    const iHead = ir.length ? ir[0].map((x) => String(x || "").trim()) : ITEM_HEAD.slice();
    let itemHead = iHead.filter(Boolean);
    if (!itemHead.includes("Box")) itemHead = ["Box"].concat(itemHead);
    const items = ir.slice(1).map((r) => {
      const o = {};
      for (const k of itemHead) o[k] = "";
      iHead.forEach((k, i) => { if (k) o[k] = String(r[i] || "").trim(); });
      return o;
    }).filter((o) => itemHead.some((k) => o[k]));

    const extra = Object.keys(sheets).filter((n) => n !== sk && n !== bk && n !== ik).map((n) => ({ name: n, rows: sheets[n] }));
    const order = Object.keys(sheets);
    return { settings, boxHead, boxes, itemHead, items, extra, order };
  }

  /** Editor state -> sheets in the shape readXlsx returns, for drawing. */
  function toSheets(st) {
    return {
      Settings: [["Key", "Value", "What it does"]].concat(st.settings.map((s) => [s.key, s.value, ""])),
      Boxes: [st.boxHead.slice()].concat(st.boxes.map((b) => st.boxHead.map((k) => b[k] || ""))),
      Items: [st.itemHead.slice()].concat(st.items.map((it) => st.itemHead.map((k) => it[k] || ""))),
    };
  }

  const SHORT_HELP = [
    ["ProFlow file", ""],
    ["", "Made with the ProFlow editor. Open this file on the ProFlow page to keep editing it there, or edit it here in Excel and open it again."],
    ["Boxes", "One row per box: ID, Type (Start, Step, Gate, Wait, End, Other), Label, Row (top to bottom), Column (C, L, R or S), Next and If no (arrows: ID or ID [label], several separated by ;), Note."],
    ["Items", "Rows in a step's table. Box is the ID of the step. Columns are shown in this order, except Box, Chapters and Pointer."],
    ["Settings", "Title, version, stage letters and colours, column names, gaps and legend texts."],
  ];

  /** Editor state -> sheet list for writeXlsx, in the file's original sheet order. */
  function toXlsxSheets(st) {
    const desc = (s) => SETTING_HELP[s.key] || s.desc || "";
    const asNum = (v) => (/^-?\d+(\.\d+)?$/.test(String(v).trim()) ? parseFloat(v) : v);
    const wBox = { ID: 8, Type: 8, Label: 46, Row: 6, Column: 8, Next: 40, "If no": 22, Note: 34 };
    const made = {
      Settings: { name: "Settings", kind: "edit", widths: [16, 44, 80],
        rows: [["Key", "Value", "What it does"]].concat(st.settings.map((s) => [s.key, s.value, desc(s)])) },
      Boxes: { name: "Boxes", kind: "edit", widths: st.boxHead.map((k) => wBox[k] || 16),
        rows: [st.boxHead.slice()].concat(st.boxes.map((b) => st.boxHead.map((k) => (k === "Row" ? asNum(b[k]) : b[k] || "")))),
        lists: [{ range: "B2:B500", values: TYPES }, { range: "E2:E500", values: COLUMNS.map((c) => c[0]) }] },
      Items: { name: "Items", kind: "edit",
        widths: st.itemHead.map((k) => (k === "Box" ? 8 : k === valueOf(st, "ItemColumn") ? 42 : k === valueOf(st, "ChapterColumn") ? 50 : list(valueOf(st, "StageColumns")).includes(k) ? 8 : 18)),
        rows: [st.itemHead.slice()].concat(st.items.map((it) => st.itemHead.map((k) => it[k] || ""))) },
    };
    const names = st.order && st.order.length ? st.order.slice() : ["Help", "Settings", "Boxes", "Items"];
    for (const n of ["Settings", "Boxes", "Items"]) if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
    const out = [];
    for (const n of names) {
      const std = ["Settings", "Boxes", "Items"].find((x) => x.toLowerCase() === n.toLowerCase());
      if (std) { out.push(made[std]); continue; }
      const ex = st.extra.find((e) => e.name === n);
      if (ex) out.push({ name: n, kind: /^help$/i.test(n) ? "help" : "edit", widths: /^help$/i.test(n) ? [18, 110] : [], rows: ex.rows.map((r) => (r || []).slice()) });
      else if (/^help$/i.test(n)) out.push({ name: "Help", kind: "help", widths: [18, 110], rows: SHORT_HELP });
    }
    return out;
  }

  function valueOf(st, key) { const s = st.settings.find((x) => x.key === key); return s ? s.value : ProFlow.DEFAULTS[key]; }

  function starter() {
    const D = ProFlow.DEFAULTS;
    const settings = Object.keys(D).map((k) => ({ key: k, value: k === "Title" ? "New process" : k === "Version" ? "v1" : D[k] }));
    const box = (ID, Type, Label, Row, Next) => ({ ID, Type, Label, Row: String(Row), Column: "C", Next, "If no": "", Note: "" });
    const boxes = [box("IN", "Start", "Inputs", 1, "P1"), box("P1", "Step", "1  First step", 2, "G1"), box("G1", "Gate", "Everything in place?", 3, "OUT [Yes]"), box("OUT", "End", "Done", 4, "")];
    boxes[2]["If no"] = "P1";
    const item = {};
    for (const k of ITEM_HEAD) item[k] = "";
    Object.assign(item, { Box: "P1", Prelim: "A", Release: "B", Deliverable: "First deliverable" });
    return { settings, boxHead: BOX_HEAD.slice(), boxes, itemHead: ITEM_HEAD.slice(), items: [item], extra: [], order: ["Help", "Settings", "Boxes", "Items"] };
  }

  /* ---------------- the editor ---------------- */

  function init(root, hooks) {
    let st = null;          // the chart being edited
    let sel = null;         // selected box ID
    let tab = "boxes";
    let undo = [], redo = [];
    let pending = null;     // snapshot taken when a field gets focus; pushed to undo on its first edit
    let dirty = false;      // changed since the last Excel download or file open
    let savedAt = null;
    let message = "";

    const snap = () => JSON.stringify({ st, sel });
    const byId = (id) => st.boxes.find((b) => b.ID === id);

    function saveDraft() {
      savedAt = new Date();
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ t: savedAt.getTime(), dirty, st })); } catch (e) { savedAt = null; }
    }

    function emit() { hooks.onChange && hooks.onChange(); }

    /** A structural change: undo point, apply, redraw the editor and the chart. */
    function change(fn) {
      undo.push(snap()); if (undo.length > 200) undo.shift();
      redo = [];
      pending = null;
      fn();
      dirty = true;
      saveDraft();
      render();
      emit();
    }
    /** A typed edit in a field: one undo point per visit to the field. */
    function typed(fn, full) {
      if (pending) { undo.push(pending); if (undo.length > 200) undo.shift(); redo = []; pending = null; }
      fn();
      dirty = true;
      saveDraft();
      if (full) render(); else { renderList(); renderStatus(); }
      emit();
    }
    const field = (attrs) => Object.assign({ onfocus: () => { pending = snap(); } }, attrs);

    function restore(s) {
      const o = JSON.parse(s);
      st = o.st; sel = o.sel; pending = null; dirty = true;
      saveDraft(); render(); emit();
      hooks.onSelect && hooks.onSelect(sel);
    }
    function doUndo() { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); }
    function doRedo() { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); }

    /* ---------- box operations ---------- */

    function newId(type) {
      const p = ID_PREFIX[type] || "B";
      if (!byId(p) && type !== "Step" && type !== "Gate" && type !== "Wait" && type !== "Other") return p;
      for (let i = 1; ; i++) if (!byId(p + i)) return p + i;
    }

    /** Adds a box after the selected one (rows below move down one, its forward arrows move to the new box), or at the bottom. */
    function addBox(type) {
      change(() => {
        const s = byId(sel);
        const id = newId(type);
        const nb = {};
        for (const k of st.boxHead) nb[k] = "";
        Object.assign(nb, { ID: id, Type: type, Label: NEW_LABEL[type], Column: "C" });
        if (s) {
          const r = num(s.Row);
          const links = ProFlow.parseLinks(s.Next);
          const fwd = links.filter((l) => !l.after && byId(l.to) && num(byId(l.to).Row) > r);
          const keep = links.filter((l) => !fwd.includes(l));
          let label = "";
          if (s.Type === "Gate" && fwd.length && fwd.every((l) => l.label === fwd[0].label)) { label = fwd[0].label; fwd.forEach((l) => (l.label = "")); }
          if (type !== "Other") {
            nb.Next = fmtLinks(fwd);
            s.Next = fmtLinks([{ to: id, label, after: false }].concat(keep));
          } else nb.Column = "S";
          for (const b of st.boxes) if (num(b.Row) > r) b.Row = String(num(b.Row) + 1);
          nb.Row = String(type === "Other" ? r : r + 1);
          if (type !== "Other" && (s.Column === "L" || s.Column === "R")) nb.Column = s.Column;
          st.boxes.splice(st.boxes.indexOf(s) + 1, 0, nb);
        } else {
          nb.Row = String(st.boxes.length ? Math.max(...st.boxes.map((b) => num(b.Row))) + 1 : 1);
          if (type === "Other") nb.Column = "S";
          st.boxes.push(nb);
        }
        sel = id;
      });
      hooks.onSelect && hooks.onSelect(sel);
    }

    /** Deletes a box and its items. Arrows into it are joined to the boxes it pointed to, other links to it are removed. */
    function deleteBox(id) {
      change(() => {
        const x = byId(id);
        if (!x) return;
        const out = ProFlow.parseLinks(x.Next).filter((l) => !l.after && byId(l.to) && num(byId(l.to).Row) > num(x.Row));
        for (const b of st.boxes) {
          if (b === x) continue;
          const nx = [];
          for (const l of ProFlow.parseLinks(b.Next)) {
            if (l.to !== id) { nx.push(l); continue; }
            if (!l.after && num(b.Row) < num(x.Row))
              for (const o of out) if (o.to !== b.ID && !nx.some((n) => n.to === o.to)) nx.push({ to: o.to, label: l.label || o.label, after: false });
          }
          if (ProFlow.parseLinks(b.Next).some((l) => l.to === id)) b.Next = fmtLinks(nx);
          const no = ProFlow.parseLinks(b["If no"]);
          if (no.some((l) => l.to === id)) b["If no"] = fmtLinks(no.filter((l) => l.to !== id));
        }
        st.boxes.splice(st.boxes.indexOf(x), 1);
        st.items = st.items.filter((it) => it.Box !== id);
        sel = null;
      });
      hooks.onSelect && hooks.onSelect(null);
    }

    /** New ID: every arrow and item that pointed to the old ID follows. */
    function renameBox(oldId, newIdValue) {
      const v = newIdValue.trim();
      if (!v || v === oldId) return false;
      if (byId(v)) { message = `There is already a box called "${v}".`; render(); return false; }
      if (/[;\[\]]/.test(v)) { message = "A box ID cannot contain ; [ or ]."; render(); return false; }
      change(() => {
        byId(oldId).ID = v;
        for (const b of st.boxes)
          for (const k of ["Next", "If no"]) {
            const ls = ProFlow.parseLinks(b[k]);
            if (ls.some((l) => l.to === oldId)) b[k] = fmtLinks(ls.map((l) => (l.to === oldId ? Object.assign(l, { to: v }) : l)));
          }
        for (const it of st.items) if (it.Box === oldId) it.Box = v;
        sel = v;
      });
      hooks.onSelect && hooks.onSelect(sel);
      return true;
    }

    /* ---------- rendering the panel ---------- */

    let listEl = null;

    function render() {
      root.innerHTML = "";
      if (!st) {
        root.append(h("div", { class: "ed-empty" },
          h("p", null, "Build a chart here, step by step, or open an Excel file made from the template."),
          h("button", { class: "primary", onclick: () => api.newChart() }, "Start a new chart")));
        return;
      }
      const tabs = h("div", { class: "ed-tabs" },
        h("button", { class: tab === "boxes" ? "on" : "", onclick: () => { tab = "boxes"; render(); } }, "Boxes"),
        h("button", { class: tab === "settings" ? "on" : "", onclick: () => { tab = "settings"; render(); } }, "Settings"),
        h("span", { class: "grow" }),
        h("button", { title: "Undo (Ctrl+Z)", disabled: !undo.length, onclick: doUndo }, "↶ Undo"),
        h("button", { title: "Redo (Ctrl+Y)", disabled: !redo.length, onclick: doRedo }, "↷ Redo"));
      root.append(tabs, h("div", { class: "ed-status", id: "ed-status" }));
      if (message) root.append(h("div", { class: "ed-msg" }, message, " ", h("button", { class: "link", onclick: () => { message = ""; render(); } }, "OK")));
      if (tab === "boxes") renderBoxes(); else renderSettings();
      renderStatus();
    }

    function renderStatus() {
      const el = root.querySelector("#ed-status");
      if (!el) return;
      const t = savedAt ? savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
      el.textContent = (t ? `Draft kept in this browser (${t}). ` : "") + (dirty ? "Changes not yet downloaded as Excel." : "Matches the last Excel file.");
      el.classList.toggle("dirty", dirty);
    }

    function renderBoxes() {
      const s = byId(sel);
      root.append(h("div", { class: "ed-add" },
        h("span", { class: "muted" }, s ? `Add after ${s.ID}:` : "Add at the bottom:"),
        ...TYPES.map((t) => h("button", { class: "t-" + t.toLowerCase(), title: t === "Other" ? "Work in another process, drawn left of the flow" : "", onclick: () => addBox(t) }, "+ " + t))));
      listEl = h("div", { class: "ed-list" });
      root.append(listEl);
      renderList();
      if (s) renderDetail(s);
      else root.append(h("p", { class: "muted pad" }, "Click a box in the list or in the chart to edit it."));
    }

    function renderList() {
      if (!listEl) return;
      listEl.innerHTML = "";
      const rows = st.boxes.slice().sort((a, b) => num(a.Row) - num(b.Row) || "SLCR".indexOf(a.Column || "C") - "SLCR".indexOf(b.Column || "C"));
      listEl.append(h("table", null,
        h("thead", null, h("tr", null, h("th", null, "Row"), h("th", null, "Col"), h("th", null, "Type"), h("th", null, "ID"), h("th", null, "Label"))),
        h("tbody", null, rows.map((b) => h("tr", { class: (b.ID === sel ? "sel " : "") + "t-" + String(b.Type || "step").toLowerCase(), onclick: () => api.select(b.ID === sel ? null : b.ID, true) },
          h("td", null, b.Row), h("td", null, b.Column || "C"), h("td", null, h("span", { class: "badge" }, b.Type || "Step")), h("td", null, b.ID), h("td", null, short(b.Label, 48)))))));
    }

    function linkEditor(b, key, title, hint, isNext) {
      const links = ProFlow.parseLinks(b[key]);
      const others = st.boxes.filter((x) => x.ID !== b.ID);
      const save = () => typed(() => { b[key] = fmtLinks(links); });
      const wrap = h("div", { class: "ed-links" });
      links.forEach((l, i) => {
        const opts = others.map((x) => h("option", { value: x.ID }, `${x.ID}  ${short(x.Label, 30)}`));
        if (!byId(l.to)) opts.unshift(h("option", { value: l.to }, `${l.to} (missing)`));
        wrap.append(h("div", { class: "ed-link" },
          h("span", { class: "arrow" }, "→"),
          h("select", field({ value: l.to, onchange: (e) => { l.to = e.target.value; save(); } }), opts),
          h("input", field({ value: l.label, placeholder: "label (optional)", oninput: (e) => { l.label = e.target.value.replace(/[\[\];]/g, ""); save(); } })),
          isNext ? h("label", { class: "after", title: "Enter the line just below this box, before it splits (for a loop back into a split)" },
            h("input", field({ type: "checkbox", checked: l.after, onchange: (e) => { l.after = e.target.checked; save(); } })), "below split") : null,
          h("button", { class: "x", title: "Remove this arrow", onclick: () => change(() => { links.splice(i, 1); b[key] = fmtLinks(links); }) }, "✕")));
      });
      const suggest = () => {
        const below = st.boxes.filter((x) => num(x.Row) > num(b.Row) && !links.some((l) => l.to === x.ID)).sort((p, q) => num(p.Row) - num(q.Row));
        const above = st.boxes.filter((x) => x.ID !== b.ID && num(x.Row) < num(b.Row) && !links.some((l) => l.to === x.ID)).sort((p, q) => num(q.Row) - num(p.Row));
        return (isNext ? below[0] || above[0] : above.find((x) => x.Type === "Step") || above[0] || below[0]) || others[0];
      };
      wrap.append(h("button", { class: "small", disabled: !others.length,
        onclick: () => change(() => { const t = suggest(); links.push({ to: t ? t.ID : "", label: "", after: false }); b[key] = fmtLinks(links); }) }, "+ Add arrow"));
      return h("div", { class: "ed-field" }, h("div", { class: "lbl" }, title, h("small", null, hint)), wrap);
    }

    function renderDetail(b) {
      const T = b.Type || "Step";
      const box = h("div", { class: "ed-detail t-" + T.toLowerCase() });
      box.append(h("div", { class: "ed-head" },
        h("b", null, `${T} ${b.ID}`),
        h("span", { class: "grow" }),
        h("button", { class: "danger small", onclick: () => deleteBox(b.ID) }, "Delete box"),
        h("button", { class: "small", title: "Close", onclick: () => api.select(null, true) }, "✕")));
      const row = (...kids) => h("div", { class: "ed-row" }, ...kids);
      const lab = (text, el, hint) => h("label", { class: "ed-field" }, h("span", { class: "lbl" }, text, hint ? h("small", null, hint) : null), el);
      box.append(row(
        lab("ID", h("input", field({ value: b.ID, class: "id", onchange: (e) => { if (!renameBox(b.ID, e.target.value)) e.target.value = b.ID; } }))),
        lab("Type", h("select", field({ value: T, onchange: (e) => change(() => { b.Type = e.target.value; }) }), TYPES.map((t) => h("option", { value: t }, t)))),
        lab("Row", h("input", field({ type: "number", step: "any", value: b.Row, class: "num", oninput: (e) => typed(() => { b.Row = e.target.value; }) }))),
        lab("Column", h("select", field({ value: b.Column || "C", onchange: (e) => typed(() => { b.Column = e.target.value; }) }), COLUMNS.map(([v, t]) => h("option", { value: v }, `${v}  ${t}`))))));
      box.append(lab("Label", h("textarea", field({ rows: 2, value: b.Label, oninput: (e) => typed(() => { b.Label = e.target.value; }) })),
        T === "Step" ? "Write your own numbering, e.g. 2a" : ""));
      if (T !== "Start")
        box.append(lab("Note", h("textarea", field({ rows: T === "Step" ? 3 : 2, value: b.Note, oninput: (e) => typed(() => { b.Note = e.target.value; }) })), NOTE_HINT[T] || ""));
      box.append(linkEditor(b, "Next", "Arrows out", "An arrow to an earlier row is drawn as a loop.", true));
      if (T === "Gate" || b["If no"])
        box.append(linkEditor(b, "If no", "If no (rework)", `Dashed orange. Empty label: "${valueOf(st, "ReworkLabel")}".`, false));
      for (const k of st.boxHead.filter((k) => !BOX_HEAD.includes(k)))
        box.append(lab(k, h("input", field({ value: b[k], oninput: (e) => typed(() => { b[k] = e.target.value; }) }))));
      if (T === "Step") box.append(itemsEditor(b));
      else if (st.items.some((it) => it.Box === b.ID))
        box.append(h("p", { class: "warn" }, "This box has table rows, but only Step boxes show a table. Change the type back to Step, or delete the box to remove them."));
      root.append(box);
    }

    function itemsEditor(b) {
      const S = (k) => valueOf(st, k);
      const stageCols = list(S("StageColumns")), stages = list(S("Stages"));
      const cols = st.itemHead.filter((k) => k !== "Box");
      const mine = st.items.filter((it) => it.Box === b.ID);
      const move = (it, d) => change(() => {
        const j = mine.indexOf(it) + d;
        if (j < 0 || j >= mine.length) return;
        const a = st.items.indexOf(it), c = st.items.indexOf(mine[j]);
        [st.items[a], st.items[c]] = [st.items[c], st.items[a]];
      });
      const cell = (it, k) => {
        if (stageCols.includes(k)) {
          const opts = [""].concat(stages);
          if (it[k] && !opts.includes(it[k])) opts.push(it[k]);
          return h("select", field({ class: "stage", value: it[k], onchange: (e) => typed(() => { it[k] = e.target.value; }) }), opts.map((o) => h("option", { value: o }, o || "–")));
        }
        const ph = k === S("ChapterColumn") ? "1 Intro | 2 Design" : k === S("PointerColumn") ? "owner, if elsewhere" : "";
        return h("input", field({ value: it[k], placeholder: ph, class: k === S("ItemColumn") ? "name" : k === S("ChapterColumn") ? "chap" : "", oninput: (e) => typed(() => { it[k] = e.target.value; }) }));
      };
      const table = h("div", { class: "ed-items" }, h("table", null,
        h("thead", null, h("tr", null, cols.map((k) => h("th", null, k)), h("th", null, ""))),
        h("tbody", null, mine.map((it, i) => h("tr", null, cols.map((k) => h("td", null, cell(it, k))),
          h("td", { class: "acts" },
            h("button", { class: "small", title: "Move up", disabled: i === 0, onclick: () => move(it, -1) }, "↑"),
            h("button", { class: "small", title: "Move down", disabled: i === mine.length - 1, onclick: () => move(it, 1) }, "↓"),
            h("button", { class: "small x", title: "Delete row", onclick: () => change(() => { st.items.splice(st.items.indexOf(it), 1); }) }, "✕")))))));
      const add = h("button", { class: "small", onclick: () => change(() => {
        const it = {};
        for (const k of st.itemHead) it[k] = "";
        it.Box = b.ID;
        const last = mine[mine.length - 1];
        const at = last ? st.items.indexOf(last) + 1 : st.items.length;
        st.items.splice(at, 0, it);
      }) }, "+ Add row");
      return h("div", { class: "ed-field" }, h("div", { class: "lbl" }, "Table", h("small", null, "Columns are set under Settings. A Pointer row is drawn grey with an arrow to its owner.")), table, add);
    }

    function renderSettings() {
      const wrap = h("div", { class: "ed-settings" });
      for (const s of st.settings) {
        const big = s.key === "Colours";
        wrap.append(h("label", { class: "ed-field" },
          h("span", { class: "lbl" }, s.key, h("small", null, SETTING_HELP[s.key] || s.desc || "")),
          h(big ? "textarea" : "input", field({ value: s.value, rows: big ? 2 : null, placeholder: ProFlow.DEFAULTS[s.key] || "", oninput: (e) => typed(() => { s.value = e.target.value; }) }))));
      }
      root.append(h("h3", null, "Chart"), wrap);
      root.append(h("h3", null, "Table columns"), h("p", { class: "muted pad" }, "The columns of every step's table, left to right. Renaming a column keeps its values and updates the settings that name it."));
      const cols = h("div", { class: "ed-cols" });
      const names = st.itemHead.filter((k) => k !== "Box");
      names.forEach((k, i) => {
        const move = (d) => change(() => {
          const a = st.itemHead.indexOf(k), c = st.itemHead.indexOf(names[i + d]);
          [st.itemHead[a], st.itemHead[c]] = [st.itemHead[c], st.itemHead[a]];
        });
        cols.append(h("div", { class: "ed-link" },
          h("input", field({ value: k, onchange: (e) => { if (!renameColumn(k, e.target.value)) e.target.value = k; } })),
          h("button", { class: "small", disabled: i === 0, onclick: () => move(-1) }, "↑"),
          h("button", { class: "small", disabled: i === names.length - 1, onclick: () => move(1) }, "↓"),
          h("button", { class: "small x", title: "Delete column and its values", onclick: () => change(() => {
            st.itemHead.splice(st.itemHead.indexOf(k), 1);
            for (const it of st.items) delete it[k];
          }) }, "✕")));
      });
      cols.append(h("button", { class: "small", onclick: () => change(() => {
        let n = "New column", i = 2;
        while (st.itemHead.includes(n)) n = "New column " + i++;
        st.itemHead.push(n);
        for (const it of st.items) it[n] = "";
      }) }, "+ Add column"));
      root.append(cols);
    }

    function renameColumn(oldName, newName) {
      const v = newName.trim();
      if (!v || v === oldName) return false;
      if (v === "Box" || st.itemHead.includes(v)) { message = `There is already a column called "${v}".`; render(); return false; }
      change(() => {
        st.itemHead[st.itemHead.indexOf(oldName)] = v;
        for (const it of st.items) { it[v] = it[oldName] || ""; delete it[oldName]; }
        for (const s of st.settings) {
          if (["ItemColumn", "ChapterColumn", "PointerColumn"].includes(s.key) && s.value === oldName) s.value = v;
          if (s.key === "StageColumns") s.value = list(s.value).map((x) => (x === oldName ? v : x)).join(", ");
          if (s.key === "Colours") s.value = s.value.split(";").map((p) => p.replace(/^(\s*)([^:]+?)(\s*:)/, (m, a, c, z) => (c === oldName ? a + v + z : m))).join(";");
        }
      });
      return true;
    }

    /* ---------- keyboard ---------- */

    document.addEventListener("keydown", (e) => {
      if (!st || !(e.ctrlKey || e.metaKey)) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea") return;   // the field's own undo
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); doRedo(); }
    });

    /* ---------- public ---------- */

    const api = {
      /** Loads sheets read from an .xlsx. Throws if the file has no Boxes sheet. */
      load(sheets) {
        const next = fromSheets(sheets);
        if (st) { undo.push(snap()); redo = []; }
        st = next; sel = null; dirty = false; message = "";
        saveDraft(); render(); emit();
        hooks.onSelect && hooks.onSelect(null);
      },
      newChart() {
        if (st) { undo.push(snap()); redo = []; }
        st = starter(); sel = "P1"; tab = "boxes"; dirty = true; message = "";
        saveDraft(); render(); emit();
        hooks.onSelect && hooks.onSelect(sel);
      },
      /** The draft from an earlier visit, if this browser kept one. */
      restoreDraft() {
        try {
          const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
          if (!d || !d.st || !Array.isArray(d.st.boxes)) return null;
          st = d.st; dirty = !!d.dirty; savedAt = new Date(d.t);
          render(); emit();
          return savedAt;
        } catch (e) { return null; }
      },
      sheets: () => (st ? toSheets(st) : null),
      xlsx: () => ProFlow.writeXlsx(toXlsxSheets(st), toXlsxSheets(st).findIndex((s) => s.name === "Boxes")),
      title: () => (st ? valueOf(st, "Title") + (valueOf(st, "Version") ? "_" + valueOf(st, "Version") : "") : ""),
      markExported() { dirty = false; saveDraft(); renderStatus(); },
      isDirty: () => dirty,
      selected: () => sel,
      /** Selects a box (null: none). fromPanel: the click came from the panel, so tell the page. */
      select(id, fromPanel) {
        if (!st) return;
        sel = id && byId(id) ? id : null;
        if (sel) tab = "boxes";
        render();
        if (fromPanel) hooks.onSelect && hooks.onSelect(sel);
        if (sel) { const r = root.querySelector(".ed-list tr.sel"); if (r) r.scrollIntoView({ block: "nearest" }); }
      },
      // for tests
      _state: () => clone(st),
    };
    render();
    return api;
  }

  global.ProFlowEditor = { init, fromSheets, toSheets, toXlsxSheets, starter };
})(typeof window !== "undefined" ? window : globalThis);

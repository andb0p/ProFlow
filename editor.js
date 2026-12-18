/*
 * ProFlow editor: build the chart on the page instead of in Excel.
 * The editor keeps the same three tables as the Excel file (Settings, Boxes, Items),
 * so the chart is drawn by the same engine and saves as the same kind of .xlsx.
 * Drafts are kept in this browser's local storage only; nothing is sent anywhere.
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
    Version: "Shown after the title and used in file names",
    DocumentNo: "Document number for the revision block (bottom right; shown when Document, Date, Owner or Approved by is filled in)",
    Date: "Date in the revision block",
    Owner: "Process owner in the revision block",
    ApprovedBy: "Approved by, in the revision block",
    NumberSteps: "Yes: steps are numbered automatically (1, 2, 3a, 3b...) from their rows; typed numbers are replaced",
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
    LegendGate: "Legend text (shown only if there is a gate)",
    LegendWait: "Legend text (shown only if there is a Wait box)",
    LegendPointer: "Legend text (shown only if a row has a Pointer)",
    Colours: "Coloured cell background for chosen values, e.g. Lead: Engineer=#A5F3FC, Designer=#FDBA74 (several columns: separate with ;)",
  };
  const SETTING_NAME = { DocumentNo: "Document", ApprovedBy: "Approved by", NumberSteps: "Number steps automatically", GateNote: "Gate note",
    ReworkLabel: "Rework label", VerticalGap: "Row gap", Seam: "Seam", NameWrap: "Name wrap", CellWrap: "Cell wrap",
    LegendGate: "Legend: gate", LegendWait: "Legend: wait", LegendPointer: "Legend: pointer" };
  const DRAFTS_KEY = "proflow.drafts.v2", OLD_DRAFT_KEY = "proflow.draft.v1", MAX_DRAFTS = 12;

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
  const yes = (v) => /^(yes|y|true|1|ja|x)$/i.test(String(v || "").trim());
  /** Any CSS hex colour -> #rrggbb for <input type=color>. */
  const hex6 = (c) => {
    c = String(c || "").trim();
    if (/^#[0-9a-f]{3}$/i.test(c)) return ("#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]).toLowerCase();
    if (/^#[0-9a-f]{6}/i.test(c)) return c.slice(0, 7).toLowerCase();
    return "#e5e7eb";
  };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /** "Lead: Engineer=#A5F3FC, Designer=#FDBA74; Owner: Baker=#E9D5FF" <-> [{col, values: [{value, colour}]}] */
  function parseColours(s) {
    const out = [];
    for (const part of String(s || "").split(";")) {
      const m = part.match(/^\s*([^:]+):(.*)$/);
      if (!m) continue;
      out.push({ col: m[1].trim(), values: m[2].split(",").map((kv) => kv.split("=").map((x) => (x || "").trim())).filter((kv) => kv[0]).map(([value, colour]) => ({ value, colour: colour || "#E5E7EB" })) });
    }
    return out;
  }
  const fmtColours = (rules) => rules.filter((r) => r.col).map((r) => `${r.col}: ${r.values.filter((v) => v.value).map((v) => `${v.value}=${v.colour.toUpperCase()}`).join(", ")}`).join("; ");

  /* ---------------- state <-> sheets ---------------- */

  function sheetKey(sheets, name) { return Object.keys(sheets).find((s) => s.toLowerCase() === name.toLowerCase()); }
  const filled = (rows) => (rows || []).filter((r) => r && r.some((c) => c));

  /** Sheets as read from an .xlsx ({name: rows}) -> editor state. */
  function fromSheets(sheets) {
    const sk = sheetKey(sheets, "Settings"), bk = sheetKey(sheets, "Boxes"), ik = sheetKey(sheets, "Items");
    if (!bk) throw new Error('The file has no "Boxes" sheet. Start from the ProFlow template.');
    const inFile = {}, descs = {};
    for (const r of filled(sheets[sk])) {
      const k = String(r[0] || "").trim();
      if (!k || k === "Key") continue;
      inFile[k] = String(r[1] || "").trim();
      descs[k] = String(r[2] || "").trim();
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
      bHead.forEach((k, i) => { if (k) o[k] = String(r[i] == null ? "" : r[i]).trim(); });
      return o;
    }).filter((o) => o.ID);

    const ir = ik ? filled(sheets[ik]) : [];
    const iHead = ir.length ? ir[0].map((x) => String(x || "").trim()) : ITEM_HEAD.slice();
    let itemHead = iHead.filter(Boolean);
    if (!itemHead.includes("Box")) itemHead = ["Box"].concat(itemHead);
    const items = ir.slice(1).map((r) => {
      const o = {};
      for (const k of itemHead) o[k] = "";
      iHead.forEach((k, i) => { if (k) o[k] = String(r[i] == null ? "" : r[i]).trim(); });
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
    ["Boxes", "One row per box: ID, Type (Start, Step, Gate, Wait, End, Other), Label, Row (top to bottom; boxes with the same Row sit side by side), Column (C, L, R or S), Next and If no (arrows: ID or ID [label], several separated by ;), Note."],
    ["Items", "Rows in a step's table. Box is the ID of the step. Columns are shown in this order, except Box, Chapters and Pointer."],
    ["Settings", "Title, version, revision block, numbering, stage letters and colours, column names, gaps and legend texts."],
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
  function setValue(st, key, value) {
    const s = st.settings.find((x) => x.key === key);
    if (s) s.value = value; else st.settings.push({ key, value });
  }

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

  /* ---------------- pasted AI answers ---------------- */

  /**
   * Reads an AI assistant's answer (see AI_PROMPT.md): a Boxes table (header starts with ID), an Items table (header starts
   * with Box) and Title / Version / GateNote lines. Tables may be tab-separated or Markdown (| a | b |). Returns
   * { sheets, notes } where notes are the lines under "Check these". Throws when there is no Boxes table.
   */
  function parsePasted(text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    const clean = (c) => c.replace(/^\*\*(.*)\*\*$/, "$1").replace(/^`(.*)`$/, "$1").trim();
    const splitPipes = (t) => {
      const cells = [];
      let cur = "";
      for (let i = 0; i < t.length; i++) {
        if (t[i] === "\\" && t[i + 1] === "|") { cur += "|"; i++; }
        else if (t[i] === "|") { cells.push(cur); cur = ""; }
        else cur += t[i];
      }
      cells.push(cur);
      return cells;
    };
    const cellsOf = (line) => {
      if (line.includes("\t")) return line.split("\t").map(clean);
      const t = line.trim();
      if (/^\|.*\|$/.test(t)) {
        if (/^\|[\s:|-]+\|$/.test(t)) return "sep";
        return splitPipes(t.slice(1, -1)).map(clean);
      }
      return null;
    };
    const isHead = (cells, first) => Array.isArray(cells) && cells[0] && cells[0].toLowerCase() === first;
    const grab = (i, head) => {
      const rows = [head];
      for (let j = i + 1; j < lines.length; j++) {
        const c = cellsOf(lines[j]);
        if (c === "sep") continue;
        if (!c) { if (/^\s*```/.test(lines[j]) || !lines[j].trim()) { if (rows.length > 1) break; continue; } break; }
        if (isHead(c, "id") || isHead(c, "box")) break;
        rows.push(c);
      }
      // Markdown tables split a Chapters cell at its | marks: put the extra cells back together
      const ci = head.indexOf("Chapters");
      return rows.map((r, k) => (k && ci >= 0 && r.length > head.length ? r.slice(0, ci).concat([r.slice(ci, ci + 1 + r.length - head.length).join(" | ")], r.slice(ci + 1 + r.length - head.length)) : r));
    };
    let boxes = null, items = null;
    const settings = [["Key", "Value"]], notes = [];
    const known = Object.keys(ProFlow.DEFAULTS);
    let inNotes = false;
    for (let i = 0; i < lines.length; i++) {
      const c = cellsOf(lines[i]);
      if (!boxes && isHead(c, "id") && c.some((x) => x.toLowerCase() === "type")) { boxes = grab(i, c); continue; }
      if (!items && isHead(c, "box") && c.length > 1) { items = grab(i, c); continue; }
      const kv = Array.isArray(c) && c.length >= 2 ? c : (lines[i].match(/^\s*([A-Za-z]+)\s*:\s*(.*)$/) || []).slice(1);
      if (kv.length >= 2 && known.includes(kv[0]) && !/^\s*-/.test(lines[i])) { settings.push([kv[0], kv[1] || ""]); continue; }
      if (/check these/i.test(lines[i])) { inNotes = true; continue; }
      if (inNotes && lines[i].trim() && !/^\s*```/.test(lines[i])) notes.push(lines[i].trim().replace(/^[-*•]\s*/, ""));
    }
    if (!boxes || boxes.length < 2) throw new Error("No Boxes table found. Paste the whole answer, including the table that starts with the columns ID, Type, Label.");
    const sheets = { Settings: settings, Boxes: boxes, Items: items || [ITEM_HEAD.slice()] };
    return { sheets, notes };
  }

  /* ---------------- drafts in this browser ---------------- */

  const newDraftId = () => "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function readDrafts() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFTS_KEY) || "null");
      if (d && Array.isArray(d.list)) return d;
    } catch (e) { /* fall through */ }
    const list = [];
    try {   // the single draft kept by version 0.4
      const o = JSON.parse(localStorage.getItem(OLD_DRAFT_KEY) || "null");
      if (o && o.st && Array.isArray(o.st.boxes)) list.push({ id: newDraftId(), t: o.t || Date.now(), dirty: !!o.dirty, file: "", st: o.st });
    } catch (e) { /* none */ }
    return { current: list[0] ? list[0].id : null, list };
  }
  function writeDrafts(d) {
    d.list.sort((a, b) => b.t - a.t);
    while (d.list.length > MAX_DRAFTS) {   // drop the oldest saved draft first, then the oldest of all
      let i = -1;
      for (let k = d.list.length - 1; k >= 0; k--) if (!d.list[k].dirty && d.list[k].id !== d.current) { i = k; break; }
      if (i < 0) i = d.list.length - 1;
      d.list.splice(i, 1);
    }
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(d)); return true; } catch (e) { return false; }
  }

  /* ---------------- the editor ---------------- */

  function init(root, hooks) {
    let st = null;          // the chart being edited
    let draftId = null;     // its draft in this browser
    let fileName = "";      // the file it came from or was last saved to
    let sel = null;         // selected box ID
    let tab = "boxes";
    let undo = [], redo = [];
    let pending = null;     // snapshot taken when a field gets focus; pushed to undo on its first edit
    let dirty = false;      // changed since the last save, download or file open
    let savedAt = null;
    let message = "";
    let find = { text: "", replace: "", scope: "rows", matchCase: false, filter: "" };

    const snap = () => JSON.stringify({ st, sel });
    const byId = (id) => st.boxes.find((b) => b.ID === id);

    function saveDraft() {
      if (!st) return;
      const d = readDrafts();
      let e = d.list.find((x) => x.id === draftId);
      if (!e) { e = { id: draftId || (draftId = newDraftId()) }; d.list.push(e); }
      Object.assign(e, { t: Date.now(), dirty, file: fileName, title: valueOf(st, "Title"), st });
      d.current = draftId;
      savedAt = writeDrafts(d) ? new Date() : null;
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
    /**
     * A text field that wraps its text and grows to show all of it, instead of scrolling sideways.
     * multiline: Alt+Enter or Shift+Enter adds a line break (as in an Excel cell); otherwise Enter adds nothing.
     */
    const wrapField = (attrs, multiline) => h("textarea", field(Object.assign({ rows: 1 }, attrs, {
      class: ((attrs.class || "") + " grow").trim(),
      onkeydown: (e) => {
        if (e.key !== "Enter") return;
        if (!multiline || !(e.shiftKey || e.altKey)) { e.preventDefault(); return; }
        if (e.altKey) {   // browsers add nothing for Alt+Enter: add the line break here
          e.preventDefault();
          const t = e.target;
          t.setRangeText("\n", t.selectionStart, t.selectionEnd, "end");
          t.dispatchEvent(new Event("input", { bubbles: true }));
        }
      },
    })));
    /** Grows a wrapping field to the height of its text. */
    const fit = (t) => {
      if (!t.isConnected) return;
      t.style.height = "auto";
      t.style.height = t.scrollHeight + (t.offsetHeight - t.clientHeight) + "px";
    };
    const fitAll = () => root.querySelectorAll("textarea.grow").forEach(fit);
    root.addEventListener("input", (e) => { if (e.target.classList && e.target.classList.contains("grow")) fit(e.target); });
    if (window.ResizeObserver) {   // a wider or narrower panel changes how the text wraps
      let w = 0, raf = 0;
      new ResizeObserver(() => { if (root.clientWidth !== w) { w = root.clientWidth; cancelAnimationFrame(raf); raf = requestAnimationFrame(fitAll); } }).observe(root);
    }

    function restore(s) {
      const o = JSON.parse(s);
      st = o.st; sel = o.sel; pending = null; dirty = true;
      saveDraft(); render(); emit();
      hooks.onSelect && hooks.onSelect(sel);
    }
    function doUndo() { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); }
    function doRedo() { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); }

    /** Starts editing another chart: it gets its own draft, and undo starts afresh. */
    function begin(next, opts) {
      opts = opts || {};
      st = next;
      undo = []; redo = []; pending = null;
      sel = opts.sel || null; tab = "boxes"; message = opts.message || "";
      fileName = opts.file || "";
      dirty = !!opts.dirty;
      const d = readDrafts();
      // the same file opened again reuses its draft, unless that draft holds unsaved changes
      const same = fileName && d.list.find((x) => x.file === fileName && !x.dirty);
      draftId = opts.draftId || (same ? same.id : newDraftId());
      saveDraft(); render(); emit();
      hooks.onSelect && hooks.onSelect(sel);
    }

    /* ---------- box operations ---------- */

    function newId(type) {
      const p = ID_PREFIX[type] || "B";
      if (!byId(p) && type !== "Step" && type !== "Gate" && type !== "Wait" && type !== "Other") return p;
      for (let i = 1; ; i++) if (!byId(p + i)) return p + i;
    }

    /** Rows renumbered 1, 2, 3... in their current order (boxes that share a row keep sharing it). */
    function renumber() {
      const rs = [...new Set(st.boxes.map((b) => num(b.Row)))].sort((a, b) => a - b);
      const map = new Map(rs.map((r, i) => [r, i + 1]));
      for (const b of st.boxes) b.Row = String(map.get(num(b.Row)));
    }
    const rowsOf = () => [...new Set(st.boxes.map((b) => num(b.Row)))].sort((a, b) => a - b);
    const mates = (b) => st.boxes.filter((x) => x !== b && num(x.Row) === num(b.Row) && x.Column !== "S");
    /** After a box leaves a row, a single box left behind goes back to the centre line. */
    function settle(row) {
      const left = st.boxes.filter((x) => num(x.Row) === row && x.Column !== "S");
      if (left.length === 1 && (left[0].Column === "L" || left[0].Column === "R")) left[0].Column = "C";
    }

    /** Up or down one row. A box beside others first gets a row of its own; a box alone swaps places with the next row. */
    function moveBox(b, dir) {
      change(() => {
        const r = num(b.Row);
        if (b.Column !== "S" && mates(b).length) {
          b.Row = String(r + dir * 0.5);
          b.Column = "C";
          settle(r);
        } else {
          const rs = rowsOf(), j = rs.indexOf(r) + dir;
          if (j < 0 || j >= rs.length) return;
          const other = rs[j];
          if (b.Column === "S") b.Row = String(other);
          else for (const x of st.boxes) {
            if (num(x.Row) === other) x.Row = String(r);
            else if (num(x.Row) === r) x.Row = String(other);
          }
        }
        renumber();
      });
      hooks.onSelect && hooks.onSelect(sel);
    }

    /** Puts a box beside the boxes in the row above or below, to the right of them. */
    function joinRow(b, dir) {
      change(() => {
        const r = num(b.Row), rs = rowsOf(), j = rs.indexOf(r) + dir;
        if (j < 0 || j >= rs.length) return;
        const other = rs[j];
        const there = st.boxes.filter((x) => num(x.Row) === other && x.Column !== "S");
        // boxes side by side do not point at each other: b takes over the arrows of the box it now runs parallel to
        const linksOf = (x) => ProFlow.parseLinks(x.Next);
        for (const x of there) {
          if (linksOf(x).some((l) => l.to === b.ID && !l.after)) {   // x -> b, b joins x's row: x's sources also point to b
            x.Next = fmtLinks(linksOf(x).filter((l) => l.to !== b.ID));
            for (const y of st.boxes) {
              const ls = linksOf(y);
              const into = ls.find((l) => l.to === x.ID && !l.after && num(y.Row) < num(x.Row));
              if (into && !ls.some((l) => l.to === b.ID)) y.Next = fmtLinks(ls.concat({ to: b.ID, label: into.label, after: false }));
            }
            if (!linksOf(b).length) b.Next = fmtLinks(linksOf(x).filter((l) => !l.after && byId(l.to) && num(byId(l.to).Row) > num(x.Row)));
            if (!linksOf(x).length) x.Next = fmtLinks(linksOf(b).filter((l) => !l.after && byId(l.to) && num(byId(l.to).Row) > other));
          }
          if (linksOf(b).some((l) => l.to === x.ID && !l.after)) {   // b -> x, b joins x's row: b points where x points
            const outs = linksOf(x).filter((l) => !l.after && byId(l.to) && num(byId(l.to).Row) > num(x.Row));
            const mine = linksOf(b).filter((l) => l.to !== x.ID);
            for (const o of outs) if (!mine.some((l) => l.to === o.to)) mine.push({ to: o.to, label: o.label, after: false });
            b.Next = fmtLinks(mine);
          }
        }
        if (there.length === 1 && there[0].Column === "C") there[0].Column = "L";
        b.Row = String(other);
        b.Column = there.length ? "R" : "C";
        st.boxes.splice(st.boxes.indexOf(b), 1);
        const last = there.length ? Math.max(...there.map((x) => st.boxes.indexOf(x))) : st.boxes.length - 1;
        st.boxes.splice(last + 1, 0, b);
        settle(r);
        renumber();
      });
      hooks.onSelect && hooks.onSelect(sel);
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
        const row = num(x.Row);
        st.boxes.splice(st.boxes.indexOf(x), 1);
        st.items = st.items.filter((it) => it.Box !== id);
        settle(row);
        sel = null;
      });
      hooks.onSelect && hooks.onSelect(null);
    }

    /** New ID: every arrow and item that pointed to the old ID follows. */
    function renameBox(oldId, newIdValue) {
      const v = newIdValue.trim();
      if (!v || v === oldId) return false;
      if (byId(v)) { message = `There is already a box called "${v}".`; render(); return false; }
      if (/[;\[\]\s]/.test(v)) { message = "A box ID cannot contain spaces, ; [ or ]."; render(); return false; }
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

    let listEl = null, gridEl = null, countEl = null;

    function render() {
      const scroll = root.scrollTop;
      root.innerHTML = "";
      listEl = gridEl = countEl = null;
      if (!st) {
        root.append(h("div", { class: "ed-empty" },
          h("p", null, "Build a chart here, step by step, open an Excel file made from the template, or paste an answer from Copilot."),
          h("button", { class: "primary", onclick: () => api.newChart() }, "Start a new chart")));
        return;
      }
      const tabBtn = (id, text) => h("button", { class: tab === id ? "on" : "", onclick: () => { tab = id; render(); } }, text);
      const tabs = h("div", { class: "ed-tabs" },
        tabBtn("boxes", "Boxes"), tabBtn("rows", "Table rows"), tabBtn("settings", "Settings"),
        h("span", { class: "grow" }),
        h("button", { title: "Undo (Ctrl+Z)", disabled: !undo.length, onclick: doUndo }, "↶"),
        h("button", { title: "Redo (Ctrl+Y)", disabled: !redo.length, onclick: doRedo }, "↷"));
      root.append(tabs, h("div", { class: "ed-status", id: "ed-status" }));
      if (message) root.append(h("div", { class: "ed-msg" }, message, " ", h("button", { class: "link", onclick: () => { message = ""; render(); } }, "OK")));
      if (tab === "boxes") renderBoxes(); else if (tab === "rows") renderRows(); else renderSettings();
      renderStatus();
      fitAll();
      root.scrollTop = scroll;
    }

    function renderStatus() {
      const el = root.querySelector("#ed-status");
      if (!el) return;
      el.textContent = (fileName ? fileName + " · " : "Not saved to a file yet · ") + (dirty ? "unsaved changes" : "saved") +
        (savedAt ? " · draft kept in this browser" : " · this browser could not keep a draft");
      el.classList.toggle("dirty", dirty);
    }

    function sortedBoxes() {
      return st.boxes.slice().sort((a, b) => num(a.Row) - num(b.Row) || "SLCR".indexOf(a.Column || "C") - "SLCR".indexOf(b.Column || "C"));
    }

    function renderBoxes() {
      const s = byId(sel);
      root.append(h("div", { class: "ed-add" },
        h("span", { class: "muted" }, s ? `Add after ${s.ID}:` : "Add at the bottom:"),
        ...TYPES.map((t) => h("button", { class: "t-" + t.toLowerCase(), title: t === "Other" ? "Work in another process, drawn left of the flow" : "", onclick: () => addBox(t) }, "+ " + t))));
      listEl = h("div", { class: "ed-list", tabindex: "0", title: "↑ ↓ select a box · Alt+↑ ↓ move it" });
      root.append(listEl);
      renderList();
      if (s) renderDetail(s);
      else root.append(h("p", { class: "muted pad" }, "Click a box in the list or in the chart to edit it. Arrow keys move through the list."));
    }

    function renderList() {
      if (!listEl) return;
      listEl.innerHTML = "";
      listEl.append(h("table", null,
        h("thead", null, h("tr", null, h("th", null, "Row"), h("th", null, "Col"), h("th", null, "Type"), h("th", null, "ID"), h("th", null, "Label"))),
        h("tbody", null, sortedBoxes().map((b) => h("tr", { class: (b.ID === sel ? "sel " : "") + "t-" + String(b.Type || "step").toLowerCase(), "data-id": b.ID, onclick: () => api.select(b.ID === sel ? null : b.ID, true) },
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
          wrapField({ value: l.label, placeholder: "label (optional)", oninput: (e) => { l.label = e.target.value.replace(/[\[\];\n]/g, ""); save(); } }, false),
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
      // position: move without typing row numbers
      const rs = rowsOf(), ri = rs.indexOf(num(b.Row)), beside = b.Column !== "S" && mates(b).length > 0;
      box.append(h("div", { class: "ed-move" },
        h("span", { class: "muted" }, "Position:"),
        h("button", { class: "small", disabled: ri <= 0 && !beside, title: beside ? "Take out of the side-by-side row, into its own row above" : "Swap with the row above (Alt+↑)", onclick: () => moveBox(b, -1) }, "↑ Up"),
        h("button", { class: "small", disabled: ri >= rs.length - 1 && !beside, title: beside ? "Take out of the side-by-side row, into its own row below" : "Swap with the row below (Alt+↓)", onclick: () => moveBox(b, 1) }, "↓ Down"),
        b.Column !== "S" ? h("button", { class: "small", disabled: ri <= 0, title: "Put this box beside the boxes in the row above (parallel)", onclick: () => joinRow(b, -1) }, "⇡ Beside row above") : null,
        b.Column !== "S" ? h("button", { class: "small", disabled: ri >= rs.length - 1, title: "Put this box beside the boxes in the row below (parallel)", onclick: () => joinRow(b, 1) }, "⇣ Beside row below") : null));
      const row = (...kids) => h("div", { class: "ed-row" }, ...kids);
      const lab = (text, el, hint) => h("label", { class: "ed-field" }, h("span", { class: "lbl" }, text, hint ? h("small", null, hint) : null), el);
      box.append(row(
        lab("ID", h("input", field({ value: b.ID, class: "id", onchange: (e) => { if (!renameBox(b.ID, e.target.value)) e.target.value = b.ID; } }))),
        lab("Type", h("select", field({ value: T, onchange: (e) => change(() => { b.Type = e.target.value; }) }), TYPES.map((t) => h("option", { value: t }, t)))),
        lab("Row", h("input", field({ type: "number", step: "any", value: b.Row, class: "num", oninput: (e) => typed(() => { b.Row = e.target.value; }) }))),
        lab("Column", h("select", field({ value: b.Column || "C", onchange: (e) => typed(() => { b.Column = e.target.value; }) }), COLUMNS.map(([v, t]) => h("option", { value: v }, `${v}  ${t}`))))));
      const numbered = yes(valueOf(st, "NumberSteps"));
      box.append(lab("Label", h("textarea", field({ rows: 2, class: "grow", value: b.Label, oninput: (e) => typed(() => { b.Label = e.target.value; }) })),
        T === "Step" ? (numbered ? "Steps are numbered automatically (Settings)" : "Write your own numbering, e.g. 2a, or turn on automatic numbering in Settings") : ""));
      if (T !== "Start")
        box.append(lab("Note", h("textarea", field({ rows: T === "Step" ? 3 : 2, class: "grow", value: b.Note, oninput: (e) => typed(() => { b.Note = e.target.value; }) })), NOTE_HINT[T] || ""));
      box.append(linkEditor(b, "Next", "Arrows out", "An arrow to an earlier row is drawn as a loop.", true));
      if (T === "Gate" || b["If no"])
        box.append(linkEditor(b, "If no", "If no (rework)", `Dashed orange. Empty label: "${valueOf(st, "ReworkLabel")}".`, false));
      for (const k of st.boxHead.filter((k) => !BOX_HEAD.includes(k)))
        box.append(lab(k, wrapField({ value: b[k], oninput: (e) => typed(() => { b[k] = e.target.value; }) }, true)));
      if (T === "Step") box.append(itemsEditor(b));
      else if (st.items.some((it) => it.Box === b.ID))
        box.append(h("p", { class: "warn" }, "This box has table rows, but only Step boxes show a table. Change the type back to Step, or delete the box to remove them."));
      root.append(box);
    }

    /** One cell of an item row: a stage select for stage columns, else a text field. */
    function itemCell(it, k) {
      const S = (key) => valueOf(st, key);
      const stageCols = list(S("StageColumns")), stages = list(S("Stages"));
      if (stageCols.includes(k)) {
        const opts = [""].concat(stages);
        if (it[k] && !opts.includes(it[k])) opts.push(it[k]);
        return h("select", field({ class: "stage", value: it[k], onchange: (e) => typed(() => { it[k] = e.target.value; }) }), opts.map((o) => h("option", { value: o }, o || "–")));
      }
      const ph = k === S("ChapterColumn") ? "1 Intro | 2 Design" : k === S("PointerColumn") ? "owner, if elsewhere" : "";
      const hit = find.text && (find.matchCase ? String(it[k] || "").includes(find.text) : String(it[k] || "").toLowerCase().includes(find.text.toLowerCase()));
      return wrapField({ value: it[k], placeholder: ph, class: (k === S("ItemColumn") ? "name" : k === S("ChapterColumn") ? "chap" : "") + (hit ? " hit" : ""),
        title: "Alt+Enter: new line in the cell", oninput: (e) => typed(() => { it[k] = e.target.value; }) }, true);
    }

    function moveItem(group, it, d) {
      change(() => {
        const j = group.indexOf(it) + d;
        if (j < 0 || j >= group.length) return;
        const a = st.items.indexOf(it), c = st.items.indexOf(group[j]);
        [st.items[a], st.items[c]] = [st.items[c], st.items[a]];
      });
    }
    function addItem(boxId, group) {
      change(() => {
        const it = {};
        for (const k of st.itemHead) it[k] = "";
        it.Box = boxId;
        const last = group[group.length - 1];
        st.items.splice(last ? st.items.indexOf(last) + 1 : st.items.length, 0, it);
      });
    }
    const rowActs = (group, it, i) => h("td", { class: "acts" },
      h("button", { class: "small", title: "Move up", disabled: i === 0, onclick: () => moveItem(group, it, -1) }, "↑"),
      h("button", { class: "small", title: "Move down", disabled: i === group.length - 1, onclick: () => moveItem(group, it, 1) }, "↓"),
      h("button", { class: "small x", title: "Delete row", onclick: () => change(() => { st.items.splice(st.items.indexOf(it), 1); }) }, "✕"));

    function itemsEditor(b) {
      const cols = st.itemHead.filter((k) => k !== "Box");
      const mine = st.items.filter((it) => it.Box === b.ID);
      const table = h("div", { class: "ed-items" }, h("table", null,
        h("thead", null, h("tr", null, cols.map((k) => h("th", null, k)), h("th", null, ""))),
        h("tbody", null, mine.map((it, i) => h("tr", null, cols.map((k) => h("td", null, itemCell(it, k))), rowActs(mine, it, i))))));
      const add = h("button", { class: "small", onclick: () => addItem(b.ID, mine) }, "+ Add row");
      return h("div", { class: "ed-field" }, h("div", { class: "lbl" }, "Table", h("small", null, "Columns are set under Settings; all rows of all steps are under Table rows.")), table, add);
    }

    /* ---------- Table rows: every step's rows in one grid, with find and replace ---------- */

    function matchCount() {
      if (!find.text) return 0;
      const re = new RegExp(escRe(find.text), find.matchCase ? "g" : "gi");
      const count = (v) => (String(v || "").match(re) || []).length;
      let n = 0;
      for (const it of st.items) for (const k of st.itemHead) if (k !== "Box") n += count(it[k]);
      if (find.scope === "all") for (const b of st.boxes) n += count(b.Label) + count(b.Note);
      return n;
    }
    function replaceAll() {
      if (!find.text) return;
      const re = new RegExp(escRe(find.text), find.matchCase ? "g" : "gi");
      const n = matchCount();
      if (!n) { message = `No "${find.text}" found.`; render(); return; }
      change(() => {
        const rep = (v) => String(v || "").replace(re, () => find.replace);
        for (const it of st.items) for (const k of st.itemHead) if (k !== "Box") it[k] = rep(it[k]);
        if (find.scope === "all") for (const b of st.boxes) { b.Label = rep(b.Label); b.Note = rep(b.Note); }
        message = `Replaced ${n} time${n === 1 ? "" : "s"}. Undo (↶) takes it back.`;
      });
    }

    function renderRows() {
      const steps = sortedBoxes().filter((b) => (b.Type || "Step") === "Step");
      const bar = h("div", { class: "ed-find" },
        h("input", { value: find.text, placeholder: "Find", oninput: (e) => { find.text = e.target.value; renderGrid(); } }),
        h("input", { value: find.replace, placeholder: "Replace with", oninput: (e) => { find.replace = e.target.value; } }),
        h("select", { value: find.scope, title: "Where to replace", onchange: (e) => { find.scope = e.target.value; renderGrid(); } },
          h("option", { value: "rows" }, "in table rows"), h("option", { value: "all" }, "in rows, labels and notes")),
        h("label", { class: "after" }, h("input", { type: "checkbox", checked: find.matchCase, onchange: (e) => { find.matchCase = e.target.checked; renderGrid(); } }), "Match case"),
        (countEl = h("span", { class: "muted" })),
        h("button", { class: "small", onclick: replaceAll }, "Replace all"));
      const filter = h("div", { class: "ed-filter" }, h("span", { class: "muted" }, "Show:"),
        h("select", { value: find.filter, onchange: (e) => { find.filter = e.target.value; renderGrid(); } },
          h("option", { value: "" }, "All steps"), steps.map((b) => h("option", { value: b.ID }, `${b.ID}  ${short(b.Label, 36)}`))));
      gridEl = h("div", { class: "ed-items ed-grid" });
      root.append(bar, filter, gridEl);
      renderGrid();
    }

    function renderGrid() {
      if (!gridEl) return;
      if (countEl) countEl.textContent = find.text ? `${matchCount()} found` : "";
      gridEl.innerHTML = "";
      const steps = sortedBoxes().filter((b) => (b.Type || "Step") === "Step");
      const order = new Map(sortedBoxes().map((b, i) => [b.ID, i]));
      const cols = st.itemHead.filter((k) => k !== "Box");
      const shown = st.items.filter((it) => !find.filter || it.Box === find.filter)
        .sort((a, b) => (order.has(a.Box) ? order.get(a.Box) : 1e9) - (order.has(b.Box) ? order.get(b.Box) : 1e9) || st.items.indexOf(a) - st.items.indexOf(b));
      const boxSel = (it) => {
        const opts = steps.map((b) => h("option", { value: b.ID }, b.ID));
        if (!steps.some((b) => b.ID === it.Box)) opts.unshift(h("option", { value: it.Box }, `${it.Box || "?"} (not a step)`));
        return h("select", field({ value: it.Box, class: "boxsel", onchange: (e) => typed(() => { it.Box = e.target.value; }, true) }), opts);
      };
      gridEl.append(h("table", null,
        h("thead", null, h("tr", null, h("th", null, "Step"), cols.map((k) => h("th", null, k)), h("th", null, ""))),
        h("tbody", null, shown.map((it) => {
          const group = st.items.filter((x) => x.Box === it.Box);
          return h("tr", null, h("td", null, boxSel(it)), cols.map((k) => h("td", null, itemCell(it, k))), rowActs(group, it, group.indexOf(it)));
        }))));
      const target = find.filter || (steps[steps.length - 1] || {}).ID;
      if (target) gridEl.append(h("button", { class: "small", onclick: () => addItem(target, st.items.filter((x) => x.Box === target)) }, `+ Add row to ${target}`));
      else gridEl.append(h("p", { class: "muted pad" }, "Add a Step box first: table rows belong to steps."));
    }

    /* ---------- Settings ---------- */

    function renderSettings() {
      const S = (k) => valueOf(st, k);
      const textField = (key, opts) => h("label", { class: "ed-field" },
        h("span", { class: "lbl" }, SETTING_NAME[key] || key, h("small", null, SETTING_HELP[key] || "")),
        wrapField({ value: S(key), placeholder: ProFlow.DEFAULTS[key] || "", oninput: (e) => typed(() => setValue(st, key, e.target.value)) }, !!(opts || {}).area));
      const section = (title, ...kids) => { root.append(h("h3", null, title), h("div", { class: "ed-settings" }, ...kids)); };

      section("Chart", textField("Title"), textField("Version"),
        h("label", { class: "ed-check" }, h("input", field({ type: "checkbox", checked: yes(S("NumberSteps")), onchange: (e) => change(() => setValue(st, "NumberSteps", e.target.checked ? "Yes" : "No")) })),
          " Number steps automatically ", h("small", { class: "muted" }, "1, 2, 3a, 3b... from their rows; typed numbers are replaced")),
        textField("GateNote"), textField("ReworkLabel"));
      section("Revision block", h("p", { class: "muted" }, "Shown bottom right of the chart, and so in PNG, SVG and print, when any of these is filled in."),
        textField("DocumentNo"), textField("Date"), textField("Owner"), textField("ApprovedBy"));

      // stages: letter + colour, one row each
      const stages = list(S("Stages")), colours = list(S("StageColours"));
      const saveStages = (ls, cs) => { setValue(st, "Stages", ls.join(", ")); setValue(st, "StageColours", cs.join(", ")); };
      const stageRows = h("div", { class: "ed-cols" });
      stages.forEach((s, i) => stageRows.append(h("div", { class: "ed-link" },
        h("input", field({ value: s, class: "letter", maxlength: "3", onchange: (e) => change(() => { const ls = stages.slice(); ls[i] = e.target.value.trim() || s; saveStages(ls, colours); }) })),
        h("input", field({ type: "color", value: hex6(colours[i]), title: colours[i] || "", oninput: (e) => typed(() => { const cs = stages.map((_, k) => colours[k] || "#E5E7EB"); cs[i] = e.target.value.toUpperCase(); saveStages(stages, cs); }) })),
        h("button", { class: "small x", title: "Remove this stage", onclick: () => change(() => { saveStages(stages.filter((_, k) => k !== i), colours.filter((_, k) => k !== i)); }) }, "✕"))));
      stageRows.append(h("button", { class: "small", onclick: () => change(() => {
        let n = "A";
        for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!stages.includes(c)) { n = c; break; }
        saveStages(stages.concat(n), stages.map((_, k) => colours[k] || "#E5E7EB").concat("#E5E7EB"));
      }) }, "+ Add stage"));
      section("Stages", h("p", { class: "muted" }, "Letters used in stage columns, each with its colour."), stageRows);

      // table columns, each with its role
      const names = st.itemHead.filter((k) => k !== "Box");
      const roleOf = (k) => (k === S("ItemColumn") ? "name" : k === S("ChapterColumn") ? "chapters" : k === S("PointerColumn") ? "pointer" : list(S("StageColumns")).includes(k) ? "stage" : "text");
      const setRole = (k, role) => change(() => {
        const old = roleOf(k);
        if (old === "name") setValue(st, "ItemColumn", "");
        if (old === "chapters") setValue(st, "ChapterColumn", "");
        if (old === "pointer") setValue(st, "PointerColumn", "");
        if (old === "stage") setValue(st, "StageColumns", list(S("StageColumns")).filter((x) => x !== k).join(", "));
        if (role === "name") setValue(st, "ItemColumn", k);
        if (role === "chapters") setValue(st, "ChapterColumn", k);
        if (role === "pointer") setValue(st, "PointerColumn", k);
        if (role === "stage") setValue(st, "StageColumns", list(S("StageColumns")).concat(k).join(", "));
      });
      const cols = h("div", { class: "ed-cols" });
      names.forEach((k, i) => {
        const move = (d) => change(() => {
          const a = st.itemHead.indexOf(k), c = st.itemHead.indexOf(names[i + d]);
          [st.itemHead[a], st.itemHead[c]] = [st.itemHead[c], st.itemHead[a]];
        });
        cols.append(h("div", { class: "ed-link" },
          wrapField({ value: k, onchange: (e) => { if (!renameColumn(k, e.target.value)) e.target.value = k; } }, false),
          h("select", { value: roleOf(k), title: "What the column holds", onchange: (e) => setRole(k, e.target.value) },
            h("option", { value: "text" }, "Text"), h("option", { value: "name" }, "Name (chapters under it)"), h("option", { value: "stage" }, "Stage letter"),
            h("option", { value: "chapters" }, "Chapters"), h("option", { value: "pointer" }, "Pointer (owner elsewhere)")),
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
      section("Table columns", h("p", { class: "muted" }, "The columns of every step's table, left to right. Chapters and Pointer columns are not shown as columns; renaming keeps the values."), cols);

      // cell colours: per column, value -> colour
      const rules = parseColours(S("Colours"));
      const saveRules = () => setValue(st, "Colours", fmtColours(rules));
      const textCols = names.filter((k) => roleOf(k) === "text" || roleOf(k) === "name");
      const colourBox = h("div", { class: "ed-cols" });
      rules.forEach((r, ri) => {
        const used = [...new Set(st.items.map((it) => it[r.col]).filter(Boolean))];
        const dl = "vals-" + ri;
        colourBox.append(h("div", { class: "ed-rule" },
          h("div", { class: "ed-link" }, h("span", { class: "muted" }, "Column"),
            h("select", { value: r.col, onchange: (e) => change(() => { r.col = e.target.value; saveRules(); }) },
              (textCols.includes(r.col) ? textCols : [r.col].concat(textCols)).map((c) => h("option", { value: c }, c))),
            h("button", { class: "small x", title: "Remove the colours for this column", onclick: () => change(() => { rules.splice(ri, 1); saveRules(); }) }, "✕")),
          h("datalist", { id: dl }, used.map((v) => h("option", { value: v }))),
          ...r.values.map((v, vi) => h("div", { class: "ed-link" },
            h("input", field({ value: v.value, list: dl, class: "val", placeholder: "value, e.g. Engineer", onchange: (e) => change(() => { v.value = e.target.value.replace(/[,;=:]/g, "").trim(); saveRules(); }) })),
            h("input", field({ type: "color", value: hex6(v.colour), oninput: (e) => typed(() => { v.colour = e.target.value; saveRules(); }) })),
            h("button", { class: "small x", onclick: () => change(() => { r.values.splice(vi, 1); saveRules(); }) }, "✕"))),
          h("button", { class: "small", onclick: () => change(() => { r.values.push({ value: used.find((u) => !r.values.some((x) => x.value === u)) || "Value", colour: "#A5F3FC" }); saveRules(); }) }, "+ Add value")));
      });
      if (textCols.length) colourBox.append(h("button", { class: "small", onclick: () => change(() => {
        rules.push({ col: textCols.find((c) => !rules.some((r) => r.col === c)) || textCols[0], values: [] });
        saveRules();
      }) }, "+ Colour a column's values"));
      section("Cell colours", h("p", { class: "muted" }, "Give chosen values a coloured cell, e.g. each role in the Lead column, so people can skim who does what. They get a legend entry."), colourBox);

      section("Layout and legend", textField("VerticalGap"), textField("Seam"), textField("NameWrap"), textField("CellWrap"),
        textField("LegendGate"), textField("LegendWait"), textField("LegendPointer"));
      const handled = new Set(["Title", "Version", "NumberSteps", "GateNote", "ReworkLabel", "DocumentNo", "Date", "Owner", "ApprovedBy", "Stages", "StageColours",
        "StageColumns", "ItemColumn", "ChapterColumn", "PointerColumn", "Colours", "VerticalGap", "Seam", "NameWrap", "CellWrap", "LegendGate", "LegendWait", "LegendPointer"]);
      const extra = st.settings.filter((s) => !handled.has(s.key));
      if (extra.length) section("Other settings in the file", ...extra.map((s) => h("label", { class: "ed-field" },
        h("span", { class: "lbl" }, s.key, h("small", null, s.desc || "")),
        wrapField({ value: s.value, oninput: (e) => typed(() => { s.value = e.target.value; }) }, false))));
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
      if (!st) return;
      const tag = (e.target.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select";
      if ((e.ctrlKey || e.metaKey) && !typing) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); doUndo(); }
        else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); doRedo(); }
        return;
      }
      // arrow keys in the box list: select the box above or below; with Alt, move the selected box
      if (typing || tab !== "boxes" || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.ctrlKey || e.metaKey) return;
      if (!root.contains(e.target) && e.target !== document.body) return;
      e.preventDefault();
      const d = e.key === "ArrowUp" ? -1 : 1;
      const b = byId(sel);
      if (e.altKey) { if (b) moveBox(b, d); return; }
      const order = sortedBoxes(), i = b ? order.indexOf(b) : d > 0 ? -1 : order.length;
      const next = order[Math.max(0, Math.min(order.length - 1, i + d))];
      if (next) { api.select(next.ID, true); const l = root.querySelector(".ed-list"); if (l) l.focus({ preventScroll: true }); }
    });

    /* ---------- public ---------- */

    const api = {
      /** Loads sheets read from an .xlsx as a new draft. Throws if the file has no Boxes sheet. */
      load(sheets, opts) { begin(fromSheets(sheets), { file: (opts || {}).file || "" }); },
      newChart() { begin(starter(), { sel: "P1", dirty: true }); },
      /** An AI assistant's answer, pasted. Returns the "Check these" notes. Throws if no Boxes table is found. */
      loadPasted(text) {
        const { sheets, notes } = parsePasted(text);
        const base = starter();
        const given = fromSheets(sheets);
        for (const s of given.settings) if (sheets.Settings.some((r) => r[0] === s.key)) setValue(base, s.key, s.value);
        given.settings = base.settings;
        if (!sheets.Settings.some((r) => r[0] === "Title")) setValue(given, "Title", "Process from AI");
        given.order = ["Help", "Settings", "Boxes", "Items"];
        begin(given, { dirty: true, message: notes.length ? "Copilot asks you to check: " + notes.join(" · ") : "" });
        return notes;
      },
      /** The drafts this browser keeps, newest first. */
      drafts() {
        return readDrafts().list.map((d) => ({ id: d.id, title: (d.st && valueOf(d.st, "Title")) || d.title || "Untitled", file: d.file || "", t: d.t, dirty: !!d.dirty, current: d.id === draftId }));
      },
      openDraft(id) {
        const d = readDrafts().list.find((x) => x.id === id);
        if (!d) return false;
        begin(d.st, { draftId: d.id, file: d.file, dirty: d.dirty });
        return true;
      },
      deleteDraft(id) {
        const d = readDrafts();
        d.list = d.list.filter((x) => x.id !== id);
        if (d.current === id) d.current = null;
        writeDrafts(d);
        if (id === draftId) { st = null; draftId = null; fileName = ""; sel = null; render(); emit(); }
      },
      /** Opens the chart from the last visit, if this browser kept one. */
      restoreDraft() {
        const d = readDrafts();
        const e = d.list.find((x) => x.id === d.current) || d.list[0];
        if (!e || !e.st || !Array.isArray(e.st.boxes)) return null;
        begin(e.st, { draftId: e.id, file: e.file, dirty: e.dirty });
        return new Date(e.t);
      },
      draftId: () => draftId,
      sheets: () => (st ? toSheets(st) : null),
      xlsx: () => { const sh = toXlsxSheets(st); return ProFlow.writeXlsx(sh, sh.findIndex((s) => s.name === "Boxes")); },
      title: () => (st ? valueOf(st, "Title") + (valueOf(st, "Version") ? "_" + valueOf(st, "Version") : "") : ""),
      fileName: () => fileName,
      /** The chart was written to a file (or downloaded): no unsaved changes. */
      markSaved(name) { if (name) fileName = name; dirty = false; saveDraft(); renderStatus(); },
      isDirty: () => dirty,
      hasChart: () => !!st,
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

  global.ProFlowEditor = { init, fromSheets, toSheets, toXlsxSheets, starter, parsePasted, parseColours, fmtColours };
})(typeof window !== "undefined" ? window : globalThis);

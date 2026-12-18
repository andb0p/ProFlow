/*
 * ProFlow - process flowcharts from an Excel file, drawn in the browser.
 * No dependencies, no network requests: the file is read and drawn locally.
 * MIT licence.
 *
 * Sections:
 *   1. Reading .xlsx files (zip + XML, using the browser's own decompression)
 *  1b. Writing .xlsx files (for the editor's Excel download)
 *   2. Turning the sheets into a model (settings, boxes, items, edges)
 *   3. Measuring and sizing boxes
 *   4. Layout (rows, columns, one fixed vertical gap)
 *   5. Routing arrows (flow, joins, splits, rework, loops)
 *   6. Drawing SVG
 */
(function (global) {
  "use strict";

  /* ------------------------------------------------------------------ */
  /* 1. Reading .xlsx                                                     */
  /* ------------------------------------------------------------------ */

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream("deflate-raw");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }

  async function unzip(buffer) {
    const u8 = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("This is not an .xlsx file (no zip directory found).");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      const lnlen = dv.getUint16(local + 26, true), lelen = dv.getUint16(local + 28, true);
      const start = local + 30 + lnlen + lelen;
      files[name] = { method, data: u8.subarray(start, start + csize) };
      p += 46 + nlen + elen + clen;
    }
    return {
      has: (n) => n in files,
      text: async (n) => {
        const f = files[n];
        if (!f) return null;
        const raw = f.method === 0 ? f.data : await inflateRaw(f.data);
        return dec.decode(raw);
      },
    };
  }

  const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
  const tags = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
  const colIndex = (ref) => {
    const letters = ref.replace(/[0-9]/g, "");
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  /** Returns { sheetName: [[cell, cell, ...], ...] } with every cell as a trimmed string. */
  async function readXlsx(buffer) {
    const zip = await unzip(buffer);
    const wb = xml(await zip.text("xl/workbook.xml"));
    const relsText = await zip.text("xl/_rels/workbook.xml.rels");
    const rels = {};
    if (relsText) for (const r of tags(xml(relsText), "Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");
    const sst = [];
    const sstText = await zip.text("xl/sharedStrings.xml");
    if (sstText) for (const si of tags(xml(sstText), "si")) sst.push(tags(si, "t").map((t) => t.textContent).join(""));
    const out = {};
    for (const sh of tags(wb, "sheet")) {
      const rid = sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || sh.getAttribute("r:id");
      let target = rels[rid] || "";
      target = target.replace(/^\//, "");
      const path = target.startsWith("xl/") ? target : "xl/" + target;
      const text = await zip.text(path);
      if (!text) continue;
      const rows = [];
      for (const row of tags(xml(text), "row")) {
        const r = parseInt(row.getAttribute("r"), 10) - 1;
        const cells = [];
        for (const c of tags(row, "c")) {
          const t = c.getAttribute("t");
          const v = tags(c, "v")[0];
          let val = "";
          if (t === "s") val = sst[parseInt(v ? v.textContent : "0", 10)] || "";
          else if (t === "inlineStr") val = tags(c, "t").map((x) => x.textContent).join("");
          else if (t === "b") val = v && v.textContent === "1" ? "TRUE" : "FALSE";
          else if (v) {
            val = v.textContent;
            if (/^-?\d+\.0+$/.test(val)) val = val.replace(/\.0+$/, "");
          }
          cells[colIndex(c.getAttribute("r"))] = String(val).trim();
        }
        rows[r] = Array.from(cells, (x) => x || "");
      }
      out[sh.getAttribute("name")] = Array.from(rows, (x) => x || []);
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 1b. Writing .xlsx (stored zip + SpreadsheetML, no libraries)         */
  /* ------------------------------------------------------------------ */

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** [{name, text}] -> zip bytes. Entries are stored uncompressed: simple, and Excel and LibreOffice open it. */
  function zipStore(files) {
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);   // 1980-01-01
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      chunks.push(new Uint8Array(lh.buffer), name, data);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, c) => a + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = chunks.concat(central, [new Uint8Array(end.buffer)]);
    const out = new Uint8Array(offset + cdSize + 22);
    let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  const xesc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const colName = (i) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  // cell styles: 0 plain, 1 body (wrap, top), 2 yellow header, 3 grey header, 4 bold key, 5 big title
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  function sheetXml(sh, selected) {
    const rows = sh.rows.map((r, ri) => {
      const cells = [];
      (r || []).forEach((v, ci) => {
        if (v === "" || v == null) return;
        const ref = colName(ci) + (ri + 1);
        let s = 1;
        if (sh.kind === "help") s = ri === 0 && ci === 0 ? 5 : ci === 0 ? 4 : 1;
        else if (ri === 0) s = sh.kind === "grey" ? 3 : 2;
        if (typeof v === "number" && isFinite(v)) cells.push(`<c r="${ref}" s="${s}"><v>${v}</v></c>`);
        else cells.push(`<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`);
      });
      return `<row r="${ri + 1}">${cells.join("")}</row>`;
    });
    const pane = sh.kind !== "help" && sh.rows.length > 1
      ? `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>` : "";
    const cols = (sh.widths || []).length
      ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
    const dv = (sh.lists || []).length
      ? `<dataValidations count="${sh.lists.length}">${sh.lists.map((l) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${l.range}"><formula1>"${xesc(l.values.join(","))}"</formula1></dataValidation>`).join("")}</dataValidations>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${selected ? ' tabSelected="1"' : ""}>${pane}</sheetView></sheetViews>${cols}<sheetData>${rows.join("")}</sheetData>${dv}</worksheet>`;
  }

  /**
   * Writes an .xlsx file. sheets: [{ name, rows: [[cell, ...], ...], kind: "edit" | "grey" | "help", widths: [chars], lists: [{range, values}] }]
   * Numbers are written as numbers, everything else as text. Returns a Blob.
   */
  function writeXlsx(sheets, active) {
    active = Math.max(0, Math.min(sheets.length - 1, active || 0));
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const rns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const files = [
      { name: "[Content_Types].xml", text: head + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
      { name: "_rels/.rels", text: head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rns}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: "xl/workbook.xml", text: head + `<workbook ${ns} xmlns:r="${rns}"><bookViews><workbookView activeTab="${active}"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xesc(String(s.name).replace(/[\[\]:*?\/\\]/g, "").slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
      { name: "xl/_rels/workbook.xml.rels", text: head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${rns}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rns}/styles" Target="styles.xml"/></Relationships>` },
      { name: "xl/styles.xml", text: STYLES },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s, i === active) })),
    ];
    return new Blob([zipStore(files)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  /* ------------------------------------------------------------------ */
  /* 2. Model                                                             */
  /* ------------------------------------------------------------------ */

  const DEFAULTS = {
    Title: "Process",
    Version: "",
    DocumentNo: "",
    Date: "",
    Owner: "",
    ApprovedBy: "",
    NumberSteps: "No",
    Stages: "A, B, C, D, P",
    StageColours: "#FDE68A, #BFDBFE, #BBF7D0, #E9D5FF, #FECACA",
    StageColumns: "Prelim, Release",
    ItemColumn: "Deliverable",
    ChapterColumn: "Chapters",
    PointerColumn: "Pointer",
    GateNote: "",
    ReworkLabel: "No: rework",
    VerticalGap: "34",
    Seam: "12",
    NameWrap: "40",
    CellWrap: "18",
    LegendGate: "Gate",
    LegendWait: "Calendar wait",
    LegendPointer: "Pointer (work lives elsewhere)",
    Colours: "",
  };

  const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

  /** "P3 [Yes]; P4A [Yes: start]" -> [{to, label, after}] */
  function parseLinks(s) {
    const out = [];
    for (const part of String(s || "").split(/[;\n]/)) {
      const m = part.trim().match(/^([^\[]+?)\s*(?:\[(.*)\])?$/);
      if (!m || !m[1].trim()) continue;
      let to = m[1].trim(), after = false;
      if (/^after:/i.test(to)) { after = true; to = to.replace(/^after:\s*/i, ""); }
      out.push({ to, label: (m[2] || "").trim(), after });
    }
    return out;
  }

  function table(rows) {
    const clean = rows.filter((r) => r && r.some((c) => c));
    if (!clean.length) return { head: [], body: [] };
    const head = clean[0].map((h) => h.trim());
    const body = clean.slice(1).map((r) => {
      const o = {};
      head.forEach((h, i) => { if (h) o[h] = (r[i] || "").trim(); });
      return o;
    });
    return { head, body };
  }

  /** Builds the model from sheets. Returns { model, problems }. */
  function buildModel(sheets) {
    const problems = [], issues = [];   // issues: the same messages, with the box they are about (the editor jumps to it)
    const warn = (text, box) => { problems.push(text); issues.push({ text, box: box || null }); };
    const find = (name) => {
      const k = Object.keys(sheets).find((s) => s.toLowerCase() === name.toLowerCase());
      return k ? sheets[k] : null;
    };
    const S = Object.assign({}, DEFAULTS);
    const set = find("Settings");
    if (set) for (const r of set) if (r && r[0] && r[0].trim() && r[0].trim() !== "Key") S[r[0].trim()] = (r[1] || "").trim();
    const boxSheet = find("Boxes");
    if (!boxSheet) throw new Error('The file has no "Boxes" sheet. Start from the ProFlow template.');
    const bt = table(boxSheet);
    const boxes = [];
    const byId = {};
    for (const r of bt.body) {
      const id = r.ID;
      if (!id) continue;
      if (byId[id]) { warn(`Box ID "${id}" is used twice.`, id); continue; }
      const type = (r.Type || "Step").trim();
      const T = type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
      if (!["Start", "Step", "Gate", "Wait", "End", "Other"].includes(T)) warn(`Box "${id}": unknown type "${type}" (use Start, Step, Gate, Wait, End or Other).`, id);
      const row = parseFloat(r.Row);
      if (isNaN(row)) warn(`Box "${id}": the Row column needs a number.`, id);
      const col = (r.Column || "C").trim().toUpperCase().charAt(0);
      const b = { id, type: T, label: r.Label || id, row: isNaN(row) ? 0 : row, col: "LCRS".includes(col) ? col : "C",
        next: parseLinks(r.Next), ifNo: parseLinks(r["If no"]), note: r.Note || "", items: [] };
      if (T === "Gate" && !b.note) b.note = S.GateNote;
      boxes.push(b); byId[id] = b;
    }
    const itemSheet = find("Items");
    const it = itemSheet ? table(itemSheet) : { head: [], body: [] };
    const stageCols = list(S.StageColumns);
    const special = new Set(["Box", S.ChapterColumn, S.PointerColumn]);
    const columns = it.head.filter((h) => h && !special.has(h));
    for (const r of it.body) {
      if (!r.Box) continue;
      const b = byId[r.Box];
      if (!b) { warn(`Item "${r[S.ItemColumn] || "?"}" points to box "${r.Box}", which is not in Boxes.`); continue; }
      if (b.type !== "Step") { warn(`Item "${r[S.ItemColumn] || "?"}": only Step boxes can have items (box "${r.Box}" is a ${b.type}).`, b.id); continue; }
      b.items.push(r);
    }
    for (const b of boxes)
      for (const l of b.next.concat(b.ifNo))
        if (!byId[l.to]) warn(`Box "${b.id}" links to "${l.to}", which is not in Boxes.`, b.id);
    const stages = list(S.Stages), colours = list(S.StageColours);
    const stageColour = {};
    stages.forEach((s, i) => (stageColour[s] = colours[i] || "#E5E7EB"));
    // Colours: "Lead: Engineer=#A5F3FC, Designer=#FDBA74; Owner: Baker=#E9D5FF" -> coloured cell background in that column
    const valueColour = {};
    for (const part of String(S.Colours || "").split(";")) {
      const m = part.match(/^\s*([^:]+):(.*)$/);
      if (!m) continue;
      const col = m[1].trim(), map = (valueColour[col] = {});
      for (const kv of m[2].split(",")) {
        const [k, v] = kv.split("=").map((x) => (x || "").trim());
        if (k && /^#[0-9a-fA-F]{3,8}$/.test(v)) map[k] = v;
        else if (k) warn(`Settings > Colours: "${kv.trim()}" needs the form value=#RRGGBB.`);
      }
      if (!columns.includes(col)) warn(`Settings > Colours names column "${col}", which is not in Items.`);
    }
    if (yes(S.NumberSteps)) numberSteps(boxes);
    checkFlow(boxes, byId, warn);
    return { model: { S, boxes, byId, columns, stageCols, stages, stageColour, valueColour, issues }, problems };
  }

  const yes = (v) => /^(yes|y|true|1|ja|x)$/i.test(String(v || "").trim());

  /** NumberSteps: steps are numbered top to bottom (1, 2, 3...); steps side by side share a number with a, b, c. Typed numbers are replaced. */
  function numberSteps(boxes) {
    const ORDER = { L: 0, C: 1, R: 2 };
    const steps = boxes.filter((b) => b.type === "Step" && b.col !== "S");
    const rows = [...new Set(steps.map((b) => b.row))].sort((a, b) => a - b);
    rows.forEach((r, i) => {
      const inRow = steps.filter((b) => b.row === r).sort((a, b) => ORDER[a.col] - ORDER[b.col]);
      inRow.forEach((b, j) => {
        const n = String(i + 1) + (inRow.length > 1 ? String.fromCharCode(97 + j) : "");
        b.label = n + "  " + b.label.replace(/^\s*\d+[a-z]?[.)]?\s+/, "");
      });
    });
  }

  /** Flow checks: missing arrows, boxes that cannot be reached, one-way gates, very wide rows. */
  function checkFlow(boxes, byId, warn) {
    if (!boxes.length) return;
    const name = (b) => `"${short(b.label)}" (${b.id})`;
    const into = new Set();
    for (const b of boxes) for (const l of b.next.concat(b.ifNo)) if (byId[l.to]) into.add(l.to);
    const starts = boxes.filter((b) => b.type === "Start");
    if (!starts.length) warn("There is no Start box, so the chart has no clear beginning.");
    if (!boxes.some((b) => b.type === "End")) warn("There is no End box, so the chart has no clear finish.");
    for (const b of boxes) {
      if (b.type === "Other") continue;   // work in another process may be linked one way only
      if (b.type !== "End" && !b.next.concat(b.ifNo).some((l) => byId[l.to])) warn(`${name(b)} has no arrow out.`, b.id);
      if (b.type !== "Start" && !into.has(b.id)) warn(`${name(b)} has no arrow in.`, b.id);
      if (b.type === "Gate" && b.next.length + b.ifNo.length === 1) warn(`Gate ${name(b)} has only one way out; a gate usually has a Yes and a No.`, b.id);
    }
    if (starts.length) {   // reachable from a Start along Next and If no
      const seen = new Set(starts.map((b) => b.id));
      const queue = starts.slice();
      while (queue.length) {
        const b = queue.shift();
        for (const l of b.next.concat(b.ifNo)) if (byId[l.to] && !seen.has(l.to)) { seen.add(l.to); queue.push(byId[l.to]); }
      }
      for (const b of boxes)
        if (!seen.has(b.id) && into.has(b.id) && b.type !== "Other") warn(`${name(b)} cannot be reached from the Start box.`, b.id);
    }
    const perRow = new Map();
    for (const b of boxes) if (b.col !== "S") (perRow.get(b.row) || perRow.set(b.row, []).get(b.row)).push(b);
    for (const [row, bs] of perRow)
      if (bs.length > 4) warn(`Row ${row} has ${bs.length} boxes side by side; the chart gets very wide (4 or fewer is easier to read).`, bs[0].id);
  }
  const short = (s) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > 40 ? s.slice(0, 39) + "…" : s; };


  /* ------------------------------------------------------------------ */
  /* 3. Measuring                                                         */
  /* ------------------------------------------------------------------ */

  const FONT = "Arial, Helvetica, sans-serif";
  const C = {
    flow: "#475569", rework: "#C2410C", loop: "#7C3AED", grid: "#CBD5E1", head: "#E2E8F0",
    stepFill: "#F8FAFC", stepLine: "#475569", gateFill: "#FEF3C7", gateLine: "#A16207", gateNote: "#7C2D12",
    waitFill: "#F3E8FF", waitLine: "#7C3AED", startFill: "#E2E8F0", endFill: "#DCFCE7", endLine: "#166534",
    text: "#0F172A", muted: "#94A3B8", chapter: "#64748B", pointerFill: "#F8FAFC",
    otherFill: "#F1F5F9", other: "#475569",
  };
  let ctx = null;
  function textWidth(s, size, weight, italic) {
    if (!ctx) ctx = document.createElement("canvas").getContext("2d");
    ctx.font = `${italic ? "italic " : ""}${weight || "normal"} ${size}px ${FONT}`;
    return ctx.measureText(s).width;
  }
  function wrap(text, max) {
    const out = [];
    for (const para of String(text || "").split(/\n/)) {
      let line = "";
      for (const w of para.split(/\s+/).filter(Boolean)) {
        if (line && (line + " " + w).length > max) { out.push(line); line = w; }
        else line = line ? line + " " + w : w;
      }
      out.push(line);
    }
    return out.length ? out : [""];
  }
  /** Wraps a role list like "Senior engineer + Safety manager" after each "+". */
  function wrapCell(text, max) {
    const t = String(text || "");
    if (t.includes("\n") || t.length <= max) return t.split("\n");
    if (t.includes("+")) {
      const parts = t.split("+").map((x) => x.trim());
      return parts.map((p, i) => (i < parts.length - 1 ? p + " +" : p));
    }
    return wrap(t, max);
  }

  const F = { title: 14, sub: 11, head: 9, item: 9.5, cell: 9, chapter: 8, gate: 11, note: 8 };
  const LH = (size) => Math.round(size * 1.3 * 10) / 10;
  const PAD = 14, CP = 5;

  function sizeStep(b, M) {
    const S = M.S;
    const cols = M.columns;
    const nameCol = S.ItemColumn;
    const rows = b.items.map((it) => {
      const pointer = (it[S.PointerColumn] || "").trim();
      const cells = cols.map((c) => {
        if (pointer) {
          if (c === nameCol) return { lines: wrap(it[c], +S.NameWrap), size: F.cell, italic: true, color: C.muted };
          const firstText = cols.find((x) => x !== nameCol && !M.stageCols.includes(x));
          if (c === firstText) return { lines: ["→ " + pointer], size: F.cell, italic: true, color: C.muted };
          return { lines: [""], size: F.cell };
        }
        if (M.stageCols.includes(c)) return { lines: [it[c] || ""], size: 9.5, bold: true, center: true, fill: it[c] ? M.stageColour[it[c]] || "#E5E7EB" : "#FFFFFF" };
        if (c === nameCol) {
          const chapters = (it[S.ChapterColumn] || "").split("|").map((x) => x.trim()).filter(Boolean);
          return { lines: wrap(it[c], +S.NameWrap), size: F.item, chapters };
        }
        const v = it[c] || "";
        const vc = (M.valueColour[c] || {})[v];
        if (vc) return { lines: wrapCell(v, +S.CellWrap), size: F.cell, bold: true, fill: vc };   // coloured background, easy to skim
        return { lines: wrapCell(v, +S.CellWrap), size: F.cell, color: v.startsWith("?") ? C.muted : C.text };
      });
      return { pointer: !!pointer, cells };
    });
    const widths = cols.map((c, i) => {
      let w = textWidth(c, F.head, "bold");
      for (const r of rows) {
        const cell = r.cells[i];
        for (const l of cell.lines) w = Math.max(w, textWidth(l, cell.size, cell.bold ? "bold" : "normal", cell.italic));
        for (const l of cell.chapters || []) w = Math.max(w, textWidth(l, F.chapter) + 8);
      }
      return Math.ceil(w + 2 * CP + (M.stageCols.includes(c) ? 12 : 0));
    });
    const heights = rows.map((r) =>
      Math.ceil(Math.max(...r.cells.map((cell) => cell.lines.length * LH(cell.size) + (cell.chapters || []).length * LH(F.chapter))) + 2 * CP));
    const headH = Math.ceil(LH(F.head) + 2 * CP);
    const tableW = rows.length ? widths.reduce((a, b) => a + b, 0) : 0;   // a step without rows is as wide as its title (min. 220 px)
    const tableH = rows.length ? headH + heights.reduce((a, b) => a + b, 0) : 0;
    const titleW = textWidth(b.label, F.title, "bold");
    // subtitle wraps to the table's width (at least 380 px). A note line starting with "- " or "• " is a bullet with a hanging indent.
    const limit = Math.max(tableW, 380), subLines = [], IND = 12;
    for (let para of String(b.note || "").split("\n")) {
      if (!para.trim()) continue;
      const bullet = /^\s*[-•]\s+/.test(para);
      if (bullet) para = para.replace(/^\s*[-•]\s+/, "");
      const room = limit - (bullet ? IND : 0);
      let line = "", first = true;
      const push = (s) => { subLines.push({ text: s, indent: bullet ? IND : 0, dot: bullet && first }); first = false; };
      for (const w of para.split(/\s+/)) {
        const tryLine = line ? line + " " + w : w;
        if (line && textWidth(tryLine, F.sub, "normal", true) > room) { push(line); line = w; } else line = tryLine;
      }
      if (line) push(line);
    }
    const subW = Math.max(0, ...subLines.map((l) => l.indent + textWidth(l.text, F.sub, "normal", true)));
    b.table = { cols, widths, rows, heights, headH, tableW, tableH };
    b.subLines = subLines;
    b.w = Math.ceil(Math.max(tableW, titleW, subW, rows.length ? 0 : 220 - 2 * PAD) + 2 * PAD);
    b.h = Math.ceil(PAD + LH(F.title) + subLines.length * LH(F.sub) + (rows.length ? 10 + tableH : 0) + PAD);
  }

  function sizeBox(b, M) {
    if (b.type === "Step") return sizeStep(b, M);
    if (b.type === "Gate") {
      b.lines = wrap(b.label, 44);
      b.noteLines = b.note ? wrap(b.note, 60) : [];
      const w = Math.max(...b.lines.map((l) => textWidth(l, F.gate, "bold")), ...b.noteLines.map((l) => textWidth(l, F.note)));
      b.w = Math.ceil(w + 2 * 18);
      b.h = Math.ceil(b.lines.length * LH(F.gate) + b.noteLines.length * LH(F.note) + 2 * 10);
    } else if (b.type === "Wait") {
      b.lines = wrap(b.label, 40);
      b.noteLines = b.note ? wrap(b.note, 50) : [];
      const w = Math.max(...b.lines.map((l) => textWidth(l, F.gate, "bold")), ...b.noteLines.map((l) => textWidth(l, 10)));
      b.w = Math.ceil(w + 2 * PAD);
      b.h = Math.ceil(b.lines.length * LH(F.gate) + b.noteLines.length * LH(10) + 2 * 10);
    } else if (b.type === "Other") {   // work in another process: grey dashed box
      b.lines = wrap(b.label, 28);
      b.noteLines = b.note ? wrap(b.note, 34) : [];
      const w = Math.max(...b.lines.map((l) => textWidth(l, F.gate, "bold")), ...b.noteLines.map((l) => textWidth(l, 10, "normal", true)));
      b.w = Math.ceil(w + 2 * 12);
      b.h = Math.ceil(b.lines.length * LH(F.gate) + b.noteLines.length * LH(10) + 2 * 9);
    } else if (b.type === "Start") {
      b.lines = wrap(b.label, 44);
      const w = Math.max(...b.lines.map((l) => textWidth(l, 10)));
      b.w = Math.ceil(w + 70);
      b.h = Math.ceil(b.lines.length * LH(10) + 26);
    } else {
      b.lines = wrap(b.label, 70);
      b.noteLines = b.note ? wrap(b.note, 90) : [];   // small line(s) under an End box
      const w = Math.max(...b.lines.map((l) => textWidth(l, 12, "bold")), ...b.noteLines.map((l) => textWidth(l, 10)));
      b.w = Math.ceil(w + 2 * 18);
      b.h = Math.ceil(b.lines.length * LH(12) + b.noteLines.length * LH(10) + 2 * 10);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 4. Layout                                                            */
  /* ------------------------------------------------------------------ */

  const L = (b) => b.x - b.w / 2, R = (b) => b.x + b.w / 2, T = (b) => b.y - b.h / 2, B = (b) => b.y + b.h / 2;

  function layout(M) {
    const gap = +M.S.VerticalGap, seam = +M.S.Seam;
    const rows = [...new Set(M.boxes.map((b) => b.row))].sort((a, b) => a - b);
    const placed = [];
    const lastIn = { L: null, R: null };
    const ORDER = { L: 0, C: 1, R: 2 };
    const forwardIn = new Map();   // box -> boxes with a forward arrow into it
    for (const b of M.boxes) for (const l of b.next) { const t = M.byId[l.to]; if (t && t.row > b.row && !l.after) (forwardIn.get(t) || forwardIn.set(t, []).get(t)).push(b); }
    for (const r of rows) {
      // boxes in one row sit side by side, left to right by Column (L, C, R) and then sheet order
      const inRow = M.boxes.filter((b) => b.row === r && b.col !== "S").sort((a, b) => ORDER[a.col] - ORDER[b.col]);
      if (inRow.length === 1) {
        const b = inRow[0], src = forwardIn.get(b) || [];
        if (b.col === "C") b.x = 0;
        // a lone L or R box under a branch of a wide row (3 or more side by side) continues that branch
        else if (src.length === 1 && (src[0].wide || src[0].chain)) { b.x = src[0].x; b.chain = true; }
        else if (b.col === "L") b.x = lastIn.L ? lastIn.L.x : -seam / 2 - b.w / 2;
        else b.x = lastIn.R ? lastIn.R.x : seam / 2 + b.w / 2;
      } else {
        // even count: the middle seam on the centre line; odd count: the middle box on the centre line
        const n = inRow.length, mid = Math.floor(n / 2);
        let x = n % 2 ? -inRow[mid].w / 2 - inRow.slice(0, mid).reduce((a, b) => a + b.w + seam, 0)
                      : -seam / 2 - inRow.slice(0, mid).reduce((a, b) => a + b.w, 0) - (mid - 1) * seam;
        for (const b of inRow) { b.x = x + b.w / 2; x += b.w + seam; if (n >= 3) b.wide = true; }
      }
      let top = 0;
      for (const b of inRow) {
        for (const p of placed) if (L(p) < R(b) - 1 && R(p) > L(b) + 1) top = Math.max(top, B(p) + gap);
        for (const p of forwardIn.get(b) || []) if (p.y !== undefined) top = Math.max(top, B(p) + gap);   // always below every box with an arrow into it
      }
      for (const b of inRow) b.y = top + b.h / 2;
      for (const b of inRow) { placed.push(b); if (b.col !== "C") lastIn[b.col] = b; }
    }
    // Side boxes (Column S): left of the whole flow, level with a box in their row
    const flowL = Math.min(...placed.map(L));
    const sideLabels = M.boxes.flatMap((b) => b.next.filter((l) => b.col === "S" || (M.byId[l.to] || {}).col === "S").map((l) => l.label || ""));
    // one shared side column: right edges line up; a box only steps further left when it would overlap another side box
    const sx = flowL - Math.max(44, ...sideLabels.map((s) => textWidth(s, 9) + 30));
    const sides = [];
    for (const b of M.boxes.filter((b) => b.col === "S")) {
      const mates = placed.filter((p) => p.row === b.row);
      const mate = mates.find((p) => p.col === "L") || mates[0];
      b.y = mate ? mate.y : Math.max(0, ...placed.filter((p) => p.row < b.row).map(B)) + gap + b.h / 2;
      let right = sx;
      for (const p of sides) if (T(p) < b.y + b.h / 2 + 6 && B(p) > b.y - b.h / 2 - 6) right = Math.min(right, L(p) - 30);
      b.x = right - b.w / 2;
      sides.push(b);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 5. Routing                                                           */
  /* ------------------------------------------------------------------ */

  const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));

  function route(M) {
    const lines = [], labels = [];
    const by = M.byId;
    const forward = [], loops = [], rework = [];
    const sideLinks = [];
    for (const b of M.boxes) {
      for (const l of b.next) {
        const t = by[l.to];
        if (!t) continue;
        if (b.col === "S" || t.col === "S") sideLinks.push({ s: b, t, label: l.label });
        else if (t.row > b.row && !l.after) forward.push({ s: b, t, label: l.label });
        else loops.push({ s: b, t, label: l.label, after: l.after });
      }
      for (const l of b.ifNo) if (by[l.to]) rework.push({ s: b, t: by[l.to], label: l.label || M.S.ReworkLabel });
    }
    const incoming = new Map(), outgoing = new Map();
    for (const e of forward) {
      (incoming.get(e.t) || incoming.set(e.t, []).get(e.t)).push(e);
      (outgoing.get(e.s) || outgoing.set(e.s, []).get(e.s)).push(e);
    }
    const stemmed = new Set(loops.filter((e) => e.after).map((e) => e.t));
    const stemPoint = new Map();
    const flowGeom = new Map(); // edge -> {kind, x}
    const doneLabel = new Set();
    const joined = new Set();
    // an arrow that skips rows goes around the boxes in its way: sideways, down a lane beside them, back in above its target
    const detours = [];
    const detour = (pts, s, t) => {
      const last = pts.length - 1, [tx] = pts[last], ya = pts[last - 1][1];
      if (pts[last - 1][0] !== tx) return null;
      const blocked = M.boxes.some((b) => b !== s && b !== t && b.col !== "S" && L(b) + 2 < tx && R(b) - 2 > tx && T(b) < T(t) - 2 && B(b) > ya + 2);
      if (!blocked) return null;
      const near = M.boxes.filter((b) => b !== t && b.col !== "S" && T(b) < T(t) - 2 && B(b) > ya + 2);
      if (!near.length) return null;
      const side = tx >= 0 ? 1 : -1;
      const mine = detours.filter((d) => d.side === side && d.y1 < T(t) && d.y2 > ya);
      let lane = side > 0 ? Math.max(...near.map(R)) + 18 : Math.min(...near.map(L)) - 18;
      for (const d of mine) lane = side > 0 ? Math.max(lane, d.x + 14) : Math.min(lane, d.x - 14);
      const yb = T(t) - Math.min(+M.S.VerticalGap / 2, 14) - 7 * mine.length;
      const y0 = ya + (pts.length === 2 ? Math.min(+M.S.VerticalGap / 2, 14) : 0);
      detours.push({ x: lane, side, y1: y0, y2: yb });
      const head = pts.length === 2 ? [pts[0], [tx, y0]] : pts.slice(0, last);
      return { lane, pts: head.concat([[lane, y0], [lane, yb], [tx, yb], [tx, T(t)]]) };
    };
    // three or more branches into one box, each coming straight down in its own place with nothing in the way
    const joinOk = new Map();
    const joinable = (t, ins) => {
      if (joinOk.has(t)) return joinOk.get(t);
      let ok = ins.length >= 3;
      if (ok) {
        const xs = ins.map((o) => o.s.x).sort((a, b) => a - b);
        const ym = Math.max(...ins.map((o) => B(o.s))) + (T(t) - Math.max(...ins.map((o) => B(o.s)))) / 2;
        ok = xs.every((x, i) => !i || x - xs[i - 1] > 24) && ins.every((o) => B(o.s) + 10 < T(t)) &&
          ins.every((o) => !M.boxes.some((b) => b !== o.s && b !== t && b.col !== "S" && L(b) < o.s.x && R(b) > o.s.x && T(b) < ym && B(b) > B(o.s)));
      }
      joinOk.set(t, ok);
      return ok;
    };

    for (const e of forward) {
      const s = e.s, t = e.t;
      const ins = incoming.get(t), outs = outgoing.get(s);
      const overlap = [Math.max(L(s), L(t)), Math.min(R(s), R(t))];
      let pts, kind, split = false;
      if (joinable(t, ins)) {   // three or more parallel branches: one shared join line
        const ym = Math.max(...ins.map((o) => B(o.s))) + (T(t) - Math.max(...ins.map((o) => B(o.s)))) / 2;
        pts = [[s.x, B(s)], [s.x, ym]];
        kind = { kind: "join", x: s.x, ym };
        if (!joined.has(t)) {
          joined.add(t);
          const xs = ins.map((o) => o.s.x).concat(t.x);
          lines.push({ pts: [[Math.min(...xs), ym], [Math.max(...xs), ym]], color: C.flow, dash: false, width: 1.2, arrow: false });
          lines.push({ pts: [[t.x, ym], [t.x, T(t)]], color: C.flow, dash: false, width: 1.2 });
        }
        flowGeom.set(s.id + ">" + t.id, kind);
        lines.push({ pts, color: C.flow, dash: false, width: 1.2, arrow: false });
        if (e.label) labels.push({ x: s.x + 6, y: (B(s) + ym) / 2 + 3, text: e.label, anchor: "start", size: 9 });
        continue;
      }
      if (t.type === "Gate" && ins.length >= 2 && (s.x < L(t) || s.x > R(t))) {
        const side = s.x < t.x ? -1 : 1;
        pts = [[s.x, B(s)], [s.x, t.y - 4], [t.x + side * t.w / 2, t.y - 4]];
        kind = { kind: "side", x: s.x, side };
      } else if (outs.length >= 2 || stemmed.has(s)) {   // rule: two or more arrows down always split from one stem
        const ym = B(s) + (Math.min(...outs.map((o) => T(o.t))) - B(s)) / 2;
        const ex = (t.x + clamp(s.x, L(t) + 20, R(t) - 20)) / 2;
        pts = [[s.x, B(s)], [s.x, ym], [ex, ym], [ex, T(t)]];
        stemPoint.set(s, [s.x, B(s) + (ym - B(s)) / 2]);
        kind = { kind: "stem", x: ex };
        split = true;
        const d = detour(pts, s, t);
        if (d) { pts = d.pts; kind = { kind: "detour", x: d.lane }; }
        const same = outs.every((o) => o.label === outs[0].label);
        if (e.label && same && !doneLabel.has(s.id)) {   // one shared label: on the stem
          doneLabel.add(s.id);
          labels.push({ x: s.x + 6, y: (B(s) + ym) / 2 + 3, text: e.label, anchor: "start", size: 9 });
        } else if (e.label && !same) {                    // different labels: each halfway down its own branch
          if (kind.kind === "detour") labels.push({ x: kind.x + 6, y: (pts[2][1] + pts[3][1]) / 2 + 3, text: e.label, anchor: "start", size: 9 });
          else labels.push({ x: ex + 6, y: (ym + T(t)) / 2 + 3, text: e.label, anchor: "start", size: 9 });
        }
      } else if (overlap[0] + 8 < overlap[1] - 8) {
        const x = outs.length >= 2 ? clamp(t.x, overlap[0] + 20, overlap[1] - 20) : ins.length >= 2 ? clamp(s.x, overlap[0] + 16, overlap[1] - 16) : clamp(s.x, overlap[0] + 16, overlap[1] - 16);
        pts = [[x, B(s)], [x, T(t)]];
        kind = { kind: "top", x };
      } else {
        const ym = B(s) + (T(t) - B(s)) / 2;
        pts = [[s.x, B(s)], [s.x, ym], [t.x, ym], [t.x, T(t)]];
        kind = { kind: "z", x: t.x };
      }
      if (kind.kind === "top" || kind.kind === "z") {
        const d = detour(pts, s, t);
        if (d) { pts = d.pts; kind = { kind: "detour", x: d.lane }; }
      }
      flowGeom.set(s.id + ">" + t.id, kind);
      lines.push({ pts, color: C.flow, dash: false, width: 1.2 });
      if (e.label && kind.kind !== "stem" && !split) {
        const [mx, my, vert] = midpoint(pts);
        labels.push(vert ? { x: mx + 6, y: my + 3, text: e.label, anchor: "start", size: 9 } : { x: mx, y: my - 4, text: e.label, anchor: "middle", size: 9 });
      }
    }

    const entries = new Map();   // several lines into the same side of a box are spread apart
    const entryY = (b, side) => {
      const k = b.id + side, n = entries.get(k) || 0;
      entries.set(k, n + 1);
      return b.y + [0, -16, 16, -32, 32][n % 5];
    };
    const farLanes = [], far = [];
    const sidesUsed = new Map();
    for (const e of rework) {
      const g = e.s, t = e.t;
      const k = flowGeom.get(t.id + ">" + g.id);
      if (k && k.kind === "top") {
        const used = sidesUsed.get(g) || 0;
        sidesUsed.set(g, used + 1);
        const side = used % 2 === 0 ? 1 : -1;
        const x = k.x + side * 16;
        lines.push({ pts: [[x, T(g)], [x, B(t)]], color: C.rework, dash: true, width: 1.2 });
        labels.push({ x: x + side * 6, y: (T(g) + B(t)) / 2 + 3, text: e.label, anchor: side > 0 ? "start" : "end", size: 9 });
      } else if (k && k.kind === "side") {
        const side = k.side;
        const x = k.x + side * 14;
        lines.push({ pts: [[g.x + side * g.w / 2, g.y + 6], [x, g.y + 6], [x, B(t)]], color: C.rework, dash: true, width: 1.2 });
        labels.push({ x: x + side * 6, y: (B(t) + g.y) / 2 + 3, text: e.label, anchor: side > 0 ? "start" : "end", size: 9 });
      } else if (k && k.kind === "join") {   // back into one of three or more joined branches
        if (k.x > L(g) + 10 && k.x < R(g) - 10) {   // a branch above the gate: straight up beside its line
          const x = k.x + 16;
          lines.push({ pts: [[x, T(g)], [x, B(t)]], color: C.rework, dash: true, width: 1.2 });
          labels.push({ x: x + 6, y: (k.ym + B(t)) / 2 + 3, text: e.label, anchor: "start", size: 9 });
        } else {   // a branch off to the side: out of the gate's side, nearer branches higher up so lines never cross
          const side = k.x < g.x ? -1 : 1;
          const mates = rework.filter((o) => o.s === g && (flowGeom.get(o.t.id + ">" + g.id) || {}).kind === "join")
            .map((o) => flowGeom.get(o.t.id + ">" + g.id).x).filter((x) => (x < g.x ? -1 : 1) === side && !(x > L(g) + 10 && x < R(g) - 10))
            .sort((a, b) => Math.abs(a - g.x) - Math.abs(b - g.x));
          const nth = mates.indexOf(k.x);
          const x = k.x + side * 14, y = g.y + Math.min(6 + 6 * nth, g.h / 2 - 3);
          lines.push({ pts: [[g.x + side * g.w / 2, y], [x, y], [x, B(t)]], color: C.rework, dash: true, width: 1.2 });
          labels.push({ x: x + side * 6, y: (k.ym + B(t)) / 2 + 3, text: e.label, anchor: side > 0 ? "start" : "end", size: 9 });
        }
      } else far.push(e);
    }
    // far rework: own lane, lower target on the inner lane, room for the label when a gate has several
    const farCount = new Map();
    for (const e of far) farCount.set(e.s, (farCount.get(e.s) || 0) + 1);
    const lastLane = { "-1": null, "1": null };
    const underRow = new Map();   // rework lines that run in under a row, per row
    far.sort((a, b) => b.t.y - a.t.y);
    for (const e of far) {
      const g = e.s, t = e.t;
      const side = t.x <= g.x ? -1 : 1;
      const nth = farLanes.filter((f) => f.side === side && f.g === g).length;
      const y1 = Math.min(T(t), g.y), y2 = Math.max(B(t), g.y);   // the target may even sit below the gate
      const between = M.boxes.filter((b) => b.y >= y1 - 1 && b.y <= y2 + 1 && (side < 0 ? b.x <= g.x : b.x >= g.x)).concat([t, g]);
      const room = 22 + (farCount.get(g) > 1 ? textWidth(e.label, 9) + 10 : 0);
      let lane = side < 0 ? Math.min(...between.map(L)) - room : Math.max(...between.map(R)) + room;
      for (const d of detours) if (d.side === side && d.y1 < g.y && d.y2 > T(t)) lane = side < 0 ? Math.min(lane, d.x - 14) : Math.max(lane, d.x + 14);
      const prev = lastLane[side];
      if (prev !== null) lane = side < 0 ? Math.min(lane, prev - 14) : Math.max(lane, prev + 14);
      lastLane[side] = lane;
      const y0 = g.y + 6 + 7 * nth;   // each far rework leaves the gate at its own height
      // boxes beside the target, between it and the lane: come in from below instead of through them
      const inRow = M.boxes.filter((b) => b !== t && T(b) < B(t) && B(b) > T(t) && (side < 0 ? b.x < t.x : b.x > t.x));
      if (inRow.length) {
        const k = underRow.get(t.row) || 0;
        underRow.set(t.row, k + 1);
        const yb = Math.max(B(t), ...inRow.map(B)) + 9 + 6 * k, ex = side < 0 ? L(t) + 24 + 10 * k : R(t) - 24 - 10 * k;
        lines.push({ pts: [[g.x + side * g.w / 2, y0], [lane, y0], [lane, yb], [ex, yb], [ex, B(t)]], color: C.rework, dash: true, width: 1.2 });
        farLanes.push({ x: lane, y1: yb, y2: y0, side, g, label: e.label, gx: g.x + side * g.w / 2 });
        continue;
      }
      const ty = entryY(t, side);
      lines.push({ pts: [[g.x + side * g.w / 2, y0], [lane, y0], [lane, ty], [side < 0 ? L(t) : R(t), ty]], color: C.rework, dash: true, width: 1.2 });
      farLanes.push({ x: lane, y1: ty, y2: y0, side, g, label: e.label, gx: g.x + side * g.w / 2 });
    }

    // far rework labels: halfway along the line out of the gate, stacked when there are several
    const byGate = new Map();
    for (const f of farLanes) (byGate.get(f.g) || byGate.set(f.g, []).get(f.g)).push(f);
    for (const fs of byGate.values()) {
      if (fs.length === 1) {   // one: halfway along the line out of the gate
        const f = fs[0];
        wrap(f.label, 22).forEach((l, i) => {
          // centred under the line; pushed outward when the line is shorter than the label, so it never runs into the gate
          const w = textWidth(l, 9), room = Math.abs(f.gx - f.x);
          const x = w + 8 <= room ? (f.gx + f.x) / 2 : f.gx + f.side * (4 + w / 2);
          labels.push({ x, y: f.y2 + 14 + i * 11, text: l, anchor: "middle", size: 9 });
        });
      } else {                 // several: each on the line into its own target
        for (const f of fs) labels.push({ x: f.x - f.side * 6, y: f.y1 - 5, text: f.label, anchor: f.side < 0 ? "start" : "end", size: 9 });
      }
    }

    // loops: tight lanes on the side of their target (left for left and centre targets), the lower target on the inner lane
    const tipY = (e) => (e.after ? (stemPoint.get(e.t) || [0, B(e.t)])[1] : e.t.y);
    const loopSide = (e) => (!e.after && e.t.col === "R" ? 1 : -1);
    for (const side of [-1, 1]) {
      const group = loops.filter((e) => loopSide(e) === side).sort((a, b) => tipY(b) - tipY(a));
      if (!group.length) continue;
      const edge = side < 0 ? Math.min(...M.boxes.map(L), ...farLanes.filter((f) => f.side < 0).map((f) => f.x), ...detours.filter((d) => d.side < 0).map((d) => d.x))
                            : Math.max(...M.boxes.map(R), ...farLanes.filter((f) => f.side > 0).map((f) => f.x), ...detours.filter((d) => d.side > 0).map((d) => d.x));
      const loopLabels = [];
      group.forEach((e, k) => {
        const lane = edge + side * (22 + k * 20);
        const start = [side < 0 ? L(e.s) : R(e.s), e.s.y + (k - (group.length - 1) / 2) * 10];
        const tip = e.after ? stemPoint.get(e.t) || [e.t.x, B(e.t) + 10] : [side < 0 ? L(e.t) : R(e.t), entryY(e.t, side)];
        lines.push({ pts: [start, [lane, start[1]], [lane, tip[1]], tip], color: C.loop, dash: true, width: 2 });
        loopLabels.push({ lane, k, s: e.s, text: e.label, top: tip[1], bottom: start[1], tip });
      });
      // labels sit at the source, on the line where each loop leaves its box: read the label, then follow the line up.
      // Two loops from one box side: the upper label above its line, the lower one below. More: each on its own entry line.
      const bySource = new Map();
      for (const l of loopLabels) (bySource.get(l.s) || bySource.set(l.s, []).get(l.s)).push(l);
      for (const ls of bySource.values()) {
        ls.sort((a, b) => a.bottom - b.bottom);
        ls.forEach((l, j) => {
          const parts = loopLines(l.text);
          if (ls.length <= 2) {
            const x = (side < 0 ? L(l.s) : R(l.s)) + side * 10;
            const y0 = j === 0 ? l.bottom - 6 - (parts.length - 1) * 12 : l.bottom + 15;
            parts.forEach((p, i) => labels.push({ x, y: y0 + i * 12, text: p, anchor: side < 0 ? "end" : "start", size: 10, bold: true, color: C.loop }));
          } else
            parts.forEach((p, i) => labels.push({ x: l.lane - side * 6, y: l.tip[1] - 5 - (parts.length - 1 - i) * 12, text: p,
              anchor: side < 0 ? "start" : "end", size: 10, bold: true, color: C.loop }));
        });
      }
    }
    routeSide(sideLinks, lines, labels);
    return { lines, labels };
  }

  /** Links to and from side boxes: grey dashed. Level with the side box: straight across; else across, then up or down into it. */
  function routeSide(links, lines, labels) {
    const groups = new Map();   // side box -> its links
    for (const e of links) { const X = e.s.col === "S" ? e.s : e.t; (groups.get(X) || groups.set(X, []).get(X)).push(e); }
    for (const [X, es] of groups) {
      const level = es.filter((e) => { const F = e.s === X ? e.t : e.s; return Math.abs(F.y - X.y) < F.h / 2 - 8; });
      const above = es.filter((e) => !level.includes(e) && (e.s === X ? e.t : e.s).y < X.y);
      const below = es.filter((e) => !level.includes(e) && !above.includes(e));
      level.forEach((e, k) => {
        const F = e.s === X ? e.t : e.s, y = X.y + (k - (level.length - 1) / 2) * 16;
        const a = [R(X), y], f = [L(F), y];
        lines.push({ pts: e.s === X ? [a, f] : [f, a], color: C.other, dash: true, width: 1.3 });
        if (e.label) labels.push({ x: (R(X) + L(F)) / 2, y: k < (level.length - 1) / 2 || level.length === 1 ? y - 5 : y + 12,
          text: e.label, anchor: "middle", size: 9, color: C.other });
      });
      for (const [grp, dir] of [[above, -1], [below, 1]]) {
        grp.forEach((e, k) => {
          const F = e.s === X ? e.t : e.s, x = X.x + (k - (grp.length - 1) / 2) * 16;
          const yF = dir < 0 ? B(F) - 14 - k * 10 : T(F) + 18 + k * 10;
          const pts = [[L(F), yF], [x, yF], [x, dir < 0 ? T(X) : B(X)]];
          lines.push({ pts: e.s === X ? pts.reverse() : pts, color: C.other, dash: true, width: 1.3 });
          if (e.label) labels.push({ x: x + 6, y: (yF + (dir < 0 ? T(X) : B(X))) / 2 + 3, text: e.label, anchor: "start", size: 9, color: C.other });
        });
      }
    }
  }

  /** Loop label lines: a line break typed in Excel wins, else break before a bracket, else wrap at 18 characters. */
  function loopLines(text) {
    if (text.includes("\n")) return text.split("\n");
    const i = text.indexOf(" (");
    if (i > 0) return [text.slice(0, i), text.slice(i + 1)];
    return wrap(text, 18);
  }

  function midpoint(pts) {
    const seg = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const L_ = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      seg.push(L_); total += L_;
    }
    let half = total / 2;
    for (let i = 1; i < pts.length; i++) {
      if (half <= seg[i - 1] && seg[i - 1] > 0) {
        const f = half / seg[i - 1];
        const a = pts[i - 1], b = pts[i];
        return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1])];
      }
      half -= seg[i - 1];
    }
    return [pts[0][0], pts[0][1], true];
  }

  /* ------------------------------------------------------------------ */
  /* 6. Drawing                                                           */
  /* ------------------------------------------------------------------ */

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const txt = (x, y, s, o = {}) =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" xml:space="preserve" font-family="${FONT}" font-size="${o.size || 10}"${o.bold ? ' font-weight="bold"' : ""}${o.italic ? ' font-style="italic"' : ""} fill="${o.color || C.text}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}>${esc(s)}</text>`;

  function drawStep(b, M) {
    const out = [];
    const x0 = L(b), y0 = T(b);
    out.push(`<rect x="${x0}" y="${y0}" width="${b.w}" height="${b.h}" rx="10" fill="${C.stepFill}" stroke="${C.stepLine}" stroke-width="1.4"/>`);
    let y = y0 + PAD + F.title;
    out.push(txt(x0 + PAD, y, b.label, { size: F.title, bold: true }));
    for (const l of b.subLines) {
      y += LH(F.sub);
      if (l.dot) out.push(txt(x0 + PAD, y, "•", { size: F.sub, color: C.stepLine }));
      out.push(txt(x0 + PAD + l.indent, y, l.text, { size: F.sub, italic: true, color: C.stepLine }));
    }
    const tb = b.table;
    if (!tb.rows.length) return out.join("");
    let ty = y0 + PAD + LH(F.title) + b.subLines.length * LH(F.sub) + 10;
    const tx = x0 + PAD;
    let cx = tx;
    tb.cols.forEach((c, i) => {
      out.push(`<rect x="${cx}" y="${ty}" width="${tb.widths[i]}" height="${tb.headH}" fill="${C.head}" stroke="${C.grid}" stroke-width="0.8"/>`);
      out.push(txt(cx + CP, ty + CP + F.head, c, { size: F.head, bold: true }));
      cx += tb.widths[i];
    });
    ty += tb.headH;
    tb.rows.forEach((r, ri) => {
      const h = tb.heights[ri];
      let x = tx;
      r.cells.forEach((cell, i) => {
        const w = tb.widths[i];
        const fill = r.pointer ? C.pointerFill : cell.fill || "#FFFFFF";
        out.push(`<rect x="${x}" y="${ty}" width="${w}" height="${h}" fill="${fill}" stroke="${C.grid}" stroke-width="0.8"/>`);
        const lh = LH(cell.size);
        const contentH = cell.lines.length * lh + (cell.chapters || []).length * LH(F.chapter);
        // names with chapters start at the top; everything else is centred vertically
        let base = (cell.chapters && cell.chapters.length ? ty + CP : ty + (h - contentH) / 2) + cell.size * 0.95;
        for (const l of cell.lines) {
          out.push(txt(cell.center ? x + w / 2 : x + CP, base, l, { size: cell.size, bold: cell.bold, italic: cell.italic, color: cell.color, anchor: cell.center ? "middle" : null }));
          base += lh;
        }
        base += LH(F.chapter) - lh;
        for (const ch of cell.chapters || []) {
          out.push(txt(x + CP + 8, base, ch, { size: F.chapter, color: C.chapter }));
          base += LH(F.chapter);
        }
        x += w;
      });
      ty += h;
    });
    return out.join("");
  }

  function drawBox(b, M) {
    if (b.type === "Step") return drawStep(b, M);
    const x0 = L(b), y0 = T(b), out = [];
    if (b.type === "Gate") {
      out.push(`<rect x="${x0}" y="${y0}" width="${b.w}" height="${b.h}" rx="14" fill="${C.gateFill}" stroke="${C.gateLine}" stroke-width="2.2"/>`);
      let y = y0 + 10 + F.gate;
      for (const l of b.lines) { out.push(txt(b.x, y, l, { size: F.gate, bold: true, anchor: "middle" })); y += LH(F.gate); }
      y += -LH(F.gate) + LH(F.note) + 1;
      for (const l of b.noteLines) { out.push(txt(b.x, y, l, { size: F.note, color: C.gateNote, anchor: "middle" })); y += LH(F.note); }
    } else if (b.type === "Wait") {
      out.push(`<rect x="${x0}" y="${y0}" width="${b.w}" height="${b.h}" rx="10" fill="${C.waitFill}" stroke="${C.waitLine}" stroke-width="1.4" stroke-dasharray="5 3"/>`);
      let y = y0 + 10 + F.gate;
      for (const l of b.lines) { out.push(txt(x0 + PAD, y, l, { size: F.gate, bold: true })); y += LH(F.gate); }
      for (const l of b.noteLines) { out.push(txt(x0 + PAD, y, l, { size: 10 })); y += LH(10); }
    } else if (b.type === "Other") {
      out.push(`<rect x="${x0}" y="${y0}" width="${b.w}" height="${b.h}" rx="8" fill="${C.otherFill}" stroke="${C.other}" stroke-width="1.4" stroke-dasharray="5 3"/>`);
      let y = y0 + 9 + F.gate;
      for (const l of b.lines) { out.push(txt(b.x, y, l, { size: F.gate, bold: true, color: C.other, anchor: "middle" })); y += LH(F.gate); }
      for (const l of b.noteLines) { out.push(txt(b.x, y, l, { size: 10, italic: true, color: C.other, anchor: "middle" })); y += LH(10); }
    } else if (b.type === "Start") {
      out.push(`<ellipse cx="${b.x}" cy="${b.y}" rx="${b.w / 2}" ry="${b.h / 2}" fill="${C.startFill}" stroke="${C.stepLine}" stroke-width="1.2"/>`);
      let y = b.y - (b.lines.length * LH(10)) / 2 + 10;
      for (const l of b.lines) { out.push(txt(b.x, y, l, { size: 10, anchor: "middle" })); y += LH(10); }
    } else {
      out.push(`<rect x="${x0}" y="${y0}" width="${b.w}" height="${b.h}" rx="12" fill="${C.endFill}" stroke="${C.endLine}" stroke-width="2"/>`);
      let y = T(b) + 10 + 12;
      for (const l of b.lines) { out.push(txt(b.x, y, l, { size: 12, bold: true, anchor: "middle" })); y += LH(12); }
      y += LH(10) - LH(12);
      for (const l of b.noteLines) { out.push(txt(b.x, y, l, { size: 10, color: C.endLine, anchor: "middle" })); y += LH(10); }
    }
    return out.join("");
  }

  function drawLine(l) {
    const d = l.pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const id = l.color === C.loop ? "aLoop" : l.color === C.rework ? "aRework" : l.color === C.other ? "aOther" : "aFlow";
    return `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="${l.width}"${l.dash ? ` stroke-dasharray="${l.width > 1.5 ? "6 4" : "5 3"}"` : ""}${l.arrow === false ? "" : ` marker-end="url(#${id})"`}/>`;
  }

  function legend(M, y, used) {
    const items = [];
    if (used.stages) {
      for (const s of M.stages) items.push({ w: 22, fill: M.stageColour[s], line: "#94A3B8", text: s, bold: false });
      items.push({ gap: 18 });
    }
    if (used.gate) items.push({ text: M.S.LegendGate, fill: C.gateFill, line: C.gateLine, lw: 2 });
    if (used.wait) items.push({ text: M.S.LegendWait, fill: C.waitFill, line: C.waitLine });
    if (used.pointer) items.push({ text: M.S.LegendPointer, fill: C.pointerFill, line: C.grid, italic: true, color: C.muted });
    for (const [col, map] of Object.entries(M.valueColour)) {
      const shown = Object.keys(map).filter((v) => M.boxes.some((b) => b.items.some((i) => (i[col] || "") === v)));
      if (!shown.length) continue;
      items.push({ gap: 18 });
      items.push({ text: col + ":", plain: true });
      for (const v of shown) items.push({ text: v, fill: map[v], line: C.grid, bold: true });
    }
    let w = 0;
    for (const it of items) { it.ww = it.gap || it.w || Math.ceil(textWidth(it.text, 12, it.bold ? "bold" : "normal", it.italic) + (it.plain ? 2 : 14)); w += it.ww + (it.gap ? 0 : 4); }
    let x = -w / 2;
    const out = [];
    for (const it of items) {
      if (it.gap) { x += it.gap; continue; }
      if (!it.plain) out.push(`<rect x="${x}" y="${y}" width="${it.ww}" height="22" fill="${it.fill}" stroke="${it.line}" stroke-width="${it.lw || 1}"/>`);
      out.push(txt(x + it.ww / 2, y + 15.5, it.text, { size: 12, italic: it.italic, bold: it.bold, color: it.color, anchor: "middle" }));
      x += it.ww + 4;
    }
    return { svg: out.join(""), w };
  }

  /** Model -> { svg, width, height } */
  function render(M) {
    for (const b of M.boxes) sizeBox(b, M);
    layout(M);
    const drawIssues = [];   // a safety net: boxes that still ended up on top of each other
    for (let i = 0; i < M.boxes.length; i++) for (let j = i + 1; j < M.boxes.length; j++) {
      const a = M.boxes[i], c = M.boxes[j];
      if (L(a) < R(c) - 1 && R(a) > L(c) + 1 && T(a) < B(c) - 1 && B(a) > T(c) + 1)
        drawIssues.push({ text: `"${short(a.label)}" (${a.id}) and "${short(c.label)}" (${c.id}) are drawn on top of each other; give one of them another row.`, box: c.id });
    }
    const { lines, labels } = route(M);
    const used = { gate: M.boxes.some((b) => b.type === "Gate"), wait: M.boxes.some((b) => b.type === "Wait"), pointer: M.boxes.some((b) => b.items.some((i) => (i[M.S.PointerColumn] || "").trim())),
      // stage legend only when the Items sheet really uses a stage column
      stages: M.boxes.some((b) => b.items.some((i) => M.stageCols.some((c) => (i[c] || "").trim()))) };
    const title = M.S.Title + (M.S.Version ? " " + M.S.Version : "");
    const headH = 80;
    const leg = legend(M, -headH + 34, used);
    let minX = Math.min(...M.boxes.map(L), -leg.w / 2), maxX = Math.max(...M.boxes.map(R), leg.w / 2);
    for (const l of lines) for (const p of l.pts) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); }
    for (const t of labels) {
      const w = textWidth(t.text, t.size, t.bold ? "bold" : "normal");
      const a = t.anchor === "end" ? t.x - w : t.anchor === "middle" ? t.x - w / 2 : t.x;
      minX = Math.min(minX, a); maxX = Math.max(maxX, a + w);
    }
    let maxY = Math.max(...M.boxes.map(B));
    // revision block (Document, Version, Date, Owner, Approved by): bottom right, only when one of them is filled in
    const rev = [["Document", M.S.DocumentNo], ["Version", M.S.Version], ["Date", M.S.Date], ["Owner", M.S.Owner], ["Approved by", M.S.ApprovedBy]].filter((r) => (r[1] || "").trim());
    let revSvg = "";
    if (rev.length && [M.S.DocumentNo, M.S.Date, M.S.Owner, M.S.ApprovedBy].some((v) => (v || "").trim())) {
      const kw = Math.max(...rev.map((r) => textWidth(r[0], 9, "bold"))) + 12, vw = Math.max(...rev.map((r) => textWidth(r[1], 9))) + 12, rh = 17;
      const x0 = maxX - kw - vw, y0 = maxY + 28;
      revSvg = `<g data-revision="1">` + rev.map((r, i) => {
        const y = y0 + i * rh;
        return `<rect x="${x0}" y="${y}" width="${kw}" height="${rh}" fill="${C.head}" stroke="${C.grid}" stroke-width="0.8"/>` +
          `<rect x="${x0 + kw}" y="${y}" width="${vw}" height="${rh}" fill="#FFFFFF" stroke="${C.grid}" stroke-width="0.8"/>` +
          txt(x0 + 6, y + 12, r[0], { size: 9, bold: true }) + txt(x0 + kw + 6, y + 12, r[1], { size: 9 });
      }).join("") + `</g>`;
      minX = Math.min(minX, x0);
      maxY = y0 + rev.length * rh;
    }
    const m = 24;
    const vx = minX - m, vy = -headH - m, W = maxX - minX + 2 * m, H = maxY + headH + 2 * m;
    const marker = (id, col) => `<marker id="${id}" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="${col}"/></marker>`;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${W.toFixed(1)} ${H.toFixed(1)}" width="${Math.ceil(W)}" height="${Math.ceil(H)}">`,
      `<defs>${marker("aFlow", C.flow)}${marker("aRework", C.rework)}${marker("aLoop", C.loop)}${marker("aOther", C.other)}</defs>`,
      `<rect x="${vx}" y="${vy}" width="${W}" height="${H}" fill="#FFFFFF"/>`,
      txt(0, -headH + 16, title, { size: 18, anchor: "middle" }),
      leg.svg,
      ...lines.map(drawLine),
      ...M.boxes.map((b) => `<g data-box="${esc(b.id)}">${drawBox(b, M)}</g>`),   // data-box: the editor selects a box when it is clicked
      ...labels.map((t) => txt(t.x, t.y, t.text, { size: t.size, bold: t.bold, color: t.color || C.text, anchor: t.anchor })),
      ...(revSvg ? [revSvg] : []),
      `</svg>`,
    ];
    return { svg: parts.join("\n"), width: Math.ceil(W), height: Math.ceil(H), issues: drawIssues };
  }

  async function fromXlsx(buffer) {
    const sheets = await readXlsx(buffer);
    const { model, problems } = buildModel(sheets);
    const r = render(model);
    return Object.assign(r, { problems: problems.concat(r.issues.map((i) => i.text)), model });
  }

  global.ProFlow = { readXlsx, writeXlsx, buildModel, render, fromXlsx, parseLinks, DEFAULTS, version: "0.5.3" };
})(typeof window !== "undefined" ? window : globalThis);

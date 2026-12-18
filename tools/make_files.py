"""Creates template/ProFlow_Template.xlsx and examples/ProFlow_Example.xlsx.

Run from the repository root:  python tools/make_files.py
Needs openpyxl (pip install openpyxl). Only maintainers need this; users just download the files.
"""
import os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F = Font(name="Arial", size=10)
FB = Font(name="Arial", size=10, bold=True)
HEAD = PatternFill("solid", fgColor="E2E8F0")
EDIT = PatternFill("solid", fgColor="FFFBEB")

SETTINGS = [
    ("Title", "Process", "Chart title"),
    ("Version", "v1", "Shown after the title and used in file names"),
    ("DocumentNo", "", "Document number for the revision block (bottom right; shown when Document, Date, Owner or Approved by is filled in)"),
    ("Date", "", "Date in the revision block"),
    ("Owner", "", "Process owner in the revision block"),
    ("ApprovedBy", "", "Approved by, in the revision block"),
    ("NumberSteps", "No", "Yes: steps are numbered automatically (1, 2, 3a, 3b...) from their rows; typed numbers are replaced"),
    ("Stages", "A, B, C, D, P", "Letters used in the stage columns, in order"),
    ("StageColours", "#FDE68A, #BFDBFE, #BBF7D0, #E9D5FF, #FECACA", "One colour per stage letter"),
    ("StageColumns", "Prelim, Release", "Item columns that hold stage letters (drawn as coloured cells)"),
    ("ItemColumn", "Deliverable", "Item column that holds the name (chapters are listed under it)"),
    ("ChapterColumn", "Chapters", "Item column with chapters or parts, separated by |"),
    ("PointerColumn", "Pointer", "Item column naming who owns work that lives elsewhere (row is drawn grey)"),
    ("GateNote", "", "Small line under every gate question, e.g. who decides (a gate's own Note wins)"),
    ("ReworkLabel", "No: rework", "Default label on If no arrows"),
    ("VerticalGap", "34", "Gap between rows, in pixels"),
    ("Seam", "12", "Gap between side-by-side boxes, in pixels"),
    ("NameWrap", "40", "Wrap item names after this many characters"),
    ("CellWrap", "18", "Wrap other cells after this many characters (role lists wrap at +)"),
    ("LegendGate", "Gate", "Legend text (shown only if there is a gate)"),
    ("LegendWait", "Calendar wait", "Legend text (shown only if there is a Wait box)"),
    ("LegendPointer", "Pointer (work lives elsewhere)", "Legend text (shown only if a row has a Pointer)"),
    ("Colours", "", "Coloured cell background for chosen values, e.g.  Lead: Engineer=#A5F3FC, Designer=#FDBA74  (several columns: separate with ;)"),
]

BOX_HEAD = ["ID", "Type", "Label", "Row", "Column", "Next", "If no", "Note"]
ITEM_HEAD = ["Box", "Prelim", "Release", "Deliverable", "Lead", "Review", "Approve", "Time", "Chapters", "Pointer"]

HELP = [
    ("ProFlow template", ""),
    ("", "Fill in the yellow-headed sheets, save, and open the file at the ProFlow page. Nothing is uploaded: the page reads the file in your browser."),
    ("Boxes", "One row per box in the chart."),
    ("  ID", "Short unique name used in Next and If no, e.g. P1, G1."),
    ("  Type", "Start (oval), Step (box with a table), Gate (decision), Wait (calendar time, dashed), End, Other (work in another process: grey dashed box, use with Column S)."),
    ("  Label", "Text in the box. For steps, write your own numbering (1, 2a, 2b...) or set Settings > NumberSteps to Yes."),
    ("  Row", "Rows are drawn top to bottom with one fixed gap. Boxes with the same Row sit side by side, top-aligned. A box is always drawn below every box with an arrow into it."),
    ("  Column", "C = centre line (default). L / R = beside it. Boxes in one row sit side by side, left to right by Column (L, C, R) and then sheet order: two branches L and R, three L, C and R, four L, L, R and R. An L or R box alone in its row continues the branch above it. S = side box, left of the whole flow, level with its row; links to and from it are grey dashed."),
    ("  Next", "Where the arrow goes: ID or ID [label]. Several: separate with ; e.g.  P3 [Yes]; P4 [Yes: start right away]"),
    ("", "An arrow to an earlier row is drawn as a loop in a lane on the left (dashed purple), e.g. from the End box back to a step."),
    ("", "after:ID makes a loop enter the line just below that box, before it splits, e.g.  after:G1 [Next candidate]"),
    ("  If no", "Rework arrows from a gate (dashed orange), same syntax as Next. Default label: No: rework."),
    ("  Note", "Step: italic line(s) under the title; start a line with - to make it a bullet. Gate: small line under the question. Wait: second line, e.g. 12 weeks. End: small line under the label. Other: italic lines under the label."),
    ("Items", "Rows in a step's table. Columns are shown in the order of this sheet, except Box, Chapters and Pointer."),
    ("  Box", "ID of the Step box the row belongs to. Rows appear in sheet order."),
    ("  Stage columns", "Columns named in Settings > StageColumns hold one stage letter and are drawn as coloured cells."),
    ("  Chapters", "Parts listed under the name, separated by |  e.g.  1 Intro | 2 Design | 3 Tests"),
    ("  Pointer", "Owner of work that lives in another process. The row is drawn grey and italic with an arrow to the owner."),
    ("  Other columns", "Add, rename or remove columns freely, e.g. Lead, Review, Approve, Time. Role lists wrap at +."),
    ("Settings", "Title, version, revision block (document, date, owner, approved by), automatic step numbering, stage letters and colours, column names, gaps and legend texts."),
    ("Layout rules", "One fixed vertical gap between rows. Side-by-side boxes are top-aligned and share seams around the centre line. Two branches join a gate from its sides; three or more meet on one join line. Splits leave from one stem. Arrows that skip rows go around the boxes in between. Rework lines run tight beside the arrow they return along, with the label outside. Loops run in tight lanes beside the chart with their labels next to the line. Arrowheads always point into the target."),
]


def sheet(wb, title, head, rows, widths, edit=True):
    ws = wb.create_sheet(title)
    ws.append(head)
    for c in ws[1]:
        c.font = FB
        c.fill = EDIT if edit else HEAD
    for r in rows:
        ws.append(list(r))
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font = F
            c.alignment = Alignment(vertical="top", wrap_text=True)
    for i, w in enumerate(widths):
        ws.column_dimensions[chr(65 + i)].width = w
    ws.freeze_panes = "A2"
    return ws


def book(path, settings, boxes, items, item_head=None):
    wb = Workbook()
    wb.remove(wb.active)
    h = wb.create_sheet("Help")
    for k, v in HELP:
        h.append([k, v])
    for row in h.iter_rows():
        row[0].font = FB
        row[1].font = F
        row[1].alignment = Alignment(wrap_text=True, vertical="top")
    h["A1"].font = Font(name="Arial", size=14, bold=True)
    h.column_dimensions["A"].width = 18
    h.column_dimensions["B"].width = 110
    sheet(wb, "Settings", ["Key", "Value", "What it does"], settings, [16, 44, 80])
    bx = sheet(wb, "Boxes", BOX_HEAD, boxes, [8, 8, 46, 6, 8, 40, 22, 34])
    dv1 = DataValidation(type="list", formula1='"Start,Step,Gate,Wait,End,Other"', allow_blank=True)
    dv2 = DataValidation(type="list", formula1='"C,L,R,S"', allow_blank=True)
    bx.add_data_validation(dv1)
    bx.add_data_validation(dv2)
    dv1.add("B2:B500")
    dv2.add("E2:E500")
    sheet(wb, "Items", item_head or ITEM_HEAD, items, [8, 7, 8, 42, 16, 26, 12, 18, 50, 22])
    wb.active = 2
    os.makedirs(os.path.dirname(path), exist_ok=True)
    wb.save(path)


# ---- template: settings with defaults and one small worked example ----
TEMPLATE_BOXES = [
    ("IN", "Start", "Inputs: customer needs", 1, "C", "P1", "", ""),
    ("P1", "Step", "1  Design", 2, "C", "G1", "", ""),
    ("G1", "Gate", "Everything due at this stage in place?", 3, "C", "OUT [Yes]", "P1", ""),
    ("OUT", "End", "Handover", 4, "C", "P1 [Next version]", "", ""),
]
TEMPLATE_ITEMS = [
    ("P1", "A", "B", "Design specification", "Engineer", "Senior engineer", "Manager", "? h / requirement", "1 Scope | 2 Design | 3 Interfaces", ""),
    ("P1", "", "", "Risk analysis", "", "", "", "", "", "Quality team"),
]

# ---- example: a bakery's seasonal product launch (shows every feature with its own columns and stages) ----
EX_SETTINGS = [(k, v, d) for k, v, d in SETTINGS]
EX = dict(Title="Example: seasonal product launch", Version="v1", Stages="1, 2, 3",
          StageColours="#FED7AA, #A7F3D0, #BAE6FD", StageColumns="Draft, Final", ItemColumn="Task",
          GateNote="Head baker decides", ReworkLabel="No: redo", LegendWait="Waiting time",
          Colours="Owner: Baker=#E9D5FF, Head baker=#FBCFE8, Shop manager=#FEF08A, Designer=#D9F99D")
EX_SETTINGS = [(k, EX.get(k, v), d) for k, v, d in SETTINGS]
EX_ITEM_HEAD = ["Box", "Draft", "Final", "Task", "Owner", "Checked by", "Effort", "Chapters", "Pointer"]
EX_BOXES = [
    ("IN", "Start", "Idea from the team", 1, "C", "P1", "", ""),
    ("P1", "Step", "1  Recipe development", 2, "C", "G1", "", "Trial batches 1-3 in the test kitchen"),
    ("G1", "Gate", "Taste panel approved?", 3, "C", "P2 [Yes]", "P1 [No: adjust recipe]", ""),
    ("P2", "Step", "2  Ingredients order", 4, "C", "W1", "", ""),
    ("W1", "Wait", "WAIT: ingredient delivery", 5, "C", "G2", "", "About 2 weeks"),
    ("G2", "Gate", "Delivery complete and correct?", 6, "C", "P3 [Yes]; P4 [Yes]", "P2 [No: reorder]", "Shop manager decides"),
    ("P3", "Step", "3a  Packaging", 7, "L", "G3", "", ""),
    ("P4", "Step", "3b  Staff training", 7, "R", "G3", "", ""),
    ("G3", "Gate", "Ready for the shops?", 8, "C", "OUT [Yes]", "P3; P4", ""),
    ("OUT", "End", "Launch in the shops", 9, "C", "P1 [Next season]", "", ""),
]
EX_ITEMS = [
    ("P1", "1", "2", "Recipe card", "Baker", "Head baker", "? h / recipe", "1 Ingredients | 2 Method | 3 Allergens", ""),
    ("P1", "1", "2", "Cost per piece", "Shop manager", "Head baker + Finance", "? h / product", "", ""),
    ("P1", "", "", "Nutrition label", "", "", "", "", "Food safety consultant"),
    ("P2", "", "2", "Purchase order", "Shop manager", "Head baker", "? h / supplier", "", ""),
    ("P3", "2", "3", "Box artwork", "Designer", "Shop manager", "? h / design", "1 Front | 2 Ingredients list | 3 Barcode", ""),
    ("P3", "", "3", "Print order", "Designer", "Shop manager", "? h / order", "", ""),
    ("P4", "2", "3", "Training sheet", "Head baker", "Shop manager", "? h / shop", "", ""),
    ("P4", "", "3", "Display plan", "Shop manager", "Head baker", "? h / shop", "", ""),
    ("P4", "", "", "Opening hours update", "", "", "", "", "Head office"),
]

if __name__ == "__main__":
    book(os.path.join(ROOT, "template", "ProFlow_Template.xlsx"), SETTINGS, TEMPLATE_BOXES, TEMPLATE_ITEMS)
    book(os.path.join(ROOT, "examples", "ProFlow_Example.xlsx"), EX_SETTINGS, EX_BOXES, EX_ITEMS, EX_ITEM_HEAD)
    print("written")

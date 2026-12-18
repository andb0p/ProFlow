/*
 * Test charts for tools/tests/render.js. Each case: settings ([key, value]), boxes (rows under BOX) and items (rows under ITEM).
 * The example, the template and the worked example in AI_PROMPT.md are added by the runner.
 * Cases cover every box type, split, join, rework, loop, side box and table feature.
 */
const BOX = ["ID", "Type", "Label", "Row", "Column", "Next", "If no", "Note"];
const ITEM = ["Box", "Prelim", "Release", "Deliverable", "Lead", "Review", "Approve", "Time", "Chapters", "Pointer"];

const cases = {
  // two branches with side chains, far rework, loops, side box, wait, pointer rows and coloured cells
  stressTwoBranches: {
    settings: [["Title", "Stress: two branches"], ["Version", "t1"], ["Colours", "Lead: Engineer=#A5F3FC, Designer=#FDBA74"], ["GateNote", "Manager decides"]],
    boxes: [
      ["IN", "Start", "Customer request", 1, "C", "P1", "", ""],
      ["P1", "Step", "1  Concept", 2, "C", "G1", "", "Sketches and a first estimate\n- three options\n- one chosen"],
      ["G1", "Gate", "Concept approved?", 3, "C", "P2 [Yes]; X1 [Inform]", "P1", ""],
      ["X1", "Other", "Purchasing process", 3, "S", "", "", "Long-lead parts"],
      ["P2", "Step", "2  Detailed design", 4, "C", "W1", "", ""],
      ["W1", "Wait", "WAIT: prototype parts", 5, "C", "G2", "", "About 6 weeks"],
      ["G2", "Gate", "Parts complete and correct?", 6, "C", "P3 [Yes]; P4 [Yes: start now]", "P2 [No: reorder]", ""],
      ["P3", "Step", "3a  Hardware tests", 7, "L", "P5", "", ""],
      ["P4", "Step", "3b  Software tests", 7, "R", "P6", "", ""],
      ["P5", "Step", "4a  Test report HW", 8, "L", "G3", "", ""],
      ["P6", "Step", "4b  Test report SW", 8, "R", "G3", "", ""],
      ["G3", "Gate", "Release?", 9, "C", "OUT [Yes]", "P5; P6", "Steering group decides"],
      ["OUT", "End", "Release to production", 10, "C", "P1 [Next version]; after:G2 [Re-test (new parts)]", "", "Handover note"],
    ],
    items: [
      ["P1", "A", "B", "Concept description", "Engineer", "Senior engineer", "Manager", "? h", "1 Scope | 2 Options | 3 Choice", ""],
      ["P1", "", "", "Cost estimate", "", "", "", "", "", "Finance"],
      ["P2", "B", "C", "Schematic", "Engineer", "Senior engineer + Safety manager", "Manager", "40 h", "", ""],
      ["P2", "B", "C", "Layout", "Designer", "Engineer", "Manager", "60 h", "1 Placement | 2 Routing", ""],
      ["P3", "C", "D", "HW test plan", "Engineer", "Senior engineer", "", "", "", ""],
      ["P4", "C", "D", "SW test plan", "Engineer", "Senior engineer", "", "", "", ""],
      ["P5", "D", "P", "HW test report", "Engineer", "Manager", "", "", "", ""],
      ["P6", "D", "P", "SW test report", "Engineer", "Manager", "", "", "", ""],
    ],
  },
  // a left/right pair joining into a step (not a gate), and a lone left box continuing a side chain
  pairIntoStep: {
    settings: [["Title", "Pair into a step"]],
    boxes: [
      ["IN", "Start", "Start", 1, "C", "A; B", "", ""],
      ["A", "Step", "Left work", 2, "L", "A2", "", ""],
      ["B", "Step", "Right work with a much longer title than the left one", 2, "R", "J", "", ""],
      ["A2", "Step", "Left follow-up", 3, "L", "J", "", ""],
      ["J", "Step", "Joined step", 4, "C", "OUT", "", ""],
      ["OUT", "End", "Done", 5, "C", "", "", ""],
    ],
    items: [],
  },
  // several loops back from the end and a gate with three far rework arrows
  loopsAndRework: {
    settings: [["Title", "Loops and rework"]],
    boxes: [
      ["IN", "Start", "Start", 1, "C", "P1", "", ""],
      ["P1", "Step", "1  First", 2, "C", "P2", "", ""],
      ["P2", "Step", "2  Second", 3, "C", "P3", "", ""],
      ["P3", "Step", "3  Third", 4, "C", "G1", "", ""],
      ["G1", "Gate", "All good?", 5, "C", "OUT [Yes]", "P1 [No: start over]; P2 [No: redo 2]; P3", ""],
      ["OUT", "End", "Done", 6, "C", "P1 [Next year]; P2 [Small update]; P3 [Patch]", "", ""],
    ],
    items: [["P1", "A", "", "Thing one", "", "", "", "", "", ""]],
  },
  // three branches from a gate, joined into a gate that sends rework back into all three
  threeBranches: {
    settings: [["Title", "Three branches"]],
    boxes: [
      ["IN", "Start", "Start", 1, "C", "G1", "", ""],
      ["G1", "Gate", "Go ahead?", 2, "C", "A [Yes]; B [Yes]; D [Yes]", "IN [No]", ""],
      ["A", "Step", "3a  Mechanics", 3, "L", "G2", "", ""],
      ["B", "Step", "3b  Electronics", 3, "C", "G2", "", ""],
      ["D", "Step", "3c  Software", 3, "R", "G2", "", ""],
      ["G2", "Gate", "All three done?", 4, "C", "OUT [Yes]", "A; B; D", ""],
      ["OUT", "End", "Done", 5, "C", "", "", ""],
    ],
    items: [
      ["A", "A", "B", "Drawing", "Designer", "Engineer", "", "", "", ""],
      ["B", "A", "B", "Schematic", "Engineer", "Senior engineer", "", "", "", ""],
      ["D", "A", "B", "Code", "Developer", "Senior developer", "", "", "", ""],
    ],
  },
  // four branches with different widths; two of them continue in chains before joining into a step
  fourBranchesChains: {
    settings: [["Title", "Four branches with chains"]],
    boxes: [
      ["IN", "Start", "Start", 1, "C", "P1", "", ""],
      ["P1", "Step", "1  Plan", 2, "C", "A; B; D; E", "", ""],
      ["A", "Step", "2a  Short", 3, "L", "A2", "", ""],
      ["B", "Step", "2b  A much longer branch title here", 3, "L", "J", "", ""],
      ["D", "Step", "2c  Third", 3, "R", "J", "", ""],
      ["E", "Step", "2d  Fourth branch", 3, "R", "E2", "", ""],
      ["A2", "Step", "3a  Follow-up of 2a", 4, "L", "J", "", ""],
      ["E2", "Wait", "WAIT: parts for 2d", 5, "R", "J", "", "2 weeks"],
      ["J", "Step", "4  Joined", 6, "C", "G1", "", ""],
      ["G1", "Gate", "Ready?", 7, "C", "OUT [Yes]", "J", ""],
      ["OUT", "End", "Done", 8, "C", "P1 [Next round]", "", ""],
    ],
    items: [["A", "A", "", "Item", "Engineer", "", "", "", "", ""], ["E", "", "", "Long item name for the fourth branch", "", "", "", "", "", ""]],
  },
  // two centre boxes in one row (used to overlap) and five boxes side by side (warning)
  crowdedRows: {
    settings: [["Title", "Crowded rows"]],
    boxes: [
      ["IN", "Start", "Start", 1, "C", "A; B", "", ""],
      ["A", "Step", "A", 2, "C", "G1", "", ""],
      ["B", "Step", "B", 2, "C", "G1", "", ""],
      ["G1", "Gate", "Split five ways?", 3, "C", "F1; F2; F3; F4; F5", "A", ""],
      ["F1", "Step", "F1", 4, "L", "OUT", "", ""],
      ["F2", "Step", "F2", 4, "L", "OUT", "", ""],
      ["F3", "Step", "F3", 4, "C", "OUT", "", ""],
      ["F4", "Step", "F4", 4, "R", "OUT", "", ""],
      ["F5", "Step", "F5", 4, "R", "OUT", "", ""],
      ["OUT", "End", "Done", 5, "C", "", "", ""],
    ],
    items: [],
    expect: ["Row 4 has 5 boxes side by side"],
  },
  // flow mistakes the page should point out
  flowMistakes: {
    settings: [["Title", "Flow mistakes"]],
    boxes: [
      ["A", "Step", "First", 1, "C", "B", "", ""],
      ["B", "Step", "Dead end", 2, "C", "", "", ""],
      ["G", "Gate", "One way only?", 3, "C", "D", "", ""],
      ["D", "Step", "After the gate", 4, "C", "", "", ""],
      ["X", "Step", "Linked to nothing", 5, "C", "Z", "", ""],
    ],
    items: [],
    expect: ["There is no Start box", "There is no End box", '"Dead end" (B) has no arrow out', '"One way only?" (G) has only one way out',
      '"One way only?" (G) has no arrow in', '"After the gate" (D) has no arrow out', '"First" (A) has no arrow in', '"Linked to nothing" (X) has no arrow in',
      'Box "X" links to "Z"', '"Linked to nothing" (X) has no arrow out'],
  },
  unreachable: {
    settings: [["Title", "Unreachable loop"]],
    boxes: [
      ["IN", "Start", "Start", 1, "C", "OUT", "", ""],
      ["P", "Step", "Island", 2, "C", "Q", "", ""],
      ["Q", "Step", "Island 2", 3, "C", "P", "", ""],
      ["OUT", "End", "Done", 4, "C", "", "", ""],
    ],
    items: [],
    expect: ['"Island" (P) cannot be reached', '"Island 2" (Q) cannot be reached'],
  },
};

module.exports = { BOX, ITEM, cases };

// an arrow that skips steps (a "No: skip" path and a long one from the start)
cases.skipArrows = {
  settings: [["Title", "Arrows that skip rows"]],
  boxes: [
    ["IN", "Start", "Start", 1, "C", "G1", "", ""],
    ["G1", "Gate", "Testing needed?", 2, "C", "P1 [Yes]; P3 [No: skip tests]", "", ""],
    ["P1", "Step", "1  Test plan", 3, "C", "P2", "", ""],
    ["P2", "Step", "2  Test run with a wide title for a wide box", 4, "C", "P3", "", ""],
    ["P3", "Step", "3  Report", 5, "C", "G2", "", ""],
    ["G2", "Gate", "Approved?", 6, "C", "OUT [Yes]", "P1 [No: back to the plan]", ""],
    ["OUT", "End", "Done", 7, "C", "P1 [Next release]", "", ""],
  ],
  items: [["P2", "A", "B", "Test log", "Tester", "Engineer", "", "", "", ""]],
};

// automatic step numbering (typed numbers are replaced) and the revision block
cases.numberingAndRevision = {
  settings: [["Title", "Numbering and revision"], ["Version", "v3"], ["NumberSteps", "Yes"], ["DocumentNo", "PROC-001"], ["Date", "2026-12-18"], ["Owner", "Process owner"], ["ApprovedBy", "Quality manager"]],
  boxes: [
    ["IN", "Start", "Start", 1, "C", "P1", "", ""],
    ["P1", "Step", "9  Typed number is replaced", 2, "C", "A; B; D", "", ""],
    ["A", "Step", "Left", 3, "L", "J", "", ""],
    ["B", "Step", "Middle", 3, "C", "J", "", ""],
    ["D", "Step", "Right", 3, "R", "J", "", ""],
    ["J", "Step", "Joined", 4, "C", "OUT", "", ""],
    ["OUT", "End", "Done", 5, "C", "", "", ""],
  ],
  items: [],
};

// a large, realistic chart: 3 and 4 branches, waits, side boxes, rework into branches, a skip arrow, loops, pointer rows, colours, numbering, revision block
cases.complexProduct = (() => {
  const settings = [
  ["Title", "New product development"], ["Version", "v2"],
  ["DocumentNo", "PROC-NPD-01"], ["Date", "2026-12-18"], ["Owner", "Head of R&D"], ["ApprovedBy", "Quality manager"],
  ["NumberSteps", "Yes"],
  ["Colours", "Lead: Product manager=#FDE68A, Engineer=#A5F3FC, Designer=#FDBA74, Developer=#C7D2FE, Test engineer=#BBF7D0, Quality manager=#FBCFE8"]];
  const B = (ID, Type, Label, Row, Column, Next, IfNo, Note) => [ID, Type, Label, String(Row), Column, Next || "", IfNo || "", Note || ""];
  const boxes = [
  B("IN", "Start", "Customer need or new idea", 1, "C", "P1"),
  B("P1", "Step", "Feasibility study", 2, "C", "G1", "", "Market, cost and technical risk"),
  B("G1", "Gate", "Business case approved?", 3, "C", "P2 [Yes]; X1 [Report]", "P1 [No: rework the case]", "Steering group decides"),
  B("X1", "Other", "Portfolio board", 3, "S", "", "", "Quarterly review"),
  B("P2", "Step", "Requirements and architecture", 4, "C", "G2", "", "- system requirements\n- architecture and interfaces\n- risk analysis"),
  B("G2", "Gate", "Concept frozen?", 5, "C", "P3 [New design]; P4 [New design]; P5 [New design]; P6 [Reuse platform]", "P2 [No: open issues]", "Steering group decides"),
  B("P3", "Step", "Mechanical design", 6, "L", "G3"),
  B("P4", "Step", "Electronics design", 6, "C", "W1"),
  B("P5", "Step", "Software development", 6, "R", "G3"),
  B("W1", "Wait", "WAIT: prototype boards", 7, "C", "G3", "", "About 4 weeks"),
  B("G3", "Gate", "Prototype parts ready?", 8, "C", "P6 [Yes]", "P3; P4; P5", "Project manager decides"),
  B("P6", "Step", "Prototype build and integration", 9, "C", "T1; T2; T3; T4"),
  B("T1", "Step", "EMC tests", 10, "L", "G4"),
  B("T2", "Step", "Safety tests", 10, "L", "G4"),
  B("T3", "Step", "Thermal tests", 10, "R", "G4"),
  B("T4", "Step", "Field trial", 10, "R", "W2"),
  B("X2", "Other", "External test lab", 10, "S", "", "", "Accredited EMC lab"),
  B("W2", "Wait", "WAIT: field trial running", 11, "R", "G4", "", "About 6 weeks"),
  B("G4", "Gate", "All tests passed?", 12, "C", "P7 [Yes]; P8 [Yes]", "P6 [No: fix and rebuild]", "Test manager decides"),
  B("P7", "Step", "Certification", 13, "L", "G5"),
  B("P8", "Step", "Production preparation", 13, "R", "G5"),
  B("X3", "Other", "Notified body", 13, "S", "", "", "Issues the certificate"),
  B("G5", "Gate", "Release for production?", 14, "C", "OUT [Yes]", "P7; P8", "Steering group decides"),
  B("OUT", "End", "Market launch", 15, "C", "P2 [Next generation]; after:P6 [Design change: test again]", "", "Handover to product management"),
];
  boxes.find((r) => r[0] === "T1")[5] = "G4; X2 [Book]";
  boxes.find((r) => r[0] === "P7")[5] = "G5; X3 [Apply]";
  const I = (Box, Prelim, Release, Deliverable, Lead, Review, Approve, Time, Chapters, Pointer) => [Box, Prelim, Release, Deliverable, Lead, Review, Approve, Time, Chapters || "", Pointer || ""];
  const items = [
  I("P1", "A", "B", "Business case", "Product manager", "Head of R&D", "Steering group", "40 h", "1 Market | 2 Cost | 3 Risks | 4 Plan"),
  I("P1", "A", "", "Technology scan", "Engineer", "Head of R&D", "", "16 h"),
  I("P2", "A", "B", "Requirements specification", "Product manager", "Engineer + Test engineer", "Head of R&D", "60 h", "1 Use cases | 2 Functions | 3 Standards"),
  I("P2", "B", "C", "System architecture", "Engineer", "Developer + Designer", "Head of R&D", "80 h"),
  I("P2", "B", "C", "Risk analysis (FMEA)", "Engineer", "Quality manager", "", "24 h"),
  I("P2", "", "", "Cost target", "", "", "", "", "", "Finance"),
  I("P3", "B", "C", "3D model and drawings", "Designer", "Engineer", "Head of R&D", "120 h"),
  I("P3", "", "", "Tooling order", "", "", "", "", "", "Purchasing"),
  I("P4", "B", "C", "Schematic", "Engineer", "Engineer", "Head of R&D", "100 h"),
  I("P4", "B", "C", "PCB layout", "Designer", "Engineer", "", "80 h", "1 Placement | 2 Routing | 3 Fabrication data"),
  I("P5", "B", "C", "Firmware", "Developer", "Developer", "Head of R&D", "300 h"),
  I("P5", "B", "C", "Software test plan", "Test engineer", "Developer", "", "24 h"),
  I("P6", "C", "D", "Prototype series", "Engineer", "Test engineer", "", "60 h"),
  I("P6", "C", "D", "Integration report", "Test engineer", "Engineer", "Head of R&D", "16 h"),
  I("T1", "", "", "EMC test report", "", "", "", "", "", "External test lab"),
  I("T2", "D", "P", "Safety test report", "Test engineer", "Quality manager", "", "40 h"),
  I("T3", "D", "P", "Thermal report", "Engineer", "Test engineer", "", "24 h"),
  I("T4", "D", "P", "Field trial plan", "Product manager", "Engineer", "", "8 h"),
  I("T4", "D", "P", "Customer feedback summary", "Product manager", "Head of R&D", "", "16 h"),
  I("P7", "", "", "Certificate", "", "", "", "", "", "Notified body"),
  I("P7", "D", "P", "Declaration of conformity", "Quality manager", "Head of R&D", "Steering group", "8 h"),
  I("P8", "D", "P", "Production test specification", "Test engineer", "Engineer", "Quality manager", "40 h"),
  I("P8", "D", "P", "Work instructions", "Engineer", "Quality manager", "", "32 h", "1 Assembly | 2 Test | 3 Packing"),
  I("P8", "", "", "Supplier approval", "", "", "", "", "", "Purchasing"),
];
  return { settings, boxes, items };
})();

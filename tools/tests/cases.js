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
};

module.exports = { BOX, ITEM, cases };

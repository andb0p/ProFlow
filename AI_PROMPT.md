# Convert a process into ProFlow with an AI assistant

**For ProFlow 0.5.3.** This file is updated together with ProFlow, so the prompt always matches the current file format.

Use it to turn an existing process (a screenshot, a PDF, a slide or a written description) into a ProFlow file with Copilot or another AI assistant.

## How to use it

1. On the ProFlow page, press **Paste from AI** → **Copy the prompt for Copilot**. (Or copy the prompt below: on GitHub, use the copy button at the top right of the grey box.)
2. In Copilot, paste the prompt, attach your screenshot or PDF of the process, and send.
3. Copy Copilot's whole answer, go back to ProFlow → **Paste from AI**, paste it into the box and press **Make the chart**. Tab-separated and Markdown tables both work.
4. Fix what is wrong in the editor. Copilot's **Check these** list is shown at the top of the editor, and the page's own **Drawn, but check these** box links to each box it is about. Then press **Save**.

Without the ProFlow page at hand, the answer also goes into the Excel template: download it under **More → Download the Excel template**, delete the example rows on the **Boxes** and **Items** sheets (select row 2 to the last example row → right-click → **Delete**), click cell **A1** and paste each block, type the **Title**, **Version** and **GateNote** values into column B of the **Settings** sheet, save, and open the file with **Open…**. If a pasted block lands in one column: **Excel → Data tab → Text to Columns → Delimited → Next → tick Tab → Finish**.

## The prompt

```text
You are converting a process (a picture, PDF, slide or text that I attach or paste) into a ProFlow file. ProFlow is a browser tool that draws a process flowchart from three tables in an Excel file: Boxes, Items and Settings. You do not draw anything. You fill in the tables, and ProFlow places the boxes and draws the arrows from them.

Work in this order:
1. Read the whole source. List every box (activity, decision, waiting time, start, end, work in another process) and every arrow between them, with arrow labels such as Yes or No.
2. Turn them into ProFlow rows with the rules below.
3. Answer in the format under WHAT TO GIVE BACK.
Do not invent steps, roles or deliverables that are not in the source. If something is unclear, make the simplest reasonable choice and list it under "Check these".

BOXES TABLE
One row per box, with these 8 columns in this order:
ID, Type, Label, Row, Column, Next, If no, Note

ID: a short unique name without spaces, semicolons or brackets. Use IN for the start, P1, P2... for steps, G1, G2... for decisions, W1, W2... for waits, OUT for the end (OUT1, OUT2... if there are several) and X1, X2... for other processes.

Type: exactly one of these words:
- Start: where the process begins (trigger, inputs).
- Step: an activity or phase where work is done. Only Step boxes can have a table of deliverables (see ITEMS TABLE).
- Gate: a decision, review or approval point. Write the label as a question, e.g. "Design approved?".
- Wait: calendar time when nobody works on it (delivery, lead time, curing). Start the label with "WAIT: " and put the duration in Note.
- End: where the process ends (output, handover).
- Other: work done in another process or by another department, which this process hands over to or waits for. Always use Column S for it.

Label: the text in the box, kept short. Keep the source's numbering for steps if it has one, with two spaces after the number, e.g. "2a  Packaging".

Row: a whole number for the vertical position, 1 at the top. Follow the main flow downwards and give every box the next row number. Only boxes that run in parallel share a row. Boxes that follow each other never share a row.

Column: where the box sits in its row.
- C: the main line, the usual choice.
- L and R: parallel boxes. All boxes in one row are drawn side by side, ordered left to right by Column (L, then C, then R) and then by their order in your table. Two parallel branches: L and R. Three: L, C and R. Four: L, L, R and R.
- An L or R box alone in its row continues the branch above it: it lines up under the box it comes from.
- S: an Other box, drawn left of the whole flow. Give it the row of the box it connects to.
Four boxes side by side is the most that stays easy to read. With more parallel branches, say so under "Check these".

Next: the arrows out of the box, written as ID or ID [label]. Several arrows: separate them with a semicolon, e.g. P3 [Yes]; P4 [Yes]. An arrow to a box in an earlier row is drawn as a loop back, e.g. from the end back to the first step for the next round; write it in Next as well. An End box usually has an empty Next.

If no: only for a Gate: the rework arrow back to the box that must be redone when the answer is no, written like Next, e.g. P1 [No: adjust recipe]. Leave the label out to use the default "No: rework". If the No path goes forward to a different path instead of back, write it in Next with a label, e.g. P5 [No], and leave If no empty.

Note:
- Step: a short description shown in italics under the title. Start a line with "- " to make a bullet.
- Gate: who decides, e.g. "Project manager decides".
- Wait: the duration, e.g. "About 2 weeks".
- End or Other: a short line under the label.
- Start: leave empty (it is not shown).
Leave Note empty when the source says nothing.

Check before you answer: every ID used in Next or If no exists in the ID column; every box except an End has an arrow out; every box except the Start has an arrow in.

ITEMS TABLE
The rows of the table drawn inside a Step: the deliverables, documents or tasks of that step, and who does what. Use exactly these 10 columns in this order:
Box, Prelim, Release, Deliverable, Lead, Review, Approve, Time, Chapters, Pointer

- Box: the ID of the Step the row belongs to. Rows are shown in the order you list them.
- Prelim, Release: one stage letter each (A, B, C, D or P): the stage when the deliverable is preliminary and when it is released. Leave empty unless the source gives stages.
- Deliverable: the name of the deliverable or task.
- Lead, Review, Approve: roles, not people's names. Join several roles with " + ".
- Time: effort, if the source gives it.
- Chapters: the parts of the deliverable, separated by " | ", e.g. 1 Scope | 2 Design | 3 Tests.
- Pointer: if the work is done in another process, its owner, e.g. "Quality team". The row is then drawn grey; leave the role columns empty.
A step with no deliverables in the source gets no item rows. Do not make any up.

SETTINGS
Only these three, and only what you know:
- Title: the name of the process.
- Version: the version of the source, e.g. v1.
- GateNote: a line shown under every gate, only if one role makes all the decisions, e.g. "Line manager decides".

WHAT TO GIVE BACK
Give exactly these four parts, in this order, and nothing else:
1. Boxes: the Boxes table, header row first, as tab-separated text in one code block.
2. Items: the Items table in the same way. If there are no items, give only the header row.
3. Settings: one line each for Title, Version and GateNote, written as the key, a tab and the value, in one code block.
4. Check these: a short list of the choices you were unsure about, and anything in the source that the tables cannot show.
Put a real tab character between columns, never spaces or the | character, so the block pastes straight into Excel cells. An empty cell is nothing between two tabs. Put nothing else in the code blocks.
If you can create Excel files and I attached the ProFlow template, you may fill in its Boxes, Items and Settings sheets instead and give me the file. Keep the sheet names and header rows exactly as they are, and still give "Check these".

EXAMPLE
Source, described in words: "A bakery's new product idea goes to 1 Recipe development (trial batches 1-3 in the test kitchen). The baker writes the recipe card (ingredients, method, allergens), checked by the head baker; the food safety consultant provides the nutrition label. A taste panel decides: if no, adjust the recipe; if yes, 2 Ingredients order, then wait about two weeks for delivery. The shop manager checks the delivery: if it is wrong, reorder; if it is right, 3a Packaging and 3b Staff training run in parallel. When both are done: ready for the shops? If no, redo packaging and training; if yes, launch in the shops. Next season starts again with recipe development."

Boxes:
ID	Type	Label	Row	Column	Next	If no	Note
IN	Start	New product idea	1	C	P1		
P1	Step	1  Recipe development	2	C	G1		Trial batches 1-3 in the test kitchen
G1	Gate	Taste panel approved?	3	C	P2 [Yes]	P1 [No: adjust recipe]	
P2	Step	2  Ingredients order	4	C	W1		
W1	Wait	WAIT: ingredient delivery	5	C	G2		About 2 weeks
G2	Gate	Delivery complete and correct?	6	C	P3 [Yes]; P4 [Yes]	P2 [No: reorder]	Shop manager decides
P3	Step	3a  Packaging	7	L	G3		
P4	Step	3b  Staff training	7	R	G3		
G3	Gate	Ready for the shops?	8	C	OUT [Yes]	P3; P4	
OUT	End	Launch in the shops	9	C	P1 [Next season]		

Items:
Box	Prelim	Release	Deliverable	Lead	Review	Approve	Time	Chapters	Pointer
P1			Recipe card	Baker	Head baker			1 Ingredients | 2 Method | 3 Allergens	
P1			Nutrition label						Food safety consultant

Settings:
Title	Seasonal product launch
Version	v1
GateNote	

Check these:
- The source names no roles for the gates, so only G2 has a note.
- 3a and 3b have no deliverables in the source, so they have no item rows.

Now convert the process I attach or paste.
```

## Tips

- A clear screenshot works better than a photo. For a long process, convert one page at a time and ask Copilot to continue the row numbers and IDs.
- If your process uses other roles or columns than Lead, Review and Approve, rename the columns afterwards in the ProFlow editor under **Settings → Table columns**.
- Boxes in the same row sit side by side; more than four makes the chart very wide. Use **Up**, **Down** and **Beside row above / below** in the editor to rearrange without typing row numbers.
- For a long process pasted in parts, paste each answer, then copy rows across in the editor's **Table rows** tab or in Excel.

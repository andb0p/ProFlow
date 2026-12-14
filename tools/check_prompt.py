"""Checks that AI_PROMPT.md still matches ProFlow. Run: python3 tools/check_prompt.py  (standard library only)

- The "For ProFlow x.y.z" line matches the version in proflow.js.
- Every box type and Boxes column in editor.js, and every Items column of the template, is named in the prompt.
- The worked example's tables have the right number of columns, and every arrow points to a box that exists.
"""
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent
prompt = (root / "AI_PROMPT.md").read_text(encoding="utf-8")
engine = (root / "proflow.js").read_text(encoding="utf-8")
editor = (root / "editor.js").read_text(encoding="utf-8")
errors = []

version = re.search(r'version: "([^"]+)"', engine).group(1)
stated = re.search(r"For ProFlow ([0-9][^.*\s]*(?:\.[0-9]+)*)", prompt)
if not stated or stated.group(1) != version:
    errors.append(f'AI_PROMPT.md says "For ProFlow {stated.group(1) if stated else "?"}" but proflow.js is {version}: check the prompt still matches, then update the line.')

def js_list(name):
    m = re.search(rf"const {name} = \[([^\]]*)\]", editor)
    return re.findall(r'"([^"]+)"', m.group(1))

types, box_head, item_head = js_list("TYPES"), js_list("BOX_HEAD"), js_list("ITEM_HEAD")
for t in types:
    if f"- {t}:" not in prompt:
        errors.append(f'Box type "{t}" is not explained in the prompt.')
if ", ".join(box_head) not in prompt:
    errors.append("The Boxes columns in the prompt differ from editor.js BOX_HEAD: " + ", ".join(box_head))
if ", ".join(item_head) not in prompt:
    errors.append("The Items columns in the prompt differ from editor.js ITEM_HEAD (the template's columns): " + ", ".join(item_head))

lines = prompt.splitlines()
def table(header):
    i = lines.index("\t".join(header))
    rows = []
    for line in lines[i + 1:]:
        if "\t" not in line:
            break
        rows.append(line.split("\t"))
    return rows

boxes = table(box_head)
items = table(item_head)
for r in boxes:
    if len(r) != len(box_head):
        errors.append(f"Example box row has {len(r)} columns, not {len(box_head)}: {r[0]}")
for r in items:
    if len(r) != len(item_head):
        errors.append(f"Example item row has {len(r)} columns, not {len(item_head)}: {r}")
ids = {r[0] for r in boxes}
for r in boxes:
    if len(r) > 1 and r[1] not in types:
        errors.append(f"Example box {r[0]} has unknown type {r[1]}")
    for col in (5, 6):
        for part in re.split(r"[;\n]", r[col] if len(r) > col else ""):
            target = re.sub(r"\[.*?\]", "", part).replace("after:", "").strip()
            if target and target not in ids:
                errors.append(f"Example box {r[0]} points to {target}, which is not in the example.")
for r in items:
    if r[0] not in ids:
        errors.append(f"Example item points to box {r[0]}, which is not in the example.")

if errors:
    print("AI_PROMPT.md needs updating:")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print(f"AI_PROMPT.md matches ProFlow {version}.")

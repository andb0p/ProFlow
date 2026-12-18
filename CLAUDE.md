# ProFlow — working rules

- Read `notes/BRIEF.md` first; add a line to `notes/HISTORY.md` for each change.
- Keep the repo generic: no company content anywhere (the repo is public).
- Before every commit run `tools/test.sh` (prompt check, one-file check, snapshot test, random charts, page test, one-file test). All must pass.
- After any change to `index.html`, `proflow.js`, `editor.js`, `app.js`, the template, the example or `AI_PROMPT.md`, rebuild the one-file version: `python3 tools/build_single.py`.
- A layout change that alters snapshots: look at the PNGs (`node tools/tests/render.js --png DIR`) before accepting them with `--update`. Charts with two branches must stay unchanged unless the change is meant for them.
- New behaviour gets a check in `tools/tests/page.js` or a chart in `tools/tests/cases.js`.

## Keep AI_PROMPT.md in step (standing rule from Anders)

`AI_PROMPT.md` is the prompt Anders copies into Copilot to turn an existing process (screenshot, PDF) into a ProFlow file. It must always match the current version.

- Any change to the file format updates `AI_PROMPT.md` in the same commit. That covers sheets, Boxes or Items columns, template columns, box types, Column values, Next / If no syntax, Note behaviour, settings, limits and layout rules that affect how rows should be filled in. Update the rules and the worked example.
- Every version bump in `proflow.js` also updates the "For ProFlow x.y.z" line at the top of `AI_PROMPT.md`, after checking the prompt still matches.
- `tools/check_prompt.py` (part of `tools/test.sh`) fails when the version, box types or columns no longer match, or when the example is broken; the snapshot test draws the worked example and the page test pastes it.

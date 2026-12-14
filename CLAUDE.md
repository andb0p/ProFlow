# ProFlow — working rules

- Read `notes/BRIEF.md` first; add a line to `notes/HISTORY.md` for each change.
- Keep the repo generic: no company content anywhere (it is meant to become public).

## Keep AI_PROMPT.md in step (standing rule from Anders)

`AI_PROMPT.md` is the prompt Anders copies into Copilot to turn an existing process (screenshot, PDF) into a ProFlow file. It must always match the current version.

- Any change to the file format updates `AI_PROMPT.md` in the same commit. That covers sheets, Boxes or Items columns, template columns, box types, Column values, Next / If no syntax, Note behaviour, settings, limits and layout rules that affect how rows should be filled in. Update the rules and the worked example.
- Every version bump in `proflow.js` also updates the "For ProFlow x.y.z" line at the top of `AI_PROMPT.md`, after checking the prompt still matches.
- Run `python3 tools/check_prompt.py` before committing; it fails when the version, box types or columns no longer match, or when the example is broken.
- After a format change, also draw the prompt's worked example with the engine and check it shows no problems.

"""Builds dist/ProFlow.html: the whole page in one file, for use offline (desktop, SharePoint, e-mail).

Run from anywhere:  python3 tools/build_single.py          (writes the file)
                    python3 tools/build_single.py --check  (fails if the file is out of date)
The scripts are put inline. The page's security policy still allows no other script: each inline script is allowed
by its SHA-256 hash, and nothing may be loaded from other sites. The example, the template and the Copilot prompt are
embedded, so Load the example, Download the template and Copy the prompt work without a web server.
"""
import base64
import hashlib
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "ProFlow.html"


def build():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    prompt = re.search(r"```text\n(.*?)\n```", (ROOT / "AI_PROMPT.md").read_text(encoding="utf-8"), re.S).group(1)
    b64 = lambda p: base64.b64encode((ROOT / p).read_bytes()).decode()
    files = "window.PROFLOW_FILES = " + (
        '{"example": "%s", "complex": "%s", "template": "%s", "prompt": %s};' % (b64("examples/ProFlow_Example.xlsx"), b64("examples/ProFlow_Complex_Example.xlsx"), b64("template/ProFlow_Template.xlsx"), js_string(prompt)))
    scripts = [files] + [(ROOT / n).read_text(encoding="utf-8") for n in ("proflow.js", "editor.js", "app.js")]
    for s in scripts:
        if "</script" in s.lower():
            raise SystemExit("A script contains </script>; it cannot be put inline.")
    hashes = " ".join("'sha256-%s'" % base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode() for s in scripts)
    html = html.replace("script-src 'self'", "script-src " + hashes)
    tags = "\n".join("<script>%s</script>" % s for s in scripts)
    html = re.sub(r'<script src="proflow.js"></script>\s*<script src="editor.js"></script>\s*<script src="app.js"></script>', lambda m: tags, html)
    if "<script src=" in html:
        raise SystemExit("index.html loads a script the build does not know about.")
    return html.replace("<title>ProFlow - process flowcharts in the browser</title>", "<title>ProFlow - process flowcharts in the browser (one file)</title>")


def js_string(s):
    import json
    return json.dumps(s).replace("</", "<\\/")


if __name__ == "__main__":
    html = build()
    if "--check" in sys.argv:
        ok = OUT.exists() and OUT.read_text(encoding="utf-8") == html
        print("dist/ProFlow.html is up to date." if ok else "dist/ProFlow.html is out of date: run python3 tools/build_single.py")
        sys.exit(0 if ok else 1)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print("written", OUT.relative_to(ROOT), f"({len(html) // 1024} KB)")

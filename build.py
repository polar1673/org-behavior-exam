#!/usr/bin/env python3
"""Single-file standalone HTML bundler for the Organizational Behavior Exam Platform.

Uses Python 3 standard library only (zero external packages).
Bundles index.html, styles.css, app.js, data/exam-data.json, and base64-inlined
assets/logo.png into dist/org_behavior_exam.html.
"""

from __future__ import annotations

import base64
import json
import re
import sys
from pathlib import Path


def escape_for_inline_script(js_text: str) -> str:
    """Prevent accidental </script> termination or line-separator issues inside <script>."""
    return (
        re.sub(r"</(script)", r"<\/\1", js_text, flags=re.IGNORECASE)
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def build_single_file(root: Path) -> Path:
    index_path = root / "index.html"
    css_path = root / "styles.css"
    js_path = root / "app.js"
    data_path = root / "data" / "exam-data.json"
    logo_path = root / "assets" / "logo.png"
    out_path = root / "dist" / "org_behavior_exam.html"

    for required in (index_path, css_path, js_path, data_path, logo_path):
        if not required.is_file():
            raise FileNotFoundError(f"Missing required source file: {required}")

    html = index_path.read_text(encoding="utf-8")
    css = css_path.read_text(encoding="utf-8")
    js = js_path.read_text(encoding="utf-8")
    exam_data = json.loads(data_path.read_text(encoding="utf-8"))
    logo_b64 = base64.b64encode(logo_path.read_bytes()).decode("ascii")
    logo_data_uri = f"data:image/png;base64,{logo_b64}"

    # 1. Remove external PWA manifest link for standalone single-file portability
    html = re.sub(
        r'^[ \t]*<link\b[^>]*\brel=["\']manifest["\'][^>]*>\r?\n?',
        "",
        html,
        flags=re.IGNORECASE | re.MULTILINE,
    )

    # 2. Inline styles.css
    safe_css = re.sub(r"</(style)", r"<\/\1", css, flags=re.IGNORECASE)
    css_link_pattern = re.compile(
        r'<link\b[^>]*\bhref=["\']styles\.css["\'][^>]*>',
        flags=re.IGNORECASE,
    )
    if not css_link_pattern.search(html):
        raise ValueError("Could not find <link ... href=\"styles.css\"> in index.html")
    html = css_link_pattern.sub(lambda _: f"<style>\n{safe_css}\n</style>", html, count=1)

    # 3. Inline all HTML references to assets/logo.png as base64 data URI
    html = html.replace('"assets/logo.png"', f'"{logo_data_uri}"')
    html = html.replace("'assets/logo.png'", f"'{logo_data_uri}'")

    # 4. Serialize exam-data.json and inline app.js
    serialized_json = (
        json.dumps(exam_data, ensure_ascii=False, separators=(",", ":"))
        .replace("</", "<\\/")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )
    safe_js = escape_for_inline_script(js)
    inline_bundle_js = (
        f'window.__INLINE_LOGO_SRC__ = "{logo_data_uri}";\n'
        f"window.__INLINE_EXAM_DATA__ = {serialized_json};\n"
        f"{safe_js}"
    )

    script_pattern = re.compile(
        r'<script\b[^>]*\bsrc=["\']app\.js["\'][^>]*>\s*</script>',
        flags=re.IGNORECASE,
    )
    if not script_pattern.search(html):
        raise ValueError("Could not find <script src=\"app.js\" ...></script> in index.html")
    html = script_pattern.sub(lambda _: f"<script>\n{inline_bundle_js}\n</script>", html, count=1)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    return out_path


def main() -> int:
    root = Path(__file__).resolve().parent
    try:
        out_path = build_single_file(root)
    except Exception as exc:
        print(f"[build.py] Build failed: {exc}", file=sys.stderr)
        return 1

    size_kb = out_path.stat().st_size / 1024.0
    print(f"[build.py] Generated {out_path.relative_to(root)} ({size_kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

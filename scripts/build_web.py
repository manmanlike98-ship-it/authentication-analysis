"""Build a standalone browser game from the current web sources."""
import argparse
import base64
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "src" / "web"


def inline_png_uri(path: Path) -> str:
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--mobile", action="store_true", help="Build the phone browser entry point")
    target.add_argument("--boss", action="store_true", help="Start at the campaign boss for playtesting")
    args = parser.parse_args()

    html = (WEB / "index.html").read_text(encoding="utf-8")
    css = (WEB / "styles" / "ui.css").read_text(encoding="utf-8")
    lobby = base64.b64encode((WEB / "lobby-mech.jpg").read_bytes()).decode("ascii")
    css = css.replace("../lobby-mech.jpg", "data:image/jpeg;base64," + lobby)
    code = (WEB / "js" / "app.bundle.js").read_text(encoding="utf-8")
    code = re.sub(r"</script", lambda _: r"<\/script", code, flags=re.IGNORECASE)

    # Inline icons as Base64 Data URIs so standalone HTML has zero external requests (works offline / file://)
    icon_192_uri = inline_png_uri(WEB / "icon-192.png")
    favicon_uri = inline_png_uri(WEB / "favicon.png")
    code = code.replace("./icon-192.png", icon_192_uri).replace("./favicon.png", favicon_uri)
    html = html.replace("./icon-192.png", icon_192_uri).replace("./favicon.png", favicon_uri)
    html = re.sub(r'\s*<link rel="icon" href="\./favicon\.ico"[^>]*>\s*', "\n", html)

    replacements = {
        '<link rel="stylesheet" href="./styles/ui.css">': f"<style>{css}</style>",
        '<script src="./js/app.bundle.js"></script>': f"<script>{code}</script>",
    }
    for source, inline in replacements.items():
        if html.count(source) != 1:
            raise ValueError(f"Expected one asset reference: {source}")
        html = html.replace(source, inline)
    release_dir = ROOT / "releases" / "web"
    release_dir.mkdir(parents=True, exist_ok=True)
    vista = (WEB / "vista.html").read_text(encoding="utf-8")
    styles = (WEB / "styles/vista.css").read_text(encoding="utf-8")
    engine = (WEB / "js/vista.bundle.js").read_text(encoding="utf-8")
    vista = vista.replace('./index.html', './zero-breach.html')
    vista = vista.replace('./icon-192.png', icon_192_uri).replace('./favicon.png', favicon_uri)
    vista = vista.replace('<link rel="stylesheet" href="./styles/vista.css">', f"<style>{styles}</style>")
    vista = vista.replace('<script src="./js/vista.bundle.js"></script>', '<script>' + engine + '</script>')
    (release_dir / "vista.html").write_text(vista, encoding="utf-8")
    if args.mobile:
        html = html.replace('./vista.html', '../vista.html')
    if args.boss:
        # file:// shortcuts cannot reliably pass URL parameters on every desktop.
        entry = "new URLSearchParams(location.search)"
        if html.count(entry) != 1:
            raise ValueError("Expected one game launch parameter parser")
        html = html.replace(entry, "new URLSearchParams(location.search||'?stage3=1&bossnow=1&autostart=1')")
        html = html.replace("<title>零点突击 · ZERO BREACH</title>", "<title>零点突击 · 闩卫实战</title>")
        out = release_dir / "zero-breach-boss.html"
        out_named = None
    elif args.mobile:
        html = html.replace("<title>零点突击 · ZERO BREACH</title>", "<title>零点突击 · 手机单文件版</title>")
        out = release_dir / "mobile" / "index.html"
        out_named = release_dir / "零点突击-手机单文件版.html"
    else:
        out = release_dir / "zero-breach.html"
        out_named = None
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(out)
    if out_named is not None:
        out_named.write_text(html.replace("../vista.html", "./vista.html"), encoding="utf-8")
        print(out_named)


if __name__ == "__main__":
    main()

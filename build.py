"""Bundle the offline web app and a rebuildable source archive."""

import base64
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
OUT = ROOT / "out"

# The modules share a browser script scope. Keep dependencies before users
# and boot the UI only after the data, scene and event handlers are loaded.
SCRIPTS = (
    "ui/locale.js",
    "data/model.js",
    "ui/settings.js",
    "scene/galaxy.js",
    "scene/optics.js",
    "scene/render.js",
    "ui/ui.js",
    "ui/views.js",
    "data/import.js",
    "ui/workspace.js",
    "data/actions.js",
    "data/audit.js",
    "scene/atlas.js",
    "main.js",
)


def read(path):
    return path.read_text(encoding="utf-8")


def fonts():
    for code, ranges in (("cyrillic", "U+0400-052F"), ("latin", "U+0000-03FF,U+1E00-FFFF")):
        path = WEB / "fonts" / f"inter-{code}-wght-normal.woff2"
        data = base64.b64encode(path.read_bytes()).decode("ascii")
        yield (
            "@font-face{font-family:Inter;src:url(data:font/woff2;base64,"
            + data
            + ') format("woff2");font-weight:100 900;unicode-range:'
            + ranges
            + ";}"
        )


def browser_page():
    css = read(WEB / "styles/style.css").replace("/*FONT*/", "".join(fonts()))
    css += read(WEB / "styles/workspace.css")
    js = "\n".join(read(WEB / script) for script in SCRIPTS)
    js = re.sub(
        r"/\*glsl:([a-z_]+\.(?:vert|frag))\*/",
        lambda match: read(ROOT / "shaders" / match[1]),
        js,
    )
    if "/*glsl:" in js:
        raise ValueError("Unresolved GLSL reference")
    return (
        read(WEB / "page.html")
        .replace("/*CSS*/", css)
        .replace("/*JS*/", js)
        .replace("</head>", "<!--" + read(WEB / "fonts/LICENSE") + "--></head>")
    )


def source_files():
    # Keep compiler output, logs, local configuration and scans out of the ZIP.
    for name in (".gitignore", ".mailmap", "README.md", "README.ru.md", "build.py"):
        yield ROOT / name
    for folder, patterns in {
        "web": ("*.js", "*.css", "*.html", "*.woff2", "LICENSE"),
        "shaders": ("*.vert", "*.frag"),
        "tools": ("*.py",),
        "tests": ("*.py", "*.js", "*.md"),
        "docs": ("*.jpg", "*.md"),
    }.items():
        for pattern in patterns:
            yield from sorted((ROOT / folder).rglob(pattern))
    yield from sorted((ROOT / "windows/src").rglob("*.rs"))
    for folder in ("", "bridge", "assets", "examples"):
        for path in sorted((ROOT / "windows" / folder).iterdir()):
            if path.is_file() and path.suffix in {
                ".toml", ".lock", ".rs", ".js", ".ico", ".svg", ".txt", ".py", ".md"
            }:
                yield path


def main():
    OUT.mkdir(exist_ok=True)
    index = OUT / "index.html"
    index.write_bytes(browser_page().encode("utf-8"))
    with zipfile.ZipFile(OUT / "Orbit.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(index, "Orbit/Orbit.html")
        for path in source_files():
            archive.write(path, "Orbit/" + path.relative_to(ROOT).as_posix())


if __name__ == "__main__":
    main()

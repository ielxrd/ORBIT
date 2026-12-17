from pathlib import Path
import base64, zipfile

base = Path(__file__).parent


def read(n):
    return (base / n).read_text(encoding="utf-8")


fonts = ""
for code in ["cyrillic", "latin"]:
    data = base64.b64encode(
        (base / "assets" / f"inter-{code}-wght-normal.woff2").read_bytes()
    ).decode()
    fonts += (
        "@font-face{font-family:Inter;src:url(data:font/woff2;base64,"
        + data
        + ') format("woff2");font-weight:100 900;'
        + (
            "unicode-range:U+0400-052F;"
            if code == "cyrillic"
            else "unicode-range:U+0000-03FF,U+1E00-FFFF;"
        )
        + "}"
    )
css = read("style.css").replace("/*FONT*/", fonts) + read("workspace.css")
js = "\n".join(
    read(x + ".js") for x in "locale model settings galaxy optics render ui views import workspace actions audit atlas main".split()
)
js = js.replace("/*shader*/", read("lens.frag")).replace(
    "/*surface*/", read("body.frag")
)
js=js.replace("/*attractor_vs*/",read("attractor.vert")).replace("/*attractor_fs*/",read("attractor.frag"))
page = (
    read("page.html")
    .replace("/*CSS*/", css)
    .replace("/*JS*/", js)
    .replace("</head>", "<!--" + read("assets/LICENSE") + "--></head>")
)
out = base / "out"
out.mkdir(exist_ok=True)
(out / "index.html").write_text(page, encoding="utf-8")
with zipfile.ZipFile(out / "Orbit.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.write(out / "index.html", "Orbit/Orbit.html")
    for f in [*base.glob("*"), *(base / "assets").glob("*"), *(base / "docs").glob("*.jpg")]:
        if f.is_file() and f.name != "Orbit.html" and (f.parent != base or f.name == ".gitignore" or f.suffix in [".md", ".js", ".css", ".py", ".frag", ".vert", ".html"]):
            z.write(f, "Orbit/" + str(f.relative_to(base)))

    windows = base / "windows"
    for folder in (windows, windows / "src", windows / "examples"):
        for f in sorted(folder.glob("*")):
            if f.is_file() and f.suffix in [
                ".toml",
                ".lock",
                ".rs",
                ".js",
                ".ico",
                ".svg",
                ".txt",
                ".py",
                ".md",
            ]:
                z.write(f, "Orbit/" + f.relative_to(base).as_posix())

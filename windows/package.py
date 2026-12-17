"""Package an x86_64-pc-windows-gnu release with its matching WebView2 loader."""

from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

base = Path(__file__).resolve().parent
release = base / "target/x86_64-pc-windows-gnu/release"
out = base.parent / "out"
out.mkdir(exist_ok=True)
destination = out / "Orbit-Windows-x64.zip"
loader_hash = "8427b1fc58ec707813e5c0a51eb5d69397bb333250a7b891be4d3b123f1e0f1c"
loader = next(
    (
        p
        for p in release.glob("build/webview2-com-sys-*/out/x64/WebView2Loader.dll")
        if sha256(p.read_bytes()).hexdigest() == loader_hash
    ),
    None,
)
if loader is None:
    raise SystemExit(
        "Matching WebView2Loader.dll missing. Build the locked GNU release first."
    )
with ZipFile(destination, "w", ZIP_DEFLATED, compresslevel=9) as archive:
    for binary in [release / "ORBIT.exe", loader]:
        archive.write(binary, "Orbit/" + binary.name)
    for name in ("README.md", "README.ru.md", "tests/README.md"):
        archive.write(base.parent / name, "Orbit/" + name)
    for image in sorted((base.parent / "docs").glob("*.jpg")):
        archive.write(image, "Orbit/docs/" + image.name)
    archive.write(base.parent / "web/fonts/LICENSE", "Orbit/web/fonts/LICENSE")
    archive.write(out / "index.html", "Orbit/Orbit.html")
    archive.writestr(
        "Orbit/ORBIT-Safe.cmd", '@echo off\r\nstart "" "%~dp0ORBIT.exe" --safe\r\n'
    )
    archive.writestr(
        "Orbit/ORBIT-WebGL.cmd", '@echo off\r\nstart "" "%~dp0ORBIT.exe" --webgl\r\n'
    )
    archive.write(base / "THIRD_PARTY.txt", "Orbit/windows/THIRD_PARTY.txt")
    for name in ["START.txt", "THIRD_PARTY.txt"]:
        txt = (base / name).read_text(encoding="utf-8-sig")
        archive.writestr("Orbit/" + name, txt.replace("\n", "\r\n").encode("utf-8-sig"))
print(destination, sha256(destination.read_bytes()).hexdigest())

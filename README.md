# ORBIT

<p align="center">
  <img src="docs/drives.jpg" alt="ORBIT shows two drives as black holes surrounded by stars and folders" width="100%">
</p>

<p align="center">
  <strong>A disk space explorer for Windows by <a href="https://github.com/ielxrd">IELXRD</a></strong><br>
  Rust · OpenGL · Windows 10/11 x64 · English / Русский
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/ielxrd/ORBIT/downloads/v2.0.6/ORBIT-2.0.6-Windows-x64.zip"><strong>Download for Windows</strong></a> &nbsp; · &nbsp;
  <a href="README.ru.md">Руководство на русском</a> &nbsp; · &nbsp;
  <a href="https://github.com/ielxrd/ORBIT/releases/tag/v2.0.6">Release notes &amp; checksums</a>
</p>

ORBIT turns drives into black holes, folders into constellations and files into stars. Fly to a folder, switch to a treemap to compare sizes, then open the same folder in Explorer to inspect its contents.

## Quick start

1. Download the Windows ZIP and extract the **entire folder**. Keep `WebView2Loader.dll` next to `ORBIT.exe`.
2. Run `ORBIT.exe`. ORBIT discovers local drives and starts scanning automatically. Select **All drives** to see how the systems fit together.
3. To switch from Russian, choose? → Настройки графики и дисков → Язык / Language → English → Применить. ORBIT remembers the language on this computer.

The portable build is unsigned. It needs the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) and a driver with OpenGL 3.3 support for native 3D. Use `ORBIT-WebGL.cmd` to try the alternate renderer or `ORBIT-Safe.cmd` to start without 3D.

## Four views of the same files

| [Galaxy](docs/galaxy.jpg) | [Treemap](docs/treemap.jpg) |
| --- | --- |
| [![One drive and its folders](docs/galaxy.jpg)](docs/galaxy.jpg) | [![Size-weighted rectangles colored by type](docs/treemap.jpg)](docs/treemap.jpg) |
| Follow a folder through space. Switch between black holes and [spiral galaxies](docs/spirals.jpg). | Compare sizes by area. Click a file type to highlight it, or double-click a folder to go deeper. |
| **[Explorer](docs/explorer.jpg)** | **[Analysis](docs/analysis.jpg)** |
| [![Explorer showing folder sizes and dates](docs/explorer.jpg)](docs/explorer.jpg) | [![Results filtered by age and size](docs/analysis.jpg)](docs/analysis.jpg) |
| Open tabs, pin folders, copy paths and manage files on verified local volumes. | Find large or old items, verify possible duplicates and compare a saved snapshot with the current tree. |

Screenshots use synthetic test data. The application opens your own sources. The browser edition opens a source picker for a local folder, a public GitHub repository, a WizTree CSV or an ORBIT JSON snapshot. Browser maps are read-only.

## Controls

| Gesture | Action |
| --- | --- |
| Left drag / right drag | Rotate / pan |
| Wheel / click a label | Zoom at the pointer / fly to an item |
| **1** to **4** | Galaxy, Treemap, Explorer, Analysis |
| **H** / **F** | Hide the interface / toggle full screen |
| **H**, **Esc** or double-click | Leave clean view |
| **Space** / **R** | Pause or resume / reset the camera |
| **Ctrl+K** / **F5** in Explorer | Search / rescan |

[![Two systems in clean view, with a distant gold particle cloud](docs/sky.jpg)](docs/sky.jpg)

Choose **? → Graphics and drive settings** to adjust the star field, Great Attractor, drive colors, resolution and frame cap. Minimizing the window stops new frame submissions and hides the WebView2 surface. A frame already on the GPU may finish. Scanning continues. Restoring the window preserves the camera and pause state.

## Before moving files

ORBIT reads metadata locally and skips inaccessible entries and reparse points. Logical file sizes may differ from physical disk usage. Access dates can be unreliable. Equal file sizes only identify candidates for a byte-by-byte check. **Review the full path and contents before confirming a file operation.** Moving a folder includes its unscanned children. Cancel any Windows prompt for permanent deletion if you intend to use the Recycle Bin.

The optional local cache in `%LOCALAPPDATA%\ORBIT\Maps-v2` and exported snapshots contain file names and paths. Keep them private. Choosing a GitHub repository requests its public file tree directly from GitHub.

## Repository layout

| Directory | Contents |
| --- | --- |
| `web/` | Shared HTML shell and startup code. Interface and translations in `ui/`, file operations in `data/`, camera and WebGL in `scene/`, styling in `styles/` and `fonts/`. |
| `shaders/` | GLSL vertex and fragment shaders shared by Rust and WebGL. |
| `windows/src/` | Rust renderer in `engine/`, indexing and file monitoring in `scanner/`, Win32 and WebView2 host in `win/`. |
| `windows/bridge/` | Messages and shared graphics buffers between the interface and the native host. |
| `windows/assets/`, `windows/examples/` | Application icons and standalone Rust programs for testing. |
| `tests/` | Browser, Windows and graphics checks in `web/`, `windows/` and `graphics/`. Synthetic inputs stay in `fixtures/`. |
| `tools/` | Standalone snapshot scanner. Run `python tools/scan.py --lang en` to choose a folder. |
| `docs/` | Screenshots for the English and Russian guides. |

## Build from source

Use Python 3, Rust 1.90 or later, the Windows SDK and Visual Studio C++ Build Tools for x64. From the repository root in PowerShell, run

```powershell
python build.py
cd windows
cargo test --locked
cargo build --locked --release
.\target\release\ORBIT.exe
```

The first step creates the offline browser edition at `out/index.html` and a rebuildable source archive at `out/Orbit.zip`. Run it again after changing the interface or shaders. The MSVC build links the WebView2 loader statically. The distributed GNU build includes the loader DLL.

The Rust host handles Win32 events, disk scanning, file operations and the OpenGL render thread. WebView2 handles the interface, camera and hit testing. The same shaders also run in WebGL 2. A single black hole uses a Schwarzschild lookup table. Multiple systems use a bounded thin-lens approximation for the distant sky. The scene illustrates storage structure and does not model a physical merger.

See [testing and architecture](README.ru.md#сборка-и-проверка) and [third-party notices](windows/THIRD_PARTY.txt). Inter font licensing is in [web/fonts/LICENSE](web/fonts/LICENSE).

### Tests

Run the following commands at the repository root. The browser scripts require Playwright for Python and Chromium. Set `CHROMIUM` to your browser executable if necessary.

```sh
python build.py
python tests/web/test_orbit.py
python tests/web/test_hud.py
cargo test --locked --manifest-path windows/Cargo.toml
```

See [the test guide](tests/README.md) for the full suite and the build required for each group.

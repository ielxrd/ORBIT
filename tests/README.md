# ORBIT tests

Run scripts individually from the repository root after `python build.py`. They execute on startup. Browser tests use Python Playwright and a Chromium executable. Set the `CHROMIUM` environment variable if the browser is outside `/usr/bin/chromium`.

## Browser and scanner

```sh
python tests/web/test_orbit.py
python tests/web/test_workspace.py
python tests/web/test_hud.py
python tests/web/test_patches.py
cargo test --locked --manifest-path windows/Cargo.toml
cargo build --locked --manifest-path windows/Cargo.toml --example stream
python tests/windows/test_desktop.py
```

The browser tests load synthetic drives from `tests/fixtures/disks.js`. The desktop integration test scans a temporary folder with the Rust stream example. The scanner tests can run on Linux.

## Windows host

Build the Windows GNU target first. The scripts read the release executable and exercise its embedded page through a simulated WebView2 bridge in Chromium.

```sh
cargo build --locked --manifest-path windows/Cargo.toml --release --target x86_64-pc-windows-gnu
python tests/windows/test_boot.py
python tests/windows/test_devices.py
python tests/windows/test_labels.py
python tests/windows/test_language_and_visibility.py
```

## Native renderer

On Linux with EGL and Mesa, run the following commands. The last test also needs the Windows GNU release above.

```sh
cargo build --locked --manifest-path windows/Cargo.toml --release --example render
python tests/graphics/test_depth.py
python tests/graphics/test_light.py
python tests/graphics/test_lensing.py
python tests/graphics/test_engine.py
```

The tests read pixels from the Rust renderer. Verify native Win32 window events, WGL driver behavior and system dialogs on a Windows machine before releasing.

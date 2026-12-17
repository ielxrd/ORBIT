use std::{env, fs, path::PathBuf};
fn main() {
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    println!("cargo:rerun-if-changed=../out/index.html");
    println!("cargo:rerun-if-changed=../Orbit.html");
    println!("cargo:rerun-if-changed=desktop.js");
    println!("cargo:rerun-if-changed=orbit.ico");
    println!("cargo:rerun-if-changed=../render.js");
    let source = fs::read_to_string("../render.js").unwrap();
    for var in ["quad", "combine", "dataVertex", "sparkle", "edges"] {
        let token = format!("const {var} = `");
        let body = source
            .split_once(&token)
            .expect("Missing GLSL source")
            .1
            .split_once('`')
            .unwrap()
            .0;
        fs::write(dir.join(var), body).unwrap();
    }
    let html = fs::read_to_string("../out/index.html")
        .or_else(|_| fs::read_to_string("../Orbit.html"))
        .expect("Run python build.py in the Orbit folder first");
    println!("cargo:rerun-if-changed=gpu.js");
    let entry =
        fs::read_to_string("gpu.js").unwrap() + "\n" + &fs::read_to_string("desktop.js").unwrap();
    let ui=html.replace("<head>",r#"<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src https://api.github.com; base-uri 'none'; form-action 'none'">"#)

        .replace("<body>",r#"<body><script>
window.addEventListener("error", function onBootError(e) {
  window.chrome.webview.postMessage({action:"startup-error",line:e.lineno||0});
}, {once:true});
</script>"#)
        .replace("Данные хранятся в этой вкладке.", "Данные хранятся в памяти приложения.")
        .replace("Data stays in this tab.", "Data stays in app memory.")
        .replace("</script></body>",&format!("\n{entry}\n</script></body>"));
    fs::write(dir.join("app.html"), ui).unwrap();
    if env::var("TARGET").unwrap() == "x86_64-pc-windows-gnu" {
        let obj = dir.join("icon.o");
        if std::path::Path::new("orbit.ico").exists() {
            let resource = dir.join("icon.rc");
            fs::write(&resource, "1 ICON \"orbit.ico\"\n").unwrap();
            let status = std::process::Command::new("x86_64-w64-mingw32-windres")
                .arg(resource)
                .arg(&obj)
                .status()
                .unwrap();
            assert!(status.success());
            println!("cargo:rustc-link-arg-bin=ORBIT={}", obj.display());
        }
    }
}

#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
mod win;

#[cfg(windows)]
fn main() {
    win::launch();
}

#[cfg(not(windows))]
fn main() {
    eprintln!("ORBIT Desktop requires Windows. To test the scanner, use cargo test.");
}

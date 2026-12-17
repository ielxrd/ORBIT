use std::{path::Path, sync::atomic::AtomicBool};
fn main() -> std::io::Result<()> {
    let dir = std::env::args().nth(1).expect("Pass a directory");
    orbit_desktop::scan(
        Path::new(&dir),
        1,
        None,
        &AtomicBool::new(false),
        |packet| {
            println!("{packet}");
            true
        },
    )
}

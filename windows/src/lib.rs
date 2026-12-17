//! Shared rendering and file-indexing components for ORBIT.
pub mod engine;
mod scanner;

// Keep the API used by the desktop host and the standalone examples.
pub use scanner::{check_name, identical, live, resolve, scan};

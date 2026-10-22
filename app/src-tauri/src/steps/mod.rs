//! One module per step of a job, in the order they run. Each step is tested on its own,
//! with stand-in tools where it runs a program.

pub mod audio;
pub mod cookies_txt;
pub mod download;
pub mod save;
pub mod session;
pub mod transcribe;

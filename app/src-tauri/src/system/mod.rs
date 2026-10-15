//! What the steps need from the computer: running a tool with Cancel, finding the bundled
//! tools and the speech models, downloading the models on first run, and the private work
//! folder (with keeping the computer awake while a job runs).

pub mod fetch;
pub mod http;
pub mod install;
pub mod models;
pub mod process;
pub mod tools;
pub mod work;

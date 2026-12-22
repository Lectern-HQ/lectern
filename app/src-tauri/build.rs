//! Tauri's build steps. On Windows the app manifest, which asks for Common Controls v6
//! (the dialogs need it), is linked into every program, the test programs too: Tauri's own
//! step adds it to the app alone, and a test program without it fails to start
//! (STATUS_ENTRYPOINT_NOT_FOUND).

/// The manifest, next to this file.
const WINDOWS_MANIFEST: &str = "windows-app-manifest.xml";

/// Runs Tauri's build steps, with the manifest linked as said above when building for Windows.
fn main() {
    let windows = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if !windows {
        tauri_build::build();
        return;
    }
    let attributes = tauri_build::Attributes::new()
        .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
    tauri_build::try_build(attributes).expect("Tauri's build steps failed");
    let dir = std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets CARGO_MANIFEST_DIR");
    let manifest = std::path::Path::new(&dir).join(WINDOWS_MANIFEST);
    println!("cargo:rerun-if-changed={WINDOWS_MANIFEST}");
    println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
    println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
}

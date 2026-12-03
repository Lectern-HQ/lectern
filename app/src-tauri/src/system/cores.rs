//! How many physical processor cores the computer has, for whisper.cpp's thread count
//! (steps/transcribe.rs `threads`, docs/decisions/0011-windows-transcription-speed.md).
//!
//! `std::thread::available_parallelism` counts logical processors, two per core on most
//! Intel and AMD laptops, and whisper.cpp gains nothing from the second thread of a core.
//! So Windows asks the system for its cores. macOS answers `None`: there Metal does the
//! work and whisper.cpp keeps its own thread count.

/// The physical cores Windows reports for the processor group the app runs in (all of
/// them below 64 logical processors), or `None` if it does not say.
#[cfg(windows)]
pub fn physical() -> Option<usize> {
    use windows_sys::Win32::System::SystemInformation::{
        GetLogicalProcessorInformation, RelationProcessorCore, SYSTEM_LOGICAL_PROCESSOR_INFORMATION,
    };
    let entry = size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION>();
    let mut bytes = 0u32;
    // SAFETY: with no list, the call only writes the size it needs into `bytes`.
    unsafe { GetLogicalProcessorInformation(std::ptr::null_mut(), &mut bytes) };
    let mut entries = vec![SYSTEM_LOGICAL_PROCESSOR_INFORMATION::default(); bytes as usize / entry];
    // SAFETY: `entries` has room for `bytes` bytes, the size the first call asked for.
    if unsafe { GetLogicalProcessorInformation(entries.as_mut_ptr(), &mut bytes) } == 0 {
        return None;
    }
    let written = (bytes as usize / entry).min(entries.len());
    let cores = entries[..written]
        .iter()
        .filter(|e| e.Relationship == RelationProcessorCore)
        .count();
    (cores > 0).then_some(cores)
}

/// `None` outside Windows: whisper.cpp keeps its own thread count there.
#[cfg(not(windows))]
pub fn physical() -> Option<usize> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn windows_counts_at_least_one_core_and_no_more_than_its_processors() {
        let cores = physical().unwrap();
        let logical = std::thread::available_parallelism().unwrap().get();
        assert!((1..=logical).contains(&cores), "{cores} of {logical}");
    }

    #[cfg(not(windows))]
    #[test]
    fn other_systems_leave_the_count_to_whisper() {
        assert_eq!(physical(), None);
    }
}

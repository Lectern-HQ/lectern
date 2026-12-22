//! Starting a tool at a lower priority, so other apps stay responsive while a lecture is
//! transcribed. Alone on the computer, the tool still gets the whole processor.

use std::process::Command;

/// The priority every tool runs at, as a Unix nice value: 0 is normal, 19 the lowest.
#[cfg(unix)]
pub const TOOL_NICE: i32 = 10;

/// Makes `command` start its program at [`TOOL_NICE`], or lower if Lectern itself already
/// runs lower: a tool never gets more priority than the app.
#[cfg(unix)]
pub fn lower(command: &mut Command) -> &mut Command {
    use rustix::process::{getpriority_process, setpriority_process};
    use std::os::unix::process::CommandExt;
    // SAFETY: the closure runs in the new process between fork and exec, where only
    // async-signal-safe calls are allowed. It makes two system calls and nothing else: no
    // memory is allocated and no lock is taken.
    unsafe {
        command.pre_exec(|| {
            let now = getpriority_process(None)?;
            setpriority_process(None, now.max(TOOL_NICE))?;
            Ok(())
        })
    }
}

/// Windows support comes with the Windows build; until then a tool runs at normal priority.
#[cfg(not(unix))]
pub fn lower(command: &mut Command) -> &mut Command {
    command
}

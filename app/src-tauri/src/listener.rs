//! A channel the window opens once so Rust can tell it things on its own: files dragged
//! onto it, or that the user wants to quit while work runs. The one way Rust holds and uses
//! such a channel.

use std::sync::Mutex;

use tauri::ipc::{Channel, IpcResponse};

use crate::system::lock::lock;

/// The window's channel for one kind of event, once it listens.
pub struct Listener<T: IpcResponse>(Mutex<Option<Channel<T>>>);

impl<T: IpcResponse> Default for Listener<T> {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}

impl<T: IpcResponse> Listener<T> {
    /// Starts sending events to `channel` (the window calls this once).
    pub fn watch(&self, channel: Channel<T>) {
        *lock(&self.0) = Some(channel);
    }

    /// Sends `event` to the window. False when no window listens or it is gone.
    pub fn send(&self, event: T) -> bool {
        lock(&self.0)
            .as_ref()
            .is_some_and(|c| c.send(event).is_ok())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn events_reach_the_window_only_once_it_listens() {
        let listener = Listener::<u32>::default();
        assert!(!listener.send(1));
        let got = Arc::new(Mutex::new(Vec::new()));
        let sink = got.clone();
        listener.watch(Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(json) = body {
                sink.lock().unwrap().push(json);
            }
            Ok(())
        }));
        assert!(listener.send(2));
        assert_eq!(*got.lock().unwrap(), ["2"]);
    }
}

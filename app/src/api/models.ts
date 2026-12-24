/** The calls for the speech models. */

import { invoke } from "@tauri-apps/api/core";

import type { JobFailure } from "../job/failures";
import { invokeStreaming } from "./streaming";

/** Whether the speech models are installed (`ModelStatus` in `commands/models.rs`). */
export interface ModelStatus {
  /** Whether to welcome the user before the download: the app was never used here. */
  welcome: boolean;
  /** Whether every model is in place. */
  installed: boolean;
  /** Bytes still to download; an interrupted download counts what it already has. */
  downloadBytes: number;
  /** Bytes an interrupted download left, which the next one goes on from. */
  partBytes: number;
  /** Bytes of all the models, installed or not. */
  totalBytes: number;
  /** Free space on the disk that holds the models, or null when the system does not say. */
  freeBytes: number | null;
  /** Why missing models are not downloaded on this computer, which could not run them, or null. */
  refusal: JobFailure | null;
}

/** How far a download is (the speech models or an update), in bytes. */
export interface ModelProgress {
  /** Bytes present so far. */
  done: number;
  /** Bytes in all. */
  total: number;
  /** About how many minutes the download has left, once Rust can tell. */
  minutesLeft: number | null;
}

/** Whether the speech models are installed, and the download's size if not. */
export function modelStatus(): Promise<ModelStatus> {
  return invoke<ModelStatus>("model_status");
}

/**
 * Downloads the missing speech models; `onProgress` receives the progress. Resolves to
 * Rust's new status; rejects with a failure. `cancelJob` stops it and keeps what was
 * downloaded, so the next call resumes.
 */
export function installModels(onProgress: (progress: ModelProgress) => void): Promise<ModelStatus> {
  return invokeStreaming<ModelStatus, ModelProgress>("install_models", {}, "onProgress", onProgress);
}

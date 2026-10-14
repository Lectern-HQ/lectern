import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({ getName: vi.fn(), getVersion: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => app);

import { useAppInfo } from "../src/hooks/useAppInfo";

describe("the app's name and version", () => {
  it("come from the Rust side", async () => {
    app.getName.mockResolvedValue("Lectern");
    app.getVersion.mockResolvedValue("0.1.0");
    const { result } = renderHook(() => useAppInfo());
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toEqual({ name: "Lectern", version: "0.1.0" }));
  });

  it("are null in a plain browser, outside the app", async () => {
    app.getName.mockRejectedValue(new Error("no Tauri"));
    app.getVersion.mockRejectedValue(new Error("no Tauri"));
    const { result } = renderHook(() => useAppInfo());
    await waitFor(() => expect(result.current).toBeNull());
  });
});

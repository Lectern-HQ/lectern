import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { BrowserList } from "../src/components/BrowserList";

afterEach(cleanup);

it("says the user logs in inside Lectern under a browser that keeps its login to itself", () => {
  const chrome = { id: "chrome", name: "Chrome", keychain: false, fullDiskAccess: false, inside: true };
  render(<BrowserList legend="Browser" browsers={[chrome]} picked="" onPick={() => undefined} />);
  expect(screen.getByRole("radio", { name: /^Chrome.*inside Lectern/ })).toBeTruthy();
});

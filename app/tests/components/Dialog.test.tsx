import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dialog, type DialogAction } from "../../src/components/Dialog";

afterEach(cleanup);

const TWO: readonly DialogAction[] = [
  { label: "Keep", onClick: () => undefined },
  { label: "Delete", tone: "danger", onClick: () => undefined },
];

/** A page with a button that opens the dialog, which closes on Keep and Escape. */
function Page({ actions = TWO }: { actions?: readonly DialogAction[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Ask</button>
      {open && (
        <Dialog title="Delete it?" actions={actions} onClose={() => setOpen(false)}>
          It cannot be undone.
        </Dialog>
      )}
    </>
  );
}

/** Opens the page's dialog, from its button with the focus on it. */
function ask(actions?: readonly DialogAction[]) {
  render(<Page actions={actions} />);
  const opener = screen.getByRole("button", { name: "Ask" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

const focused = () => document.activeElement?.textContent;
const press = (key: string, shiftKey = false) => fireEvent.keyDown(document, { key, shiftKey });

describe("Dialog", () => {
  it("is named by its title, explained by its text, and starts on the safe button", () => {
    ask();
    const dialog = screen.getByRole("alertdialog", { name: "Delete it?", description: "It cannot be undone." });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(focused()).toBe("Keep");
  });

  it("starts on the primary button when there is one", () => {
    ask([{ label: "Cancel", onClick: () => undefined }, { label: "Activate", tone: "primary", onClick: () => undefined }]);
    expect(focused()).toBe("Activate");
  });

  it("keeps Tab inside, both ways", () => {
    ask();
    press("Tab");
    expect(focused()).toBe("Delete");
    press("Tab");
    expect(focused()).toBe("Keep");
    press("Tab", true);
    expect(focused()).toBe("Delete");
    screen.getByRole("button", { name: "Ask" }).focus();
    press("Tab");
    expect(focused()).toBe("Keep");
  });

  it("closes on Escape and gives the focus back", () => {
    const opener = ask();
    press("Escape");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("holds three buttons, wider, and calls the one clicked", () => {
    const next = vi.fn();
    ask([...TWO.slice(0, 1), { label: "Stop this one", onClick: next }, TWO[1]]);
    expect(screen.getByRole("alertdialog").className).toContain("dialog-wide");
    fireEvent.click(screen.getByRole("button", { name: "Stop this one" }));
    expect(next).toHaveBeenCalledOnce();
  });

  it("leaves the keys to the dialog on top", () => {
    const under = vi.fn();
    const over = vi.fn();
    render(
      <>
        <Dialog title="Under" actions={TWO} onClose={under}>
          One
        </Dialog>
        <Dialog title="Over" actions={TWO} onClose={over}>
          Two
        </Dialog>
      </>,
    );
    press("Escape");
    expect(over).toHaveBeenCalledOnce();
    expect(under).not.toHaveBeenCalled();
  });
});

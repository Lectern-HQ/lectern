import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IconButton } from "../../src/components/IconButton";
import { Menu } from "../../src/components/Menu";

const onOpen = vi.fn();
const onDelete = vi.fn();

beforeEach(() => {
  render(
    <>
      <Menu
        label="Lecture 7"
        button={(props) => <IconButton {...props} icon="more" label="More for Lecture 7" />}
        items={[
          { label: "Open", hint: ".txt", onSelect: onOpen },
          { label: "Rename", onSelect: () => undefined },
          { label: "Delete", danger: true, onSelect: onDelete },
        ]}
      />
      <p>Elsewhere</p>
    </>,
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const opener = () => screen.getByRole("button", { name: "More for Lecture 7" });
const focused = () => document.activeElement?.textContent;
/** Presses `key` where the focus is. */
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

describe("Menu", () => {
  it("opens under its button with the first line focused, and says so", () => {
    expect(opener().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(opener());
    expect(screen.getByRole("menu", { name: "Lecture 7" })).toBeTruthy();
    expect(opener().getAttribute("aria-expanded")).toBe("true");
    expect(focused()).toBe("Open.txt");
    expect(screen.getByRole("menuitem", { name: "Delete" }).className).toContain("menu-bad");
  });

  it("moves with the arrows, Home and End, going round", () => {
    fireEvent.click(opener());
    press("ArrowDown");
    expect(focused()).toBe("Rename");
    press("End");
    expect(focused()).toBe("Delete");
    press("ArrowDown");
    expect(focused()).toBe("Open.txt");
    press("ArrowUp");
    expect(focused()).toBe("Delete");
    press("Home");
    expect(focused()).toBe("Open.txt");
    press("a");
    expect(focused()).toBe("Open.txt");
  });

  it("closes and gives the focus back before the picked line acts", () => {
    onDelete.mockImplementation(() => {
      expect(document.activeElement).toBe(opener());
    });
    fireEvent.click(opener());
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on Escape with the focus back on its button", () => {
    fireEvent.click(opener());
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it.each([
    ["Tab", () => press("Tab")],
    ["a press elsewhere", () => fireEvent.pointerDown(screen.getByText("Elsewhere"))],
    ["its button", () => fireEvent.click(opener())],
  ])("closes on %s", (_how, close) => {
    fireEvent.click(opener());
    fireEvent.pointerDown(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeTruthy();
    close();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();
  });
});

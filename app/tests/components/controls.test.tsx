import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "../../src/components/Button";
import { Checkbox } from "../../src/components/Checkbox";
import { IconButton } from "../../src/components/IconButton";
import { Select } from "../../src/components/Select";
import { SettingGroup, SettingRow } from "../../src/components/SettingRow";
import { Switch } from "../../src/components/Switch";
import { TextField } from "../../src/components/TextField";

afterEach(cleanup);

describe("Button", () => {
  it("is an outline button that never submits, unless told otherwise", () => {
    render(
      <>
        <Button>Plain</Button>
        <Button tone="primary" large type="submit" className="mine">
          Go
        </Button>
      </>,
    );
    const plain = screen.getByRole("button", { name: "Plain" });
    expect([plain.className, plain.getAttribute("type")]).toEqual(["btn btn-outline", "button"]);
    const go = screen.getByRole("button", { name: "Go" });
    expect([go.className, go.getAttribute("type")]).toEqual(["btn btn-primary btn-lg mine", "submit"]);
  });
});

describe("IconButton", () => {
  it("is named by its label, since it shows an icon alone", () => {
    const onClick = vi.fn();
    render(<IconButton icon="close" label="Clear" small onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("Select", () => {
  it("shows the choice and gives the value picked", () => {
    const onChange = vi.fn();
    const options = [
      { value: "en", label: "English" },
      { value: "fr", label: "French" },
    ];
    render(<Select label="Language" options={options} value="en" onChange={onChange} />);
    const select = screen.getByRole("combobox", { name: "Language" }) as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent).toBe("English");
    fireEvent.change(select, { target: { value: "fr" } });
    expect(onChange).toHaveBeenCalledWith("fr");
  });
});

describe("Switch in a SettingRow", () => {
  it("says whether it is on, and gives the other value when flipped", () => {
    const onChange = vi.fn();
    render(
      <SettingGroup title="Recordings">
        <SettingRow label="Keep the recording" note="Off. It is deleted.">
          <Switch on={false} onChange={onChange} label="Keep the recording" />
        </SettingRow>
      </SettingGroup>,
    );
    expect(screen.getByRole("region", { name: "Recordings" })).toBeTruthy();
    expect(screen.getByText("Off. It is deleted.")).toBeTruthy();
    const flip = screen.getByRole("switch", { name: "Keep the recording" });
    expect(flip.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(flip);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe("Checkbox", () => {
  it("is ticked from its label and explained by its note", () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="I may download it" note="Your teacher decides." />);
    const box = screen.getByRole("checkbox", { name: "I may download it", description: "Your teacher decides." });
    expect(box.getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(screen.getByText("I may download it"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("says what is missing", () => {
    render(<Checkbox checked={false} onChange={() => undefined} label="I may" note="Note." error="Tick the box first." />);
    const box = screen.getByRole("checkbox", { name: "I may", description: "Note. Tick the box first." });
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe("Tick the box first.");
  });
});

/** A field that keeps what is typed. */
function Field({ state }: { state?: "good" | "bad" }) {
  const [value, setValue] = useState("");
  return (
    <TextField size="large" aria-label="Lecture link" clearLabel="Clear the link" value={value} onChange={setValue} state={state} />
  );
}

describe("TextField", () => {
  it("has a clear button only with text in it, which empties it and keeps the focus there", () => {
    render(<Field />);
    const input = screen.getByRole("textbox", { name: "Lecture link" }) as HTMLInputElement;
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.change(input, { target: { value: "https://a.ch" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear the link" }));
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("takes the focus from a click beside the text", () => {
    render(<Field />);
    const input = screen.getByRole("textbox");
    fireEvent.click(input.parentElement!);
    expect(document.activeElement).toBe(input);
  });

  it("says when what is typed is wrong, and draws its edge", () => {
    const { rerender } = render(<Field state="bad" />);
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.parentElement!.className).toBe("field field-large field-bad");
    rerender(<Field state="good" />);
    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(input.parentElement!.className).toBe("field field-large field-good");
  });

  it("is a search box with what follows the text", () => {
    render(
      <TextField size="search" aria-label="Search" value="a" onChange={() => undefined}>
        1 of 3
      </TextField>,
    );
    expect(screen.getByRole("searchbox", { name: "Search" })).toBeTruthy();
    expect(screen.getByText("1 of 3")).toBeTruthy();
  });
});

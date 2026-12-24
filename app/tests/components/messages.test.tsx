import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Button } from "../../src/components/Button";
import { Notice } from "../../src/components/Notice";
import { ProgressBar } from "../../src/components/ProgressBar";
import { StatusTop } from "../../src/components/StatusTop";

afterEach(cleanup);

describe("ProgressBar", () => {
  it.each([
    [0.424, 42],
    [-1, 0],
    [2, 100],
  ])("at %d, says and fills %d percent", (share, percent) => {
    render(<ProgressBar share={share} label="Lecture 7" />);
    const { value, max } = screen.getByRole<HTMLProgressElement>("progressbar", { name: "Lecture 7" });
    expect([value, max]).toEqual([percent, 100]);
  });
});

describe("Notice", () => {
  it("is a status, or an alert for a problem", () => {
    render(
      <>
        <Notice title="Saved" />
        <Notice title="It failed" actions={<Button>Retry</Button>} alert>
          Try again.
        </Notice>
      </>,
    );
    expect(screen.getByRole("status").textContent).toBe("Saved");
    expect(screen.getByRole("alert").textContent).toBe("It failedTry again.Retry");
  });
});

describe("StatusTop", () => {
  it("shows the link, the title as the page's heading, the bar, the text and the buttons", () => {
    render(
      <StatusTop link="a.ch/7" title="Lecture 7" share={0.5} strong="Step 2" actions={<Button>Stop</Button>}>
        About 4 minutes left.
      </StatusTop>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Lecture 7" })).toBeTruthy();
    expect(screen.getAllByRole("progressbar", { name: "Lecture 7" })).toHaveLength(1);
    for (const text of ["a.ch/7", "Step 2", "About 4 minutes left."]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the whole link and title at hand, as the page may cut them", () => {
    render(<StatusTop link="a.ch/7" title="Lecture 7" />);
    for (const text of ["a.ch/7", "Lecture 7"]) expect(screen.getByText(text).title).toBe(text);
  });

  it("is an alert for a problem, with the title alone if there is nothing more", () => {
    render(<StatusTop title="It failed" alert />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("It failed");
  });
});

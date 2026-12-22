import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Button } from "../../src/components/Button";
import { HighlightTitle } from "../../src/components/HighlightTitle";
import { Notice } from "../../src/components/Notice";
import { StatusTop } from "../../src/components/StatusTop";

afterEach(cleanup);

describe("HighlightTitle", () => {
  it.each([
    [0.424, "42", "42%"],
    [-1, "0", "0%"],
    [2, "100", "100%"],
  ])("at %d, says and fills %s of the title", (share, now, done) => {
    render(<HighlightTitle title="Lecture 7" share={share} />);
    const bar = screen.getByRole("progressbar", { name: "Lecture 7" });
    expect(bar.getAttribute("aria-valuenow")).toBe(now);
    expect(bar.style.getPropertyValue("--done")).toBe(done);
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
  it("shows the link, the title as the page's heading, the text and the buttons", () => {
    render(
      <StatusTop link="a.ch/7" title="Lecture 7" share={0.5} strong="Step 2" actions={<Button>Stop</Button>}>
        About 4 minutes left.
      </StatusTop>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Lecture 7" })).toBeTruthy();
    for (const text of ["a.ch/7", "Step 2", "About 4 minutes left."]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is an alert for a problem, with the title alone if there is nothing more", () => {
    render(<StatusTop title="It failed" alert />);
    expect(screen.getByRole("alert").textContent).toBe("It failed");
  });
});

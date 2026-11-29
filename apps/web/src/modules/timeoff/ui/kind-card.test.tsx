import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KindCard } from "./kind-card";

function renderCard(overrides: Partial<Parameters<typeof KindCard>[0]> = {}) {
  const { container } = render(
    <KindCard
      label="Vacation"
      allowanceNote="26 d / year"
      value="8"
      valueUnit="of 26 d"
      takenNote="5 d taken"
      plannedNote="3 d planned"
      basisNote="Allowance and carry-over, less the days taken and planned"
      takenShare={5 / 26}
      plannedShare={3 / 26}
      fill="bg-primary"
      testId="card"
      {...overrides}
    />,
  );
  return container;
}

/** The two coloured segments of the card's bar, in order. */
function segments(container: HTMLElement): string[] {
  const bar = container.querySelector(".bg-track");
  return [...(bar?.children ?? [])].map((child) => (child as HTMLElement).style.width);
}

describe("KindCard", () => {
  it("says where the number came from, and nothing when there is nothing to say", () => {
    renderCard();
    expect(screen.getByText("Allowance and carry-over, less the days taken and planned")).toBeInTheDocument();
    expect(renderCard({ basisNote: "" }).querySelector(".text-faint")).toBeNull();
  });

  it("shows an unknown residual as a dash rather than a zero", () => {
    renderCard({ value: "—", takenShare: 0, plannedShare: 0 });
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(segments(renderCard({ value: "—", takenShare: 0, plannedShare: 0 }))).toEqual(["0%", "0%"]);
  });

  it("never lets the two parts overflow the bar", () => {
    // More taken and planned than the allowance ever held: the bar fills, it does not spill.
    const widths = segments(renderCard({ takenShare: 0.9, plannedShare: 0.8 }));
    const total = widths.reduce((sum, width) => sum + Number.parseFloat(width), 0);
    expect(total).toBeLessThanOrEqual(100.001);
    expect(widths[0]).toBe("90%");
  });

  it("survives a share that is not a number", () => {
    // A residual of zero out of zero is 0/0: the card must still render.
    expect(segments(renderCard({ takenShare: Number.NaN, plannedShare: Number.NaN }))).toEqual(["0%", "0%"]);
  });

  it("leaves out the allowance note when nobody stated one", () => {
    renderCard({ allowanceNote: "" });
    expect(screen.queryByText("26 d / year")).not.toBeInTheDocument();
  });
});

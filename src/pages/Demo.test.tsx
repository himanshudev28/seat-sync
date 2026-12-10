import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Demo from "./Demo";

const seat = (row: string, number: number) =>
  screen.getByRole("button", { name: new RegExp("^Row " + row + ", seat " + number + ", ") });

afterEach(() => vi.unstubAllGlobals());

describe("SeatSync demo", () => {
  it("books, resets and restores the sample map without contacting an API", () => {
    const network = vi.fn(() => { throw new Error("Demo must not call an API"); });
    vi.stubGlobal("fetch", network);
    render(<Demo />);

    const summary = screen.getByRole("region", { name: "Booking preview" });
    const confirm = within(summary).getByRole("button", { name: "Simulate booking" });
    expect(confirm).toBeDisabled();
    expect(seat("A", 2)).toHaveAttribute("aria-disabled", "true");
    expect(seat("B", 5)).toHaveAccessibleName(/on hold/i);
    fireEvent.click(seat("A", 2));
    expect(confirm).toBeDisabled();

    fireEvent.click(seat("A", 1));
    fireEvent.click(seat("C", 2));
    expect(within(summary).getByText("A1, C2")).toBeInTheDocument();
    expect(within(summary).getByText(/₹520/)).toBeInTheDocument();

    fireEvent.click(confirm);
    expect(screen.getByRole("heading", { name: "Demo booking confirmed" })).toHaveFocus();
    expect(seat("A", 1)).toHaveAccessibleName(/your booking/i);
    expect(seat("A", 3)).toHaveAttribute("aria-disabled", "true");
    expect(within(summary).getByText(/nothing was charged/i)).toBeInTheDocument();

    fireEvent.click(within(summary).getByRole("button", { name: "Reset demo" }));
    expect(screen.queryByRole("heading", { name: "Demo booking confirmed" })).not.toBeInTheDocument();
    expect(seat("A", 1)).toHaveAccessibleName(/available/i);
    expect(seat("A", 2)).toHaveAccessibleName(/booked/i);
    expect(within(summary).getByRole("button", { name: "Simulate booking" })).toBeDisabled();
    expect(network).not.toHaveBeenCalled();
  });

  it("limits selection to two seats and lets the visitor change their mind", () => {
    render(<Demo />);
    fireEvent.click(seat("A", 1));
    fireEvent.click(seat("C", 2));
    fireEvent.click(seat("E", 3));
    expect(screen.getByText(/remove one to choose a different seat/i)).toBeInTheDocument();
    expect(seat("E", 3)).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(seat("A", 1));
    fireEvent.click(seat("E", 3));
    expect(seat("A", 1)).toHaveAttribute("aria-pressed", "false");
    expect(seat("E", 3)).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("region", { name: "Booking preview" })).getByText(/₹700/)).toBeInTheDocument();
  });
});

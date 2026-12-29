import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventCard } from "./EventCard";

const card = (date: string) =>
  render(
    <MemoryRouter>
      <EventCard
        event={{ id: "1", title: "T", description: "", date, time: "", location: "Pune", price: 100, imageUrl: "", totalSeats: 0, availableSeats: 0, category: "Movie" }}
      />
    </MemoryRouter>,
  );

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("EventCard date", () => {
  it("adds the year only for other years", () => {
    card("2026-12-12T12:00:00Z");
    expect(screen.getByText("Sat, 12 Dec")).toBeInTheDocument();
    card("2028-04-16T12:00:00Z");
    expect(screen.getByText("Sun, 16 Apr 2028")).toBeInTheDocument();
  });
});

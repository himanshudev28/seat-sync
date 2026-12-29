import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeroSection } from "./HeroSection";

afterEach(() => vi.unstubAllGlobals());

describe("hero layout", () => {
  // jsdom has no layout, so this pins the two classes that keep long titles from widening the page.
  it("keeps its grid column shrinkable on phones, in step with the first-paint copy in index.html", async () => {
    vi.stubGlobal("fetch", async () => ({
      ok: true,
      json: async () => [{ id: "1", title: "A very long event title ".repeat(6), date: "2027-02-12T13:30:00Z", location: "Pune", price: 1, is_free: false, image_url: null, is_sample: true }],
    }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <HeroSection />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText("Now booking");
    const copy = screen.getByRole("heading", { level: 1 }).parentElement!;
    const grid = copy.parentElement!;
    expect(grid.classList).toContain("grid-cols-1");
    expect(screen.getAllByText("Sample").length).toBeGreaterThan(0);
    const shell = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    expect(shell).toContain(`class="${grid.className}"`);
    expect(shell).toContain(`class="${copy.className}"`);
  });
});

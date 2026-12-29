import { act, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { DocumentTitle, HOME_TITLE, eventMeta, routeMeta, usePageMeta, usePageTitle, type SeoEvent } from ".";
import { DESCRIPTION_MAX, SITE_ORIGIN, TITLE_MAX, cityOf, renderHead } from "../../shared/seo";

const base: SeoEvent = {
  id: "0".repeat(24),
  title: "Monsoon Goalkeeper",
  description: "A film.",
  date: "2099-04-16T20:00:00Z",
  location: "Marigold Screens, Ahmedabad",
  price: 1200,
  category: "Movie",
  is_published: true,
};

describe("shared metadata", () => {
  it("writes the event copy, with the date in IST", () => {
    const m = eventMeta(base);
    expect(m.title).toBe("Monsoon Goalkeeper in Ahmedabad | SeatSync");
    expect(m.description).toBe("Movie in Ahmedabad on 17 Apr 2099. Seats from ₹1,200. Pick your seat on SeatSync.");
    expect(m.path).toBe(`/events/${base.id}`);
  });

  it("handles free, sample and city-less events", () => {
    const m = eventMeta({ ...base, location: "Grand Theater Hall", is_free: true, is_sample: true });
    expect(cityOf("Grand Theater Hall")).toBe("");
    expect(m.title).toBe("Monsoon Goalkeeper | SeatSync");
    expect(m.description).toBe("Movie on 17 Apr 2099. Free entry. Pick your seat on SeatSync. Sample listing.");
  });

  it("keeps the limits, cutting at a word and keeping the suffixes", () => {
    const long = "The extraordinarily long adventures of a very patient goalkeeper ".repeat(3);
    const m = eventMeta({ ...base, title: long, category: long, is_sample: true });
    expect(m.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(m.title.endsWith(" in Ahmedabad | SeatSync")).toBe(true);
    expect(long).toContain(m.title.replace(" in Ahmedabad | SeatSync", "") + " ");
    expect(m.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(m.description.endsWith(" Sample listing.")).toBe(true);
    expect(eventMeta({ ...base, location: `Hall, ${long}` }).title.length).toBeLessThanOrEqual(TITLE_MAX);
    for (const p of ["/", "/events", "/demo"]) {
      expect(routeMeta(p).title.length).toBeLessThanOrEqual(TITLE_MAX);
      expect(routeMeta(p).description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    }
  });

  it("gives Event JSON-LD only to published, future, real events", () => {
    expect(eventMeta(base).jsonLd).toHaveLength(1);
    for (const change of [{ is_sample: true }, { date: "2020-01-01T00:00:00Z" }, { is_published: false }, { is_published: undefined }]) {
      expect(eventMeta({ ...base, ...change }).jsonLd).toBeUndefined();
    }
    expect(eventMeta({ ...base, is_published: false }).noindex).toBe(true);
  });

  it("marks private and unknown routes noindex", () => {
    const hidden = ["/auth", "/auth/callback", "/profile", "/tickets", "/tickets/1", "/generate-ticket/1", "/admin",
      "/admin/bookings", "/admin-setup", "/scan", "/validate/1", "/nope"];
    for (const p of hidden) expect([p, routeMeta(p).noindex]).toEqual([p, true]);
    for (const p of ["/", "/events", "/events/", "/demo", "/events/1"]) expect(routeMeta(p).noindex).toBeUndefined();
  });

  it("escapes everything it renders", () => {
    const html = renderHead({ title: `"'<&>`, description: `</title><script>x</script>`, path: "/", jsonLd: [{ a: "</script>" }] });
    expect(html).toContain("<title>&#34;&#39;&#60;&#38;&#62;</title>");
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).toContain("\\u003c/script>");
  });
});

function EventPage({ data }: { data: SeoEvent | null }) {
  usePageTitle(data?.title);
  usePageMeta(data ? eventMeta(data) : null);
  return null;
}

let go: (to: string) => void;
function Nav() {
  go = useNavigate();
  return null;
}
const head = (selector: string, attr = "content") => document.head.querySelector(selector)?.getAttribute(attr) ?? null;

describe("head sync", () => {
  it("applies page metadata over the page title, and restores the route default on leave", async () => {
    render(
      <MemoryRouter>
        <DocumentTitle />
        <Nav />
        <Routes>
          <Route path="/" element={null} />
          <Route path="/events/:id" element={<EventPage data={base} />} />
          <Route path="/tickets" element={null} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.title).toBe(HOME_TITLE));
    expect(head('link[rel="canonical"]', "href")).toBe(`${SITE_ORIGIN}/`);
    expect(document.head.querySelectorAll("script[data-seo]")).toHaveLength(2);

    act(() => go(`/events/${base.id}`));
    await waitFor(() => expect(document.title).toBe("Monsoon Goalkeeper in Ahmedabad | SeatSync"));
    expect(head('meta[property="og:url"]')).toBe(`${SITE_ORIGIN}/events/${base.id}`);
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(JSON.parse(document.head.querySelector("script[data-seo]")!.textContent!)["@type"]).toBe("Event");

    act(() => go("/tickets"));
    await waitFor(() => expect(document.title).toBe("My tickets · SeatSync"));
    expect(head('meta[name="robots"]')).toBe("noindex");
    expect(head('link[rel="canonical"]', "href")).toBeNull();
    expect(document.head.querySelector("script[data-seo]")).toBeNull();

    act(() => go("/"));
    await waitFor(() => expect(head('meta[name="robots"]')).toBeNull());
  });
});

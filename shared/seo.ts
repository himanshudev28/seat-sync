/**
 * Page metadata, shared by the Vite build (static heads), api/seo.ts (server-rendered heads) and the
 * client (src/shell/meta.ts). Pure: no DOM or Node imports.
 */

export const SITE_ORIGIN = "https://seat-sync-five.vercel.app";
export const SITE_NAME = "SeatSync";
export const HOME_TITLE = "SeatSync: Book Event & Movie Tickets with Live Seat Maps";
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og.png`;
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;

export type PageMeta = {
  title: string;
  description: string;
  path: string;
  image?: string;
  noindex?: boolean;
  jsonLd?: object[];
};

export type SeoEvent = {
  id: string;
  title: string;
  description: string;
  date: string;
  location: string;
  price: number;
  category: string;
  image_url?: string | null;
  is_free?: boolean;
  is_sample?: boolean;
  is_published?: boolean;
};

const HOME_DESCRIPTION =
  "Browse events and movies, pick your exact seat on a live seat map and get a QR ticket in seconds.";

/** Default title per route (before " · SeatSync"). First match wins; `:x` matches one segment. */
export const ROUTE_TITLES: [pattern: string, title: string][] = [
  ["/events/:id", "Event"],
  ["/events", "Events"],
  ["/demo", "Try SeatSync"],
  ["/auth/callback", "Signing in"],
  ["/auth", "Sign in"],
  ["/profile", "Profile"],
  ["/admin/bookings", "Bookings · Admin"],
  ["/admin-setup", "Admin setup"],
  ["/admin", "Admin"],
  ["/tickets", "My tickets"],
  ["/tickets/:id", "Your ticket"],
  ["/generate-ticket/:id", "Your ticket"],
  ["/scan", "Scan tickets"],
  ["/validate/:bookingId", "Validate ticket"],
];

const INDEXABLE: Record<string, { title: string; description: string }> = {
  "/": { title: HOME_TITLE, description: HOME_DESCRIPTION },
  "/events": {
    title: "Events & Movies: Pick Your Seat | SeatSync",
    description:
      "Concerts, movies, sports, theatre, comedy and more in Indian cities. Filter by category, pick your seats and see prices in INR.",
  },
  "/demo": {
    title: "Try SeatSync: Demo Seat Booking, No Sign-up",
    description:
      "Pick cinema seats on a live-style map, book in one tap and get a sample QR ticket. No account or payment. Not valid for entry.",
  },
};

/** "/events/" → "/events"; "" → "/". */
export function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

function matches(pattern: string, pathname: string): boolean {
  const a = pattern.split("/");
  const b = pathname.split("/");
  return a.length === b.length && a.every((s, i) => (s.startsWith(":") ? b[i] !== "" : s === b[i].toLowerCase()));
}

export function routeName(pathname: string): string | undefined {
  const path = normalizePath(pathname);
  if (path === "/") return undefined;
  return ROUTE_TITLES.find(([pattern]) => matches(pattern, path))?.[1] ?? "Page not found";
}

export function routeMeta(pathname: string): PageMeta {
  const path = normalizePath(pathname);
  const hit = INDEXABLE[path.toLowerCase()];
  if (hit) {
    const meta: PageMeta = { ...hit, path: path.toLowerCase() };
    if (meta.path === "/") meta.jsonLd = homeJsonLd();
    return meta;
  }
  const meta: PageMeta = { title: `${routeName(path)} · ${SITE_NAME}`, description: HOME_DESCRIPTION, path };
  // Only a single event is indexable among the other routes (the server marks unknown ones noindex).
  if (!matches("/events/:id", path)) meta.noindex = true;
  return meta;
}

function homeJsonLd(): object[] {
  return [
    { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: SITE_NAME,
      url: `${SITE_ORIGIN}/`,
      logo: `${SITE_ORIGIN}/icon-512.png`,
    },
  ];
}

/** Shortens to `max` characters at a word boundary. */
export function cutAtWord(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max + 1);
  const space = head.lastIndexOf(" ");
  const cut = space > 0 ? head.slice(0, space) : t.slice(0, max);
  return cut.replace(/[\s,;:|.&-]+$/, "");
}

/** Text after the last comma of a location, or "" when there is no comma. */
export function cityOf(location: string): string {
  const i = location.lastIndexOf(",");
  return i < 0 ? "" : location.slice(i + 1).trim();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The instant shifted so that its UTC getters read India time (UTC+05:30, no DST). */
const toIst = (ms: number) => new Date(ms + 330 * 60_000);

/** "12 Feb 2027" in IST; "" for an invalid date. */
export function istDay(date: string): string {
  const ms = Date.parse(date);
  if (Number.isNaN(ms)) return "";
  const d = toIst(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Social preview size for Unsplash images; other https images are used as they are. */
export function ogImage(url: string | null | undefined): string | undefined {
  if (!url || !/^https:\/\//i.test(url)) return undefined;
  if (!/^https:\/\/images\.unsplash\.com\//i.test(url)) return url;
  const [base, query = ""] = url.split("?");
  const kept = query.split("&").filter((p) => p && !/^(w|h|fit)=/.test(p));
  return `${base}?${[...kept, "w=1200", "h=630", "fit=crop"].join("&")}`;
}

export function eventMeta(e: SeoEvent): PageMeta {
  const path = `/events/${e.id}`;
  const city = cityOf(e.location ?? "");
  const tail = ` | ${SITE_NAME}`;
  const where = city ? ` in ${city}` : "";
  // Keep the city and site name; shorten the event title. A very long city is dropped.
  const suffix = TITLE_MAX - (where + tail).length >= 20 ? where + tail : tail;
  const title = cutAtWord(e.title, TITLE_MAX - suffix.length) + suffix;

  const day = istDay(e.date);
  const lead = `${e.category}${where}${day ? ` on ${day}` : ""}.`;
  const price = e.is_free || !(e.price > 0) ? "Free entry." : `Seats from ₹${e.price.toLocaleString("en-IN")}.`;
  const sample = e.is_sample ? " Sample listing." : "";
  const description =
    cutAtWord(`${lead} ${price} Pick your seat on ${SITE_NAME}.`, DESCRIPTION_MAX - sample.length) + sample;

  const meta: PageMeta = { title, description, path };
  const image = ogImage(e.image_url);
  if (image) meta.image = image;
  if (e.is_published === false) meta.noindex = true;

  // Event markup only for real events: Google forbids it for fictional ones.
  const start = Date.parse(e.date);
  if (e.is_published === true && !e.is_sample && start > Date.now()) {
    meta.jsonLd = [
      {
        "@context": "https://schema.org",
        "@type": "Event",
        name: e.title,
        description: cutAtWord(e.description ?? "", 500),
        startDate: `${toIst(start).toISOString().slice(0, 19)}+05:30`,
        eventStatus: "https://schema.org/EventScheduled",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        location: { "@type": "Place", name: e.location, address: e.location },
        image: [image ?? DEFAULT_OG_IMAGE],
        offers: {
          "@type": "Offer",
          url: SITE_ORIGIN + path,
          price: e.is_free ? 0 : e.price,
          priceCurrency: "INR",
        },
      },
    ];
  }
  return meta;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export type HeadTag = { tag: "title" | "meta" | "link" | "script"; attrs: Record<string, string>; text?: string };

/** Every head tag this module manages, unescaped. The client builds DOM nodes from the same list. */
export function headTags(m: PageMeta): HeadTag[] {
  const url = SITE_ORIGIN + m.path;
  const image = m.image ?? DEFAULT_OG_IMAGE;
  const sized = image === DEFAULT_OG_IMAGE || /^https:\/\/images\.unsplash\.com\/.*[?&]w=1200&h=630/i.test(image);
  const meta = (key: "name" | "property", value: string, content: string): HeadTag => ({
    tag: "meta",
    attrs: { [key]: value, content },
  });
  const tags: HeadTag[] = [{ tag: "title", attrs: {}, text: m.title }, meta("name", "description", m.description)];
  if (m.noindex) tags.push(meta("name", "robots", "noindex"));
  else tags.push({ tag: "link", attrs: { rel: "canonical", href: url } });
  tags.push(
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", SITE_NAME),
    meta("property", "og:locale", "en_IN"),
    meta("property", "og:title", m.title),
    meta("property", "og:description", m.description),
  );
  if (!m.noindex) tags.push(meta("property", "og:url", url));
  tags.push(meta("property", "og:image", image));
  if (sized) tags.push(meta("property", "og:image:width", "1200"), meta("property", "og:image:height", "630"));
  tags.push(
    meta("property", "og:image:alt", m.title),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", m.title),
    meta("name", "twitter:description", m.description),
    meta("name", "twitter:image", image),
    meta("name", "twitter:image:alt", m.title),
  );
  for (const data of m.jsonLd ?? []) {
    tags.push({
      tag: "script",
      attrs: { type: "application/ld+json", "data-seo": "jsonld" },
      // "<" is escaped so event text can never close the script element.
      text: JSON.stringify(data).replace(/</g, "\\u003c"),
    });
  }
  return tags;
}

export function renderHead(m: PageMeta): string {
  return headTags(m)
    .map(({ tag, attrs, text }) => {
      const a = Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`)
        .join("");
      if (tag === "title") return `<title>${escapeHtml(text ?? "")}</title>`;
      if (tag === "script") return `<script${a}>${text}</script>`;
      return `<${tag}${a} />`;
    })
    .join("\n    ");
}

export const SEO_BLOCK = /<!--seo:start-->[\s\S]*?<!--seo:end-->/;
export const BOOT_BLOCK = /<!--boot:start-->[\s\S]*?<!--boot:end-->/;

/** Swaps the managed head block of a built page. Replacer function: `$` in titles stays literal. */
export function withHead(html: string, m: PageMeta): string {
  return html.replace(SEO_BLOCK, () => `<!--seo:start-->\n    ${renderHead(m)}\n    <!--seo:end-->`);
}

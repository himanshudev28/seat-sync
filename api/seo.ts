/**
 * Server-rendered metadata (vercel.json rewrites):
 *   /events/:id  → ?page=event&id=:id  the built app.html with that event's head
 *   /sitemap.xml → ?page=sitemap
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import dbConnect from '../server/db.js';
import Event from '../server/models/Event.js';
import { SITE_ORIGIN, SEO_BLOCK, escapeHtml, eventMeta, withHead, type PageMeta, type SeoEvent } from '../shared/seo.js';

// A cold function's first Atlas connection can take several seconds; giving up early hid the events from search.
const DB_TIMEOUT_MS = 8000;
const TEMPLATE_TIMEOUT_MS = 2000;
const TEMPLATE_TTL_MS = 5 * 60_000;

const FOUND_CACHE = 'public, s-maxage=300, stale-while-revalidate=600';
const SHORT_CACHE = 'public, s-maxage=60';
const HTML = 'text/html; charset=utf-8';

let template: { html: string; at: number } | null = null;

/** Only hosts we own may be fetched: a forged Host header must not choose where the template comes from. */
function templateHost(req: VercelRequest): string {
  const own = new URL(SITE_ORIGIN).host;
  const { VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL, VERCEL_BRANCH_URL } = process.env;
  // A request that came to a production host gets the template from that same host.
  const allowed = [own, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL, VERCEL_BRANCH_URL].filter(Boolean);
  const asked = String(req.headers.host || '').toLowerCase();
  return allowed.includes(asked) ? asked : process.env.VERCEL_URL || own;
}

/** Preview deployments sit behind Vercel's login: pass on the visitor's Vercel cookie (same host only). */
function protectionHeaders(req: VercelRequest, host: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (String(req.headers.host || '').toLowerCase() !== host) return headers;
  const jwt = /(?:^|;\s*)(_vercel_jwt=[^;]*)/.exec(String(req.headers.cookie || ''))?.[1];
  if (jwt) headers.cookie = jwt;
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypass) headers['x-vercel-protection-bypass'] = bypass;
  return headers;
}

/** The built app.html, cached in memory; a stale copy beats none. */
async function loadTemplate(req: VercelRequest): Promise<string | null> {
  if (template && Date.now() - template.at < TEMPLATE_TTL_MS) return template.html;
  const host = templateHost(req);
  try {
    const r = await fetch(`https://${host}/app.html`, {
      headers: protectionHeaders(req, host),
      redirect: 'manual',
      signal: AbortSignal.timeout(TEMPLATE_TIMEOUT_MS),
    });
    const html = r.status === 200 ? await r.text() : '';
    // The markers prove this is our page and not, say, a login screen.
    if (SEO_BLOCK.test(html)) {
      template = { html, at: Date.now() };
      return html;
    }
    console.error(`[api/seo] template unusable (HTTP ${r.status})`);
  } catch (err) {
    console.error('[api/seo] template fetch failed:', (err as Error).name);
  }
  return template?.html ?? null;
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('database timeout')), DB_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

function reply(req: VercelRequest, res: VercelResponse, status: number, type: string, cache: string, body: string) {
  res.status(status);
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', cache);
  return res.end(req.method === 'HEAD' ? undefined : body);
}

type EventDoc = {
  title: string; description: string; date: Date; location: string; price: number; category: string;
  image_url?: string | null; is_free?: boolean; is_sample?: boolean; is_published?: boolean;
};

async function eventPage(req: VercelRequest, res: VercelResponse) {
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  const html = await loadTemplate(req);
  if (html === null) {
    res.setHeader('Retry-After', '5');
    return reply(req, res, 503, HTML, 'no-store',
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5">' +
      '<title>SeatSync</title></head><body><p>SeatSync is starting up. This page retries in a few seconds.</p></body></html>');
  }

  const valid = /^[0-9a-f]{24}$/i.test(id);
  const missing: PageMeta = {
    title: 'Event not found · SeatSync',
    description: 'This event is not available on SeatSync.',
    path: valid ? `/events/${id}` : '/events',
    noindex: true,
  };
  const notFound = () => reply(req, res, 404, HTML, SHORT_CACHE, withHead(html, missing));
  if (!valid) return notFound();

  let doc: EventDoc | null;
  try {
    doc = await withTimeout((async () => {
      await dbConnect();
      return Event.findById(id).lean() as unknown as Promise<EventDoc | null>;
    })());
  } catch (err) {
    console.error('[api/seo] event lookup failed:', (err as Error).name);
    // The app can still load the event itself. app.html's noindex is dropped: an outage must not
    // take a real event page out of search results.
    return reply(req, res, 200, HTML, 'no-store', html.replace(/\s*<meta name="robots" content="noindex" \/>/, ''));
  }
  if (!doc || !doc.is_published) return notFound();

  const event: SeoEvent = {
    id: id.toLowerCase(),
    title: doc.title,
    description: doc.description,
    date: new Date(doc.date).toISOString(),
    location: doc.location,
    price: doc.price,
    category: doc.category,
    image_url: doc.image_url,
    is_free: doc.is_free,
    is_sample: doc.is_sample,
    is_published: true,
  };
  return reply(req, res, 200, HTML, FOUND_CACHE, withHead(html, eventMeta(event)));
}

async function sitemap(req: VercelRequest, res: VercelResponse) {
  const urls: { path: string; lastmod?: string }[] = [{ path: '/' }, { path: '/events' }, { path: '/demo' }];
  let cache = FOUND_CACHE;
  try {
    const events = await withTimeout((async () => {
      await dbConnect();
      return Event.find({ is_published: true, date: { $gte: new Date(Date.now() - 3 * 3600_000) } })
        .select('updated_at')
        .sort({ date: 1 })
        .limit(5000)
        .lean();
    })());
    for (const e of events) {
      const updated = (e as { updated_at?: Date }).updated_at;
      urls.push({ path: `/events/${String(e._id)}`, lastmod: updated ? new Date(updated).toISOString() : undefined });
    }
  } catch (err) {
    console.error('[api/seo] sitemap lookup failed:', (err as Error).name);
    cache = 'no-store'; // never keep a sitemap that is missing the events
  }
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls
      .map((u) => `  <url><loc>${escapeHtml(SITE_ORIGIN + u.path)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>\n`)
      .join('') +
    '</urlset>\n';
  return reply(req, res, 200, 'application/xml; charset=utf-8', cache, body);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }
  if (req.query.page === 'sitemap') return sitemap(req, res);
  if (req.query.page === 'event') return eventPage(req, res);
  return res.status(404).end();
}

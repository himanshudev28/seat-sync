// api/seo.ts and the routing in vercel.json.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startTestMongo } from './mongo';
import { mockReq, mockRes } from '../server/test/mockHttp';
import { BOOT_BLOCK, SEO_BLOCK, SITE_ORIGIN, routeMeta, withHead } from '../shared/seo';

const read = (f: string) => readFileSync(resolve(f), 'utf8');
const shell = withHead(read('index.html').replace(BOOT_BLOCK, ''), {
  title: 'SeatSync', description: 'd', path: '/app', noindex: true,
});

type Handler = typeof import('../api/seo').default;

/** A fresh module each time, so the in-memory template cache starts empty. */
async function handler(): Promise<Handler> {
  vi.resetModules();
  return (await import('../api/seo')).default;
}

let template: () => Promise<Response>;
let fetched: { url: string; headers: Record<string, string> }[] = [];
beforeEach(() => {
  fetched = [];
  template = async () => new Response(shell, { status: 200 });
  vi.stubGlobal('fetch', (url: string, init: { headers: Record<string, string> }) => {
    fetched.push({ url, headers: init.headers });
    return template();
  });
});
afterEach(() => vi.unstubAllGlobals());

async function get(h: Handler, query: Record<string, string>, o: { method?: string; headers?: Record<string, string> } = {}) {
  const res = mockRes() as ReturnType<typeof mockRes> & { body: string | undefined };
  res.end = ((b?: string) => { res.body = b; res.ended = true; return res; }) as typeof res.end;
  await h(mockReq({ query, method: o.method, headers: { host: 'seat-sync-five.vercel.app', ...o.headers } }), res);
  return res;
}
const event = (id: string, o?: Parameters<typeof get>[2]) => async (h: Handler) => get(h, { page: 'event', id }, o);

describe('database down', () => {
  it('serves the untouched shell for an event, without caching and without noindex', async () => {
    delete process.env.MONGODB_URI;
    const res = await event('a'.repeat(24))(await handler());
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toBe(shell.replace(/\s*<meta name="robots" content="noindex" \/>/, ''));
  });

  it('times out a database that never answers', async () => {
    vi.doMock('../server/db', () => ({ default: () => new Promise(() => {}) }));
    try {
      const res = await event('a'.repeat(24))(await handler());
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    } finally {
      vi.doUnmock('../server/db');
    }
  }, 10_000);

  it('still lists the static routes in the sitemap, briefly cached', async () => {
    delete process.env.MONGODB_URI;
    const res = await get(await handler(), { page: 'sitemap' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, s-maxage=60');
    expect(res.body?.match(/<loc>/g)).toHaveLength(3);
  });
});

describe('with a database', () => {
  let stop: () => Promise<void>;
  let ids: Record<'real' | 'sample' | 'draft' | 'past', string>;
  beforeAll(async () => {
    stop = await startTestMongo();
    vi.resetModules();
    await (await import('../server/db')).default();
    const Event = (await import('../server/models/Event')).default;
    const base = {
      title: 'Cost $& "Rock" <b>Night</b></script>', description: 'Loud & long', location: 'Hall, Pune',
      price: 1200, category: 'Concert', created_by: 'x', is_published: true,
      date: new Date('2099-03-05T20:00:00Z'), image_url: 'https://images.unsplash.com/photo-1?w=800&q=80',
    };
    const [real, sample, draft, past] = await Event.create([
      base,
      { ...base, title: 'Sample show', is_sample: true },
      { ...base, title: 'Secret draft', is_published: false },
      { ...base, title: 'Old show', date: new Date('2020-01-01') },
    ]);
    ids = { real: String(real._id), sample: String(sample._id), draft: String(draft._id), past: String(past._id) };
  });
  afterAll(() => stop());

  it('puts the event in the head, escaped, with its JSON-LD', async () => {
    const res = await event(ids.real)(await handler());
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, s-maxage=300, stale-while-revalidate=600');
    const html = res.body!;
    expect(html).toContain('Cost $&#38; &#34;Rock&#34;');
    expect(html).not.toContain('<b>Night</b>');
    expect(html).toContain(`<link rel="canonical" href="${SITE_ORIGIN}/events/${ids.real}" />`);
    expect(html).toContain('photo-1?q=80&#38;w=1200&#38;h=630&#38;fit=crop');
    expect(html).not.toContain('content="noindex"');
    const json = /data-seo="jsonld">(.*?)<\/script>/s.exec(html)![1];
    expect(json).not.toContain('<');
    expect(JSON.parse(json)).toMatchObject({
      '@type': 'Event', name: 'Cost $& "Rock" <b>Night</b></script>', startDate: '2099-03-06T01:30:00+05:30',
    });
    // The rest of the app shell is untouched.
    expect(html.replace(SEO_BLOCK, '')).toBe(shell.replace(SEO_BLOCK, ''));
    expect(fetched[0].url).toBe('https://seat-sync-five.vercel.app/app.html');
  });

  it('gives a sample event metadata but no Event markup', async () => {
    const res = await event(ids.sample)(await handler());
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Sample listing.');
    expect(res.body).not.toContain('ld+json');
    expect(res.body).not.toContain('content="noindex"');
  });

  it.each([['unknown', 'f'.repeat(24)], ['malformed', '../../etc'], ['draft', 'DRAFT']])(
    '%s id is a noindex 404',
    async (_name, id) => {
      const res = await event(id === 'DRAFT' ? ids.draft : id)(await handler());
      expect(res.statusCode).toBe(404);
      expect(res.headers['cache-control']).toBe('public, s-maxage=60');
      expect(res.body).toContain('<meta name="robots" content="noindex" />');
      expect(res.body).not.toContain('Secret draft');
      expect(res.body).not.toContain('canonical');
    },
  );

  it('answers HEAD like GET without a body, and refuses other methods', async () => {
    const h = await handler();
    const head = await event(ids.real, { method: 'HEAD' })(h);
    expect([head.statusCode, head.body, head.headers['content-type']]).toEqual([200, undefined, 'text/html; charset=utf-8']);
    expect((await event(ids.real, { method: 'POST' })(h)).statusCode).toBe(405);
  });

  it('fetches the template only from its own hosts, and caches it', async () => {
    const h = await handler();
    await event(ids.real, { headers: { host: 'evil.example', cookie: '_vercel_jwt=abc; ss_session=secret' } })(h);
    await event(ids.real)(h);
    expect(fetched).toEqual([{ url: 'https://seat-sync-five.vercel.app/app.html', headers: {} }]);
  });

  it('passes only the Vercel cookie on to the same preview host', async () => {
    await event(ids.real, { headers: { cookie: 'ss_session=secret; _vercel_jwt=abc' } })(await handler());
    expect(fetched[0].headers).toEqual({ cookie: '_vercel_jwt=abc' });
  });

  it.each([
    ['fails', async () => { throw new Error('offline'); }],
    ['is a login page', async () => new Response('<html>log in</html>', { status: 200 })],
    ['is an error', async () => new Response('', { status: 500 })],
  ])('answers 503 and retries when the template %s', async (_name, bad) => {
    template = bad as () => Promise<Response>;
    const res = await event(ids.real)(await handler());
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('http-equiv="refresh"');
  });

  it('sitemap: static routes plus published upcoming events, with lastmod', async () => {
    const res = await get(await handler(), { page: 'sitemap' });
    expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
    const xml = res.body!;
    const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((x) => x[1]);
    expect(locs.sort()).toEqual(
      ['/', '/events', '/demo', `/events/${ids.real}`, `/events/${ids.sample}`].map((p) => SITE_ORIGIN + p).sort(),
    );
    expect(xml.match(/<lastmod>\d{4}-\d\d-\d\dT/g)).toHaveLength(2);
  });
});

describe('vercel.json', () => {
  const config = JSON.parse(read('vercel.json')) as {
    rewrites: { source: string; destination: string }[];
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  // Enough of Vercel's path syntax for these sources: ":name" segments and "(...)" groups.
  const matches = (source: string, path: string) =>
    new RegExp(`^${source.replace(/:\w+/g, '[^/]+').replace(/\./g, (d, i) => (source[i + 1] === '*' ? d : '\\.'))}$`).test(path);
  const destination = (path: string) => config.rewrites.find((r) => matches(r.source, path))?.destination;
  const appRoutes = [...read('src/App.tsx').matchAll(/<Route path="([^"]+)"/g)].map((x) => x[1]).filter((p) => p !== '*');

  it('covers every route in App.tsx', () => {
    expect(appRoutes.length).toBeGreaterThan(10);
    const served: Record<string, string> = {
      '/events': '/events.html', '/demo': '/demo.html', '/events/:id': '/api/seo?page=event&id=:id',
    };
    for (const route of appRoutes) {
      if (route === '/') continue; // dist/index.html, from the filesystem
      expect([route, destination(route.replace(/:\w+/g, 'abc123'))]).toEqual([route, served[route] ?? '/app.html']);
    }
  });

  it('has no catch-all, so unknown URLs get the real 404 page', () => {
    for (const path of ['/nope', '/events/1/2', '/admin/nope', '/wp-login.php']) expect(destination(path)).toBeUndefined();
  });

  it('routes the API and the SEO function without one swallowing the other', () => {
    expect(destination('/api/events')).toBe('/api/index.ts');
    expect(destination('/api/auth/google/callback')).toBe('/api/index.ts');
    expect(destination('/sitemap.xml')).toBe('/api/seo?page=sitemap');
    expect(destination('/api/seo')).toBeUndefined();
    const noStore = config.headers.filter((h) => h.headers.some((x) => x.value === 'no-store'));
    expect(noStore.length).toBe(1);
    expect(matches(noStore[0].source, '/api/events')).toBe(true);
    for (const path of ['/api/seo', '/events/abc', '/sitemap.xml']) expect(matches(noStore[0].source, path)).toBe(false);
  });

  it('allows exactly the inline theme script in the CSP', () => {
    const inline = /<script>([\s\S]*?)<\/script>/.exec(read('index.html'))![1];
    const hash = `'sha256-${createHash('sha256').update(inline).digest('base64')}'`;
    const csp = config.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')!.value;
    expect(csp).toContain(`script-src 'self' ${hash};`);
  });
});

describe('static head', () => {
  it('has the markers the build and the function replace', () => {
    expect(read('index.html')).toMatch(SEO_BLOCK);
    expect(read('index.html')).toMatch(BOOT_BLOCK);
    expect(withHead('<!--seo:start--><!--seo:end-->', routeMeta('/'))).toContain('<title>');
  });
});

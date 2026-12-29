/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are untyped JSON */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestReplMongo } from '../../test/replMongo';
import { mockReq, mockRes } from '../../test/mockHttp';

let stop: () => Promise<void>;
let m: Awaited<ReturnType<typeof load>>;

async function load() {
  return {
    auth: await import('../_utils/auth.js'),
    events: (await import('../events.js')).default,
    event: (await import('../events/[id].js')).default,
    bookings: (await import('../bookings.js')).default,
    booking: (await import('../bookings/[id].js')).default,
    User: (await import('../../models/User.js')).default,
    Event: (await import('../../models/Event.js')).default,
    Seat: (await import('../../models/Seat.js')).default,
    Booking: (await import('../../models/Booking.js')).default,
    BookingSeat: (await import('../../models/BookingSeat.js')).default,
  };
}

type Res = ReturnType<typeof mockRes> & { body: any; statusCode: number; headers: Record<string, string> };
async function call(h: unknown, o: Record<string, unknown>) {
  const res = mockRes();
  const { token, ...rest } = o;
  const req = { ...rest, cookies: token ? { ss_session: token as string } : undefined,
    headers: { 'x-real-ip': '10.4.0.1', origin: 'http://localhost:8080' } };
  await (h as (a: unknown, b: unknown) => Promise<unknown>)(mockReq(req as never), res);
  return res as unknown as Res;
}
const cacheOf = (res: Res) => String((res as any).headers?.['cache-control'] ?? (res as any).getHeader?.('Cache-Control'));

let adminToken = '';
let userToken = '';
let userId = '';
let eventId = '';
const banned = String(new Types.ObjectId());

beforeAll(async () => {
  stop = await startTestReplMongo();
  m = await load();
  await (await import('../../db.js')).default();
  await Promise.all([m.User.init(), m.Event.init(), m.Seat.init(), m.Booking.init(), m.BookingSeat.init()]);
}, 120_000);
afterAll(() => stop());

beforeEach(async () => {
  await Promise.all([m.User, m.Event, m.Seat, m.Booking, m.BookingSeat].map((x) => (x as typeof m.User).deleteMany({})));
  const sign = (u: { _id: unknown; email: string }) => m.auth.signToken({ _id: u._id as never, email: u.email, token_version: 0 });
  adminToken = sign(await m.User.create({ email: 'boss@example.com', is_admin: true }));
  const user = await m.User.create({ email: 'someone@example.com' });
  userToken = sign(user);
  userId = String(user._id);
  const ev = await m.Event.create({
    title: 'Gig', description: 'd', created_by: String(new Types.ObjectId()), date: new Date(Date.now() + 30 * 86_400_000), location: 'Hall', price: 100, category: 'Concert',
    is_published: true, is_featured: true, is_spotlight: true, banned_users: [banned],
  });
  eventId = String(ev._id);
});

const list = (query: Record<string, string>, token?: string) => call(m.events, { method: 'GET', query, token });

describe('banned_users stays with admins', () => {
  const PUBLIC_QUERIES: Record<string, string>[] = [
    {}, { published: 'true' }, { featured: 'true', published: 'true' }, { spotlight: 'true', published: 'true' },
    { fresh: 'true' }, { category: 'concert' },
  ];

  it('is not in any list a visitor or a signed-in user can get, and no other field is lost', async () => {
    const stored = Object.keys((await m.Event.findById(eventId).lean())!).filter((k) => k !== 'banned_users' && k !== 'created_by');
    for (const token of [undefined, userToken]) {
      for (const query of PUBLIC_QUERIES) {
        const res = await list(query, token);
        expect(res.body).toHaveLength(1);
        expect(res.body[0]).not.toHaveProperty('banned_users');
        expect(Object.keys(res.body[0])).toEqual(expect.arrayContaining(stored));
      }
    }
  });

  it('covers the curated fallback (nothing flagged)', async () => {
    await m.Event.updateOne({ _id: eventId }, { is_featured: false, is_spotlight: false });
    for (const flag of ['featured', 'spotlight']) {
      const res = await list({ [flag]: 'true' });
      expect(res.body[0].title).toBe('Gig');
      expect(res.body[0]).not.toHaveProperty('banned_users');
    }
  });

  it("is in the Admin page's own request, which is never cached publicly", async () => {
    // src/pages/Admin.tsx: GET /api/events?fresh=true&include=past (the ban list in UserDialogs reads it).
    const res = await list({ fresh: 'true', include: 'past' }, adminToken);
    expect(res.body[0].banned_users).toEqual([banned]);
    expect(cacheOf(res)).not.toMatch(/public|s-maxage/);
    expect((await list({ include: 'past' }, userToken)).statusCode).toBe(403);
  });

  it('never publicly caches a response that carries it', async () => {
    const queries: Record<string, string>[] = [
      {}, { include: 'past' }, { published: 'true', include: 'past' },
      { featured: 'true' }, { featured: 'true', include: 'past' }, { spotlight: 'true', include: 'past' },
    ];
    for (const query of queries) {
      const res = await list(query, adminToken);
      if (cacheOf(res).includes('public')) expect(res.body[0], JSON.stringify(query)).not.toHaveProperty('banned_users');
    }
  });

  it('is only in the single event for an admin', async () => {
    for (const token of [undefined, userToken]) {
      const res = await call(m.event, { method: 'GET', query: { id: eventId }, token });
      expect(res.body.title).toBe('Gig');
      expect(res.body).not.toHaveProperty('banned_users');
    }
    const res = await call(m.event, { method: 'GET', query: { id: eventId }, token: adminToken });
    expect(res.body.banned_users).toEqual([banned]);
    expect(cacheOf(res)).toBe('private, no-store');
  });

  it('is not embedded in booking responses, and a banned user still cannot book', async () => {
    const seat = await m.Seat.create({
      event_id: eventId, row: 'A', number: 1, price: 100,
      status: 'reserved', heldBy: userId, heldUntil: new Date(Date.now() + 60_000),
    });
    const body = { eventId, seatIds: [String(seat._id)] };
    const made = await call(m.bookings, { method: 'POST', body, token: userToken });
    expect(made.statusCode).toBe(201);
    expect(made.body.event_id.title).toBe('Gig');
    expect(made.body.event_id).not.toHaveProperty('banned_users');

    const one = await call(m.booking, { method: 'GET', query: { id: String(made.body._id) }, token: userToken });
    expect(one.body.event.title).toBe('Gig');
    expect(JSON.stringify(one.body)).not.toContain('banned_users');
    const mine = await call(m.bookings, { method: 'GET', query: {}, token: userToken });
    expect(JSON.stringify(mine.body)).not.toContain('banned_users');

    await m.Event.updateOne({ _id: eventId }, { $addToSet: { banned_users: userId } });
    const refused = await call(m.bookings, { method: 'POST', body, token: userToken });
    expect(refused.statusCode).toBe(403);
  });

  it('keeps created_by (an admin user id) to admin responses too', async () => {
    for (const token of [undefined, userToken]) {
      for (const query of [...PUBLIC_QUERIES, { featured: 'true' }]) {
        expect((await list(query, token)).body[0]).not.toHaveProperty('created_by');
      }
      expect((await call(m.event, { method: 'GET', query: { id: eventId }, token })).body).not.toHaveProperty('created_by');
    }
    expect((await list({ featured: 'true', include: 'past' }, adminToken)).body[0]).not.toHaveProperty('created_by');
    expect((await list({ fresh: 'true', include: 'past' }, adminToken)).body[0]).toHaveProperty('created_by');
    expect((await call(m.event, { method: 'GET', query: { id: eventId }, token: adminToken })).body).toHaveProperty('created_by');

    const seat = await m.Seat.create({
      event_id: eventId, row: 'A', number: 1, price: 100,
      status: 'reserved', heldBy: userId, heldUntil: new Date(Date.now() + 60_000),
    });
    const made = await call(m.bookings, { method: 'POST', body: { eventId, seatIds: [String(seat._id)] }, token: userToken });
    expect(made.body.event_id).not.toHaveProperty('created_by');
    const one = await call(m.booking, { method: 'GET', query: { id: String(made.body._id) }, token: userToken });
    expect(JSON.stringify(one.body)).not.toContain('created_by');
  });
});

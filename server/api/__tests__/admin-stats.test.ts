/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are untyped JSON */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { startTestReplMongo } from '../../test/replMongo';
import { mockReq, mockRes } from '../../test/mockHttp';

let stop: () => Promise<void>;
let m: Awaited<ReturnType<typeof load>>;

async function load() {
  return {
    User: (await import('../../models/User.js')).default,
    Event: (await import('../../models/Event.js')).default,
    Seat: (await import('../../models/Seat.js')).default,
    Booking: (await import('../../models/Booking.js')).default,
    BookingSeat: (await import('../../models/BookingSeat.js')).default,
    auth: await import('../_utils/auth.js'),
    stats: (await import('../admin/stats.js')).default,
    analytics: (await import('../admin/analytics.js')).default,
    manage: (await import('../admin/bookings-manage.js')).default,
    bookingsAdmin: (await import('../bookings/admin.js')).default,
    users: (await import('../auth/users.js')).default,
    exportCsv: (await import('../bookings/export.js')).default,
  };
}

let adminToken: string;
let userToken: string;

async function call(h: unknown, query: Record<string, string> = {}, o: { token?: string | null; method?: string; body?: unknown } = {}) {
  const res = mockRes() as ReturnType<typeof mockRes> & { body: any };
  const token = o.token === undefined ? adminToken : o.token;
  await (h as (a: unknown, b: unknown) => Promise<unknown>)(
    mockReq({
      method: o.method ?? 'GET', query, body: o.body,
      cookies: token ? { ss_session: token } : undefined,
      headers: { 'x-real-ip': '10.3.0.1', origin: 'http://localhost:8080' },
    }),
    res,
  );
  return res;
}

const DAY = 86_400_000;
/** An instant `daysAgo` India days before today, at HH:MM India time. */
function ist(daysAgo: number, time = '12:00'): Date {
  const day = new Date(Date.now() + 330 * 60_000 - daysAgo * DAY).toISOString().slice(0, 10);
  return new Date(`${day}T${time}:00+05:30`);
}
const istDay = (daysAgo: number) => new Date(Date.now() + 330 * 60_000 - daysAgo * DAY).toISOString().slice(0, 10);

async function makeEvent(over: Record<string, unknown> = {}, rows = 3, cols = 4) {
  const ev = await m.Event.create({
    title: 'Gig', description: 'd', date: new Date(Date.now() + 30 * DAY), location: 'l', category: 'Concert',
    created_by: 'x', is_published: true, ...over,
  });
  const seats = await m.Seat.insertMany(
    Array.from({ length: rows * cols }, (_, i) => ({
      event_id: ev._id, row: 'ABCDEF'[Math.floor(i / cols)], number: (i % cols) + 1, price: 100 * (Math.floor(i / cols) + 1),
    })),
  );
  return { ev, seats };
}

/** A booking created at `at`; active ones own their seats, like the real handlers leave them. */
async function book(
  eventId: Types.ObjectId, seats: { _id: Types.ObjectId; price: number }[], at: Date,
  over: Record<string, unknown> = {}, userId: Types.ObjectId = new Types.ObjectId(),
) {
  const b = await m.Booking.create({
    event_id: eventId, user_id: userId, total_price: seats.reduce((n, s) => n + s.price, 0), status: 'confirmed',
  });
  // Raw write: created_at is immutable through mongoose.
  await m.Booking.collection.updateOne({ _id: b._id }, { $set: { created_at: at, ...over } });
  const status = (over.status as string) ?? 'confirmed';
  if (status !== 'cancelled' && status !== 'refunded') {
    await m.BookingSeat.insertMany(seats.map((s) => ({ booking_id: b._id, seat_id: s._id })));
    await m.Seat.updateMany({ _id: { $in: seats.map((s) => s._id) } }, { $set: { status: 'booked' } });
  }
  return b;
}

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
  userToken = sign(await m.User.create({ email: 'someone@example.com' }));
});

describe('GET /api/admin/stats', () => {
  it('needs an admin', async () => {
    for (const h of [m.stats, m.analytics, m.users, m.bookingsAdmin, m.manage]) {
      const q = { eventId: 'a'.repeat(24), q: 'x' };
      expect((await call(h, q, { token: null })).statusCode).toBe(401);
      expect((await call(h, q, { token: userToken })).statusCode).toBe(403);
    }
  });

  it.each([{ days: '14' }, { days: 'abc' }, { days: '-7' }, { samples: '2' }, { samples: 'yes' }])('rejects %o', async (q) => {
    expect((await call(m.stats, q as unknown as Record<string, string>)).statusCode).toBe(400);
  });

  it('answers an empty database with zeros and a full set of days and hours', async () => {
    const res = await call(m.stats);
    expect(res.statusCode).toBe(200);
    expect(res.body.range).toEqual({ days: 30, from: istDay(29), to: istDay(0), timezone: 'Asia/Kolkata' });
    const zero = { bookings: 0, revenue: 0, seats: 0, cancelled: 0 };
    expect(res.body.current).toMatchObject(zero);
    expect(res.body.previous).toEqual({ ...zero, new_users: 0 });
    expect(res.body.current.new_users).toBe(2);
    expect(res.body.bookingTrend).toHaveLength(30);
    expect(res.body.bookingTrend[29]).toEqual({ date: istDay(0), count: 0, revenue: 0 });
    expect(res.body.byHour).toEqual(Array(24).fill(0));
    expect(res.body.capacity).toEqual({ sellable: 0, booked: 0, held: 0, pct: 0 });
    expect(res.body.checkin).toEqual({ eligible: 0, checked_in: 0, pct: null });
    expect([res.body.revenueByEvent, res.body.topEvents, res.body.categoryBreakdown]).toEqual([[], [], []]);
  });

  it('uses India days and hours at the edges, and compares with the period before', async () => {
    const { ev, seats } = await makeEvent();
    await book(ev._id, [seats[0]], ist(0, '00:10')); // 18:40 UTC the day before
    await book(ev._id, [seats[1]], ist(6, '00:00')); // first instant of a 7-day range
    await book(ev._id, [seats[2], seats[3]], ist(7, '23:59')); // last minute of the period before
    await book(ev._id, [seats[4]], ist(13, '00:00'));
    await book(ev._id, [seats[5]], ist(14, '23:59')); // outside both

    const { body } = await call(m.stats, { days: '7' });
    expect(body.range).toMatchObject({ days: 7, from: istDay(6), to: istDay(0) });
    expect(body.current).toMatchObject({ bookings: 2, revenue: 200, seats: 2 });
    expect(body.previous).toMatchObject({ bookings: 2, revenue: 400, seats: 3 });
    expect(body.bookingTrend.map((d: { count: number }) => d.count)).toEqual([1, 0, 0, 0, 0, 0, 1]);
    expect(body.bookingTrend[6]).toEqual({ date: istDay(0), count: 1, revenue: 100 });
    expect(body.byHour[0]).toBe(2);
    expect(body.byHour.reduce((a: number, b: number) => a + b)).toBe(2);
    expect(body.bookings.total).toBe(5);
  });

  it('counts only sold bookings as sales, checked in or not', async () => {
    const { ev, seats } = await makeEvent();
    const started = await makeEvent({ title: 'Past', date: new Date(Date.now() - DAY) });
    await book(ev._id, [seats[0]], ist(1), {});
    await book(ev._id, [seats[1]], ist(1), { status: 'pending' });
    await book(ev._id, [seats[2]], ist(1), { status: 'cancelled' });
    await book(ev._id, [seats[3]], ist(1), { status: 'refunded' });
    await book(started.ev._id, [started.seats[0]], ist(2), { checked_in: true });
    await book(started.ev._id, [started.seats[1]], ist(2));

    const { body } = await call(m.stats);
    expect(body.bookings).toEqual({ total: 6, confirmed: 3, cancelled: 1, pending: 1, refunded: 1, revenue: 300 });
    expect(body.current).toMatchObject({ bookings: 3, revenue: 300, seats: 3, cancelled: 1 });
    expect(body.checkin).toEqual({ eligible: 2, checked_in: 1, pct: 50 });
    expect(body.categoryBreakdown).toEqual([{ category: 'Concert', count: 2, revenue: 300, seats: 3 }]);
  });

  it('leaves sample events and their bookings out with samples=0, and groups deleted events', async () => {
    const real = await makeEvent();
    const sample = await makeEvent({ title: 'Sample', is_sample: true, category: 'Movie' });
    await book(real.ev._id, [real.seats[0]], ist(1));
    await book(sample.ev._id, [sample.seats[0], sample.seats[1]], ist(1));
    await book(new Types.ObjectId(), [{ _id: new Types.ObjectId(), price: 40 }], ist(1));
    await book(new Types.ObjectId(), [{ _id: new Types.ObjectId(), price: 30 }], ist(1));

    const all = (await call(m.stats)).body;
    expect(all.revenueByEvent).toEqual([
      { event_id: String(sample.ev._id), title: 'Sample', revenue: 200, seats: 2, is_sample: true },
      { event_id: String(real.ev._id), title: 'Gig', revenue: 100, seats: 1, is_sample: false },
      { event_id: null, title: 'Deleted event', revenue: 70, seats: 2, is_sample: false },
    ]);
    const own = (await call(m.stats, { samples: '0' })).body;
    expect(own.events.total).toBe(1);
    expect(own.current).toMatchObject({ bookings: 3, revenue: 170 });
    expect(own.revenueByEvent.map((r: { title: string }) => r.title)).toEqual(['Gig', 'Deleted event']);
    expect(own.capacity.sellable).toBe(12);
    expect(own.topEvents).toHaveLength(1);
    expect(own.categoryBreakdown.map((c: { category: string }) => c.category)).toEqual(['Concert']);
  });

  it('measures capacity over upcoming published events, without blocked seats or expired holds', async () => {
    const a = await makeEvent({ title: 'A' });
    const b = await makeEvent({ title: 'B' }, 1, 4);
    await makeEvent({ title: 'Draft', is_published: false });
    await makeEvent({ title: 'Over', date: new Date(Date.now() - DAY) });
    await m.Seat.updateOne({ _id: a.seats[0]._id }, { seat_type: 'blocked' });
    await m.Seat.updateOne({ _id: a.seats[1]._id }, { status: 'booked' });
    await m.Seat.updateOne({ _id: a.seats[2]._id }, { status: 'reserved', heldUntil: new Date(Date.now() + 60_000) });
    await m.Seat.updateOne({ _id: a.seats[3]._id }, { status: 'reserved', heldUntil: new Date(Date.now() - 60_000) });
    await m.Seat.updateMany({ _id: { $in: [b.seats[0]._id, b.seats[1]._id] } }, { status: 'booked' });

    const { body } = await call(m.stats);
    expect(body.capacity).toEqual({ sellable: 15, booked: 3, held: 1, pct: 20 });
    expect(body.topEvents.map((e: { title: string; pct: number; sellable: number }) => [e.title, e.pct, e.sellable]))
      .toEqual([['B', 50, 4], ['A', 9, 11]]);
  });
});

describe('GET /api/admin/analytics', () => {
  it('reports India days, every status, active holds and price sections', async () => {
    const { ev, seats } = await makeEvent({}, 3, 4);
    await book(ev._id, [seats[0], seats[1]], ist(0, '00:10'), { checked_in: true });
    await book(ev._id, [seats[8]], ist(13, '00:00'), { checked_in: true });
    await book(ev._id, [seats[9]], ist(14, '23:59'));
    await book(ev._id, [seats[2]], ist(1), { status: 'pending' });
    await book(ev._id, [seats[3]], ist(1), { status: 'refunded' });
    await m.Seat.updateOne({ _id: seats[4]._id }, { status: 'reserved', heldUntil: new Date(Date.now() + 60_000) });
    await m.Seat.updateOne({ _id: seats[5]._id }, { status: 'reserved', heldUntil: new Date(Date.now() - 60_000) });
    await m.Seat.updateOne({ _id: seats[11]._id }, { seat_type: 'blocked' });

    const { body } = await call(m.analytics, { eventId: String(ev._id) });
    expect(body).toMatchObject({
      total_bookings: 5, confirmed_bookings: 3, pending_bookings: 1, refunded_bookings: 1, cancelled_bookings: 0,
      revenue: 800, checked_in: 2, checked_in_seats: 3, held_seats: 1, reserved_seats: 2,
    });
    expect(body.booking_trend).toHaveLength(14);
    expect(body.booking_trend[0]).toMatchObject({ date_iso: istDay(13), count: 1 });
    expect(body.booking_trend[13]).toMatchObject({ date_iso: istDay(0), count: 1 });
    const [, month, day] = istDay(0).split('-').map(Number);
    expect(body.booking_trend[13].date).toBe(`${month}/${day}`);
    expect(body.tiers).toEqual([
      { label: 'Front', sellable: 4, booked: 3, revenue: 300 },
      { label: 'Back', sellable: 4, booked: 0, revenue: 0 },
      { label: 'Balcony', sellable: 3, booked: 2, revenue: 600 },
    ]);
  });
});

describe('search and booking management', () => {
  it('searches users and bookings on the server, literally and within bounds', async () => {
    const u = await m.User.create({ email: 'asha@example.com', first_name: 'Asha', last_name: 'Rao', student_id: 'S-9' });
    const { ev, seats } = await makeEvent({ title: 'Jazz (Live)' });
    await book(ev._id, [seats[0]], ist(1), {}, u._id);
    await book(ev._id, [seats[1]], ist(1));

    for (const q of ['asha rao', 'S-9', 'ASHA@']) {
      const res = await call(m.users, { q });
      expect([q, res.body.data.map((x: { email: string }) => x.email), res.body.pagination.total])
        .toEqual([q, ['asha@example.com'], 1]);
    }
    expect((await call(m.users, { q: 'asha' })).body.data[0].booking_count).toBe(1);
    expect((await call(m.users, { q: '.*' })).body.data).toEqual([]);
    expect((await call(m.users, { q: 'a'.repeat(101) })).statusCode).toBe(400);

    for (const [h, param] of [[m.bookingsAdmin, 'q'], [m.manage, 'q'], [m.manage, 'search']] as const) {
      expect((await call(h, { [param]: 'asha' })).body.pagination.total).toBe(1);
      expect((await call(h, { [param]: 'jazz (' })).body.pagination.total).toBe(2);
      expect((await call(h, { [param]: 'nobody' })).body.pagination.total).toBe(0);
    }
  });

  it('?search= still matches everything it did: email, first name, last name, event title, booking id', async () => {
    const u = await m.User.create({ email: 'ravi@example.com', first_name: 'Ravi', last_name: 'Menon' });
    const { ev, seats } = await makeEvent({ title: 'Kathak Night' });
    const b = await book(ev._id, [seats[0]], ist(1), {}, u._id);
    for (const search of ['ravi@', ' Ravi ', 'menon', 'kathak', String(b._id)]) {
      expect([search, (await call(m.manage, { search })).body.pagination.total]).toEqual([search, 1]);
    }
    expect((await call(m.manage, { search: 'kathak', q: '' })).body.pagination.total).toBe(1);
    expect((await call(m.manage, { search: '' })).body.pagination.total).toBe(1);
  });

  it('loses no bookings when the text matches more than 500 users', async () => {
    const users = await m.User.insertMany(Array.from({ length: 620 }, (_, i) => ({ email: `crowd${i}@example.com` })));
    await m.Booking.insertMany(users.map((u) => ({ event_id: new Types.ObjectId(), user_id: u._id, total_price: 1 })));
    expect((await call(m.manage, { search: 'crowd' })).body.pagination.total).toBe(620);
    expect((await call(m.bookingsAdmin, { q: 'crowd' })).body.pagination.total).toBe(620);
  });

  it('keeps every status change the server accepted before', async () => {
    const { ev, seats } = await makeEvent();
    const b = await book(ev._id, [seats[0]], ist(1));
    const patch = async (change: Record<string, unknown>) =>
      (await call(m.manage, {}, { method: 'PATCH', body: { id: String(b._id), ...change } })).statusCode;
    for (const change of [
      { status: 'pending' }, { status: 'confirmed' }, { status: 'checked-in' }, { status: 'checked-in' },
      { checked_in: false }, { checked_in: true }, { status: 'cancelled' }, { status: 'refunded' }, { status: 'cancelled' },
    ]) expect([change, await patch(change)]).toEqual([change, 200]);
    for (const change of [{ status: 'confirmed' }, { status: 'pending' }, { status: 'checked-in' }]) {
      expect([change, await patch(change)]).toEqual([change, 409]);
    }
  });

  it('matches nothing for "status checked-in" plus "not checked in"', async () => {
    const { ev, seats } = await makeEvent();
    await book(ev._id, [seats[0]], ist(1));
    await book(ev._id, [seats[1]], ist(1), { checked_in: true });
    expect((await call(m.manage, { status: 'checked-in', checked_in: 'false' })).body.pagination.total).toBe(0);
    expect((await call(m.manage, { status: 'checked-in' })).body.pagination.total).toBe(1);
    expect((await call(m.manage, { status: 'confirmed', checked_in: 'false' })).body.pagination.total).toBe(1);
  });

  it('exports the same CSV columns, still escaped, with the booking time in India time', async () => {
    const u = await m.User.create({ email: 'x@example.com', first_name: '=HYPERLINK("x")' });
    const { ev, seats } = await makeEvent();
    await book(ev._id, [seats[0]], new Date('2026-12-28T18:40:00Z'), {}, u._id);
    const res = mockRes() as any;
    let csv = '';
    res.send = res.end = (body: unknown) => { if (body) csv = String(body); return res; };
    await m.exportCsv(mockReq({
      method: 'GET', query: { eventId: String(ev._id) }, cookies: { ss_session: adminToken }, headers: { 'x-real-ip': '10.3.0.2' },
    }) as never, res);
    const [head, row] = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
    expect(head.replace(/"/g, '')).toBe(
      'Booking ID,QR / Ticket ID,Event,User Name,Student ID,Email,Phone,Course,Seats,Ticket Type,Status,Checked In,Amount (INR),Booking Date,Note');
    expect(row).toContain("'=HYPERLINK");
    expect(row).toContain('29/12/2026, 12:10:00 am');
  });
});

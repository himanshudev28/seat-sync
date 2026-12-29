/** "Mark as Standard" and the reset that sends no type, against the real seat-type handler. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestReplMongo } from '../server/test/replMongo';
import { mockReq, mockRes } from '../server/test/mockHttp';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startTestReplMongo();
  await (await import('../server/db.js')).default();
}, 120_000);
afterAll(() => stop?.());

describe('admin seat-type', () => {
  it('standard keeps a booked seat booked, unblocks a blocked one and cancels nothing; reset keeps the type', async () => {
    const User = (await import('../server/models/User.js')).default;
    const Seat = (await import('../server/models/Seat.js')).default;
    const Booking = (await import('../server/models/Booking.js')).default;
    const BookingSeat = (await import('../server/models/BookingSeat.js')).default;
    const { signToken } = await import('../server/api/_utils/auth.js');
    const handler = (await import('../server/api/admin/seat-type.js')).default;

    const admin = await User.create({ email: 'a@example.com', password: 'x'.repeat(20), is_admin: true });
    const token = signToken(admin);
    const event_id = admin._id;
    const [booked, blocked] = await Seat.insertMany([
      { event_id, row: 'A', number: 1, price: 100, seat_type: 'wheelchair', status: 'booked' },
      { event_id, row: 'A', number: 2, price: 100, seat_type: 'blocked', status: 'reserved' },
    ]);
    const booking = await Booking.create({ event_id, user_id: admin._id, total_price: 100, status: 'confirmed' });
    await BookingSeat.create({ booking_id: booking._id, seat_id: booked._id });

    const patch = async (body: unknown) => {
      const res = mockRes();
      await handler(mockReq({ method: 'PATCH', body, cookies: { ss_session: token }, headers: { origin: 'http://localhost:8080' } }) as never, res as never);
      expect(res.statusCode).toBe(200);
    };
    const seat = async (id: unknown) => (await Seat.findById(id).lean())!;

    await patch({ seatIds: [String(booked._id), String(blocked._id)], seat_type: 'standard' });
    expect(await seat(booked._id)).toMatchObject({ seat_type: 'standard', status: 'booked' });
    expect(await seat(blocked._id)).toMatchObject({ seat_type: 'standard', status: 'available' });
    expect((await Booking.findById(booking._id).lean())!.status).toBe('confirmed');
    expect(await BookingSeat.countDocuments({ booking_id: booking._id })).toBe(1);

    await Seat.updateOne({ _id: booked._id }, { seat_type: 'wheelchair' });
    await patch({ seatIds: [String(booked._id)], forceStatus: 'available' });
    expect(await seat(booked._id)).toMatchObject({ seat_type: 'wheelchair', status: 'available' });
    expect((await Booking.findById(booking._id).lean())!.status).toBe('cancelled');
  });

  it('a blocked seat is not counted as held, in event analytics or in the dashboard capacity', async () => {
    const User = (await import('../server/models/User.js')).default;
    const Event = (await import('../server/models/Event.js')).default;
    const Seat = (await import('../server/models/Seat.js')).default;
    const { signToken } = await import('../server/api/_utils/auth.js');
    const call = async (path: string, o: { method?: string; body?: unknown; query?: Record<string, string> }) => {
      const res = mockRes() as ReturnType<typeof mockRes> & { body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
      const handler = (await import(`../server/api/admin/${path}.ts`)).default;
      await handler(mockReq({ ...o, cookies: { ss_session: token }, headers: { origin: 'http://localhost:8080' } }) as never, res as never);
      expect(res.statusCode).toBe(200);
      return res.body;
    };
    const admin = await User.create({ email: 'b@example.com', password: 'x'.repeat(20), is_admin: true });
    const token = signToken(admin);
    const event = await Event.create({ title: 'Hall', description: 'd', date: new Date(Date.now() + 86_400_000), location: 'l', category: 'Movie', created_by: 'x', is_published: true });
    const seats = await Seat.insertMany([1, 2, 3].map((number) => ({ event_id: event._id, row: 'A', number, price: 100 })));
    await call('seat-type', { method: 'PATCH', body: { seatIds: [String(seats[0]._id)], seat_type: 'blocked' } });
    await Seat.updateOne({ _id: seats[1]._id }, { status: 'reserved', heldUntil: new Date(Date.now() + 60_000) });

    expect((await call('analytics', { query: { eventId: String(event._id) } })).held_seats).toBe(1);
    expect((await call('stats', { query: {} })).capacity).toMatchObject({ sellable: 2, held: 1 });
  });
});

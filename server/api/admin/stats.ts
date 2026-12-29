import type { VercelRequest, VercelResponse } from '@vercel/node';
import mongoose from 'mongoose';
import dbConnect from '../../db.js';
import Booking from '../../models/Booking.js';
import BookingSeat from '../../models/BookingSeat.js';
import Event from '../../models/Event.js';
import Seat from '../../models/Seat.js';
import User from '../../models/User.js';
import { setCorsHeaders } from '../_utils/cors.js';
import { requireAdmin } from '../_utils/auth.js';
import { badRequest, handleApiError } from '../_utils/http.js';
import {
  DAY_MS, TIMEZONE, activeHoldExpr, istDate, istMidnight, percent,
} from './_reporting.js';

type Id = mongoose.Types.ObjectId;
type EventInfo = { _id: Id; title: string; date: Date; category?: string; is_sample?: boolean };

function parseParams(query: VercelRequest['query']) {
  const days = query.days ?? '30';
  const samples = query.samples ?? '1';
  if (days !== '7' && days !== '30' && days !== '90') throw badRequest('days must be 7, 30 or 90');
  if (samples !== '0' && samples !== '1') throw badRequest('samples must be 0 or 1');
  return { days: Number(days), samples: samples === '1' };
}

// Dashboard figures, computed in the database so they stay correct past the first page of any list
// and never load a whole collection into the function.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    await dbConnect();
    await requireAdmin(req);
    const { days, samples } = parseParams(req.query);

    const now = new Date();
    const start = new Date(istMidnight(now).getTime() - (days - 1) * DAY_MS);
    const previousStart = new Date(start.getTime() - days * DAY_MS);
    const since30 = new Date(now.getTime() - 30 * DAY_MS);

    // With samples=0, sample events and everything booked on them are left out.
    const eventFilter: Record<string, unknown> = samples ? {} : { is_sample: { $ne: true } };
    const sampleIds = samples ? [] : await Event.distinct('_id', { is_sample: true });
    const bookingFilter: Record<string, unknown> = sampleIds.length ? { event_id: { $nin: sampleIds } } : {};
    const startedIds = await Event.distinct('_id', { ...eventFilter, date: { $lte: now } });

    const [
      totalEvents, publishedEvents, totalUsers, adminUsers, newUsersThisMonth, newCurrent, newPrevious,
      statusRows, rangeRows, categoryRows, upcoming, checkinRows,
    ] = await Promise.all([
      Event.countDocuments(eventFilter),
      Event.countDocuments({ ...eventFilter, is_published: true }),
      User.countDocuments({}),
      User.countDocuments({ is_admin: true }),
      User.countDocuments({ created_at: { $gte: since30 } }),
      User.countDocuments({ created_at: { $gte: start } }),
      User.countDocuments({ created_at: { $gte: previousStart, $lt: start } }),
      Booking.aggregate([
        { $match: bookingFilter },
        { $group: { _id: '$status', count: { $sum: 1 }, revenue: { $sum: '$total_price' } } },
      ]),
      // One pass over the range and the period before it (created_at index).
      Booking.aggregate([
        { $match: { ...bookingFilter, created_at: { $gte: previousStart } } },
        { $lookup: {
          from: BookingSeat.collection.name, localField: '_id', foreignField: 'booking_id', as: 'links',
          pipeline: [{ $project: { _id: 1 } }],
        } },
        { $project: {
          event_id: 1, total_price: 1, created_at: 1, seats: { $size: '$links' },
          current: { $gte: ['$created_at', start] },
          sold: { $eq: ['$status', 'confirmed'] },
          cancelled: { $eq: ['$status', 'cancelled'] },
        } },
        { $facet: {
          periods: [{ $group: {
            _id: '$current',
            bookings: { $sum: { $cond: ['$sold', 1, 0] } },
            revenue: { $sum: { $cond: ['$sold', '$total_price', 0] } },
            seats: { $sum: { $cond: ['$sold', '$seats', 0] } },
            cancelled: { $sum: { $cond: ['$cancelled', 1, 0] } },
          } }],
          trend: [
            { $match: { current: true, sold: true } },
            { $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: TIMEZONE } },
              count: { $sum: 1 }, revenue: { $sum: '$total_price' },
            } },
          ],
          hours: [
            { $match: { current: true, sold: true } },
            { $group: { _id: { $hour: { date: '$created_at', timezone: TIMEZONE } }, count: { $sum: 1 } } },
          ],
          events: [
            { $match: { current: true, sold: true } },
            { $group: { _id: '$event_id', revenue: { $sum: '$total_price' }, seats: { $sum: '$seats' } } },
          ],
        } },
      ]),
      Event.aggregate([
        { $match: eventFilter },
        { $group: { _id: { $ifNull: ['$category', 'Uncategorized'] }, count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
      Event.find({ ...eventFilter, is_published: true, date: { $gt: now } })
        .select('title date is_sample')
        .sort({ date: 1 })
        .limit(500)
        .lean() as unknown as Promise<EventInfo[]>,
      Booking.aggregate([
        { $match: { status: 'confirmed', event_id: { $in: startedIds } } },
        { $group: { _id: null, eligible: { $sum: 1 }, checked_in: { $sum: { $cond: ['$checked_in', 1, 0] } } } },
      ]),
    ]);

    type Period = { _id: boolean; bookings: number; revenue: number; seats: number; cancelled: number };
    const range = rangeRows[0] as {
      periods: Period[];
      trend: { _id: string; count: number; revenue: number }[];
      hours: { _id: number; count: number }[];
      events: { _id: Id; revenue: number; seats: number }[];
    };
    const period = (current: boolean, newUsers: number) => {
      const p = range.periods.find((r) => r._id === current);
      return {
        bookings: p?.bookings ?? 0, revenue: p?.revenue ?? 0, seats: p?.seats ?? 0,
        cancelled: p?.cancelled ?? 0, new_users: newUsers,
      };
    };

    const trendMap = new Map(range.trend.map((r) => [r._id, r]));
    const bookingTrend = Array.from({ length: days }, (_, i) => {
      const date = istDate(start.getTime() + i * DAY_MS);
      return { date, count: trendMap.get(date)?.count ?? 0, revenue: trendMap.get(date)?.revenue ?? 0 };
    });
    const byHour = Array.from({ length: 24 }, (_, h) => range.hours.find((r) => r._id === h)?.count ?? 0);

    // Revenue per event and per category, from the range's sold bookings.
    const soldEvents = (await Event.find({ _id: { $in: range.events.map((e) => e._id) } })
      .select('title category is_sample')
      .lean()) as unknown as EventInfo[];
    const info = new Map(soldEvents.map((e) => [String(e._id), e]));
    const revenueRows: { event_id: string | null; title: string; revenue: number; seats: number; is_sample: boolean }[] = [];
    const deleted = { event_id: null, title: 'Deleted event', revenue: 0, seats: 0, is_sample: false };
    let anyDeleted = false;
    const byCategory = new Map<string, { revenue: number; seats: number }>();
    for (const row of range.events) {
      const event = info.get(String(row._id));
      if (!event) {
        anyDeleted = true;
        deleted.revenue += row.revenue;
        deleted.seats += row.seats;
        continue;
      }
      revenueRows.push({
        event_id: String(row._id), title: event.title, revenue: row.revenue, seats: row.seats, is_sample: !!event.is_sample,
      });
      const key = event.category ?? 'Uncategorized';
      const sum = byCategory.get(key) ?? { revenue: 0, seats: 0 };
      byCategory.set(key, { revenue: sum.revenue + row.revenue, seats: sum.seats + row.seats });
    }
    if (anyDeleted) revenueRows.push(deleted);
    revenueRows.sort((a, b) => b.revenue - a.revenue || b.seats - a.seats);

    const seatRows = (await Seat.aggregate([
      { $match: { event_id: { $in: upcoming.map((e) => e._id) }, seat_type: { $ne: 'blocked' } } },
      { $group: {
        _id: '$event_id',
        sellable: { $sum: 1 },
        booked: { $sum: { $cond: [{ $eq: ['$status', 'booked'] }, 1, 0] } },
        held: { $sum: { $cond: [activeHoldExpr(now), 1, 0] } },
      } },
    ])) as { _id: Id; sellable: number; booked: number; held: number }[];
    const seatsOf = new Map(seatRows.map((r) => [String(r._id), r]));
    const capacity = seatRows.reduce(
      (c, r) => ({ sellable: c.sellable + r.sellable, booked: c.booked + r.booked, held: c.held + r.held }),
      { sellable: 0, booked: 0, held: 0 },
    );
    const topEvents = upcoming
      .flatMap((e) => {
        const s = seatsOf.get(String(e._id));
        return s
          ? [{
              event_id: String(e._id), title: e.title, date: e.date, sellable: s.sellable, booked: s.booked,
              pct: percent(s.booked, s.sellable), is_sample: !!e.is_sample,
            }]
          : [];
      })
      // Stable sort: equal events stay in date order.
      .sort((a, b) => b.booked / b.sellable - a.booked / a.sellable || b.booked - a.booked)
      .slice(0, 8);

    const status = new Map(
      (statusRows as { _id: string; count: number; revenue: number }[]).map((r) => [r._id, r]),
    );
    const count = (s: string) => status.get(s)?.count ?? 0;
    const confirmed = count('confirmed');
    const checkin = (checkinRows[0] as { eligible: number; checked_in: number } | undefined) ?? { eligible: 0, checked_in: 0 };

    return res.status(200).json({
      events: { total: totalEvents, published: publishedEvents, drafts: totalEvents - publishedEvents },
      users: { total: totalUsers, admins: adminUsers, newThisMonth: newUsersThisMonth },
      bookings: {
        total: [...status.values()].reduce((n, r) => n + r.count, 0),
        confirmed,
        cancelled: count('cancelled'),
        pending: count('pending'),
        refunded: count('refunded'),
        revenue: status.get('confirmed')?.revenue ?? 0,
      },
      range: { days, from: istDate(start), to: istDate(now), timezone: TIMEZONE },
      current: period(true, newCurrent),
      previous: period(false, newPrevious),
      bookingTrend,
      revenueByEvent: revenueRows.slice(0, 8),
      categoryBreakdown: (categoryRows as { _id: string; count: number }[]).map((c) => ({
        category: c._id, count: c.count, ...(byCategory.get(c._id) ?? { revenue: 0, seats: 0 }),
      })),
      capacity: { ...capacity, pct: percent(capacity.booked, capacity.sellable) },
      topEvents,
      checkin: {
        eligible: checkin.eligible,
        checked_in: checkin.checked_in,
        pct: checkin.eligible ? percent(checkin.checked_in, checkin.eligible) : null,
      },
      byHour,
    });
  } catch (err) {
    return handleApiError(res, err, '[api/admin/stats]');
  }
}

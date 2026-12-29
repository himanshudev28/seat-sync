import type { VercelRequest, VercelResponse } from '@vercel/node';
import mongoose from 'mongoose';
import dbConnect from '../../db.js';
import Seat from '../../models/Seat.js';
import Booking from '../../models/Booking.js';
import User from '../../models/User.js';
import { setCorsHeaders } from '../_utils/cors.js';
import { requireAdmin } from '../_utils/auth.js';
import { handleApiError } from '../_utils/http.js';
import { objectId } from '../_utils/validate.js';
import BookingSeat from '../../models/BookingSeat.js';
import { tierOfRow } from '../../seatPricing.js';
import {
  DAY_MS, TIMEZONE, activeHoldExpr, istDate, istMidnight, percent,
} from './_reporting.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(res, req);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    await dbConnect();
    await requireAdmin(req);
    const eventId = objectId(req.query.eventId);

    const eventObjId = new mongoose.Types.ObjectId(eventId);
    const now = new Date();
    // The last 14 India days, today included.
    const trendStart = new Date(istMidnight(now).getTime() - 13 * DAY_MS);
    const sold = { $eq: ['$status', 'confirmed'] };
    const checkedIn = { $and: [sold, '$checked_in'] };
    const countIf = (cond: unknown) => ({ $sum: { $cond: [cond, 1, 0] } });

    // All counts computed in MongoDB — nothing loaded into Node.js heap
    const [seatStats, rowStats, bookingStats, trendRaw, topUsersRaw] = await Promise.all([
      // Seat counts grouped by status/type in one pass
      Seat.aggregate([
        { $match: { event_id: eventObjId } },
        { $group: {
          _id: null,
          total:     { $sum: 1 },
          available: countIf({ $eq: ['$status', 'available'] }),
          booked:    countIf({ $eq: ['$status', 'booked'] }),
          reserved:  countIf({ $eq: ['$status', 'reserved'] }),
          // Blocking also sets status 'reserved' (with no expiry), so it has to be left out here.
          held:      countIf({ $and: [activeHoldExpr(now), { $ne: ['$seat_type', 'blocked'] }] }),
          vip:       countIf({ $eq: ['$seat_type', 'vip'] }),
          wheelchair: countIf({ $eq: ['$seat_type', 'wheelchair'] }),
          blocked:   countIf({ $eq: ['$seat_type', 'blocked'] }),
        }},
      ]),
      // Per row, for the price sections
      Seat.aggregate([
        { $match: { event_id: eventObjId } },
        { $group: {
          _id: '$row',
          sellable: countIf({ $ne: ['$seat_type', 'blocked'] }),
          booked: countIf({ $and: [{ $eq: ['$status', 'booked'] }, { $ne: ['$seat_type', 'blocked'] }] }),
          revenue: { $sum: { $cond: [{ $eq: ['$status', 'booked'] }, '$price', 0] } },
        }},
      ]),
      Booking.aggregate([
        { $match: { event_id: eventObjId } },
        { $lookup: {
          from: BookingSeat.collection.name, localField: '_id', foreignField: 'booking_id', as: 'links',
          pipeline: [{ $project: { _id: 1 } }],
        } },
        { $group: {
          _id: null,
          total:      { $sum: 1 },
          confirmed:  countIf(sold),
          pending:    countIf({ $eq: ['$status', 'pending'] }),
          cancelled:  countIf({ $eq: ['$status', 'cancelled'] }),
          refunded:   countIf({ $eq: ['$status', 'refunded'] }),
          revenue:    { $sum: { $cond: [sold, '$total_price', 0] } },
          checked_in: countIf(checkedIn),
          checked_in_seats: { $sum: { $cond: [checkedIn, { $size: '$links' }, 0] } },
        }},
      ]),
      Booking.aggregate([
        { $match: { event_id: eventObjId, status: 'confirmed', created_at: { $gte: trendStart } } },
        { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: TIMEZONE } },
          count: { $sum: 1 },
        }},
      ]),
      // Top 5 users by booking count for this event
      Booking.aggregate([
        { $match: { event_id: eventObjId, status: 'confirmed' } },
        { $group: { _id: '$user_id', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
        { $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user',
          pipeline: [{ $project: { first_name: 1, last_name: 1, email: 1, student_id: 1, course: 1 } }],
        }},
        { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      ]),
    ]);

    const s = seatStats[0] ?? { total: 0, available: 0, booked: 0, reserved: 0, held: 0, vip: 0, wheelchair: 0, blocked: 0 };
    const b = bookingStats[0] ?? {
      total: 0, confirmed: 0, pending: 0, cancelled: 0, refunded: 0, revenue: 0, checked_in: 0, checked_in_seats: 0,
    };

    // Build trend array for last 14 days, filling zeros for missing days
    const trendMap = new Map((trendRaw as { _id: string; count: number }[]).map((r) => [r._id, r.count]));
    const trend = Array.from({ length: 14 }, (_, i) => {
      const date_iso = istDate(trendStart.getTime() + i * DAY_MS);
      return { date: `${Number(date_iso.slice(5, 7))}/${Number(date_iso.slice(8))}`, date_iso, count: trendMap.get(date_iso) ?? 0 };
    });

    // Rows in seat-map order (A..Z, then AA..), split into thirds the same way seats are priced.
    const rows = (rowStats as { _id: string; sellable: number; booked: number; revenue: number }[])
      .sort((x, y) => x._id.length - y._id.length || x._id.localeCompare(y._id));
    const tiers = ['Front', 'Back', 'Balcony'].map((label) => ({ label, sellable: 0, booked: 0, revenue: 0 }));
    rows.forEach((row, i) => {
      const tier = tiers[tierOfRow(i, rows.length)];
      tier.sellable += row.sellable;
      tier.booked += row.booked;
      tier.revenue += row.revenue;
    });

    const most_active_users = (topUsersRaw as { _id: unknown; count: number; user?: { first_name?: string; last_name?: string; email?: string; student_id?: string; course?: string } }[]).map((r) => ({
      name: [r.user?.first_name, r.user?.last_name].filter(Boolean).join(' ') || r.user?.email || 'Unknown',
      email: r.user?.email ?? '',
      student_id: r.user?.student_id ?? null,
      course: r.user?.course ?? null,
      bookings: r.count,
    }));

    return res.status(200).json({
      total_seats: s.total,
      available_seats: s.available,
      booked_seats: s.booked,
      reserved_seats: s.reserved,
      held_seats: s.held,
      vip_seats: s.vip,
      wheelchair_seats: s.wheelchair ?? 0,
      blocked_seats: s.blocked,
      total_bookings: b.total,
      confirmed_bookings: b.confirmed,
      pending_bookings: b.pending,
      cancelled_bookings: b.cancelled,
      refunded_bookings: b.refunded,
      revenue: b.revenue,
      checked_in: b.checked_in,
      checked_in_seats: b.checked_in_seats,
      // Blocked seats can't be sold, so they don't count toward capacity.
      occupancy_pct: percent(s.booked, s.total - s.blocked),
      tiers,
      booking_trend: trend,
      most_active_users,
    });
  } catch (err) {
    return handleApiError(res, err, '[api/admin/analytics]');
  }
}

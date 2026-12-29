import mongoose from 'mongoose';
import Event from '../../models/Event.js';
import User from '../../models/User.js';
import { escapeRegex, str } from '../_utils/validate.js';

/** Users whose name, email, student id or phone contains the text (literal, case-insensitive). */
export function userSearchFilter(q: string): Record<string, unknown> {
  const s = escapeRegex(str(q, { max: 100 }));
  const like = { $regex: s, $options: 'i' };
  return {
    $or: [
      { email: like },
      { first_name: like },
      { last_name: like },
      { student_id: like },
      { phone_number: like },
      // "First Last" typed together
      { $expr: { $regexMatch: {
        input: { $concat: [{ $ifNull: ['$first_name', ''] }, ' ', { $ifNull: ['$last_name', ''] }] },
        regex: s, options: 'i',
      } } },
    ],
  };
}

/** A booking filter for free text: customer, event title or booking id. null = no search. */
export async function bookingSearchFilter(q: unknown): Promise<Record<string, unknown> | null> {
  if (typeof q !== 'string' || !q.trim()) return null;
  const raw = q.trim();
  const users = userSearchFilter(raw);
  // Uncapped: a cap would silently drop bookings of the matches beyond it. Ids only.
  const [matchingUsers, matchingEvents] = await Promise.all([
    User.find(users).select('_id').lean(),
    Event.find({ title: { $regex: escapeRegex(raw), $options: 'i' } }).select('_id').lean(),
  ]);
  const or: Record<string, unknown>[] = [
    { user_id: { $in: matchingUsers.map((u) => u._id) } },
    { event_id: { $in: matchingEvents.map((e) => e._id) } },
  ];
  if (/^[a-f\d]{24}$/i.test(raw)) or.push({ _id: new mongoose.Types.ObjectId(raw) });
  return { $or: or };
}

// Data half of 4-sample-events.sh: run it through that script, which takes the backup first.
// Env: SS_URI (never printed), SS_APPLY=1, SS_UNDO=1; SS_CHECK=1 with SS_TARGET only reports the target.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose from 'mongoose';

export const CREATED_BY = 'seatsync-samples';
const SAMPLES = fileURLToPath(new URL('../../server/sampleEvents.json', import.meta.url));

/** The same _id for the same key on every run, so a second apply finds what the first one made. */
export const stableId = (key) =>
  new mongoose.mongo.ObjectId(createHash('sha256').update(`${CREATED_BY}:${key}`).digest('hex').slice(0, 24));

// Cinema pricing, the same rule as server/seatPricing.ts (a test compares the two): thirds by
// distance from the screen, front cheapest, each step 25% of the base rounded to ₹10.
const tierStep = (base) => (base > 0 ? Math.max(10, Math.round((base * 0.25) / 10) * 10) : 0);
const rowLetter = (i) =>
  i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor((i - 26) / 26), 65 + ((i - 26) % 26));

/** The documents for one sample, with every schema default written as mongoose would store it. */
export function buildDocs(sample, now = new Date()) {
  const { key, rows, cols, date, ...fields } = sample;
  const _id = stableId(key);
  const event = {
    _id,
    title: fields.title,
    description: fields.description,
    date: new Date(date),
    location: fields.location,
    price: fields.price,
    category: fields.category,
    image_url: fields.image_url ?? null,
    is_free: !!fields.is_free,
    is_published: true,
    is_featured: !!fields.is_featured,
    is_spotlight: !!fields.is_spotlight,
    is_sample: true,
    created_by: CREATED_BY,
    max_seats_per_user: fields.max_seats_per_user ?? 10,
    is_bookings_open: true,
    max_tickets_per_event: null,
    banned_users: [],
    ticket_settings: {
      issuer: null,
      show_holder: true,
      show_student_id: false,
      show_course: false,
      student_id_label: 'Student ID',
      course_label: 'Course',
      note: 'Sample event. Not a real show.',
    },
    created_at: now,
    updated_at: now,
    __v: 0,
  };
  const base = event.is_free ? 0 : event.price;
  const size = Math.ceil(rows / 3);
  const seats = [];
  for (let r = 0; r < rows; r++) {
    const row = rowLetter(r);
    const price = base > 0 ? base + Math.min(2, Math.floor(r / size)) * tierStep(base) : 0;
    for (let number = 1; number <= cols; number++) {
      seats.push({
        _id: stableId(`${key}:${row}:${number}`),
        event_id: _id,
        number,
        price,
        row,
        status: 'available',
        seat_type: 'standard',
        label: null,
        heldBy: null,
        heldUntil: null,
        heldSince: null,
        version: 0,
        created_at: now,
        updated_at: now,
        __v: 0,
      });
    }
  }
  return { event, seats };
}

async function insert(db, client, apply) {
  const events = db.collection('events');
  const seats = db.collection('seats');
  let added = 0, addedSeats = 0, skipped = 0;
  for (const sample of JSON.parse(readFileSync(SAMPLES, 'utf8'))) {
    const docs = buildDocs(sample);
    const label = JSON.stringify(docs.event.title);
    if (await events.findOne({ _id: docs.event._id }, { projection: { _id: 1 } })) {
      skipped++;
      console.log(`SKIP  ${label}: already there`);
      continue;
    }
    if (apply) {
      // One transaction per event: never an event without its seats.
      await client.withSession((session) =>
        session.withTransaction(async () => {
          await events.insertOne(docs.event, { session });
          await seats.insertMany(docs.seats, { session });
        }),
      );
    }
    added++;
    addedSeats += docs.seats.length;
    console.log(`${apply ? 'ADDED' : 'PLAN '} ${label}: ${docs.event.date.toISOString().slice(0, 10)}, ${docs.seats.length} seats`);
  }
  console.log(`\n${apply ? 'Added' : 'Would add'} ${added} event(s) and ${addedSeats} seats; skipped ${skipped}.`);
}

async function undo(db, client, apply) {
  const events = db.collection('events');
  const seats = db.collection('seats');
  const bookings = db.collection('bookings');
  const mine = { is_sample: true, created_by: CREATED_BY };
  let removed = 0, removedSeats = 0, kept = 0;
  for (const ev of await events.find(mine, { projection: { title: 1 } }).toArray()) {
    const label = JSON.stringify(ev.title);
    let why = '', count = 0;
    await client.withSession((session) =>
      session.withTransaction(async () => {
        why = '';
        const booked = await bookings.countDocuments({ event_id: ev._id }, { session });
        // An expired hold stays "reserved" until someone acts on the event: it does not count.
        const busy = await seats.countDocuments(
          {
            event_id: ev._id,
            $or: [
              { status: 'booked' },
              { status: 'reserved', $or: [{ heldUntil: null }, { heldUntil: { $gt: new Date() } }] },
            ],
          },
          { session },
        );
        count = await seats.countDocuments({ event_id: ev._id }, { session });
        if (booked || busy) {
          why = `${booked} booking(s), ${busy} seat(s) booked or held`;
          return;
        }
        // Only admin edits write an event after it is created; bookings and holds do not.
        const now = await events.findOne({ _id: ev._id }, { session, projection: { created_at: 1, updated_at: 1 } });
        if (!now || now.updated_at?.getTime() !== now.created_at?.getTime()) {
          why = 'edited since it was added';
          return;
        }
        if (!apply) return;
        await seats.deleteMany({ event_id: ev._id }, { session });
        await events.deleteOne({ _id: ev._id, ...mine }, { session });
      }),
    );
    if (why) {
      kept++;
      console.log(`KEEP  ${label}: ${why}`);
    } else {
      removed++;
      removedSeats += count;
      console.log(`${apply ? 'REMOVED' : 'PLAN   remove'} ${label}: ${count} seats`);
    }
  }
  console.log(`\n${apply ? 'Removed' : 'Would remove'} ${removed} sample event(s) and ${removedSeats} seats; kept ${kept}.`);
}

/** Says which database this is, so a wrong or empty one is obvious before anything is written. */
async function check(db, target) {
  const counts = {};
  for (const name of ['events', 'seats', 'bookings', 'users']) counts[name] = await db.collection(name).countDocuments();
  console.log(`== Database "${db.databaseName}": ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  if (target !== 'LOCAL' && counts.events === 0 && counts.users === 0) {
    throw new Error('this live database has no events and no users. Is it the right one? Nothing was changed.');
  }
}

async function main() {
  const { SS_URI: uri, SS_APPLY, SS_UNDO, SS_CHECK, SS_TARGET } = process.env;
  if (!uri) throw new Error('SS_URI is not set: run docs/live-db/4-sample-events.sh');
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    if (SS_CHECK === '1') await check(client.db(), SS_TARGET);
    else await (SS_UNDO === '1' ? undo : insert)(client.db(), client, SS_APPLY === '1');
  } finally {
    await client.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  });
}

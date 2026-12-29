// docs/live-db/4-sample-events.sh end to end against a throwaway local replica set.
import { execFile } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Types } from 'mongoose';
import { startTestMongo } from './mongo';
import { mockReq, mockRes } from '../server/test/mockHttp';
import samples from '../server/sampleEvents.json';
import { buildSeatLayout } from '../server/api/seats/generate';
import { buildDocs, stableId } from '../docs/live-db/sample-events.mjs';

const run = promisify(execFile);
const script = resolve('docs/live-db/4-sample-events.sh');
const repoLog = resolve('docs/LIVE-DB-LOG.md');

let stop: () => Promise<void>;
let home: string;
let log: string;

async function sh(args: string[], env: Record<string, string> = {}) {
  const uri = env.SEATSYNC_URI ?? process.env.MONGODB_URI!;
  // An empty override is passed through on purpose; LOCAL_ONLY still guards that run.
  if (env.SEATSYNC_URI === undefined && !/^mongodb:\/\/127\.0\.0\.1:/.test(uri)) throw new Error('not the local test database');
  // A minimal environment: the override is always set, so the script never reads .env.
  return run('bash', [script, ...args], {
    env: { PATH: process.env.PATH!, HOME: home, SEATSYNC_URI: uri, SEATSYNC_LOG: log, SEATSYNC_LOCAL_ONLY: '1', ...env },
  });
}

/** Runs a copy of the script whose .env is ours, to exercise the path that reads .env. */
async function shWithEnvFile(envUri: string, env: Record<string, string> = {}, args: string[] = []) {
  if (!/^mongodb:\/\/127\.0\.0\.1:/.test(envUri)) throw new Error('not the local test database');
  const repo = mkdtempSync(join(home, 'repo-'));
  mkdirSync(join(repo, 'docs/live-db'), { recursive: true });
  mkdirSync(join(repo, 'server'));
  for (const f of ['docs/live-db/4-sample-events.sh', 'docs/live-db/sample-events.mjs', 'server/sampleEvents.json']) {
    copyFileSync(resolve(f), join(repo, f));
  }
  symlinkSync(resolve('node_modules'), join(repo, 'node_modules'));
  writeFileSync(join(repo, '.env'), `MONGODB_URI="${envUri}"\n`);
  return run('bash', [join(repo, 'docs/live-db/4-sample-events.sh'), ...args], {
    env: { PATH: process.env.PATH!, HOME: home, SEATSYNC_LOCAL_ONLY: '1', ...env },
  });
}

async function load() {
  return {
    Event: (await import('../server/models/Event')).default,
    Seat: (await import('../server/models/Seat')).default,
    Booking: (await import('../server/models/Booking')).default,
    User: (await import('../server/models/User')).default,
    auth: await import('../server/api/_utils/auth'),
    events: (await import('../server/api/events')).default,
    eventById: (await import('../server/api/events/[id]')).default,
    seats: (await import('../server/api/seats')).default,
    hold: (await import('../server/api/seats/hold')).default,
    bookings: (await import('../server/api/bookings')).default,
  };
}
let m: Awaited<ReturnType<typeof load>>;
let userId: string;
let token: string;
let realId: string;

beforeAll(async () => {
  stop = await startTestMongo();
  home = mkdtempSync(join(tmpdir(), 'ss-samples-'));
  log = join(home, 'log.md');
  m = await load();
  await (await import('../server/db')).default();
  await Promise.all([m.Event.init(), m.Seat.init()]);

  const user = await m.User.create({ email: 'someone@example.com' });
  userId = String(user._id);
  token = m.auth.signToken({ _id: user._id, email: user.email, token_version: 0 });
  const real = await m.Event.create({
    title: 'Real event', description: 'd', date: new Date(Date.now() + 86_400_000), location: 'Hall, Pune',
    price: 100, category: 'Meetup', is_published: true, created_by: 'admin',
  });
  realId = String(real._id);
  await m.Seat.create({ event_id: real._id, row: 'A', number: 1, price: 100 });
  await m.Booking.create({ event_id: real._id, user_id: new Types.ObjectId(), total_price: 100 });
});

afterAll(async () => {
  await stop();
  if (home) rmSync(home, { recursive: true, force: true });
});

const untouched = async () => ({
  real: await m.Event.findById(realId).lean(),
  realSeats: await m.Seat.find({ event_id: realId }).lean(),
  bookings: await m.Booking.find({ event_id: realId }).lean(),
  users: await m.User.find().lean(),
});

async function call(h: unknown, o: Parameters<typeof mockReq>[0], signedIn = false) {
  const res = mockRes();
  await (h as (a: unknown, b: unknown) => Promise<unknown>)(
    mockReq({
      ...o,
      cookies: signedIn ? { ss_session: token } : undefined,
      headers: { 'x-real-ip': '10.0.0.1', origin: 'http://localhost:8080' },
    }),
    res,
  );
  return res;
}

describe('sample-events script', () => {
  it('prices and labels rows exactly like the app', () => {
    for (const s of samples) {
      const mine = buildDocs(s).seats.map(({ row, number, price }) => ({ row, number, price }));
      const app = buildSeatLayout({ numberOfRows: s.rows, numberOfColumns: s.cols }, s.is_free ? 0 : s.price).seats;
      expect(mine).toEqual(app);
    }
  });

  it('writes documents in the shape mongoose stores', async () => {
    const { event, seats } = buildDocs(samples[0]);
    const viaModel = new m.Event({ ...event }).toObject();
    expect(Object.keys(event).sort()).toEqual(
      [...new Set([...Object.keys(viaModel), 'created_at', 'updated_at', '__v'])].sort(),
    );
    expect(event.ticket_settings).toEqual(viaModel.ticket_settings);
    const seat = new m.Seat({ ...seats[0] }).toObject();
    expect(Object.keys(seats[0]).sort()).toEqual(
      [...new Set([...Object.keys(seat), 'created_at', 'updated_at', '__v'])].sort(),
    );
    expect(event.date).toBeInstanceOf(Date);
    expect(seats[0].event_id).toBeInstanceOf(Types.ObjectId.prototype.constructor);
  });

  it('refuses an empty override, a remote host under LOCAL_ONLY, and unknown options', async () => {
    await expect(sh([], { SEATSYNC_URI: '' })).rejects.toMatchObject({ code: 1 });
    await expect(sh([], { SEATSYNC_URI: 'mongodb+srv://u:p@cluster.example.net/db' })).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining('Target: LIVE'),
    });
    await expect(sh(['--aply'])).rejects.toMatchObject({ code: 2 });
  });

  it('reads the URI from .env and refuses a different exported MONGODB_URI', async () => {
    const uri = process.env.MONGODB_URI!;
    await expect(shWithEnvFile(uri, { MONGODB_URI: 'mongodb://127.0.0.1:1/other' })).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining('differs from the one in .env'),
    });
    expect((await shWithEnvFile(uri, { MONGODB_URI: uri })).stdout).toContain('Database "seatsync_test"');
    expect((await shWithEnvFile(uri)).stdout).toContain('Would add 16 event(s)');
  });

  it('refuses a live target with no events and no users', async () => {
    const empty = process.env.MONGODB_URI!.replace('/seatsync_test', '/empty_db');
    const check = (SS_TARGET: string, SS_URI: string) =>
      run('node', ['docs/live-db/sample-events.mjs'], { env: { PATH: process.env.PATH!, SS_URI, SS_CHECK: '1', SS_TARGET } });
    await expect(check('LIVE', empty)).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining('Database "empty_db": 0 events, 0 seats, 0 bookings, 0 users'),
    });
    await expect(check('LOCAL', empty)).resolves.toBeTruthy();
    await expect(check('LIVE', process.env.MONGODB_URI!)).resolves.toBeTruthy();
  });

  it('keeps the URI out of mongodump arguments and removes its config file, even on failure', async () => {
    const bin = join(home, 'bin');
    const tmp = join(home, 'tmp');
    mkdirSync(bin);
    mkdirSync(tmp);
    const seen = join(home, 'seen');
    // A stand-in mongodump that records how it was called, then fails.
    writeFileSync(
      join(bin, 'mongodump'),
      `#!/bin/sh\necho "$@" > "${seen}"\nf=\${1#--config=}\nls -l "$f" >> "${seen}"\ncat "$f" >> "${seen}"\nexit 3\n`,
    );
    chmodSync(join(bin, 'mongodump'), 0o755);
    await expect(sh(['--apply'], { PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmp })).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining('backup did not complete (mongodump exit 3)'),
    });
    const [args, mode, config] = readFileSync(seen, 'utf8').split('\n');
    expect(args).not.toContain('mongodb');
    expect(mode.startsWith('-rw-------')).toBe(true);
    expect(config).toBe(`uri: "${process.env.MONGODB_URI}"`);
    expect(readdirSync(tmp)).toEqual([]);
    expect(await m.Event.countDocuments()).toBe(1);
    rmSync(join(home, 'Backups'), { recursive: true });
  });

  it('dry run writes nothing', async () => {
    const { stdout } = await sh([]);
    expect(stdout).toContain('Target: LOCAL');
    expect(stdout).toContain('Would add 16 event(s) and 2282 seats; skipped 0.');
    expect(stdout).toContain('Database "seatsync_test": 1 events, 1 seats, 1 bookings, 1 users');
    expect(stdout).not.toContain('mongodb://');
    expect(await m.Event.countDocuments()).toBe(1);
    expect(await m.Seat.countDocuments()).toBe(1);
    expect(existsSync(join(home, 'Backups'))).toBe(false);
    expect(existsSync(log)).toBe(false);
  });

  it('apply backs up, inserts once, and leaves everything else alone', async () => {
    const before = await untouched();
    const logBefore = readFileSync(repoLog, 'utf8');
    const first = await sh(['--apply']);
    expect(first.stdout).toContain('Added 16 event(s) and 2282 seats; skipped 0.');
    expect(await m.Event.countDocuments({ is_sample: true, created_by: 'seatsync-samples' })).toBe(16);
    expect(await m.Seat.countDocuments()).toBe(2283);
    const backups = readdirSync(join(home, 'Backups/seatsync'));
    expect(backups).toHaveLength(1);
    expect(existsSync(join(home, 'Backups/seatsync', backups[0], 'seatsync_test', 'events.bson'))).toBe(true);

    await new Promise((r) => setTimeout(r, 1100)); // backup folders are named to the second
    const second = await sh(['--apply']);
    expect(second.stdout).toContain('Added 0 event(s) and 0 seats; skipped 16.');
    expect(await m.Seat.countDocuments()).toBe(2283);
    expect(await untouched()).toEqual(before);
    expect(readFileSync(log, 'utf8')).toContain('add sample events');
    expect(readFileSync(repoLog, 'utf8')).toBe(logBefore);
  });

  it('the inserted events work through the real handlers: list, facets, seats, hold, booking', async () => {
    const list = await call(m.events, { method: 'GET', query: { published: 'true' } });
    const rows = list.body as { title: string; is_sample?: boolean; total_seats: number }[];
    expect(rows.filter((e) => e.is_sample)).toHaveLength(16);
    expect(rows.find((e) => e.title === 'The Last Lighthouse of Kutch')?.total_seats).toBe(128);

    const facets = await call(m.events, { method: 'GET', query: { facets: 'true' } });
    expect(facets.body).toContainEqual({ category: 'Movie', count: 7 });

    const id = String(stableId('last-lighthouse-of-kutch'));
    const one = await call(m.eventById, { method: 'GET', query: { id } });
    expect(one.body).toMatchObject({ is_sample: true, is_published: true });

    const seats = await call(m.seats, { method: 'GET', query: { eventId: id } });
    const map = seats.body as { _id: unknown; price: number }[];
    expect(map).toHaveLength(128);
    const seatId = String(map[0]._id);

    const hold = await call(m.hold, { method: 'POST', body: { eventId: id, seatIds: [seatId] } }, true);
    expect(hold.statusCode).toBe(200);
    const booking = await call(m.bookings, { method: 'POST', body: { eventId: id, seatIds: [seatId] } }, true);
    expect(booking.statusCode).toBe(201);
    expect(await m.Booking.countDocuments({ event_id: id, user_id: userId })).toBe(1);
  });

  it('unflagged samples fill the home page, and a flagged real event wins over them', async () => {
    const list = async (query: Record<string, string>) =>
      (await call(m.events, { method: 'GET', query })).body as { title: string }[];
    expect(samples.some((s) => s.is_featured || s.is_spotlight)).toBe(false);
    expect(await list({ featured: 'true' })).toHaveLength(12);
    expect(await list({ spotlight: 'true' })).toHaveLength(2);

    const flags = (on: boolean) =>
      m.Event.collection.updateOne({ _id: new Types.ObjectId(realId) }, { $set: { is_featured: on, is_spotlight: on } });
    await flags(true);
    expect((await list({ featured: 'true' })).map((e) => e.title)).toEqual(['Real event']);
    expect((await list({ spotlight: 'true' })).map((e) => e.title)).toEqual(['Real event']);
    await flags(false);
  });

  it('undo keeps booked, held and edited events and removes the rest, expired holds included', async () => {
    const before = await untouched();
    const bookedId = stableId('last-lighthouse-of-kutch');
    const heldId = stableId('robot-dadi');
    const stuckId = stableId('orbit-of-us');
    const expiredId = stableId('monsoon-goalkeeper');
    const editedId = stableId('yeti-postmaster');
    const hold = (event_id: unknown, heldUntil: Date | null) =>
      m.Seat.updateOne({ event_id }, { $set: { status: 'reserved', heldUntil } });
    await hold(heldId, new Date(Date.now() + 600_000));
    await hold(stuckId, null);
    await hold(expiredId, new Date(Date.now() - 1000));

    // The earlier hold and booking did not count as an edit of the event; an admin change does.
    const booked = (await m.Event.findById(bookedId).lean())!;
    expect(booked.updated_at).toEqual(booked.created_at);
    const admin = await m.User.create({ email: 'admin@example.com', is_admin: true });
    const res = mockRes();
    await m.eventById(
      mockReq({
        method: 'PUT',
        query: { id: String(editedId) },
        body: { location: 'New Hall, Pune' },
        cookies: { ss_session: m.auth.signToken({ _id: admin._id, email: admin.email, token_version: 0 }) },
        headers: { origin: 'http://localhost:8080' },
      }),
      res,
    );
    expect(res.statusCode).toBe(200);
    await m.User.deleteOne({ _id: admin._id });

    const dry = await sh(['--undo']);
    expect(dry.stdout).toContain('Would remove 12 sample event(s)');
    expect(await m.Event.countDocuments({ is_sample: true })).toBe(16);

    await new Promise((r) => setTimeout(r, 1100));
    const done = await sh(['--undo', '--apply']);
    expect(done.stdout).toContain('Removed 12 sample event(s)');
    expect(done.stdout).toContain('kept 4.');
    expect(done.stdout).toContain('edited since it was added');
    expect((await m.Event.find({ is_sample: true }).lean()).map((e) => String(e._id)).sort()).toEqual(
      [bookedId, heldId, stuckId, editedId].map(String).sort(),
    );
    expect(await m.Seat.countDocuments({ event_id: expiredId })).toBe(0);
    expect(await m.Seat.countDocuments()).toBe(4 * 128 + 1);
    expect(await untouched()).toEqual(before);
  });

  it('an apply that fails partway is logged, exits non-zero and gives the undo command', async () => {
    await m.Booking.deleteMany({ event_id: { $ne: realId } });
    await m.Event.deleteMany({ is_sample: true });
    await m.Seat.deleteMany({ event_id: { $ne: realId } });
    // A stray seat that collides with the third sample's seats makes its transaction fail.
    const third = buildDocs(samples[2]).seats[0];
    await m.Seat.collection.insertOne({ ...third, _id: new Types.ObjectId() });
    rmSync(log, { force: true });

    await new Promise((r) => setTimeout(r, 1100));
    const failed = await sh(['--apply']).catch((e) => e as { code: number; stdout: string; stderr: string });
    expect(failed).toMatchObject({ code: 1 });
    expect(failed.stderr).toContain(`To undo what was added: bash "${resolve('docs/live-db/4-sample-events.sh')}" --undo --apply`);
    expect(await m.Event.countDocuments({ is_sample: true })).toBe(2);
    const entry = readFileSync(log, 'utf8');
    expect(entry).toContain('FAILED PARTWAY');
    expect(entry.match(/ADDED /g)).toHaveLength(2);
    expect(entry).not.toContain('mongodb://');
  });
});

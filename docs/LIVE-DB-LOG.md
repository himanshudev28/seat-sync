
## 2026-11-01 23:13 IST - SeatSync security deploy prep (run by the user)
- `db.ratelimits.createIndex({resetAt: 1}, {expireAfterSeconds: 0})`
- `db.bookings.createIndex({ticket_token: 1}, {unique: true, sparse: true})` (skipped if duplicates)
- `db.bookingseats.deleteMany({_id: {$in: <orphans: booking missing/cancelled/refunded>}})`
- Result:
  - ratelimits TTL index: resetAt_1
  - bookings ticket_token index: ticket_token_1
  - orphan bookingseats deleted: 2 (found 2)
- Backup taken before: /Users/himanshu/Backups/seatsync/2026-11-01_2157/

## 2026-11-01 23:31 IST - SeatSync cinema pricing (run by the user)
- Per event: reversed the per-third seat prices by row distance (front cheapest). Bookings untouched.
- Backup taken before: /Users/himanshu/Backups/seatsync/2026-11-01_2331-before-cinema-pricing
- Result:
  - DONE  "Summer Rock Concert": front/middle/back 60 / 55 / 50  ->  50 / 55 / 60
  - SKIP  "Free Community Meetup": mixed prices inside a third (custom pricing); left as is
  - DONE  "Championship Finals 2026": front/middle/back 85 / 80 / 75  ->  75 / 80 / 85
  - DONE  "Romeo & Juliet - Modern Adaptation": front/middle/back 55 / 50 / 45  ->  45 / 50 / 55
  - DONE  "Tech Summit 2026": front/middle/back 35 / 30 / 25  ->  25 / 30 / 35
  - DONE  "Avenger Doomsday": front/middle/back 105 / 102 / 100  ->  100 / 102 / 105
  - Re-priced 5 event(s); skipped 1. Seats updated: 800.

## 2026-12-29 17:11 IST - SeatSync: add sample events
- Backup taken before: /Users/himanshu/Backups/seatsync/2026-12-29_171059-before-sample-events
- Result:
  - ADDED "The Last Lighthouse of Kutch": 2027-02-12, 128 seats
  - ADDED "Copper Sparrows: Monsoon Tour": 2027-03-20, 192 seats
  - ADDED "Harbour Hawks vs Marina Mantas": 2027-04-18, 192 seats
  - ADDED "Robot Dadi": 2027-05-14, 128 seats
  - ADDED "Cloudlane Dev Summit": 2027-07-17, 160 seats
  - ADDED "Chai, Chaos and Cousins": 2027-08-07, 112 seats
  - ADDED "The 11:40 to Nowhere": 2027-09-10, 128 seats
  - ADDED "The Kite Seller's Letters": 2027-10-23, 126 seats
  - ADDED "Lantern Lane Food & Music Fest": 2027-12-11, 192 seats
  - ADDED "Orbit of Us": 2028-01-14, 128 seats
  - ADDED "Ship It Sunday": 2028-02-13, 60 seats
  - ADDED "Monsoon Goalkeeper": 2028-04-16, 128 seats
  - ADDED "Deccan Kabaddi Showdown": 2028-06-24, 192 seats
  - ADDED "The Blue City Heist": 2028-08-11, 128 seats
  - ADDED "Ensemble Saanjh: Ragas at Dusk": 2028-10-14, 160 seats
  - ADDED "The Yeti Postmaster": 2028-12-16, 128 seats
  - Added 16 event(s) and 2282 seats; skipped 0.

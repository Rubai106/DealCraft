// DealCraft — SQLite storage (built-in node:sqlite, DatabaseSync).
// Relational, append-only at app level: the app never UPDATEs or DELETEs
// rows in JobVersion or Event. (Otp.used and Session/Billing status flags
// are the only mutable rows, and they are not job records.)
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// Test isolation (correction brief 2026-11-28): DEALCRAFT_DATA_DIR
// overrides the data directory (SQLite file + WAL + applink log).
// The regression suite sets it to a fresh temp dir per run so a second
// `npm test` on the same checkout sees a clean database instead of the
// previous run's rows. Unset = the historical default server/data,
// byte-identical behaviour; production is unaffected.
const DATA_DIR = process.env.DEALCRAFT_DATA_DIR
  ? path.resolve(process.env.DEALCRAFT_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'dealcraft.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

function createEventTriggers() {
  // Append-only at the storage layer, not just in code: history can never
  // be rewritten or deleted through SQL, even by a bug or a hand-written
  // query. CREATE TRIGGER IF NOT EXISTS keeps this safe for databases
  // created before the triggers existed.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS event_no_update
    BEFORE UPDATE ON Event
    BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
    CREATE TRIGGER IF NOT EXISTS event_no_delete
    BEFORE DELETE ON Event
    BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  `);
}

function init() {
  // Foreign keys: declared here for fresh databases only. CREATE TABLE
  // IF NOT EXISTS never alters an existing table, so a database created
  // before this change keeps its old schema untouched (no migration, no
  // data change) — the FKs apply to new databases. Deliberately NOT
  // constrained, because the code stores values no parent row can
  // satisfy: Event.job_id is polymorphic (bidding events store a BidJob
  // id, not a Job id); Job.worker_phone names a worker who may never
  // have registered; Billing.job_id is '' for subscription rows (no
  // job); PassportProfile/PassportEntry worker_phone and the
  // Session/Otp/OtpTransaction phone columns may precede registration.
  db.exec(`
    CREATE TABLE IF NOT EXISTS User (
      id TEXT PRIMARY KEY,
      name TEXT,
      phone TEXT UNIQUE NOT NULL,
      role TEXT CHECK (role IN ('hirer','worker')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Job (
      id TEXT PRIMARY KEY,
      hirer_id TEXT NOT NULL REFERENCES User(id),
      worker_phone TEXT NOT NULL,
      worker_name TEXT,
      trade TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT','PENDING','ACTIVE','CLOSED','DISPUTED')),
      current_version INTEGER NOT NULL DEFAULT 1,
      billing_paid INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS JobVersion (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES Job(id),
      version_no INTEGER NOT NULL,
      scope_json TEXT NOT NULL,
      price INTEGER NOT NULL,
      deadline TEXT,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Event (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL,
      type TEXT NOT NULL,
      actor TEXT,
      payload_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Payment (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES Job(id),
      amount INTEGER NOT NULL,
      method TEXT CHECK (method IN ('Cash','bKash','Nagad')),
      recorded_by TEXT,
      ack_status TEXT NOT NULL DEFAULT 'AWAITING'
        CHECK (ack_status IN ('AWAITING','ACKNOWLEDGED','DISPUTED')),
      date TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Photo (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES Job(id),
      milestone INTEGER,
      url TEXT NOT NULL,
      taken_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Dispute (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES Job(id),
      category TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS DisputeStatement (
      id TEXT PRIMARY KEY,
      dispute_id TEXT NOT NULL REFERENCES Dispute(id),
      side TEXT CHECK (side IN ('hirer','worker')),
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ChangeProposal (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES Job(id),
      proposed_by TEXT,
      price_delta INTEGER NOT NULL DEFAULT 0,
      deadline TEXT,
      reason TEXT,
      details_json TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','APPROVED','REJECTED','CLARIFICATION')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Otp (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS Session (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      phone TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS WorkerToken (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      job_id TEXT NOT NULL REFERENCES Job(id),
      action TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Billing (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      kind TEXT CHECK (kind IN ('caas','subscription')),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','VERIFIED','ACTIVE','CANCELLED')),
      created_at TEXT NOT NULL,
      verified_at TEXT
    );
    CREATE TABLE IF NOT EXISTS PassportEntry (
      id TEXT PRIMARY KEY,
      worker_phone TEXT NOT NULL,
      job_id TEXT NOT NULL REFERENCES Job(id),
      show_amounts INTEGER NOT NULL DEFAULT 0,
      show_client INTEGER NOT NULL DEFAULT 0,
      show_photos INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS LocationShare (
      job_id TEXT PRIMARY KEY REFERENCES Job(id),
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      sharing_on INTEGER NOT NULL DEFAULT 0,
      paused INTEGER NOT NULL DEFAULT 0,
      simulated INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      arrived_at TEXT
    );
    CREATE TABLE IF NOT EXISTS LocationTrail (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL REFERENCES Job(id),
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      simulated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS BidJob (
      id TEXT PRIMARY KEY,
      hirer_id TEXT NOT NULL REFERENCES User(id),
      trade TEXT NOT NULL,
      description TEXT NOT NULL,
      deadline TEXT,
      site_lat REAL,
      site_lng REAL,
      site_address TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN','ACCEPTED','CLOSED_NO_HIRE')),
      job_id TEXT REFERENCES Job(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS Bid (
      id TEXT PRIMARY KEY,
      bid_job_id TEXT NOT NULL REFERENCES BidJob(id),
      worker_phone TEXT NOT NULL REFERENCES User(phone),
      worker_name TEXT,
      amount INTEGER NOT NULL,
      note TEXT,
      earliest_start TEXT,
      worker_lat REAL,
      worker_lng REAL,
      status TEXT NOT NULL DEFAULT 'LIVE'
        CHECK (status IN ('LIVE','EXPIRED','NOT_SELECTED','ACCEPTED','WITHDRAWN')),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS BidJobPhoto (
      id TEXT PRIMARY KEY,
      bid_job_id TEXT NOT NULL REFERENCES BidJob(id),
      url TEXT NOT NULL,
      taken_at TEXT NOT NULL
    );
    -- Shareable live-trip link: one active token per job (the route
    -- reuses the existing token). Public read via GET /api/trip/:token
    -- returns position/status only — never a phone number.
    CREATE TABLE IF NOT EXISTS TripShare (
      token TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES Job(id),
      created_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tripshare_job ON TripShare(job_id);
    -- Random public WorkPassport identifier (never a phone number).
    CREATE TABLE IF NOT EXISTS PassportProfile (
      profile_id TEXT PRIMARY KEY,
      worker_phone TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL
    );
    -- Mutual dispute resolution: the hirer proposes, the worker accepts or
    -- rejects. A job returns to ACTIVE only after the worker accepts.
    CREATE TABLE IF NOT EXISTS DisputeResolution (
      id TEXT PRIMARY KEY,
      dispute_id TEXT NOT NULL REFERENCES Dispute(id),
      proposed_by TEXT NOT NULL,
      proposal TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PROPOSED'
        CHECK (status IN ('PROPOSED','ACCEPTED','REJECTED')),
      created_at TEXT NOT NULL
    );
    -- Live AppLink OTP transactions, persisted so a server restart does
    -- not lose the otpTransactionId a verification needs.
    CREATE TABLE IF NOT EXISTS OtpTransaction (
      phone TEXT NOT NULL,
      purpose TEXT NOT NULL,
      otp_transaction_id TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (phone, purpose)
    );
    -- Name/role supplied at OTP request time, held until the code is
    -- verified — the User row is created/updated ONLY after a successful
    -- verification, never before. Persisted (not an in-memory Map) so a
    -- profile started before a restart still completes after it. There
    -- is no expiry: entries live until the matching verify consumes
    -- them, exactly as the Map behaved (get-then-delete, no timestamp,
    -- no stale-entry cleanup).
    CREATE TABLE IF NOT EXISTS pending_profiles (
      phone TEXT PRIMARY KEY,
      name TEXT,
      role TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_bidjob_hirer ON BidJob(hirer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_bidjob_status ON BidJob(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_bid_job ON Bid(bid_job_id, amount);
    CREATE INDEX IF NOT EXISTS idx_bidjobphoto_job ON BidJobPhoto(bid_job_id);
    -- SMS cost ledger (ceiling pass item 14): one row per SMS actually
    -- sent (summary on activation, deadline nudge), with the segment
    -- count computed by server/src/sms.js — the same function the
    -- sender and the metrics view use, so the numbers agree. This is
    -- the unit-economics record: segments per record, not a guess.
    CREATE TABLE IF NOT EXISTS SmsLog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('summary','nudge')),
      segments INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_smslog_job ON SmsLog(job_id, kind);
    CREATE INDEX IF NOT EXISTS idx_locationtrail_job ON LocationTrail(job_id, id);
    CREATE INDEX IF NOT EXISTS idx_jobversion_job ON JobVersion(job_id, version_no);
    CREATE INDEX IF NOT EXISTS idx_event_job ON Event(job_id, id);
    CREATE INDEX IF NOT EXISTS idx_payment_job ON Payment(job_id);
    CREATE INDEX IF NOT EXISTS idx_photo_job ON Photo(job_id);
    CREATE INDEX IF NOT EXISTS idx_otp_phone ON Otp(phone, purpose, used);
    CREATE INDEX IF NOT EXISTS idx_session_token ON Session(token);
    CREATE INDEX IF NOT EXISTS idx_workertoken_token ON WorkerToken(token);
  `);
  // Migration: job-site columns on Job (older DBs were created without them).
  const cols = db.prepare('PRAGMA table_info(Job)').all().map((c) => c.name);
  for (const [name, type] of [['site_lat', 'REAL'], ['site_lng', 'REAL'], ['site_address', 'TEXT']]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE Job ADD COLUMN ${name} ${type}`);
  }
  // Migration: per-visitor demo namespace (demo isolation). Demo seed /
  // reset delete only Job rows carrying a demo_visitor tag; real jobs
  // have NULL here and are never touched by a demo endpoint.
  if (!cols.includes('demo_visitor')) db.exec('ALTER TABLE Job ADD COLUMN demo_visitor TEXT');
  // Migration: Session expiry (older DBs were created without it).
  // Sessions without an expiry are treated as expired by authedUser().
  const sessionCols = db.prepare('PRAGMA table_info(Session)').all().map((c) => c.name);
  const tripCols = db.prepare('PRAGMA table_info(TripShare)').all().map((c) => c.name);
  if (!tripCols.includes('revoked_at')) db.exec('ALTER TABLE TripShare ADD COLUMN revoked_at TEXT');
  if (!sessionCols.includes('expires_at')) db.exec('ALTER TABLE Session ADD COLUMN expires_at TEXT');
  // Migration: photo before/after label (BEFORE/AFTER; NULL = unspecified, old photos).
  const photoCols = db.prepare('PRAGMA table_info(Photo)').all().map((c) => c.name);
  if (!photoCols.includes('kind')) db.exec("ALTER TABLE Photo ADD COLUMN kind TEXT CHECK (kind IN ('BEFORE','AFTER'))");
  // Migration: Billing.user_phone, so a subscription can be linked to the
  // hirer who bought it (subscription rows have no job_id of their own).
  const billingCols = db.prepare('PRAGMA table_info(Billing)').all().map((c) => c.name);
  if (!billingCols.includes('user_phone')) db.exec('ALTER TABLE Billing ADD COLUMN user_phone TEXT');
  // Migration: hirer opt-in for publishing their name on the worker's
  // WorkPassport (default hidden; the worker cannot opt the hirer in).
  const jobCols2 = db.prepare('PRAGMA table_info(Job)').all().map((c) => c.name);
  if (!jobCols2.includes('hirer_client_opt_in')) db.exec('ALTER TABLE Job ADD COLUMN hirer_client_opt_in INTEGER NOT NULL DEFAULT 0');
  // Migration: hash chain over the Event log (Ceiling Pass, Part 2,
  // item 9). Event.hash is SHA-256(prevHash + canonical event payload),
  // computed at write time in addEvent (server/src/shared.js); the chain
  // is verified by server/src/chain.js. Events written before this
  // migration keep hash NULL and verify as "missing hash" at their index.
  const eventCols = db.prepare('PRAGMA table_info(Event)').all().map((c) => c.name);
  if (!eventCols.includes('hash')) db.exec('ALTER TABLE Event ADD COLUMN hash TEXT');
  // Append-only Event triggers (see createEventTriggers above).
  createEventTriggers();
  // Migration: Billing status 'CANCELLED' (unsubscribe). Older databases were
  // created with CHECK (status IN ('PENDING','VERIFIED','ACTIVE')) and
  // CREATE TABLE IF NOT EXISTS never updates an existing table, so an
  // unsubscribe on an old DB crashed the server with a constraint error.
  // Rebuild the table with the current constraint, preserving all rows.
  const billingSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'Billing'").get();
  if (billingSql && !billingSql.sql.includes('CANCELLED')) {
    db.exec(`
      ALTER TABLE Billing RENAME TO Billing_old;
      CREATE TABLE Billing (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        kind TEXT CHECK (kind IN ('caas','subscription')),
        amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING','VERIFIED','ACTIVE','CANCELLED')),
        created_at TEXT NOT NULL,
        user_phone TEXT
      );
      INSERT INTO Billing (id, job_id, kind, amount, status, created_at, user_phone)
        SELECT id, job_id, kind, amount, status, created_at, user_phone FROM Billing_old;
      DROP TABLE Billing_old;
    `);
  }
  // Migration: Billing.verified_at — when a CaaS charge reached VERIFIED
  // (the ৳10 record fee was paid). Rows verified before this migration
  // keep NULL: the verification time was never recorded, so it is
  // unknown, never backfilled with now(). Placed after the 'CANCELLED'
  // rebuild above: the rebuild recreates the table from an explicit
  // column list, so a migration before it would be dropped on old DBs.
  const billingCols2 = db.prepare('PRAGMA table_info(Billing)').all().map((c) => c.name);
  if (!billingCols2.includes('verified_at')) db.exec('ALTER TABLE Billing ADD COLUMN verified_at TEXT');
  // Migration: Bid status 'WITHDRAWN' (worker withdraw-bid). Older
  // databases were created with CHECK (status IN
  // ('LIVE','EXPIRED','NOT_SELECTED','ACCEPTED')) and CREATE TABLE IF
  // NOT EXISTS never updates an existing table, so a withdraw on an old
  // DB crashed with a constraint error. Rebuild the table with the
  // current constraint, preserving all rows.
  const bidSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'Bid'").get();
  if (bidSql && !bidSql.sql.includes('WITHDRAWN')) {
    db.exec(`
      ALTER TABLE Bid RENAME TO Bid_old;
      CREATE TABLE Bid (
        id TEXT PRIMARY KEY,
        bid_job_id TEXT NOT NULL REFERENCES BidJob(id),
        worker_phone TEXT NOT NULL REFERENCES User(phone),
        worker_name TEXT,
        amount INTEGER NOT NULL,
        note TEXT,
        earliest_start TEXT,
        worker_lat REAL,
        worker_lng REAL,
        status TEXT NOT NULL DEFAULT 'LIVE'
          CHECK (status IN ('LIVE','EXPIRED','NOT_SELECTED','ACCEPTED','WITHDRAWN')),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      INSERT INTO Bid (id, bid_job_id, worker_phone, worker_name, amount, note, earliest_start, worker_lat, worker_lng, status, created_at, expires_at)
        SELECT id, bid_job_id, worker_phone, worker_name, amount, note, earliest_start, worker_lat, worker_lng, status, created_at, expires_at FROM Bid_old;
      DROP TABLE Bid_old;
    `);
  }
  // Migration: BidJob deadline (nullable). A table rebuild like the
  // Billing 'CANCELLED' migration is NOT usable here: Bid and
  // BidJobPhoto carry FOREIGN KEYs to BidJob, so renaming/dropping the
  // table fails init() with 'FOREIGN KEY constraint failed' on any
  // database that already has bids (verified against a pre-change
  // database with 2 BidJobs / 11 Bids — the rebuild left the server
  // unable to boot). A nullable column needs no rebuild: ALTER TABLE
  // ... ADD COLUMN preserves the table, its rows and its indexes,
  // exactly like the Job site_lat / Session expires_at migrations
  // above. Fresh databases get the column from the CREATE TABLE.
  const bidJobCols = db.prepare('PRAGMA table_info(BidJob)').all().map((c) => c.name);
  if (!bidJobCols.includes('deadline')) db.exec('ALTER TABLE BidJob ADD COLUMN deadline TEXT');
}

function now() {
  return new Date().toISOString();
}

// Pending profiles (Item 2): name/role captured at OTP request time.
// setPendingProfile overwrites any earlier entry for the phone, exactly
// like Map.set; takePendingProfile returns the entry (or {} when there
// is none) and deletes it, exactly like Map get-then-delete on verify.
// Both statements run synchronously back-to-back with no await between,
// so no other request can interleave.
function setPendingProfile(phone, name, role) {
  db.prepare(`INSERT INTO pending_profiles (phone, name, role) VALUES (?, ?, ?)
    ON CONFLICT(phone) DO UPDATE SET name = excluded.name, role = excluded.role`)
    .run(phone, name, role);
}

function takePendingProfile(phone) {
  const row = db.prepare('SELECT name, role FROM pending_profiles WHERE phone = ?').get(phone);
  db.prepare('DELETE FROM pending_profiles WHERE phone = ?').run(phone);
  return row || {};
}

module.exports = { db, init, now, setPendingProfile, takePendingProfile, createEventTriggers, DATA_DIR, DB_PATH };

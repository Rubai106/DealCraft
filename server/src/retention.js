// DealCraft — photo retention + demo-seed purge.
// Photos of jobs CLOSED more than 90 days ago are deleted: the Photo row
// AND the file in uploads/. The close time comes from the JOB_CLOSED
// event's created_at in the append-only Event log (a Job row carries no
// close timestamp). Photos of jobs closed recently — or not closed at
// all — are never touched.
//
// Demo-seed purge (Claude review 4, item 3): demo jobs older than 24
// hours are deleted too — a public demo CTA with no cap used to let
// anyone fill the database (40 seeds, 40 rows). Only Job rows carrying
// a demo_visitor tag are touched; real jobs have NULL there and are
// never purged. The purge rides this same daily job (once at boot, then
// every 24h) and logs on the SAME single line — the suite pins exactly
// one "[retention] deleted …" line per run.
const fs = require('node:fs');
const path = require('node:path');
const { deleteDemoJob } = require('./shared');

const UPLOADS_DIR = process.env.DEALCRAFT_UPLOADS_DIR
  ? path.resolve(process.env.DEALCRAFT_UPLOADS_DIR)
  : path.join(__dirname, '..', '..', 'uploads');
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const DEMO_PURGE_MS = 24 * 60 * 60 * 1000;

function runRetention(db, now) {
  const nowIso = typeof now === 'function' ? now()
    : now instanceof Date ? now.toISOString()
    : now;
  const cutoff = new Date(new Date(nowIso).getTime() - RETENTION_MS).toISOString();
  // Oldest close per job: the first JOB_CLOSED event is the close.
  const closed = db.prepare(
    "SELECT job_id, MIN(created_at) AS closed_at FROM Event WHERE type = 'JOB_CLOSED' GROUP BY job_id"
  ).all().filter((row) => row.closed_at <= cutoff);
  let deletedPhotos = 0;
  for (const row of closed) {
    const photos = db.prepare('SELECT * FROM Photo WHERE job_id = ?').all(row.job_id);
    for (const photo of photos) {
      try { fs.unlinkSync(path.join(UPLOADS_DIR, path.basename(photo.url))); } catch (_e) { /* file already gone */ }
      db.prepare('DELETE FROM Photo WHERE id = ?').run(photo.id);
      deletedPhotos += 1;
    }
  }
  // Demo-seed purge: demo jobs (demo_visitor tag) created more than 24
  // hours ago go, with their photo files and every dependent row
  // (deleteDemoJob deletes exactly the rows a demo reset deletes).
  const demoCutoff = new Date(new Date(nowIso).getTime() - DEMO_PURGE_MS).toISOString();
  const oldDemo = db.prepare(
    'SELECT id FROM Job WHERE demo_visitor IS NOT NULL AND created_at <= ?'
  ).all(demoCutoff);
  let purgedDemo = 0;
  for (const row of oldDemo) {
    for (const photo of db.prepare('SELECT url FROM Photo WHERE job_id = ?').all(row.id)) {
      try { fs.unlinkSync(path.join(UPLOADS_DIR, path.basename(photo.url))); } catch (_e) { /* file already gone */ }
    }
    deleteDemoJob(row.id);
    purgedDemo += 1;
  }
  // eslint-disable-next-line no-console
  console.log('[retention] deleted ' + deletedPhotos + ' photo(s) from ' + closed.length + ' job(s) closed more than 90 days ago; purged ' + purgedDemo + ' demo job(s) older than 24 hours');
  return { deletedPhotos, jobs: closed.length, purgedDemo };
}

module.exports = { runRetention, RETENTION_MS, DEMO_PURGE_MS };

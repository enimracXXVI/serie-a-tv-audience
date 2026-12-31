import { fetchHospitalityGuests } from './hospitalityGuests.js';
import { appendGuestRecords } from './guests.js';
import { ensureSheetExists, rewriteSheetValues } from './sheetsCommon.js';

// One-time migration from the old, per-match-denormalized hospitalityGuests
// schema (every personal/contact field copied onto every match row) to a
// normalized one: a `guests` tab holding each real person's data exactly
// once, and hospitalityGuests reduced to a plain join row (id, guestId,
// season, fixtureId) - match details (home/away, date, kickoff,
// competition, matchday/round) are looked up live from the fixture via
// (season, fixtureId) instead of copied in, same way a normal database
// foreign key works. See README for the full rationale.
const GUESTS_HEADER = [
  'id',
  'firstName',
  'lastName',
  'dateOfBirth',
  'nationOfBirth',
  'provinceOfBirth',
  'cityOfBirth',
  'nationOfResidence',
  'provinceOfResidence',
  'cityOfResidence',
  'source',
  'instagramHandle',
  'email',
  'addedBy',
  'createdAt',
];

const HOSPITALITY_GUESTS_HEADER = ['id', 'guestId', 'season', 'fixtureId'];

// Fields that describe the PERSON, not a specific match - these move to
// the new `guests` tab. Where the same person's rows disagree on one of
// these (a changed email, a house move), the row with the latest
// `createdAt` wins - see the conversation this shipped from for the actual
// conflict review this default was checked against.
const PERSON_FIELDS = [
  'nationOfBirth',
  'provinceOfBirth',
  'cityOfBirth',
  'nationOfResidence',
  'provinceOfResidence',
  'cityOfResidence',
  'source',
  'instagramHandle',
  'email',
];

function norm(v) {
  return String(v ?? '').trim();
}

// Same identity rule GuestForm's own "Reuse a previous guest" already used
// (name + date of birth) - two rows with this in common are the same real
// person, added to two different matches.
function identityKey(row) {
  return `${norm(row.firstName).toLowerCase()}|${norm(row.lastName).toLowerCase()}|${norm(row.dateOfBirth)}`;
}

export function isHospitalityMigrated(hospitalityRows) {
  return hospitalityRows.every((g) => g.guestId !== undefined);
}

// Runs the whole migration against the LIVE sheet: reads every existing
// hospitalityGuests row (still the old wide schema at this point), groups
// them by real person, creates the `guests` tab (if it doesn't already
// exist) and seeds it with one row per distinct person, then rewrites
// hospitalityGuests down to just the join columns. Refuses to run again
// once every row already has a guestId, so an accidental double-click
// can't duplicate every guest a second time.
export async function runHospitalityMigration(accessToken) {
  const oldRows = await fetchHospitalityGuests();
  if (oldRows.length > 0 && isHospitalityMigrated(oldRows)) {
    throw new Error('hospitalityGuests already looks migrated (every row already has a guestId) - nothing to do.');
  }

  const groups = new Map();
  for (const row of oldRows) {
    const key = identityKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const guestRecords = [];
  const indexByKey = new Map();
  for (const [key, rows] of groups) {
    const sorted = [...rows].sort((a, b) => norm(a.createdAt).localeCompare(norm(b.createdAt)));
    const earliest = sorted[0];
    const latest = sorted[sorted.length - 1];
    const record = {
      firstName: norm(earliest.firstName),
      lastName: norm(earliest.lastName),
      dateOfBirth: norm(earliest.dateOfBirth),
      addedBy: norm(earliest.addedBy),
      createdAt: norm(earliest.createdAt),
    };
    for (const field of PERSON_FIELDS) record[field] = norm(latest[field]);
    indexByKey.set(key, guestRecords.length);
    guestRecords.push(record);
  }

  await ensureSheetExists('guests', GUESTS_HEADER, accessToken);
  const { items } = await appendGuestRecords(guestRecords, accessToken);
  const idByIndex = items.map((item) => item.id);

  const newRows = oldRows.map((row) => [row.id, idByIndex[indexByKey.get(identityKey(row))], row.season, row.fixtureId]);
  await rewriteSheetValues('hospitalityGuests', HOSPITALITY_GUESTS_HEADER, newRows, accessToken);

  return { guestsCreated: guestRecords.length, rowsMigrated: oldRows.length };
}

import { toCSV, downloadCSV, csvText } from './csv.js';
import { SERIE_A_VALUE } from './competitions.js';
import { isoToDDMMYYYY } from './dateFormat.js';

const COLUMNS = [
  { key: 'competition', label: 'Competition' },
  { key: 'matchdayOrRound', label: 'Matchday/Round' },
  { key: 'date', label: 'Date' },
  { key: 'kickoff', label: 'Kickoff' },
  { key: 'match', label: 'Match' },
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'dob', label: 'Date of birth' },
  { key: 'nationOfBirth', label: 'Nation of birth' },
  { key: 'cityOfBirth', label: 'City of birth' },
  { key: 'provinceOfBirth', label: 'Province of birth' },
  { key: 'nationOfResidence', label: 'Nation of residence' },
  { key: 'cityOfResidence', label: 'City of residence' },
  { key: 'provinceOfResidence', label: 'Province of residence' },
];

// Cup fixtures store the competition as its slug, same convention as
// everywhere else (see HospitalityPage) - the CSV is meant to be forwarded
// outside the app, so it needs the human name instead.
export function competitionNameForSlug(slug, competitions) {
  if (slug === SERIE_A_VALUE) return 'Serie A';
  return competitions.find((c) => c.slug === slug)?.name ?? slug;
}

// Match details (competition, matchday/round, date, kickoff, home v away)
// come from the fixture directly, not from the guest row - every guest in
// one of these CSVs is for the SAME match (see MatchGuestSection), and a
// hospitalityGuests row no longer carries its own copy of any of this (see
// README) - it's looked up live via (season, fixtureId) instead. fixture.
// home/away are already-enriched team objects (see useFixtures/
// useCupFixtures), so their `.name` needs no further slug lookup.
function toRow(guest, fixture, competitions) {
  return {
    competition: competitionNameForSlug(fixture.competition, competitions),
    matchdayOrRound: fixture.matchday || fixture.round || '',
    // Day-first (DD/MM/YYYY), not the ISO order the sheet stores - matches
    // every day-first site this data gets copy-pasted into. Also wrapped in
    // csvText: Excel/Sheets still auto-detect a bare date/time-shaped CSV
    // field on import and reformat the cell to its own serial number -
    // sometimes landing on "General" format afterwards, which then displays
    // as a raw decimal instead of a readable date/time.
    date: csvText(isoToDDMMYYYY(fixture.date)),
    kickoff: csvText(fixture.kickoffTime),
    match: `${fixture.home.name} v ${fixture.away.name}`,
    firstName: guest.firstName,
    lastName: guest.lastName,
    dob: csvText(isoToDDMMYYYY(guest.dateOfBirth)),
    nationOfBirth: guest.nationOfBirth,
    cityOfBirth: guest.cityOfBirth,
    provinceOfBirth: guest.provinceOfBirth,
    nationOfResidence: guest.nationOfResidence,
    cityOfResidence: guest.cityOfResidence,
    provinceOfResidence: guest.provinceOfResidence,
  };
}

// One row per guest-per-match already (see hospitalityGuests.js). Source/
// Instagram handle/email are tracked in the app and shown on-screen (see
// GuestRow) but deliberately left out of this download.
export function exportHospitalityGuestsCsv(guests, filename, fixture, competitions) {
  downloadCSV(toCSV(COLUMNS, guests.map((g) => toRow(g, fixture, competitions))), filename);
}

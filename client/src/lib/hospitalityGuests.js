import { createSheetTabClient } from './sheetTab.js';

// One row per guest PER MATCH (not one row per guest overall) - a guest
// attending three matches gets three rows here, each with its own
// fixtureId. Just a join row: the guest's own personal/contact data lives
// once in the `guests` tab (see guests.js), referenced here by guestId, and
// everything else about the match (home/away, date, kickoff, competition,
// matchday/round) is looked up live from the fixture via (season,
// fixtureId) rather than copied in - id alone isn't globally unique across
// seasons (each season's fixtures tab restarts its own id sequence), hence
// season is kept alongside it.
const client = createSheetTabClient({
  sheetName: 'hospitalityGuests',
  idField: 'id',
  autoIncrementId: true,
  numericFields: ['id', 'guestId', 'fixtureId'],
});

export const fetchHospitalityGuests = client.fetchAll;
export const updateHospitalityGuest = client.updateRow;
export const appendHospitalityGuest = client.appendRow;
export const deleteHospitalityGuest = client.deleteRow;

import { createSheetTabClient } from './sheetTab.js';

// Each real person's own personal-info/contact record - added once, reused
// across every match they attend. A hospitality guest-list row (see
// hospitalityGuests.js) just points at one of these via guestId instead of
// copying every field onto every match it's added to, so editing a guest
// here (a typo'd DOB, a new email) fixes them everywhere at once.
const client = createSheetTabClient({
  sheetName: 'guests',
  idField: 'id',
  autoIncrementId: true,
  numericFields: ['id'],
});

export const fetchGuests = client.fetchAll;
export const updateGuestRecord = client.updateRow;
export const appendGuestRecord = client.appendRow;
export const appendGuestRecords = client.appendRows;
export const deleteGuestRecord = client.deleteRow;

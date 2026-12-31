// Shared helpers for talking to Google Sheets ranges by header name instead
// of fixed column letters, used by both the fixtures and team-settings data
// layers.

import { SPREADSHEET_ID } from './config.js';

// A tab's numeric sheetId (distinct from its name) is only needed for a
// `:batchUpdate` structural request like deleteDimension - every other call
// in this app addresses ranges by tab name instead. Fetched once per tab
// name and cached module-wide since a tab's sheetId never changes for the
// life of the spreadsheet.
const sheetIdCache = new Map();

export async function getSheetId(sheetName, accessToken) {
  if (sheetIdCache.has(sheetName)) return sheetIdCache.get(sheetName);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}?fields=sheets.properties`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Failed to look up the "${sheetName}" tab while deleting - try again.`);
  const data = await res.json();
  for (const s of data.sheets || []) {
    sheetIdCache.set(s.properties.title, s.properties.sheetId);
  }
  if (!sheetIdCache.has(sheetName)) throw new Error(`No tab named "${sheetName}" found in the spreadsheet.`);
  return sheetIdCache.get(sheetName);
}

// Creates a brand-new tab with just a header row, if a tab of that name
// doesn't already exist - used once by a one-time migration that needs a
// destination tab the seeded sheet never had (see migrateHospitality.js).
// Safe to call repeatedly: a tab that's already there is left completely
// alone (sheetIdCache's own "not found" check decides that), never
// recreated or cleared.
export async function ensureSheetExists(sheetName, headerRow, accessToken) {
  try {
    await getSheetId(sheetName, accessToken);
    return false; // already existed
  } catch {
    // fall through - genuinely missing, create it below
  }
  const addRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: sheetName } } }] }),
  });
  if (addRes.status === 401 || addRes.status === 403) throw new Error('UNAUTHENTICATED');
  if (!addRes.ok) throw new Error(`Failed to create the "${sheetName}" tab`);
  const addData = await addRes.json();
  sheetIdCache.set(sheetName, addData.replies[0].addSheet.properties.sheetId);

  const headerRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(
      `${sheetName}!A1`
    )}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ range: `${sheetName}!A1`, majorDimension: 'ROWS', values: [headerRow] }),
    }
  );
  if (!headerRes.ok) throw new Error(`Created the "${sheetName}" tab but failed to write its header row`);
  return true; // freshly created
}

// Replaces a tab's ENTIRE used range (header included) with a new, narrower
// set of columns - a plain per-field update can't shrink the column count,
// so a schema change (not just a value change) needs a full clear-then-
// rewrite instead. Clears a deliberately generous fixed range (clearing
// empty cells is a no-op) rather than computing the old tab's exact size,
// so no stale cell from a wider old schema is left behind outside the new
// header's own columns.
export async function rewriteSheetValues(sheetName, headerRow, dataRows, accessToken) {
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(
      `${sheetName}!A1:ZZ20000`
    )}:clear`,
    { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (clearRes.status === 401 || clearRes.status === 403) throw new Error('UNAUTHENTICATED');
  if (!clearRes.ok) throw new Error(`Failed to clear the "${sheetName}" tab before rewriting it`);

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(
      `${sheetName}!A1`
    )}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ range: `${sheetName}!A1`, majorDimension: 'ROWS', values: [headerRow, ...dataRows] }),
    }
  );
  if (!writeRes.ok) throw new Error(`Failed to write the rebuilt "${sheetName}" tab`);
}

export function columnIndexToLetter(index) {
  let letter = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export function buildHeaderIndex(headerRow) {
  const index = {};
  (headerRow || []).forEach((name, i) => {
    if (name) index[String(name).trim()] = i;
  });
  return index;
}

// A header row is manually typed/edited in the sheet - a column meant to be
// "audience" but typed as "Audience" (or with stray spacing) would otherwise
// silently vanish: buildHeaderIndex keys on the exact header text, so every
// row's value for that column would read as undefined rather than erroring
// loudly. This aliases each expected field name onto whichever header
// actually matches it case-insensitively, so a real column always resolves
// even if its casing doesn't exactly match the code's field name.
export function normalizeHeaderIndex(headerIndex, canonicalFields) {
  const byLowerCase = new Map();
  for (const key of Object.keys(headerIndex)) {
    if (!byLowerCase.has(key.toLowerCase())) byLowerCase.set(key.toLowerCase(), key);
  }
  const result = { ...headerIndex };
  for (const field of canonicalFields) {
    if (result[field] !== undefined) continue;
    const match = byLowerCase.get(field.toLowerCase());
    if (match !== undefined) result[field] = headerIndex[match];
  }
  return result;
}

export function cell(row, index) {
  return row[index] === undefined || row[index] === '' ? null : row[index];
}

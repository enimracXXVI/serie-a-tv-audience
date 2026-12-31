import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchHospitalityGuests, appendHospitalityGuest, deleteHospitalityGuest } from './hospitalityGuests.js';
import { fetchGuests, appendGuestRecord, updateGuestRecord } from './guests.js';
import { isHospitalityMigrated, runHospitalityMigration } from './migrateHospitality.js';

// Local to HospitalityPage (not a shared Context like ClubsProvider/
// TeamSeasonsProvider) - guest data isn't needed anywhere else in the app,
// so there's nothing to gain from making it globally available.
//
// Two tabs feed this: `guests` (one row per real person - name, DOB,
// nationality, contact info) and `hospitalityGuests` (one row per guest
// PER MATCH - just guestId + season + fixtureId, a plain join row). `guests`
// below is the joined view every caller actually wants: each match row
// merged with that person's own data, keyed by the match row's own `id`
// (used for edit/delete) while still carrying `guestId` (used to update the
// shared person record).
export function useHospitalityGuests() {
  const [joinRows, setJoinRows] = useState([]);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadAll = useCallback(async () => {
    const [joins, persons] = await Promise.all([fetchHospitalityGuests(), fetchGuests().catch(() => [])]);
    setJoinRows(joins);
    setPeople(persons);
    return { joins, persons };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadAll()
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  // True once hospitalityGuests has been rebuilt into the join-row schema -
  // false (and the page shows the one-time migration panel instead of the
  // normal UI) for the old wide schema this app used before, where every
  // row still carries its own copy of the guest's personal data instead of
  // a guestId. Vacuously true for an empty tab - nothing there to migrate.
  const needsMigration = joinRows.length > 0 && !isHospitalityMigrated(joinRows);

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const guests = useMemo(() => {
    if (needsMigration) return [];
    return joinRows.map((j) => {
      const { id: _personRowId, ...personFields } = peopleById.get(j.guestId) ?? {};
      return { ...personFields, ...j };
    });
  }, [joinRows, peopleById, needsMigration]);

  // `guestId` set (an existing person picked via "Reuse a previous guest")
  // updates that person's record with whatever's currently in the form -
  // the point of normalizing is that fixing a typo while re-adding someone
  // fixes it everywhere they appear, not just on this one match - then adds
  // the join row. No guestId means a genuinely new person: create their
  // record first, then the join row pointing at it.
  const addGuestToMatch = useCallback(async ({ season, fixtureId, guestId, personalFields }, accessToken) => {
    if (!accessToken) throw new Error('UNAUTHENTICATED');
    let finalGuestId = guestId;
    if (guestId) {
      const { missingFields } = await updateGuestRecord(guestId, personalFields, accessToken);
      const applied = { ...personalFields };
      for (const f of missingFields ?? []) delete applied[f];
      setPeople((prev) => prev.map((p) => (p.id === guestId ? { ...p, ...applied } : p)));
    } else {
      const { item } = await appendGuestRecord(personalFields, accessToken);
      finalGuestId = item.id;
      setPeople((prev) => [...prev, item]);
    }
    const { item: joinItem } = await appendHospitalityGuest({ season, fixtureId, guestId: finalGuestId }, accessToken);
    setJoinRows((prev) => [...prev, joinItem]);
    return finalGuestId;
  }, []);

  // Used by "Edit" on a match's guest row - updates the shared person
  // record, same missingFields-aware merge as addGuestToMatch's reuse path.
  const updateGuestPerson = useCallback(async (guestId, fields, accessToken) => {
    if (!accessToken) throw new Error('UNAUTHENTICATED');
    const { missingFields } = await updateGuestRecord(guestId, fields, accessToken);
    const missingHere = (missingFields ?? []).filter((f) => f in fields);
    const applied = { ...fields };
    for (const f of missingHere) delete applied[f];
    setPeople((prev) => prev.map((p) => (p.id === guestId ? { ...p, ...applied } : p)));
    if (missingHere.length > 0) {
      throw new Error(`Saved, but the guests sheet has no column header for: ${missingHere.join(', ')}.`);
    }
  }, []);

  // Removes just this match's join row - the shared person record stays on
  // file (they may be on other matches, or get reused later), even if this
  // was their only one.
  const removeGuestFromMatch = useCallback(async (joinRowId, accessToken) => {
    if (!accessToken) throw new Error('UNAUTHENTICATED');
    const rows = await deleteHospitalityGuest(joinRowId, accessToken);
    setJoinRows(rows);
  }, []);

  const migrate = useCallback(
    async (accessToken) => {
      if (!accessToken) throw new Error('UNAUTHENTICATED');
      const result = await runHospitalityMigration(accessToken);
      await loadAll();
      return result;
    },
    [loadAll]
  );

  return {
    guests,
    people,
    loading,
    error,
    needsMigration,
    addGuestToMatch,
    updateGuestPerson,
    removeGuestFromMatch,
    migrate,
  };
}

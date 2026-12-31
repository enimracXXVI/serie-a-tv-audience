import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '../lib/useSession.jsx';
import { useSeasons } from '../lib/useSeasons.jsx';
import { useTeams } from '../lib/useTeams.jsx';
import { useFixtures } from '../lib/useFixtures.js';
import { useCupFixtures } from '../lib/useCupFixtures.js';
import { useCupData } from '../lib/useCupData.jsx';
import { useGuestSources } from '../lib/useGuestSources.jsx';
import { useHospitalityGuests } from '../lib/useHospitalityGuests.jsx';
import { SERIE_A_VALUE, competitionScope } from '../lib/competitions.js';
import { callWithReauth } from '../lib/reauth.js';
import { exportHospitalityGuestsCsv } from '../lib/exportHospitalityCsv.js';
import { isoToDDMMYYYY, todayISO } from '../lib/dateFormat.js';
import { instagramUrl } from '../lib/instagram.js';
import { useConfirm } from '../lib/useConfirm.jsx';
import Crest from '../components/Crest.jsx';
import ToggleSwitch from '../components/ToggleSwitch.jsx';
import Card from '../components/Card.jsx';
import GuestForm from '../components/GuestForm.jsx';

function formatDateHeading(dateStr) {
  if (!dateStr) return 'Date TBD';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 'Date TBD';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

function competitionLabel(slug, competitions) {
  if (slug === SERIE_A_VALUE) return 'Serie A';
  return competitions.find((c) => c.slug === slug)?.name ?? slug;
}

function competitionLogo(slug, competitions) {
  return competitions.find((c) => c.slug === slug)?.logoURL || null;
}

// Short enough to sit next to a kickoff time without wrapping - only shown
// in the "by matchday" view, where there's no date heading above the row
// the way the "by date" view has one.
function formatShortDate(dateStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

// A competition's logo is set up for sitting on white (the fixture cards,
// the Cups page's own white-ish layout) - some, like the Champions League
// ball, are mostly dark/navy art and all but disappear directly on this
// page's own dark navy header background. Wrapping it in its own small
// white chip guarantees contrast no matter the logo's own colours, rather
// than hoping every competition's art happens to read fine on dark.
function CompetitionLogo({ src, size = 16 }) {
  if (!src) return null;
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded bg-white p-0.5"
      style={{ height: size + 4 }}
    >
      <img src={src} alt="" className="max-w-[40px] object-contain" style={{ height: size }} />
    </span>
  );
}

// European competitions (Champions/Europa/Conference League) always carry
// hospitality, unlike a domestic fixture - a European away side doesn't
// need its own `ticketsAvailable` toggle set for its games to show up here
// at all. Everything else (Serie A, Coppa Italia) needs either a standing
// ticket deal on the home club or a one-off override on this specific
// fixture - turned on by clicking that match's own hospitality link on the
// Fixtures/Cup page (see HospitalityLinkButton), not from anywhere on this
// page itself. A fixture without access simply isn't shown here at all.
function hasHospitalityAccess(fixture, competitions) {
  if (fixture.competition !== SERIE_A_VALUE) {
    const comp = competitions.find((c) => c.slug === fixture.competition);
    if (competitionScope(comp) === 'european') return true;
  }
  return Boolean(fixture.home.ticketsAvailable) || Boolean(fixture.hospitalityOverride);
}

function ticketBadgeText(guestCount, ticketsCount) {
  if (ticketsCount === null || ticketsCount === undefined) return `${guestCount} guest${guestCount === 1 ? '' : 's'}`;
  return `${guestCount}/${ticketsCount}`;
}

function isFullyBooked(guestCount, ticketsCount) {
  return ticketsCount !== null && ticketsCount !== undefined && guestCount >= ticketsCount;
}

// One row per fixture in the flat, date-grouped list - every fixture here
// already has hospitality access (see hasHospitalityAccess's filter above
// this is ever called with), so clicking it just expands its own
// guest-list section directly below. Getting a fixture WITHOUT standing
// tickets into this list at all happens from the Fixtures/Cup page's own
// hospitality link (see HospitalityLinkButton), never from here - but
// undoing that (isOverrideOnly) is right here on the row itself, a small
// "×" next to the badge, rather than buried inside the expanded guest
// card where it's easy to miss right after that same link just put you
// here. Removing it this way needs no guests added first.
function FixtureListRow({ fixture, expanded, onToggle, guestCount, highlighted, isOverrideOnly, onRemoveOverride, showDate }) {
  const ticketsCount = fixture.home.ticketsCount ?? null;
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState(null);
  const [confirm, confirmDialog] = useConfirm();

  async function handleRemove(e) {
    e.stopPropagation();
    if (
      !(await confirm(
        `Remove hospitality access for ${fixture.home.name} vs ${fixture.away.name}? Any guests already added stay on file, just no longer editable from here unless you re-add it.`
      ))
    ) {
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      await onRemoveOverride();
    } catch (err) {
      setError(err.message);
      setRemoving(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {confirmDialog}
      {/* The outer box is a plain div, not a button - isOverrideOnly puts a
          real <button> (the "×") inside it as a SIBLING of the toggle
          button below, never nested inside one (nested buttons are invalid
          HTML and browsers handle the click ambiguously - see
          FixtureRow.jsx's own SummaryWrapper/DELETE split for the same
          reasoning). */}
      <div
        className={`flex w-full items-start gap-2 rounded-lg border-2 px-3 py-2 transition-colors ${
          highlighted ? 'ring-2 ring-amber-400' : ''
        } ${
          // An opaque tint, not a semi-transparent one - this row sits
          // directly on the page's own navy (#0f1e54) body background, the
          // same colour as the team-name text below, so a see-through
          // background here let that navy show straight through and made the
          // text unreadable once expanded.
          expanded ? 'border-[#1fd8c9] bg-teal-50' : 'border-gray-100 bg-white hover:border-[#1fd8c9]/40'
        }`}
      >
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex min-w-0 flex-1 items-start gap-3 text-left">
          <span
            aria-hidden="true"
            className={`mt-1 shrink-0 text-[10px] text-gray-400 transition-transform ${expanded ? 'rotate-90' : ''}`}
          >
            ▶
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Crest team={fixture.home} size={16} />
              <span className="min-w-0 truncate text-sm font-semibold text-[#0f1e54]">{fixture.home.name}</span>
            </div>
            <span className="hidden shrink-0 text-xs font-normal text-gray-400 sm:inline">vs</span>
            <div className="flex min-w-0 items-center gap-1.5">
              <Crest team={fixture.away} size={16} />
              <span className="min-w-0 truncate text-sm font-semibold text-[#0f1e54]">{fixture.away.name}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
            {showDate && formatShortDate(fixture.date) && (
              <span className="text-xs font-semibold text-gray-500">{formatShortDate(fixture.date)}</span>
            )}
            {fixture.kickoffTime && <span className="text-xs text-gray-400">{fixture.kickoffTime}</span>}
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                isFullyBooked(guestCount, ticketsCount) ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {ticketBadgeText(guestCount, ticketsCount)}
            </span>
          </div>
        </button>
        {isOverrideOnly && (
          <button
            type="button"
            onClick={handleRemove}
            disabled={removing}
            title="Remove this one-off hospitality access - this match has no standing ticket deal"
            aria-label="Remove hospitality access for this match"
            className="flex h-5 w-5 shrink-0 self-center items-center justify-center rounded-full border border-red-200 text-xs font-bold text-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        )}
      </div>
      {error && <p className="px-3 text-xs text-red-300">{error}</p>}
    </div>
  );
}

// A guest's own name/DOB are typically typed straight into some other
// system (a stadium turnstile list, a hospitality provider's own form) once
// they're saved here - one click/tap copies just that one field's text to
// the clipboard, rather than requiring a manual double-click-and-drag
// select across a compact table cell.
function CopyableField({ value }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard API can be unavailable (insecure context, denied
      // permission, older browser) - a copy shortcut failing silently is
      // fine, the value is still right there to select by hand.
    }
  }

  if (!value) return <span className="text-gray-300">—</span>;

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Click to copy"
      className={`-mx-1 rounded px-1 text-left transition-colors hover:bg-[#1fd8c9]/15 ${copied ? 'bg-[#1fd8c9]/25' : ''}`}
    >
      {copied ? 'Copied!' : value}
    </button>
  );
}

function GuestRow({ guest, guestSources, onEdit, onDelete }) {
  const sourceName = guestSources.find((s) => s.slug === guest.source)?.name;
  return (
    <tr className="border-b border-gray-50 last:border-0">
      <td className="px-2 py-1.5 text-sm font-semibold text-[#0f1e54]">
        <CopyableField value={guest.lastName} /> <CopyableField value={guest.firstName} />
      </td>
      <td className="px-2 py-1.5 text-xs text-gray-500">
        <CopyableField value={isoToDDMMYYYY(guest.dateOfBirth)} />
      </td>
      <td className="px-2 py-1.5 text-xs text-gray-500">
        {guest.nationOfBirth}
        {guest.cityOfBirth ? ` · ${guest.cityOfBirth} (${guest.provinceOfBirth})` : ''}
      </td>
      <td className="px-2 py-1.5 text-xs text-gray-500">
        {guest.nationOfResidence}
        {guest.cityOfResidence ? ` · ${guest.cityOfResidence} (${guest.provinceOfResidence})` : ''}
      </td>
      <td className="px-2 py-1.5 text-xs text-gray-500">
        {sourceName ?? '—'}
        {guest.instagramHandle && (
          <>
            {' · '}
            <a
              href={instagramUrl(guest.instagramHandle)}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#1fd8c9] hover:underline"
            >
              @{guest.instagramHandle}
            </a>
          </>
        )}
      </td>
      <td className="px-2 py-1.5 text-xs text-gray-500">
        <CopyableField value={guest.email} />
      </td>
      <td className="px-2 py-1.5 text-right">
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[10px] font-bold uppercase text-[#0f1e54] hover:bg-gray-50"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="rounded-md border border-red-200 bg-white px-2 py-1 text-[10px] font-bold uppercase text-red-500 hover:bg-red-50"
          >
            Remove
          </button>
        </div>
      </td>
    </tr>
  );
}

// One card per expanded match - a guest list is per-match, not shared
// across the whole page.
function MatchGuestSection({
  fixture,
  competitions,
  guestSources,
  guests,
  people,
  session,
  addGuestToMatch,
  updateGuestPerson,
  removeGuestFromMatch,
  isOverrideOnly,
  onRemoveOverride,
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [editingGuest, setEditingGuest] = useState(null);
  const [removingOverride, setRemovingOverride] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const ticketsCount = fixture.home.ticketsCount ?? null;

  async function handleRemoveOverride() {
    if (
      !(await confirm(
        `Remove hospitality access for ${fixture.home.name} vs ${fixture.away.name}? It'll go back to needing "Enable" again - any guests already added stay on file, just no longer editable from here unless you re-enable it.`
      ))
    ) {
      return;
    }
    setRemovingOverride(true);
    setError(null);
    try {
      await onRemoveOverride();
    } catch (err) {
      setError(err.message);
      setRemovingOverride(false);
    }
  }

  async function handleAdd(personalFields, reusedGuestId) {
    setSaving(true);
    setError(null);
    try {
      // addedBy/createdAt describe when/by whom this PERSON was first ever
      // added - only set on a genuinely new guest record, never rewritten
      // when reusing (and so updating) an existing one.
      const withProvenance = reusedGuestId
        ? personalFields
        : { ...personalFields, addedBy: session.login || '', createdAt: new Date().toISOString() };
      await callWithReauth(session, (token) =>
        addGuestToMatch({ season: fixture.season, fixtureId: fixture.id, guestId: reusedGuestId, personalFields: withProvenance }, token)
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(guestFields) {
    setSaving(true);
    setError(null);
    try {
      await callWithReauth(session, (token) => updateGuestPerson(editingGuest.guestId, guestFields, token));
      setEditingGuest(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(guest) {
    if (!(await confirm(`Remove ${guest.firstName} ${guest.lastName} from this match's guest list?`))) return;
    setError(null);
    try {
      await callWithReauth(session, (token) => removeGuestFromMatch(guest.id, token));
      if (editingGuest?.id === guest.id) setEditingGuest(null);
    } catch (err) {
      setError(err.message);
    }
  }

  function handleExport() {
    const safeName = `${fixture.home.slug}-vs-${fixture.away.slug}-${fixture.date || 'tbd'}`;
    exportHospitalityGuestsCsv(guests, `${safeName}.csv`, fixture, competitions);
  }

  return (
    <Card
      title={`${fixture.home.name} vs ${fixture.away.name}`}
      controls={
        <>
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
              isFullyBooked(guests.length, ticketsCount) ? 'bg-red-500/20 text-red-600' : 'bg-white/40 text-[#0f1e54]'
            }`}
          >
            {ticketBadgeText(guests.length, ticketsCount)}
          </span>
          <button
            type="button"
            onClick={handleExport}
            disabled={guests.length === 0}
            className="rounded-full bg-white/40 px-3 py-1 text-[10px] font-bold uppercase text-[#0f1e54] hover:bg-white/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Download CSV
          </button>
          {isOverrideOnly && (
            <button
              type="button"
              onClick={handleRemoveOverride}
              disabled={removingOverride}
              title="This match only shows up here because of a one-off hospitality override, not a standing ticket deal"
              className="rounded-full bg-white/40 px-3 py-1 text-[10px] font-bold uppercase text-red-600 hover:bg-white/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {removingOverride ? 'Removing…' : 'Remove access'}
            </button>
          )}
        </>
      }
    >
      {confirmDialog}
      <div className="flex flex-col gap-3">
        {guests.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-gray-100">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr className="border-b border-gray-100 text-[10px] font-bold uppercase tracking-wide text-gray-400">
                  <th className="px-2 py-1.5 text-left">Guest</th>
                  <th className="px-2 py-1.5 text-left">DOB</th>
                  <th className="px-2 py-1.5 text-left">Birth</th>
                  <th className="px-2 py-1.5 text-left">Residence</th>
                  <th className="px-2 py-1.5 text-left">Source</th>
                  <th className="px-2 py-1.5 text-left">Email</th>
                  <th className="px-2 py-1.5" />
                </tr>
              </thead>
              <tbody>
                {guests.map((g) => (
                  <GuestRow
                    key={g.id}
                    guest={g}
                    guestSources={guestSources}
                    onEdit={() => setEditingGuest(g)}
                    onDelete={() => handleDelete(g)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <p className="text-xs font-semibold text-red-500">{error}</p>}
        <GuestForm
          existingGuests={people}
          guestSources={guestSources}
          onAdd={handleAdd}
          saving={saving}
          editingGuest={editingGuest}
          onSaveEdit={handleSaveEdit}
          onCancelEdit={() => setEditingGuest(null)}
        />
      </div>
    </Card>
  );
}

export default function HospitalityPage() {
  const session = useSession();
  const { currentSeason } = useSeasons();
  const { teams } = useTeams();
  const { competitions } = useCupData();
  const { guestSources } = useGuestSources();
  const { fixtures: serieAFixtures, loading: serieALoading, updateFixture: updateSerieAFixture } = useFixtures([], teams);
  const {
    fixtures: cupFixturesAll,
    loading: cupLoading,
    updateFixture: updateCupFixture,
  } = useCupFixtures(currentSeason);
  const {
    guests,
    people,
    loading: guestsLoading,
    error: guestsError,
    needsMigration,
    addGuestToMatch,
    updateGuestPerson,
    removeGuestFromMatch,
    migrate,
  } = useHospitalityGuests();

  const [migrating, setMigrating] = useState(false);
  const [migrationResult, setMigrationResult] = useState(null);
  const [migrationError, setMigrationError] = useState(null);
  const [migrationConfirm, migrationConfirmDialog] = useConfirm();

  async function handleMigrate() {
    if (
      !(await migrationConfirm(
        'Rebuild the hospitality guest-list schema? This creates a "guests" tab (one row per real person) and rewrites hospitalityGuests down to just a reference to it - a one-time, one-way change to the live sheet. Make sure you\'ve duplicated the spreadsheet first if you want a way back.'
      ))
    ) {
      return;
    }
    setMigrating(true);
    setMigrationError(null);
    try {
      const result = await callWithReauth(session, (token) => migrate(token));
      setMigrationResult(result);
    } catch (err) {
      setMigrationError(err.message);
    } finally {
      setMigrating(false);
    }
  }

  // Every competition merged into one flat list, each fixture tagged with
  // its own `competition` slug (Serie A fixtures don't carry one of their
  // own, unlike cup rows - see enrichFixture) - this is what the date/
  // competition grouping below keys off, and what decides which of
  // updateSerieAFixture/updateCupFixture a write for that fixture needs.
  const allFixtures = useMemo(() => {
    const withSeason = (f) => ({ ...f, season: currentSeason.label });
    return [
      ...serieAFixtures.map((f) => withSeason({ ...f, competition: SERIE_A_VALUE })),
      ...cupFixturesAll.map(withSeason),
    ];
  }, [serieAFixtures, cupFixturesAll, currentSeason.label]);

  function updateFnFor(fixture) {
    return fixture.competition === SERIE_A_VALUE ? updateSerieAFixture : updateCupFixture;
  }

  async function handleEnableOverride(fixture) {
    await callWithReauth(session, (token) => updateFnFor(fixture)(fixture.id, { hospitalityOverride: true }, token));
  }

  async function handleDisableOverride(fixture) {
    await callWithReauth(session, (token) => updateFnFor(fixture)(fixture.id, { hospitalityOverride: false }, token));
  }

  // Off by default - a game whose date is before today is hidden, but
  // today's own games stay visible (only a strictly earlier date counts as
  // "past"). A fixture with no date yet (TBD) is never hidden by this,
  // there's nothing to compare.
  const [showPastGames, setShowPastGames] = useState(false);
  const [expandedFixtureIds, setExpandedFixtureIds] = useState([]);

  // Only fixtures with actual hospitality access ever show up in this list
  // at all - no dashed/muted "doesn't have tickets yet" rows cluttering it.
  // A fixture without access is brought in by clicking its own hospitality
  // link on the Fixtures/Cup page instead (see HospitalityLinkButton and
  // the deep-link effect below, which turns access on for it automatically).
  const accessFixtures = useMemo(() => {
    const dateFiltered = showPastGames ? allFixtures : allFixtures.filter((f) => !f.date || f.date >= todayISO());
    return dateFiltered.filter((f) => hasHospitalityAccess(f, competitions));
  }, [allFixtures, showPastGames, competitions]);

  const competitionOrder = useMemo(
    () => [SERIE_A_VALUE, ...competitions.filter((c) => c.slug !== SERIE_A_VALUE).map((c) => c.slug)],
    [competitions]
  );

  // Pills built from accessFixtures (pre competition-filter), not
  // visibleFixtures below, so the pill for whichever competition is
  // currently selected never disappears just because it's the only one
  // left showing - same All/Serie A/cup pill styling as the Cups page's
  // own quick-nav row, but an actual filter here rather than a scroll link,
  // since this page isn't sectioned by competition the way Cups is.
  const competitionPills = useMemo(() => {
    const present = new Set(accessFixtures.map((f) => f.competition || SERIE_A_VALUE));
    return competitionOrder
      .filter((slug) => present.has(slug))
      .map((slug) => ({ slug, label: competitionLabel(slug, competitions), logoURL: competitionLogo(slug, competitions) }));
  }, [accessFixtures, competitionOrder, competitions]);

  const [competitionFilter, setCompetitionFilter] = useState('all');
  const [groupBy, setGroupBy] = useState('date');

  const visibleFixtures = useMemo(() => {
    if (competitionFilter === 'all') return accessFixtures;
    return accessFixtures.filter((f) => (f.competition || SERIE_A_VALUE) === competitionFilter);
  }, [accessFixtures, competitionFilter]);

  // Date first, competition second (Serie A, then every cup in the same
  // order the competitions tab lists them) - fixtures with no date yet sort
  // into their own "Date TBD" bucket at the end, after everything that's
  // actually scheduled.
  const dateGroups = useMemo(() => {
    const byDate = new Map();
    for (const f of visibleFixtures) {
      const key = f.date || '';
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(f);
    }
    const dateKeys = [...byDate.keys()].sort((a, b) => {
      if (a === '') return 1;
      if (b === '') return -1;
      return a.localeCompare(b);
    });

    return dateKeys.map((date) => {
      const byCompetition = new Map();
      for (const f of byDate.get(date)) {
        const key = f.competition || SERIE_A_VALUE;
        if (!byCompetition.has(key)) byCompetition.set(key, []);
        byCompetition.get(key).push(f);
      }
      const competitionGroups = competitionOrder
        .filter((slug) => byCompetition.has(slug))
        .map((slug) => ({
          slug,
          label: competitionLabel(slug, competitions),
          logoURL: competitionLogo(slug, competitions),
          fixtures: [...byCompetition.get(slug)].sort((a, b) => (a.kickoffTime || '').localeCompare(b.kickoffTime || '')),
        }));
      return { date, competitionGroups };
    });
  }, [visibleFixtures, competitionOrder, competitions]);

  // Matchday/round first instead of calendar date - a matchday number only
  // means anything within Serie A, and a round only within its own cup, so
  // each bucket here is already single-competition; no need for a
  // competition sub-heading the way dateGroups needs one, just the
  // competition named inline in the bucket's own heading. Buckets are
  // ordered by their earliest fixture's date so the overall list still
  // reads chronologically, with "TBD" (no matchday/round, or no dated
  // fixture in it yet) last, same convention as dateGroups' own TBD bucket.
  const matchdayGroups = useMemo(() => {
    const byKey = new Map();
    for (const f of visibleFixtures) {
      const competition = f.competition || SERIE_A_VALUE;
      const isSerieA = competition === SERIE_A_VALUE;
      const unit = isSerieA ? f.matchday : f.round;
      const key = `${competition}::${unit ?? ''}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          competition,
          competitionLabel: competitionLabel(competition, competitions),
          competitionLogoURL: competitionLogo(competition, competitions),
          unitLabel: isSerieA ? (unit ? `Matchday ${unit}` : 'Matchday TBD') : unit || 'Round TBD',
          fixtures: [],
        });
      }
      byKey.get(key).fixtures.push(f);
    }
    const groups = [...byKey.values()];
    for (const group of groups) {
      group.fixtures.sort((a, b) => {
        const dateCmp = (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99');
        if (dateCmp !== 0) return dateCmp;
        return (a.kickoffTime || '').localeCompare(b.kickoffTime || '');
      });
      group.earliestDate = group.fixtures.find((f) => f.date)?.date || '';
    }
    const competitionRank = new Map(competitionOrder.map((slug, i) => [slug, i]));
    groups.sort((a, b) => {
      const dateCmp = (a.earliestDate || '9999-99-99').localeCompare(b.earliestDate || '9999-99-99');
      if (dateCmp !== 0) return dateCmp;
      return (competitionRank.get(a.competition) ?? 0) - (competitionRank.get(b.competition) ?? 0);
    });
    return groups;
  }, [visibleFixtures, competitionOrder, competitions]);

  function guestsForFixture(fixtureId) {
    return guests.filter((g) => g.fixtureId === fixtureId && g.season === currentSeason.label);
  }

  // Shared between the date and matchday views below, which otherwise just
  // differ in how they bucket/order the same fixtures.
  function renderFixtureRow(f) {
    const expanded = expandedFixtureIds.includes(f.id);
    const fixtureGuests = guestsForFixture(f.id);
    // Only a match let in purely via the one-off override (not a real
    // team-level ticket deal) gets an undo control - computed once, shared
    // by the row's own "×" and the expanded card's "Remove access".
    const isOverrideOnly = !f.home.ticketsAvailable && Boolean(f.hospitalityOverride);
    return (
      <div key={`${f.competition}-${f.id}`} id={`hospitality-fixture-${f.competition}-${f.id}`} className="flex flex-col gap-2">
        <FixtureListRow
          fixture={f}
          expanded={expanded}
          onToggle={() => toggleExpanded(f.id)}
          guestCount={fixtureGuests.length}
          highlighted={highlightFixtureId === f.id}
          isOverrideOnly={isOverrideOnly}
          onRemoveOverride={() => handleDisableOverride(f)}
          showDate={groupBy === 'matchday'}
        />
        {expanded && (
          <MatchGuestSection
            fixture={f}
            competitions={competitions}
            guestSources={guestSources}
            guests={fixtureGuests}
            people={people}
            session={session}
            addGuestToMatch={addGuestToMatch}
            updateGuestPerson={updateGuestPerson}
            removeGuestFromMatch={removeGuestFromMatch}
            isOverrideOnly={isOverrideOnly}
            onRemoveOverride={() => handleDisableOverride(f)}
          />
        )}
      </div>
    );
  }

  function toggleExpanded(id) {
    setExpandedFixtureIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  // "Click a fixture elsewhere in the app, land here with its guest list
  // already open" (see HospitalityLinkButton) - identified by fixture id
  // AND competition together, since ids aren't guaranteed unique across the
  // Serie A tab and every cup tab. A fixture that doesn't have hospitality
  // access yet (no standing tickets, no prior override) gets one turned on
  // automatically here - clicking the link IS the "add this match" action
  // now, there's no separate Enable control left on this page itself.
  // Forces "Show past games" on rather than leaving the very fixture just
  // clicked hidden by the default filter.
  const [searchParams] = useSearchParams();
  const linkedFixtureId = searchParams.get('fixture');
  const linkedCompetition = searchParams.get('competition');
  const [highlightFixtureId, setHighlightFixtureId] = useState(null);
  const consumedLinkRef = useRef(false);
  // Set once the linked fixture's own row needs to be scrolled to - can't
  // scroll to it immediately on enabling access, since the row (and its DOM
  // id) doesn't exist until a later render reflects the access change.
  // Checked on every render (no dependency array) until the element
  // actually exists, same approach as useFixtureSearchNav.js.
  const pendingScrollRef = useRef(null);

  useEffect(() => {
    if (!linkedFixtureId || consumedLinkRef.current || allFixtures.length === 0) return;
    const fixture = allFixtures.find((f) => String(f.id) === linkedFixtureId && f.competition === linkedCompetition);
    if (!fixture) return;
    consumedLinkRef.current = true;
    (async () => {
      if (!hasHospitalityAccess(fixture, competitions)) {
        try {
          await handleEnableOverride(fixture);
        } catch {
          // Enabling failed (network blip, auth hiccup) - nothing useful
          // to expand/scroll to, same as if the link pointed nowhere.
          return;
        }
      }
      setExpandedFixtureIds((prev) => (prev.includes(fixture.id) ? prev : [...prev, fixture.id]));
      setHighlightFixtureId(fixture.id);
      if (fixture.date && fixture.date < todayISO()) setShowPastGames(true);
      // The competition filter could otherwise hide the very fixture this
      // link points to.
      setCompetitionFilter('all');
      pendingScrollRef.current = { competition: fixture.competition, id: fixture.id };
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedFixtureId, linkedCompetition, allFixtures, competitions]);

  useEffect(() => {
    if (!pendingScrollRef.current) return;
    const { competition, id } = pendingScrollRef.current;
    const el = document.getElementById(`hospitality-fixture-${competition}-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      pendingScrollRef.current = null;
    }
  });

  useEffect(() => {
    if (!highlightFixtureId) return undefined;
    const t = setTimeout(() => setHighlightFixtureId(null), 2200);
    return () => clearTimeout(t);
  }, [highlightFixtureId]);

  if (!session.signedIn) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-sm rounded-2xl bg-white/5 p-6 text-center">
          <p className="text-sm text-white/70">
            Hospitality guest lists hold personal data, so this section is only available signed in.
          </p>
          <button
            onClick={session.signIn}
            className="mt-4 rounded-full bg-[#1fd8c9] px-4 py-2 text-xs font-bold text-[#0f1e54] hover:brightness-95"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  const loading = serieALoading || cupLoading || guestsLoading;

  // Blocks the normal page entirely rather than rendering it against data
  // it no longer understands - every guest-rendering path below assumes
  // the normalized (guests + a plain hospitalityGuests join row) schema,
  // which simply isn't there yet on an old, not-yet-migrated sheet.
  if (!loading && needsMigration && !migrationResult) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-lg rounded-2xl bg-white/5 p-6 text-center">
          {migrationConfirmDialog}
          <h1 className="text-lg font-black text-white">Hospitality guest data needs a one-time rebuild</h1>
          <p className="mt-2 text-sm text-white/70">
            This sheet still stores every guest's personal data copied onto every match row. Rebuilding it creates a{' '}
            <code className="rounded bg-white/10 px-1">guests</code> tab (one row per real person) and rewrites{' '}
            <code className="rounded bg-white/10 px-1">hospitalityGuests</code> down to just a reference to it - a
            one-time, one-way change to the live sheet. Duplicate the spreadsheet first if you want a way back.
          </p>
          {migrationError && <p className="mt-3 text-xs font-semibold text-red-300">{migrationError}</p>}
          <button
            type="button"
            onClick={handleMigrate}
            disabled={migrating}
            className="mt-4 rounded-full bg-[#1fd8c9] px-4 py-2 text-xs font-bold text-[#0f1e54] hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {migrating ? 'Rebuilding…' : 'Rebuild now'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-gradient-to-br from-[#0a1440] to-[#16297a] px-6 py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 pr-36">
          <h1 className="text-lg font-black text-white sm:text-xl">Hospitality</h1>
          <ToggleSwitch checked={showPastGames} onChange={setShowPastGames} label="Show past games" />
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-6">
        {guestsError && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">{guestsError}</p>
        )}

        {/* Self-hiding - only shown right after the rebuild above actually
            ran this session, never again afterward. */}
        {migrationResult && (
          <p className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-4 py-2.5 text-xs text-emerald-200">
            Rebuilt: {migrationResult.guestsCreated} distinct guest{migrationResult.guestsCreated === 1 ? '' : 's'}{' '}
            created from {migrationResult.rowsMigrated} match row{migrationResult.rowsMigrated === 1 ? '' : 's'}.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {competitionPills.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCompetitionFilter('all')}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                  competitionFilter === 'all' ? 'bg-white text-black' : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                All
              </button>
              {competitionPills.map((c) => (
                <button
                  key={c.slug}
                  type="button"
                  onClick={() => setCompetitionFilter(c.slug)}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                    competitionFilter === c.slug ? 'bg-white text-black' : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <CompetitionLogo src={c.logoURL} size={14} />
                  {c.label}
                </button>
              ))}
            </div>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-1 rounded-full bg-white/5 p-1">
            {[
              { value: 'date', label: 'By date' },
              { value: 'matchday', label: 'By matchday' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setGroupBy(opt.value)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                  groupBy === opt.value ? 'bg-white text-black' : 'text-white/60 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-white/40">Loading…</p>
        ) : visibleFixtures.length === 0 ? (
          <p className="text-sm text-white/40">
            {showPastGames
              ? 'No fixtures with hospitality access yet - click a fixture’s hospitality link on the Fixtures or Cup page to add one.'
              : 'No upcoming fixtures with hospitality access - try "Show past games", or click a fixture’s hospitality link on the Fixtures or Cup page to add one.'}
          </p>
        ) : groupBy === 'matchday' ? (
          <div className="flex flex-col gap-6">
            {matchdayGroups.map((group) => (
              <div key={group.key} className="flex flex-col gap-2">
                <h2 className="flex w-fit items-center gap-1.5 rounded-full bg-white/10 py-1 pl-1.5 pr-3 text-xs font-bold uppercase tracking-wide text-white/70">
                  <CompetitionLogo src={group.competitionLogoURL} />
                  {group.competitionLabel}
                  <span className="text-white/30">—</span>
                  {group.unitLabel}
                </h2>
                {group.fixtures.map(renderFixtureRow)}
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {dateGroups.map(({ date, competitionGroups }) => (
              <div key={date || 'tbd'} className="flex flex-col gap-3">
                <h2 className="text-xs font-bold uppercase tracking-wide text-white/50">{formatDateHeading(date)}</h2>
                {competitionGroups.map(({ slug, label, logoURL, fixtures }) => (
                  <div key={slug} className="flex flex-col gap-2">
                    <h3 className="flex w-fit items-center gap-1.5 rounded-full bg-[#1fd8c9]/10 py-1 pl-1.5 pr-3 text-[10px] font-bold uppercase tracking-wide text-[#1fd8c9]">
                      <CompetitionLogo src={logoURL} size={14} />
                      {label}
                    </h3>
                    {fixtures.map(renderFixtureRow)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

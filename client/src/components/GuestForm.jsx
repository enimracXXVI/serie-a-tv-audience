import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import SearchSelect from './SearchSelect.jsx';
import SuggestInput from './SuggestInput.jsx';
import { WORLD_NATIONS, ITALY } from '../lib/worldNations.js';
import { fetchComuniFlat } from '../lib/italianComuni.js';
import { isoToDDMMYYYY } from '../lib/dateFormat.js';
import { normalizeInstagramHandle } from '../lib/instagram.js';

const inputClass =
  'h-9 w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-sm text-[#0f1e54] shadow-sm outline-none transition-colors focus:border-[#1fd8c9] focus:bg-white focus:ring-2 focus:ring-[#1fd8c9]/20';

function Field({ label, className = '', children }) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{label}</span>
      {children}
    </label>
  );
}

const NATION_OPTIONS = WORLD_NATIONS.map((n) => ({ value: n, label: n }));
const IDENTITY_FIELDS = new Set(['firstName', 'lastName', 'dateOfBirth']);

const BLANK = {
  firstName: '',
  lastName: '',
  dateOfBirth: '',
  nationOfBirth: ITALY,
  provinceOfBirth: '',
  cityOfBirth: '',
  nationOfResidence: ITALY,
  provinceOfResidence: '',
  cityOfResidence: '',
  source: '',
  instagramHandle: '',
  email: '',
};

// A nationwide comune search (~7,900 comuni - see italianComuni.js), loaded
// lazily on first use rather than bundled upfront. Province is no longer
// picked separately - it's carried alongside each comune here and derived
// automatically once a comune is picked below. The option's `value` is
// "comune|province" rather than the bare comune name, since a handful of
// comune names (e.g. "Castro") exist in more than one province and the
// bare name alone wouldn't round-trip back to a unique option.
function useComuniOptions() {
  const [comuni, setComuni] = useState([]);

  useEffect(() => {
    let cancelled = false;
    fetchComuniFlat().then((list) => {
      if (!cancelled) setComuni(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return useMemo(
    () => comuni.map(({ comune, province }) => ({ value: `${comune}|${province}`, label: `${comune} (${province})`, comune, province })),
    [comuni]
  );
}

// `existingGuests` is the `guests` tab itself - each real person already
// appears exactly once there (see useHospitalityGuests.jsx), so "reuse"
// just needs a stable sort, no dedup step of its own.
function sortedGuests(existingGuests) {
  return [...existingGuests].sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
}

// A plain search box with its match list portaled to <body> (same approach
// as Dropdown.jsx/SearchSelect.jsx/SuggestInput.jsx), positioned in viewport
// coordinates - this form can sit inside a Card (see HospitalityPage), whose
// own `overflow-hidden` would clip an in-place absolutely-positioned popup
// at the card's edge, and an in-flow list would instead grow the card every
// time it opened. The "no matches" line stays in-flow (one line of plain
// feedback text, not a dropdown). Results only show once there's a query to
// narrow a guest list that can now span every match of the season, not just
// this one.
function ReuseGuestPicker({ guests, onPick }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const [listPos, setListPos] = useState(null);

  const q = query.trim().toLowerCase();
  // Memoized for the same reason as SuggestInput's `filtered` - the position
  // effect below depends on it, and a fresh array every render would loop.
  const matches = useMemo(
    () => (q ? guests.filter((g) => `${g.firstName} ${g.lastName}`.toLowerCase().includes(q)) : []),
    [q, guests]
  );
  const showList = matches.length > 0;

  useLayoutEffect(() => {
    if (!showList || !inputRef.current || !listRef.current) {
      setListPos(null);
      return;
    }
    const margin = 8;
    const triggerRect = inputRef.current.getBoundingClientRect();
    const listEl = listRef.current;
    const left = Math.min(Math.max(triggerRect.left, margin), window.innerWidth - listEl.offsetWidth - margin);

    const spaceBelow = window.innerHeight - triggerRect.bottom - margin;
    const spaceAbove = triggerRect.top - margin;
    const openUpward = spaceBelow < listEl.scrollHeight && spaceAbove > spaceBelow;
    setListPos({
      top: openUpward ? triggerRect.top - 4 : triggerRect.bottom + 4,
      left,
      minWidth: triggerRect.width,
      maxHeight: Math.max(120, openUpward ? spaceAbove : spaceBelow),
      openUpward,
    });
  }, [showList, matches]);

  useEffect(() => {
    if (!showList) return undefined;
    function handleScroll(e) {
      if (listRef.current?.contains(e.target)) return;
      setQuery('');
    }
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
  }, [showList]);

  return (
    <div className="flex flex-col gap-1">
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search a previous guest by name…"
        className={inputClass}
      />
      {q && !showList && <p className="px-1 text-xs text-gray-400">No previous guest matches “{query.trim()}”.</p>}
      {showList &&
        createPortal(
          <div
            ref={listRef}
            className="fixed z-50 w-max max-w-[min(24rem,90vw)] overflow-y-auto overscroll-contain rounded-lg border border-gray-200 bg-white shadow-lg"
            style={{
              top: listPos?.top ?? 0,
              left: listPos?.left ?? 0,
              minWidth: listPos ? `${listPos.minWidth}px` : undefined,
              maxHeight: listPos ? `${listPos.maxHeight}px` : '40vh',
              transform: listPos?.openUpward ? 'translateY(-100%)' : undefined,
              visibility: listPos ? 'visible' : 'hidden',
            }}
          >
            {matches.map((g, i) => (
              <button
                key={`${g.firstName}|${g.lastName}|${g.dateOfBirth}|${i}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(g);
                  setQuery('');
                }}
                className="flex w-full items-center justify-between gap-2 border-b border-gray-50 px-2.5 py-1.5 text-left text-sm last:border-0 hover:bg-gray-50"
              >
                <span className="font-semibold text-[#0f1e54]">
                  {g.lastName} {g.firstName}
                </span>
                <span className="text-xs text-gray-400">{g.dateOfBirth ? isoToDDMMYYYY(g.dateOfBirth) : 'no DOB'}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}

// Shared by both the reuse-autocomplete and edit mode - pulls just the
// editable personal-info fields off a guest row (which also carries match
// fields like fixtureId/homeTeam that never belong in this form).
function fieldsFromGuest(g) {
  return {
    firstName: g.firstName ?? '',
    lastName: g.lastName ?? '',
    dateOfBirth: g.dateOfBirth ?? '',
    nationOfBirth: g.nationOfBirth || ITALY,
    provinceOfBirth: g.provinceOfBirth ?? '',
    cityOfBirth: g.cityOfBirth ?? '',
    nationOfResidence: g.nationOfResidence || ITALY,
    provinceOfResidence: g.provinceOfResidence ?? '',
    cityOfResidence: g.cityOfResidence ?? '',
    source: g.source ?? '',
    instagramHandle: g.instagramHandle ?? '',
    email: g.email ?? '',
  };
}

// `editingGuest` set (non-null) switches the form into edit mode: fields
// prefill from that guest, the reuse picker (meaningless mid-edit) hides,
// and submitting calls onSaveEdit instead of onAdd/resetting to blank.
export default function GuestForm({ existingGuests, guestSources, onAdd, saving, editingGuest = null, onSaveEdit, onCancelEdit }) {
  const isEditing = Boolean(editingGuest);
  const [fields, setFields] = useState(() => (editingGuest ? fieldsFromGuest(editingGuest) : BLANK));
  const [error, setError] = useState(null);
  // Set by picking a reuse candidate below - carried through to onAdd so
  // the caller updates that same person's shared record (see
  // useHospitalityGuests.jsx's addGuestToMatch) instead of creating a
  // duplicate one, even if the fields get edited after picking them.
  const [reusedGuestId, setReusedGuestId] = useState(null);

  const sourceOptions = useMemo(() => guestSources.map((s) => ({ value: s.slug, label: s.name })), [guestSources]);
  const selectedSource = guestSources.find((s) => s.slug === fields.source);
  const needsInstagram = Boolean(selectedSource?.requiresInstagram);

  // `existingGuests` is every guest already on file (see HospitalityPage),
  // so these double as "what's been typed before, across every match" -
  // same recall idea as "Reuse a previous guest" above, just per field
  // rather than the whole person.
  const knownInstagramHandles = useMemo(
    () => [...new Set(existingGuests.map((g) => g.instagramHandle).filter(Boolean))],
    [existingGuests]
  );
  const knownEmails = useMemo(() => [...new Set(existingGuests.map((g) => g.email).filter(Boolean))], [existingGuests]);

  useEffect(() => {
    setFields(editingGuest ? fieldsFromGuest(editingGuest) : BLANK);
    setReusedGuestId(null);
    setError(null);
  }, [editingGuest]);

  const reusable = useMemo(() => sortedGuests(existingGuests), [existingGuests]);

  const comuniOptions = useComuniOptions();

  // Editing firstName/lastName/dateOfBirth after a reuse pick means this is
  // actually a different person than the one just picked (a typo'd wrong
  // selection, or starting fresh after all) - detach from that guestId so
  // submitting creates a new person instead of overwriting theirs. Editing
  // any OTHER field (email, city, source...) after a reuse pick is a
  // correction to that SAME person and stays attached on purpose - see
  // addGuestToMatch in useHospitalityGuests.jsx.
  function set(key, value) {
    if (reusedGuestId && IDENTITY_FIELDS.has(key)) setReusedGuestId(null);
    setFields((f) => ({ ...f, [key]: value }));
  }

  // Picking a comune (see useComuniOptions above) carries its province
  // along for free - cityKey/provinceKey are set together so the province
  // is never a separate, editable choice.
  function setCity(cityKey, provinceKey, compositeValue) {
    const opt = comuniOptions.find((o) => o.value === compositeValue);
    setFields((f) => ({ ...f, [cityKey]: opt?.comune ?? '', [provinceKey]: opt?.province ?? '' }));
  }

  // Picking a reuse candidate prefills every field but doesn't submit
  // anything by itself - still requires "Add guest" below, same as typing
  // it all by hand, so this match's own row only gets created once you
  // actually mean it to.
  function handleReuse(g) {
    setFields(fieldsFromGuest(g));
    setReusedGuestId(g.id);
  }

  function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    // First and last name are the only required fields - everything else
    // (DOB, nationality, province/city, source, Instagram, email) is
    // optional.
    if (!fields.firstName.trim() || !fields.lastName.trim()) {
      setError('Enter the guest’s first and last name.');
      return;
    }
    const payload = {
      ...fields,
      firstName: fields.firstName.trim(),
      lastName: fields.lastName.trim(),
      email: fields.email.trim(),
      // Blank rather than carrying over a stale province/city from before a
      // nation switch away from Italy - resolveClub-style "only meaningful
      // for the applicable rows" convention used everywhere else in this app.
      provinceOfBirth: fields.nationOfBirth === ITALY ? fields.provinceOfBirth : '',
      cityOfBirth: fields.nationOfBirth === ITALY ? fields.cityOfBirth : '',
      provinceOfResidence: fields.nationOfResidence === ITALY ? fields.provinceOfResidence : '',
      cityOfResidence: fields.nationOfResidence === ITALY ? fields.cityOfResidence : '',
      // Same "only meaningful when applicable" rule - blank unless the
      // currently-picked source is one that actually asks for a handle
      // (see GuestSourcesPanel's "Needs IG" toggle), and normalized so it's
      // never stored as a pasted URL or "@handle".
      instagramHandle: needsInstagram ? normalizeInstagramHandle(fields.instagramHandle) : '',
    };
    if (isEditing) {
      onSaveEdit(payload);
      return;
    }
    onAdd(payload, reusedGuestId);
    setFields(BLANK);
    setReusedGuestId(null);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3 shadow-inner">
      {!isEditing && reusable.length > 0 && (
        <Field label="Reuse a previous guest">
          <ReuseGuestPicker guests={reusable} onPick={handleReuse} />
        </Field>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <Field label="First name" className="w-36">
          <input type="text" value={fields.firstName} onChange={(e) => set('firstName', e.target.value)} className={inputClass} />
        </Field>
        <Field label="Last name" className="w-36">
          <input type="text" value={fields.lastName} onChange={(e) => set('lastName', e.target.value)} className={inputClass} />
        </Field>
        <Field label="Date of birth" className="w-36">
          <input type="date" value={fields.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} className={inputClass} />
        </Field>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Field label="Nation of birth" className="w-52">
          <SearchSelect value={fields.nationOfBirth} onChange={(v) => set('nationOfBirth', v)} options={NATION_OPTIONS} />
        </Field>
        {fields.nationOfBirth === ITALY && (
          <Field label="City of birth" className="w-64">
            <SearchSelect
              value={fields.cityOfBirth ? `${fields.cityOfBirth}|${fields.provinceOfBirth}` : ''}
              onChange={(v) => setCity('cityOfBirth', 'provinceOfBirth', v)}
              options={comuniOptions}
            />
          </Field>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Field label="Nation of residence" className="w-52">
          <SearchSelect value={fields.nationOfResidence} onChange={(v) => set('nationOfResidence', v)} options={NATION_OPTIONS} />
        </Field>
        {fields.nationOfResidence === ITALY && (
          <Field label="City of residence" className="w-64">
            <SearchSelect
              value={fields.cityOfResidence ? `${fields.cityOfResidence}|${fields.provinceOfResidence}` : ''}
              onChange={(v) => setCity('cityOfResidence', 'provinceOfResidence', v)}
              options={comuniOptions}
            />
          </Field>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Field label="Source (optional)" className="w-52">
          <SearchSelect value={fields.source} onChange={(v) => set('source', v)} options={sourceOptions} placeholder="Type to search…" />
        </Field>
        {needsInstagram && (
          <Field label="Instagram handle" className="w-52">
            <SuggestInput
              value={fields.instagramHandle}
              onChange={(v) => set('instagramHandle', v)}
              suggestions={knownInstagramHandles}
              placeholder="@handle or profile link"
            />
          </Field>
        )}
        <Field label="Email (optional)" className="w-52">
          <SuggestInput type="email" value={fields.email} onChange={(v) => set('email', v)} suggestions={knownEmails} />
        </Field>
      </div>
      {/* Whether this field shows at all is driven entirely by the picked
          source's own "Needs IG" flag (Settings > Hospitality guest sources)
          - surfaced here so "I picked a source and no Instagram field
          showed up" is self-diagnosable in the form itself instead of a
          silent, unexplained absence. */}
      {fields.source && !needsInstagram && (
        <p className="-mt-1 text-[11px] text-gray-400">
          “{selectedSource?.name}” isn’t marked as needing an Instagram handle - turn on “Needs IG” for it in Settings →
          Hospitality guest sources if that’s wrong.
        </p>
      )}

      {error && <p className="text-xs font-semibold text-red-500">{error}</p>}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={saving}
          className="w-fit rounded-full bg-[#1fd8c9] px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#0f1e54] shadow-md transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? (isEditing ? 'Saving…' : 'Adding…') : isEditing ? 'Save changes' : 'Add guest'}
        </button>
        {isEditing && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="w-fit rounded-full border border-gray-200 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#0f1e54] hover:bg-gray-50"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

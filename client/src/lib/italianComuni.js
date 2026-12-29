// ~7,900 Italian comuni grouped by province (matteocontrini/comuni-json,
// MIT licensed, ISTAT-derived) - too large and too prone to drift (comune
// mergers happen) for anything but a real dataset, unlike the small/stable
// nations list. Lazy-loaded (not a static import) so this ~110KB JSON only
// ever gets fetched by someone who actually opens the Hospitality guest
// form and picks Italy, not bundled into everyone else's initial page load.
let cache = null;

function fetchComuniByProvince() {
  if (!cache) {
    cache = import('./italianComuniByProvince.json').then((mod) => mod.default);
  }
  return cache;
}

// Flattened the other way round - comune first, province derived - for a
// nationwide "type a city, get its province for free" picker (the guest
// form no longer asks for province separately). A handful of comune names
// exist in more than one province (e.g. "Castro"), so each entry keeps
// both names rather than assuming the comune name alone is unique.
let flatCache = null;

export async function fetchComuniFlat() {
  if (!flatCache) {
    flatCache = fetchComuniByProvince().then((byProvince) =>
      Object.entries(byProvince).flatMap(([province, comuni]) => comuni.map((comune) => ({ comune, province })))
    );
  }
  return flatCache;
}

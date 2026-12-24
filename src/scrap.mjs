import { getJson, LookupError } from "./http.mjs";
import { fold, hasText, list, londonNow, matchesWords } from "./util.mjs";

const REGISTER = "https://environment.data.gov.uk/public-register/scrap-metal-dealers/registration.json";
const HOUR = 3_600_000;
const MAX_FETCH = 10_000; // The register holds about 3,000 licences.
const REGISTER_PAGE = "https://environment.data.gov.uk/public-register/view/search-scrap-metal-dealers";

export const SCRAP_CREDIT =
  "Contains public sector information from the Scrap Metal Dealers register, published by the Environment Agency and licensed under the Open Government Licence v3.0.";

const unique = (values) => [...new Set(values.filter((v) => v !== undefined && v !== null && v !== "").map(String))];

export function summarise(item, today = londonNow().slice(0, 10)) {
  const expiry = unique(list(item.expiryDate)).sort();
  const holders = list(item.holder).map((h) => ({
    licensee: unique(list(h.name)).join(" / ") || undefined,
    business: unique(list(h.memberOf).map((m) => m.businessName)).join(" / ") || undefined,
  }));
  let status = "unclear";
  if (expiry.length && expiry[0] >= today) status = "in date";
  else if (expiry.length && expiry.at(-1) < today) status = "expired";
  const merged = expiry.length > 1 || holders.length > 1;
  return {
    licence_number: unique(list(item.registrationNumber)).join(" / "),
    status,
    expiry_date: expiry.length === 1 ? expiry[0] : expiry,
    holders,
    licence_type: unique(list(item.registrationType).map((t) => t.label)).join(" / ").toLowerCase(),
    council: unique(list(item.localAuthority).map((a) => a.prefLabel)).join(" / "),
    ...(item.site ? { sites: unique(list(item.site).flatMap((s) => list(s.siteAddress)).map((a) => a.address)) } : {}),
    ...(merged
      ? { warning: "The official register has merged more than one entry under this number, so it does not show which holder, date and site belong together. Ask the council." }
      : {}),
  };
}

const request = async (params) => {
  const query = new URLSearchParams({ ...params, _limit: String(MAX_FETCH) });
  const items = list((await getJson(`${REGISTER}?${query}`, HOUR))?.items);
  if (items.length >= MAX_FETCH) throw new LookupError("Too many licences matched to read them all. Use a narrower search.");
  return items;
};

const NAME_MATCH = ["same name", "nearly the same name", "starts the same", "shares words"];
const [SAME, NEARLY, STARTS, SHARES] = NAME_MATCH.keys();

const withoutCompanyType = (name) => fold(String(name).replace(/\+/g, " and ")).replace(/\b(ltd|limited|llp|plc)\b/g, " ").trim();

/** Ignores only case, punctuation, spacing, "&" or "+" for "and", and company endings. "J S Metals" and "J & S Metals" stay different. */
const strictKey = (name) => withoutCompanyType(name).replace(/ /g, "");

/** Also ignores "and", "the" and a final "s" on longer words. Names that match only this way may be different businesses. */
const looseKey = (name) => withoutCompanyType(name).replace(/\b(and|the)\b/g, " ").replace(/\b([a-z0-9]{3,})s\b/g, "$1").replace(/ /g, "");

/** How close a licence's names are to the one asked for: an index into NAME_MATCH. */
export function nameCloseness(item, asked) {
  const strict = strictKey(asked);
  if (!strict) return SHARES; // Only a company ending, such as "Ltd", which says nothing about the name.
  const names = list(item.holder)
    .flatMap((h) => [...list(h.name), ...list(h.memberOf).flatMap((m) => list(m.businessName))])
    .flatMap((n) => [n, ...String(n).split(/\bt\/a\b|\btrading as\b|\n/i)]);
  if (names.some((n) => strictKey(n) === strict)) return SAME;
  const loose = looseKey(asked);
  if (!loose) return SHARES;
  // A name in brackets may be a former name, a place or another firm, so it never counts as the same name.
  const looser = names.flatMap((n) => [n, ...String(n).split(/[()]/)]).map(looseKey).filter(Boolean);
  if (looser.includes(loose)) return NEARLY;
  return looser.some((n) => n.startsWith(loose)) ? STARTS : SHARES;
}

/**
 * The register's own name search treats "S & S", "S and S" and "SS" as different, and so misses some dealers.
 * Add any licence whose name is the same, nearly the same or starts the same.
 */
async function searchByName(name, otherParams) {
  const [found, all] = await Promise.all([request({ ...otherParams, "name-search": name }), request(otherParams)]);
  const seen = new Set(found.map((i) => i["@id"]));
  const longEnough = looseKey(name).length >= 5;
  const missed = all.filter((i) => !seen.has(i["@id"]) && nameCloseness(i, name) <= (longEnough ? STARTS : NEARLY));
  return [...found, ...missed];
}

/** The register only accepts a council's exact name, so match loosely against the names it holds. */
async function resolveCouncil(name) {
  const names = unique((await request({})).flatMap((i) => list(i.localAuthority).map((a) => a.prefLabel)));
  const wanted = fold(name).replace(/\b(city|borough|district|county|metropolitan|council|of|the)\b/g, " ").replace(/\s+/g, " ").trim() || fold(name);
  const simple = (n) => fold(n).replace(/\b(city|county|of|the)\b/g, " ").replace(/\s+/g, " ").trim();
  const exact = names.filter((n) => fold(n) === fold(name) || simple(n) === wanted);
  const found = exact.length ? exact : names.filter((n) => matchesWords(simple(n), wanted));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new LookupError(`"${name}" matches more than one council: ${found.slice(0, 10).join("; ")}. Use one of these names.`);
  throw new LookupError(
    `No council called "${name}" has licences in this register. It covers England only, and some councils may not have sent their licences. Ask the council directly, or search by business name or place.`,
  );
}

export async function findScrapMetalDealers({ name, licence_number, place, council, status = "any", limit = 10, offset = 0 }) {
  const given = { name, licence_number, place, council };
  if (Object.values(given).every((v) => v === undefined)) {
    throw new LookupError("Give at least one of name, licence_number, place or council.");
  }
  for (const [key, value] of Object.entries(given)) {
    if (value !== undefined && !hasText(value)) throw new LookupError(`The ${key} has no letters or numbers in it.`);
  }
  const params = {};
  if (licence_number) params["number-search"] = licence_number;
  if (place) params["address-search"] = place;
  const matchedCouncil = council ? await resolveCouncil(council) : undefined;
  if (matchedCouncil) params["local-authority"] = matchedCouncil;

  const items = name ? await searchByName(name, params) : await request(params);
  let rows = items.map((item) => (name ? { name_match: NAME_MATCH[nameCloseness(item, name)], ...summarise(item) } : summarise(item)));
  const sameNameAnyStatus = rows.filter((r) => r.name_match === NAME_MATCH[SAME]).length;
  if (status !== "any") rows = rows.filter((r) => r.status === status);
  const sameName = rows.filter((r) => r.name_match === NAME_MATCH[SAME]).length;
  const hidden = sameNameAnyStatus - sameName;
  const order = { "in date": 0, unclear: 1, expired: 2 };
  rows.sort(
    (a, b) =>
      (name ? NAME_MATCH.indexOf(a.name_match) - NAME_MATCH.indexOf(b.name_match) : 0) ||
      order[a.status] - order[b.status] ||
      (a.holders[0]?.business ?? a.holders[0]?.licensee ?? "").localeCompare(b.holders[0]?.business ?? b.holders[0]?.licensee ?? "", "en-GB") ||
      a.licence_number.localeCompare(b.licence_number),
  );
  const page = rows.slice(offset, offset + limit);
  const later = rows.length - offset - page.length;
  return {
    total_matches: rows.length,
    returned: page.length,
    ...(offset + page.length < rows.length ? { next_offset: offset + page.length } : {}),
    ...(matchedCouncil ? { council: matchedCouncil } : {}),
    licences: page,
    notes: [
      ...(rows.length ? [] : ["Nothing matched. That does not prove a dealer is unlicensed: the register can be out of date or incomplete. Ask the council that covers the dealer.", ...(name ? ["Try fewer words, or leave the final s off a word."] : [])]),
      ...(name && rows.length && !sameName ? [`No licence shown has exactly the name "${name}". The ones listed may belong to different businesses, so do not treat one as this dealer without checking.`] : []),
      ...(hidden ? [`${hidden} ${hidden === 1 ? "licence" : "licences"} with the same name ${hidden === 1 ? "was" : "were"} left out by the status filter. Search again with status "any" to see ${hidden === 1 ? "it" : "them"}.`] : []),
      ...(later > 0
        ? [`${later} more ${later === 1 ? "licence" : "licences"} matched and ${later === 1 ? "is" : "are"} not shown here. ${name ? "The closest names come first, but the" : "The"} dealer you want may be further down. Before saying a dealer is not listed, use next_offset to see the rest or narrow the search.`]
        : []),
      ...(place ? ["Searching by place leaves out mobile collectors, whose entries have no address."] : []),
      "Status is worked out from the expiry date only. A licence can be renewed, suspended or cancelled before this register shows it. The council that issued the licence has the final word.",
      "A collector's licence covers only the area of the council that issued it.",
    ],
    official_register: REGISTER_PAGE,
    source: SCRAP_CREDIT,
  };
}

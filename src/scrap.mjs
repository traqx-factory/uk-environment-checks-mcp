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
  if (name) params["name-search"] = name;
  if (licence_number) params["number-search"] = licence_number;
  if (place) params["address-search"] = place;
  const matchedCouncil = council ? await resolveCouncil(council) : undefined;
  if (matchedCouncil) params["local-authority"] = matchedCouncil;

  let rows = (await request(params)).map((item) => summarise(item));
  if (status !== "any") rows = rows.filter((r) => r.status === status);
  const order = { "in date": 0, unclear: 1, expired: 2 };
  rows.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      (a.holders[0]?.business ?? a.holders[0]?.licensee ?? "").localeCompare(b.holders[0]?.business ?? b.holders[0]?.licensee ?? "", "en-GB") ||
      a.licence_number.localeCompare(b.licence_number),
  );
  const page = rows.slice(offset, offset + limit);
  return {
    total_matches: rows.length,
    returned: page.length,
    ...(offset + page.length < rows.length ? { next_offset: offset + page.length } : {}),
    ...(matchedCouncil ? { council: matchedCouncil } : {}),
    licences: page,
    notes: [
      ...(rows.length ? [] : ["Nothing matched. That does not prove a dealer is unlicensed: the register can be out of date or incomplete. Ask the council that covers the dealer."]),
      ...(place ? ["Searching by place leaves out mobile collectors, whose entries have no address."] : []),
      "Status is worked out from the expiry date only. A licence can be renewed, suspended or cancelled before this register shows it. The council that issued the licence has the final word.",
      "A collector's licence covers only the area of the council that issued it.",
    ],
    official_register: REGISTER_PAGE,
    source: SCRAP_CREDIT,
  };
}

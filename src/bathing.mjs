import { getJson, LookupError } from "./http.mjs";
import { daysBetween, distanceKm, hasText, list, londonNow, matchesWords } from "./util.mjs";

const BASE = "https://environment.data.gov.uk";
const LIST_URL = `${BASE}/doc/bathing-water.json?_pageSize=1000`;
const TEN_MINUTES = 600_000;
const HOUR = 3_600_000;
const STALE_DAYS = 30;

export const BATHING_CREDIT =
  "Contains Environment Agency bathing water data, licensed under the Open Government Licence v3.0.";
export const POSTCODE_CREDIT =
  "Postcode location from postcodes.io. Contains OS data © Crown copyright and database right. Contains Royal Mail data © Royal Mail copyright and database right. Contains National Statistics data © Crown copyright and database right.";

const QUERY_NOTE =
  "The query only matches site names and council areas, not towns, so tested sites in or near a town can be missing here. Before saying a town has no tested site, or listing all of its sites, search again with near_postcode and no query.";
const CLOSED_NOTE = "Closed means the site was closed during the season, so it has no classification for that year.";

const text = (value) => value?._value ?? (typeof value === "string" ? value : undefined);
const lastPart = (uri) => String(uri ?? "").split("/").pop();
const profileUrl = (id) => `${BASE}/bwq/profiles/profile.html?site=${id}`;

function waterType(types) {
  const names = list(types).map(lastPart);
  if (names.includes("RiverBathingWater")) return "river";
  if (names.includes("LakeBathingWater")) return "lake";
  if (names.includes("TransitionalBathingWater")) return "estuary";
  if (names.includes("CoastalBathingWater")) return "coastal";
  return "unknown";
}

function dated(kind, record, start, now) {
  if (!record) return undefined;
  const since = text(start);
  const old = since && daysBetween(since, now) > STALE_DAYS;
  const expectedEnd = text(record.expectedEndOfSuspension);
  const ended = expectedEnd && expectedEnd < now.slice(0, 10);
  return {
    cause: text(record.description) ?? text(list(record.incidentType?.label)[0]) ?? "not stated",
    started: since,
    ...(expectedEnd ? { expected_end: expectedEnd } : {}),
    note:
      old || ended
        ? `Never closed in the official data, but ${ended ? "its expected end date has passed" : `it started more than ${STALE_DAYS} days ago`}, so it may be out of date. Check the official page.`
        : `${kind} open in the official data now.`,
  };
}

export function summarise(item, now = londonNow()) {
  const id = item.eubwidNotation;
  const assessment = item.latestComplianceAssessment;
  const forecast = item.latestRiskPrediction;
  const expires = text(forecast?.expiresAt);
  const live = expires && expires > now;
  const incident = dated("Pollution incident", list(item.latestOpenIncident)[0], list(item.latestOpenIncident)[0]?.startOfIncident, now);
  const suspension = dated("Suspension", list(item.latestActiveSuspension)[0], list(item.latestActiveSuspension)[0]?.startOfSuspension, now);
  return {
    id,
    name: text(item.name),
    area: [...new Set(list(item.district).map((d) => text(d?.name)).filter(Boolean))].join(", ") || undefined,
    water_type: waterType(item.type),
    classification: text(assessment?.complianceClassification?.name) ?? "Not yet classified",
    classification_year: Number(lastPart(assessment?._about)) || undefined,
    pollution_forecast: live
      ? { risk: text(forecast.riskLevel?.name), valid_until: expires }
      : "No forecast in force. Forecasts are mainly made in the May to September season.",
    ...(incident ? { pollution_incident: incident } : {}),
    ...(suspension ? { monitoring_suspension: suspension } : {}),
    official_page: profileUrl(id),
  };
}

async function allWaters() {
  const data = await getJson(LIST_URL, TEN_MINUTES);
  const items = list(data?.result?.items);
  if (!items.length) throw new LookupError("The bathing water service returned no sites. Try again later.");
  if (data.result.next) throw new LookupError("The bathing water list is longer than this tool can read, so results could be incomplete. Please report this.");
  return items;
}

export async function locatePostcode(postcode) {
  const clean = postcode.toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{1,2}\d[A-Z\d]?(\d[A-Z]{2})?$/.test(clean)) {
    throw new LookupError(`"${postcode}" does not look like a UK postcode. Use a full one such as TR26 1LP, or the first half such as TR26.`);
  }
  if (clean.startsWith("BT")) throw new LookupError("Northern Ireland postcodes are not supported. The data covers England only.");
  const full = /\d[A-Z]{2}$/.test(clean);
  const data = await getJson(`https://api.postcodes.io/${full ? "postcodes" : "outcodes"}/${clean}`, HOUR);
  const place = data?.result;
  if (typeof place?.latitude !== "number" || typeof place?.longitude !== "number") throw new LookupError(`No location was found for postcode ${postcode}.`);
  return { lat: place.latitude, lon: place.longitude };
}

export async function findBathingWaters({ query, near_postcode, within_km = 25, classification, water_type, limit = 10, offset = 0 }) {
  if (query !== undefined && !hasText(query)) throw new LookupError("The search text has no letters or numbers in it.");
  const [items, origin] = await Promise.all([allWaters(), near_postcode ? locatePostcode(near_postcode) : null]);
  const now = londonNow();
  let rows = items.map((item) => {
    const row = summarise(item, now);
    if (origin) {
      const point = { lat: item.samplingPoint?.lat, lon: item.samplingPoint?.long };
      row.distance_km = Math.round(distanceKm(origin, point) * 10) / 10;
    }
    return row;
  });
  if (query) rows = rows.filter((r) => matchesWords(`${r.name} ${r.area ?? ""}`, query));
  if (origin) rows = rows.filter((r) => r.distance_km <= within_km);
  if (classification) rows = rows.filter((r) => r.classification === classification);
  if (water_type) rows = rows.filter((r) => r.water_type === water_type);
  rows.sort((a, b) => (origin ? a.distance_km - b.distance_km : a.name.localeCompare(b.name, "en-GB")));
  const page = rows.slice(offset, offset + limit);
  const more = offset + page.length < rows.length;
  return {
    total_matches: rows.length,
    returned: page.length,
    ...(more ? { next_offset: offset + page.length } : {}),
    bathing_waters: page,
    notes: [
      ...(query ? [rows.length ? QUERY_NOTE : `No match by name. ${QUERY_NOTE}`] : []),
      ...(more ? ["More sites matched than are shown. Use next_offset to see the rest."] : []),
      ...(rows.length || query
        ? []
        : ["No designated bathing water in England matched. Many places people swim are not designated, so they are not tested. This does not mean the water is clean or unsafe."]),
      ...(page.some((r) => r.classification === "Closed") ? [CLOSED_NOTE] : []),
      ...(origin ? ["Distances are straight lines from the postcode, not travel distances."] : []),
      "Classifications are yearly and based on up to four years of samples. They do not describe the water today.",
    ],
    source: BATHING_CREDIT,
    ...(origin ? { postcode_source: POSTCODE_CREDIT } : {}),
  };
}

const count = (value, qualifier) =>
  value === undefined ? undefined : `${({ "<": "less than ", ">": "more than " })[qualifier?.countQualifierNotation] ?? ""}${value} per 100ml`;

export async function getBathingWater({ id }) {
  const key = id.trim().toLowerCase();
  const item = (await allWaters()).find((i) => i.eubwidNotation === key);
  if (!item) throw new LookupError(`No designated bathing water in England has the id "${id}". Use find_bathing_waters to get the id.`);
  const sampleUri = item.latestSampleAssessment?._about ?? item.latestSampleAssessment;
  const [history, sampleData] = await Promise.all([
    getJson(`${BASE}/doc/bathing-water-quality/compliance-rBWD/bathing-water/${key}.json?_pageSize=100`, HOUR),
    typeof sampleUri === "string" && /^https?:\/\/environment\.data\.gov\.uk\/data\//.test(sampleUri)
      ? getJson(`${sampleUri.replace(/^http:/, "https:")}.json`, HOUR)
      : null,
  ]);
  const sample = sampleData?.result?.primaryTopic;
  const row = summarise(item);
  return {
    ...row,
    latitude: item.samplingPoint?.lat,
    longitude: item.samplingPoint?.long,
    water_company: text(item.appointedSewerageUndertaker?.name),
    designated_year: Number(lastPart(item.yearDesignated?._about ?? item.yearDesignated)) || undefined,
    quality_can_drop_after_heavy_rain: item.waterQualityImpactedByHeavyRain,
    classification_history: list(history?.result?.items)
      .map((h) => ({ year: h.sampleYear?.ordinalYear ?? Number(lastPart(h._about)), classification: text(h.complianceClassification?.name) }))
      .sort((a, b) => b.year - a.year)
      .slice(0, 10),
    latest_sample: sample
      ? {
          taken: text(sample.sampleDateTime?.inXSDDateTime),
          e_coli: count(sample.escherichiaColiCount, sample.escherichiaColiQualifier),
          intestinal_enterococci: count(sample.intestinalEnterococciCount, sample.intestinalEnterococciQualifier),
        }
      : "Not available",
    notes: [
      ...(row.classification === "Closed" ? [CLOSED_NOTE] : []),
      "One sample shows the water at one moment. The yearly classification is the better guide to usual quality.",
      "Samples are taken in the bathing season, May to September. For advice on the day, use the official page and signs at the site.",
    ],
    source: BATHING_CREDIT,
  };
}

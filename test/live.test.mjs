// These call the real official services, so they need an internet connection.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findBathingWaters, getBathingWater, locatePostcode } from "../src/bathing.mjs";
import { findScrapMetalDealers } from "../src/scrap.mjs";

const json = async (url) => (await fetch(url)).json();
const WATER = "https://environment.data.gov.uk/doc/bathing-water";
const SCRAP = "https://environment.data.gov.uk/public-register/scrap-metal-dealers/registration.json";

test("the bathing list is complete and every site has the basics", async () => {
  const all = await findBathingWaters({ limit: 1000 });
  assert.ok(all.total_matches > 400, String(all.total_matches));
  assert.equal(all.returned, all.total_matches);
  for (const w of all.bathing_waters) {
    assert.match(w.id, /^[a-z]{3}\d{4}-\d{5}$/);
    assert.ok(w.name && w.area, w.id);
    assert.notEqual(w.water_type, "unknown", w.id);
    assert.ok(["Excellent", "Good", "Sufficient", "Poor", "Closed", "Not yet classified"].includes(w.classification), w.classification);
  }
});

test("details agree with each site's own official record", async () => {
  const { bathing_waters } = await findBathingWaters({ limit: 1000 });
  for (const w of [0, 90, 180, 270, 360, 450].map((i) => bathing_waters[i])) {
    const official = (await json(`${WATER}/${w.id}.json`)).result.primaryTopic;
    const mine = await getBathingWater({ id: w.id });
    assert.equal(mine.name, official.name._value);
    assert.equal(mine.classification, official.latestComplianceAssessment.complianceClassification.name._value);
    assert.equal(mine.classification_history[0].year, mine.classification_year);
    assert.equal(mine.classification_history[0].classification, mine.classification);
    assert.equal(mine.latitude, official.samplingPoint.lat);
    assert.match(mine.latest_sample.taken, /^20\d\d-/);
  }
});

test("search by postcode sorts by distance and stays inside the radius", async () => {
  const near = await findBathingWaters({ near_postcode: "TR26 1LP", within_km: 10, limit: 50 });
  assert.ok(near.total_matches >= 3);
  const distances = near.bathing_waters.map((w) => w.distance_km);
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
  assert.ok(distances.at(-1) <= 10);
  assert.ok(near.postcode_source);
  assert.ok((await findBathingWaters({ near_postcode: "TR26", within_km: 10 })).total_matches >= 3);
});

test("filters and empty results", async () => {
  const poor = await findBathingWaters({ classification: "Poor", limit: 50 });
  assert.ok(poor.bathing_waters.every((w) => w.classification === "Poor"));
  const none = await findBathingWaters({ query: "zzzz nowhere" });
  assert.equal(none.total_matches, 0);
  assert.match(none.notes[0], /No match by name.*near_postcode/);
  const far = await findBathingWaters({ near_postcode: "B1 1BB", within_km: 1 });
  assert.equal(far.total_matches, 0);
  assert.match(far.notes[0], /not designated/);
});

test("bad postcodes and ids give clear errors", async () => {
  await assert.rejects(locatePostcode("hello"), /does not look like/);
  await assert.rejects(locatePostcode("BT1 1AA"), /England only/);
  await assert.rejects(locatePostcode("ZZ99 9ZZ"), /No location/);
  await assert.rejects(getBathingWater({ id: "ukx9999-99999" }), /No designated/);
});

test("licence search agrees with the register", async () => {
  const official = await json(`${SCRAP}?name-search=recycling&_limit=1000`);
  const mine = await findScrapMetalDealers({ name: "recycling", limit: 1000 });
  assert.equal(mine.total_matches, official.items.length);
  const today = new Date().toISOString().slice(0, 10);
  const clearlyExpired = official.items.filter((i) => typeof i.expiryDate === "string" && i.expiryDate < today).length;
  assert.ok(mine.licences.filter((l) => l.status === "expired").length >= clearlyExpired);
});

test("council names match loosely, and unclear ones are refused", async () => {
  for (const [asked, expected] of [["leicester", "Leicester"], ["Durham", "County Durham"], ["Hull", "Kingston upon Hull, City of"], ["Leeds City Council", "Leeds"]]) {
    assert.equal((await findScrapMetalDealers({ council: asked })).council, expected);
  }
  await assert.rejects(findScrapMetalDealers({ council: "north" }), /more than one council/);
  await assert.rejects(findScrapMetalDealers({ council: "Cardiff" }), /England only/);
});

test("paging covers every licence once", async () => {
  const seen = [];
  let offset = 0;
  do {
    const page = await findScrapMetalDealers({ council: "Leeds", limit: 15, offset });
    seen.push(...page.licences.map((l) => JSON.stringify(l)));
    offset = page.next_offset;
    if (!offset) assert.equal(seen.length, page.total_matches);
  } while (offset);
});

test("searches with nothing to search for are refused", async () => {
  await assert.rejects(findScrapMetalDealers({}), /at least one/);
  await assert.rejects(findScrapMetalDealers({ name: "&&" }), /no letters/);
});

test("a town search by name always points to the postcode search", async () => {
  for (const query of ["St Ives", "Newquay", "Falmouth", "Padstow", "Bude", "Torquay"]) {
    const found = await findBathingWaters({ query });
    assert.match(found.notes[0], /not towns.*near_postcode/, query);
  }
  assert.ok((await findBathingWaters({ near_postcode: "TR26 1LP", within_km: 3 })).total_matches >= 4);
});

test("bathing results can be paged, and Closed is explained", async () => {
  const seen = new Set();
  let offset = 0;
  let total;
  do {
    const page = await findBathingWaters({ classification: "Excellent", limit: 50, offset });
    page.bathing_waters.forEach((w) => seen.add(w.id));
    total = page.total_matches;
    offset = page.next_offset;
  } while (offset);
  assert.equal(seen.size, total);
  const closed = await findBathingWaters({ classification: "Closed" });
  if (closed.total_matches) assert.ok(closed.notes.some((n) => /^Closed means/.test(n)));
});

test("the named dealer comes first, however the name is punctuated", async () => {
  const squash = (s) => s.toLowerCase().replace(/&|\+|\band\b/g, "").replace(/[^a-z0-9]/g, "");
  for (const name of ["S & S Scrap Metal", "S and S Scrap Metal", "S.M Metals", "SM Metals", "M&L Scrap", "M and L Scrap", "S + S Scrap"]) {
    const { licences } = await findScrapMetalDealers({ name });
    assert.equal(licences[0].name_match, "same name", name);
    const [first] = licences[0].holders;
    assert.ok([first.business, first.licensee].some((n) => n && squash(n).startsWith(squash(name))), `${name}: ${JSON.stringify(first)}`);
  }
  const many = await findScrapMetalDealers({ name: "S & S Scrap Metal" });
  assert.ok(many.notes.some((n) => /further down/.test(n)));
});

test("a sample of punctuated names on the register each comes first in its own search", async () => {
  const { items } = await json(`${SCRAP}?_limit=10000`);
  const names = items.map((i) => [i.holder].flat()[0]?.memberOf).map((m) => [m].flat()[0]?.businessName).filter((n) => typeof n === "string" && /[&+.]/.test(n));
  const step = Math.ceil(names.length / 40);
  for (const name of names.filter((_, i) => i % step === 0)) {
    const { licences } = await findScrapMetalDealers({ name: name.slice(0, 100) });
    assert.equal(licences[0]?.name_match, "same name", name);
  }
});

test("a similarly named dealer never comes before the dealer asked for", async () => {
  const plain = (s) => s.toLowerCase().replace(/&/g, "and").replace(/\b(ltd|limited)\b/g, "").replace(/[^a-z0-9]/g, "");
  for (const name of ["The Metal Man", "J S Metals", "RS Metals", "DS Scrap Metal", "RB Metals", "Smith Services"]) {
    const { licences } = await findScrapMetalDealers({ name });
    assert.equal(licences[0].name_match, "same name", name);
    const names = licences[0].holders.flatMap((h) => [h.business, h.licensee]).filter(Boolean);
    assert.ok(names.some((n) => plain(n) === plain(name)), `${name}: ${names}`);
  }
});

test("a filter that hides the dealer asked for says so", async () => {
  const { licences, notes } = await findScrapMetalDealers({ name: "The Metal Man", status: "in date" });
  assert.ok(licences.every((l) => l.name_match !== "same name"));
  assert.ok(notes.some((n) => /left out by the status filter/.test(n)));
});

test("an extra s still finds the dealer, and Ltd alone matches no name", async () => {
  for (const name of ["European Metals Recycling", "Bristol Scrap Metals", "S & S Scrap Metals"]) {
    const { licences } = await findScrapMetalDealers({ name });
    assert.equal(licences[0]?.name_match, "nearly the same name", name);
  }
  const ltd = await findScrapMetalDealers({ name: "Ltd" });
  assert.ok(ltd.licences.every((l) => l.name_match === "shares words"));
});

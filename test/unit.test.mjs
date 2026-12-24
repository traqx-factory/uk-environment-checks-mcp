import assert from "node:assert/strict";
import { test } from "node:test";
import { summarise as water } from "../src/bathing.mjs";
import { nameCloseness, summarise as licence } from "../src/scrap.mjs";
import { distanceKm, fold, londonNow, matchesWords } from "../src/util.mjs";

const NOW = "2026-12-23T12:00:00";
const v = (_value) => ({ _value });
const site = (extra) => ({ eubwidNotation: "ukc2102-03600", name: v("Test Bay"), type: ["x/BathingWater", "x/CoastalBathingWater"], district: ["x", { name: v("Here") }], ...extra });

test("text matching ignores case, accents and punctuation", () => {
  assert.equal(fold("St. Ives' Café & Co"), "st ives cafe and co");
  assert.ok(matchesWords("Bournemouth Pier BCP", "bourne pier"));
  assert.ok(!matchesWords("Bournemouth Pier", "mouth"));
});

test("London time follows British Summer Time", () => {
  assert.equal(londonNow(new Date("2026-07-01T23:30:00Z")), "2026-07-02T00:30:00");
  assert.equal(londonNow(new Date("2026-12-01T23:30:00Z")), "2026-12-01T23:30:00");
});

test("distance is about right", () => {
  const km = distanceKm({ lat: 51.5074, lon: -0.1278 }, { lat: 50.8225, lon: -0.1372 });
  assert.ok(km > 75 && km < 77);
});

test("a lapsed forecast is never shown as current", () => {
  const forecast = (expiresAt) => water(site({ latestRiskPrediction: { expiresAt: v(expiresAt), riskLevel: { name: v("increased") } } }), NOW).pollution_forecast;
  assert.match(forecast("2026-10-02T08:29:00"), /No forecast in force/);
  assert.deepEqual(forecast("2026-12-24T08:29:00"), { risk: "increased", valid_until: "2026-12-24T08:29:00" });
});

test("old incidents and suspensions are flagged", () => {
  const incident = (start) => water(site({ latestOpenIncident: { startOfIncident: v(start) } }), NOW).pollution_incident.note;
  assert.match(incident("2023-10-28T09:45:00"), /may be out of date/);
  assert.match(incident("2026-12-20T09:45:00"), /open in the official data now/);
  const past = water(site({ latestActiveSuspension: { startOfSuspension: v("2026-12-10T10:00:00"), expectedEndOfSuspension: v("2026-12-15") } }), NOW);
  assert.match(past.monitoring_suspension.note, /expected end date has passed/);
});

test("a site with no classification says so", () => {
  assert.equal(water(site({}), NOW).classification, "Not yet classified");
});

const entry = (extra) => ({ registrationNumber: 87, registrationType: { label: "Collector" }, localAuthority: { prefLabel: "Leeds" }, holder: { name: "A", memberOf: { businessName: "B" } }, ...extra });

test("licence status follows the expiry date, which is the last valid day", () => {
  assert.equal(licence(entry({ expiryDate: "2026-12-23" }), "2026-12-23").status, "in date");
  assert.equal(licence(entry({ expiryDate: "2026-12-22" }), "2026-12-23").status, "expired");
  assert.equal(licence(entry({ expiryDate: undefined }), "2026-12-23").status, "unclear");
  assert.equal(licence(entry({ expiryDate: "2027-01-01" }), "2026-12-23").licence_number, "87");
});

test("merged entries with mixed dates are unclear and carry a warning", () => {
  const row = licence(entry({ expiryDate: ["2029-06-10", "2025-03-16"], holder: [{ name: "A" }, { name: "C" }] }), "2026-12-23");
  assert.equal(row.status, "unclear");
  assert.deepEqual(row.expiry_date, ["2025-03-16", "2029-06-10"]);
  assert.match(row.warning, /merged/);
});

const close = (business, asked) => nameCloseness(entry({ holder: { name: "Someone Else", memberOf: { businessName: business } } }), asked);

test("dealer names are compared without punctuation or company endings", () => {
  assert.equal(close("S & S Scrap Metal", "S and S Scrap Metal"), 0);
  assert.equal(close("S & S Scrap Metal", "S + S Scrap Metal"), 0);
  assert.equal(close("S.M Metals", "SM Metals Ltd"), 0);
  assert.equal(close("Donald Ward Limited t/a Ward", "Ward"), 0);
  assert.equal(close("S&S Scrap Collection", "S + S Scrap"), 2);
  assert.equal(close("Bristol Scrap Metal Ltd", "S & S Scrap Metal"), 3);
});

test("a similar name is never called the same name", () => {
  assert.equal(close("Metal Man Ltd", "The Metal Man"), 1);
  assert.equal(close("J & S Metals Ltd", "J S Metals"), 1);
  assert.equal(close("Downham Market Waste Disposal (Smith Services)", "Smith Services"), 1);
  assert.equal(close("European Metal Recycling Ltd", "European Metals Recycling"), 1);
  assert.equal(close("Tandom Metallurgical (Midlands) Ltd", "Ltd"), 3);
});

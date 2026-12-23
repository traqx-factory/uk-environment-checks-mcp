export const list = (value) => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

/** Lower case, no accents or punctuation, so "St. Ives" matches "st ives". */
export const fold = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const hasText = (text) => /[a-z0-9]/i.test(text);

/** True when every word of the query starts a word in the text. */
export const matchesWords = (text, query) => {
  const words = fold(text).split(" ");
  return fold(query).split(" ").every((q) => words.some((w) => w.startsWith(q)));
};

/** Current date and time in London as "YYYY-MM-DDTHH:MM:SS", comparable with the source's local times. */
export const londonNow = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/London", dateStyle: "short", timeStyle: "medium" }).format(now).replace(" ", "T");

export const daysBetween = (from, to) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);

export const distanceKm = (a, b) => {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// Fetching: a timeout, one retry, a size cap, a short cache and a limit on parallel calls.
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PARALLEL = 3;
const MAX_CACHED = 50;

const cache = new Map();
let active = 0;
const waiting = [];

/** An error whose message is safe and useful to show to the assistant. */
export class LookupError extends Error {}

async function withSlot(task) {
  if (active >= MAX_PARALLEL) await new Promise((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

async function readCapped(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new LookupError("The official service sent more data than expected, so the lookup was stopped.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function attempt(url) {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "uk-environment-checks-mcp" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    const error = new LookupError(`${new URL(url).hostname} answered with error ${response.status}. Try again later.`);
    error.retry = response.status >= 500;
    throw error;
  }
  const text = await readCapped(response);
  try {
    return JSON.parse(text);
  } catch {
    throw new LookupError(`${new URL(url).hostname} sent a reply that could not be read. Try again later.`);
  }
}

/** Returns parsed JSON, or null when the service says the thing does not exist. */
export async function getJson(url, cacheMs) {
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.promise;
  const promise = withSlot(async () => {
    try {
      return await attempt(url);
    } catch (error) {
      if (error instanceof LookupError && !error.retry) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      try {
        return await attempt(url);
      } catch (second) {
        if (second instanceof LookupError) throw second;
        throw new LookupError(`Could not reach ${new URL(url).hostname}. Check the internet connection or try again later.`);
      }
    }
  });
  cache.delete(url);
  cache.set(url, { promise, expires: Date.now() + cacheMs });
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
  promise.catch(() => {
    if (cache.get(url)?.promise === promise) cache.delete(url);
  });
  return promise;
}

/**
 * http(s) origin for SHIFTLOG_API_ORIGIN.
 * Plain module so Node scripts can import it without building the package.
 * packages/schema/src/env.ts re-exports the typed surface.
 *
 * Blank uses fallback. Credentials and a non-root path throw.
 * The result is URL.origin, so a query, hash, or trailing slash cannot change the request path.
 */

export const DEFAULT_API_ORIGIN = "http://127.0.0.1:8787";

const NAME = "SHIFTLOG_API_ORIGIN";

export class EnvParseError extends Error {
  constructor(message) {
    super(message);
    this.name = "EnvParseError";
  }
}

function fail(detail) {
  throw new EnvParseError(`${NAME} ${detail}`);
}

export function readHttpOrigin(raw, fallback = DEFAULT_API_ORIGIN) {
  const value = raw === undefined || raw === "" ? fallback : raw;
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("must be an http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail("must be http or https.");
  }
  if (url.username || url.password) {
    fail("must not include credentials.");
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    fail("must not include a path.");
  }
  return url.origin;
}

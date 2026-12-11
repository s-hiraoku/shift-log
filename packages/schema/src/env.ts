/**
 * http(s) origin for SHIFTLOG_API_ORIGIN.
 * Blank uses the fallback (`http://127.0.0.1:8787`, the API's loopback bind).
 * Credentials and a non-root path throw. The result is `URL.origin`.
 * Implementation is `http-origin.mjs` so scripts can import it before `tsc`.
 */
export {
  DEFAULT_API_ORIGIN,
  EnvParseError,
  readHttpOrigin,
} from "../http-origin.mjs";

/**
 * Positive integer for numeric environment settings.
 * Blank, non-finite, and values below 1 return `fallback`.
 * The result is never NaN, so a bad setting cannot skip a size or time limit.
 *
 * Same rule as ten-minute retention: floor a finite value that is at least 1,
 * otherwise keep the fallback. Rate limits use this too.
 */
export function readPositiveInt(raw: string | undefined, fallback: number): number {
  if (!Number.isInteger(fallback) || fallback < 1) {
    throw new Error("readPositiveInt fallback must be a positive integer");
  }
  const n = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.floor(n);
}

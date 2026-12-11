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

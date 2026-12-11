export const DEFAULT_API_ORIGIN: string;

export declare class EnvParseError extends Error {
  constructor(message: string);
}

/** Blank uses `fallback`. Credentials and a non-root path throw. Result is `URL.origin`. */
export declare function readHttpOrigin(raw: string | undefined, fallback?: string): string;

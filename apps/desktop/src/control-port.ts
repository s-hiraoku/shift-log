import { readPositiveInt } from "@shift-log/schema";

/** Collector menu. The server and the opener must use this same value. */
export const DEFAULT_CONTROL_PORT = 8791;

export function readControlPort(raw?: string): number {
  return readPositiveInt(raw ?? process.env.SHIFTLOG_CONTROL_PORT, DEFAULT_CONTROL_PORT);
}

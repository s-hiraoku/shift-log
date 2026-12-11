export const TIMELINE_LOAD_MORE_LABEL = "続きを読み込む";

export function timelineEmptyMessage(query: string): string {
  if (query) {
    return `「${query}」に一致する記憶はありません。`;
  }
  return "まだ記憶がありません。収集を有効化して窓をアップロードしてください。";
}

export function timelineListPath(query: string, cursor: string | null): string {
  if (query) {
    return `/v1/search?q=${encodeURIComponent(query)}`;
  }
  if (!cursor) return "/v1/timeline";
  return `/v1/timeline?cursor=${encodeURIComponent(cursor)}`;
}

export function applyTimelinePage<T>(
  current: readonly T[],
  page: { items: readonly T[]; next_cursor?: string | null },
  mode: "replace" | "append",
): { items: T[]; nextCursor: string | null } {
  return {
    items: mode === "append" ? [...current, ...page.items] : [...page.items],
    nextCursor: page.next_cursor ? page.next_cursor : null,
  };
}

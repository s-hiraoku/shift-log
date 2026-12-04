"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MemoryRecord } from "@shift-log/schema";
import { apiFetch } from "@/lib/api";
import {
  TIMELINE_LOAD_MORE_LABEL,
  applyTimelinePage,
  timelineEmptyMessage,
  timelineListPath,
} from "@/lib/timeline";

type TimelineResponse = {
  items: MemoryRecord[];
  next_cursor?: string | null;
};

export default function TimelinePage() {
  const [q, setQ] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [items, setItems] = useState<MemoryRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  async function load(query = q) {
    const id = ++requestId.current;
    setLoadingMore(false);
    try {
      const data = await apiFetch<TimelineResponse>(timelineListPath(query, null));
      if (id !== requestId.current) return;
      const next = applyTimelinePage([], data, "replace");
      setItems(next.items);
      setNextCursor(next.nextCursor);
      setSubmittedQuery(query);
      setError("");
    } catch (e) {
      if (id !== requestId.current) return;
      setError(String(e));
    }
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    const id = requestId.current;
    const cursor = nextCursor;
    setLoadingMore(true);
    try {
      const data = await apiFetch<TimelineResponse>(timelineListPath("", cursor));
      if (id !== requestId.current) return;
      const next = applyTimelinePage(items, data, "append");
      setItems(next.items);
      setNextCursor(next.nextCursor);
      setError("");
    } catch (e) {
      if (id !== requestId.current) return;
      setError(String(e));
    } finally {
      if (id === requestId.current) setLoadingMore(false);
    }
  }

  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="stack">
      <section className="card stack">
        <h1>タイムライン</h1>
        <div className="row">
          <input
            placeholder="検索（タイトル・本文・アプリ）"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void load();
            }}
          />
          <button type="button" onClick={() => load()}>
            検索
          </button>
        </div>
        {error ? <p className="muted">{error}</p> : null}
      </section>

      <section className="card">
        <ul className="clean">
          {items.length === 0 ? (
            <li className="muted">{timelineEmptyMessage(submittedQuery)}</li>
          ) : (
            items.map((m) => (
              <li key={m.id}>
                <div className="row">
                  <Link href={`/memories/${m.id}`}>
                    <strong>{m.front_matter.title}</strong>
                  </Link>
                  <span className="badge">{m.front_matter.kind}</span>
                  <span className="badge">{m.front_matter.device}</span>
                  {m.front_matter.skill_candidate ? (
                    <span className="badge ok">skill_candidate</span>
                  ) : null}
                </div>
                <p className="muted">{m.front_matter.description}</p>
                <p className="muted">
                  {m.front_matter.window_start} → {m.front_matter.window_end}
                </p>
              </li>
            ))
          )}
        </ul>
        {nextCursor ? (
          <button
            type="button"
            className="secondary"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? "読み込み中…" : TIMELINE_LOAD_MORE_LABEL}
          </button>
        ) : null}
      </section>
    </div>
  );
}

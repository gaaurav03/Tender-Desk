'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: Record<string, string> = {},
    readonly details: Record<string, unknown> = {},
    readonly requestId: string | null = null,
  ) {
    super(message);
  }
}

/** The session's CSRF token, which the API sets in a readable cookie. Another site cannot read it. */
function csrfToken(): string {
  if (typeof document === 'undefined') return '';
  const m = document.cookie.match(/(?:^|; )tf_csrf=([^;]*)/);
  return m ? decodeURIComponent(m[1]!) : '';
}

/** All dashboard calls go through the same-origin /api rewrite, so the session cookie rides along. */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const method = (rest.method ?? 'GET').toUpperCase();
  const changes = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...rest,
      headers: {
        ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(changes ? { 'x-csrf-token': csrfToken() } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401 && typeof window !== 'undefined' && !location.pathname.startsWith('/login')) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const b = (body ?? {}) as {
      code?: string;
      message?: string;
      fieldErrors?: Record<string, string>;
      details?: Record<string, unknown>;
      requestId?: string;
    };
    const message = b.message ?? fallbackMessage(res.status);
    throw new ApiError(
      res.status,
      b.code ?? 'HTTP',
      message,
      b.fieldErrors ?? {},
      b.details ?? {},
      b.requestId ?? null,
    );
  }
  return body as T;
}

/**
 * U-06: words for an error that arrived without the API's own message (a proxy, a timeout, a server restarting).
 * Never "Request failed (502)": say what happened and what to do.
 */
export function fallbackMessage(status: number): string {
  if (status === 401) return 'Your session has ended. Sign in again.';
  if (status === 403) return 'Your role cannot do this. Ask an admin if you need it.';
  if (status === 404) return 'That record no longer exists. It may have been removed or merged.';
  if (status === 413) return 'The file is too large to upload.';
  if (status === 429) return 'Too many requests at once. Wait a minute and try again.';
  if (status === 502 || status === 503 || status === 504)
    return 'The server is starting up or busy. Try again in a minute.';
  if (status >= 500) return 'The server had a problem. Try again in a moment.';
  return 'That did not work. Reload the page and try again.';
}

export interface Loadable<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  /** True while refreshing data already on screen. */
  refreshing: boolean;
  reload: () => Promise<void>;
  setData: (fn: (d: T | undefined) => T | undefined) => void;
}

/** Small data hook: keeps the last good data on screen while refreshing (partial-data state), optional polling. */
export function useApi<T>(path: string | null, opts: { refreshMs?: number } = {}): Loadable<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  const hasData = useRef(false);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    if (hasData.current) setRefreshing(true);
    else setLoading(true);
    try {
      const d = await api<T>(path);
      if (id !== seq.current) return;
      setDataState(d);
      hasData.current = true;
      setError(null);
    } catch (e) {
      if (id !== seq.current) return;
      setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', String(e)));
    } finally {
      if (id === seq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [path]);

  useEffect(() => {
    hasData.current = false;
    setDataState(undefined);
    void load();
  }, [load]);

  useEffect(() => {
    if (!opts.refreshMs || !path) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, opts.refreshMs);
    return () => clearInterval(t);
  }, [opts.refreshMs, path, load]);

  return { data, error, loading, refreshing, reload: load, setData: (fn) => setDataState(fn) };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * A list read in pages: the first page as `useApi` reads it (and refreshes it), then "Load more" adds the next ones.
 * A refresh starts again from the first page.
 */
export function usePagedApi<T, P extends Page<T> = Page<T>>(path: string | null, opts: { refreshMs?: number } = {}) {
  const first = useApi<P>(path, opts);
  const [extra, setExtra] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    setExtra([]);
    setCursor(first.data?.nextCursor ?? null);
  }, [first.data]);
  const loadMore = async () => {
    if (!cursor || !path) return;
    setLoadingMore(true);
    try {
      const r = await api<P>(`${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}`);
      setExtra((x) => [...x, ...r.items]);
      setCursor(r.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };
  return {
    ...first,
    items: first.data ? [...first.data.items, ...extra] : [],
    hasMore: !!cursor,
    loadMore,
    loadingMore,
  };
}

export function qs(params: Record<string, string | number | boolean | null | undefined | string[]>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '' || v === false) continue;
    u.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : '';
}

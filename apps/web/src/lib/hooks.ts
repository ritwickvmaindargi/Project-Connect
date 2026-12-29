"use client";
import { useCallback, useEffect, useState } from "react";
import { useSeed } from "@/components/Seed";
import { api, ApiError } from "./api";

/** Loads data from the API and exposes a reload function. */
export function useApi<T = any>(path: string | null) {
  const seed = useSeed<T>(path);
  const [data, setData] = useState<T | null>(seed);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path && !seed);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      // Text the server already sent stays up when this read fails, unless the API says it is gone or not allowed.
      if (seed && !(e instanceof ApiError && e.status >= 400 && e.status < 429)) return;
      setError(e as ApiError);
    } finally {
      setLoading(false);
    }
  }, [path, seed]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

/** Runs an action, tracking busy state and the last error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e as ApiError);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

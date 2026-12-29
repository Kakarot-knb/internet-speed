import { useCallback, useEffect, useRef, useState } from 'react';
import type { PingProbeSample } from '../types/signal';

const MAX_PING_PROBES = 60;
const PROBE_INTERVAL_MS = 1000;

export interface UsePingMonitorResult {
  probes: PingProbeSample[];
  running: boolean;
  error: string | null;
  toggle: () => void;
  stop: () => void;
  clear: () => void;
}

export function usePingMonitor(): UsePingMonitorResult {
  const [probes, setProbes] = useState<PingProbeSample[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextIdRef = useRef(1);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const runningRef = useRef(false);

  const clearScheduled = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    runningRef.current = false;
    setRunning(false);
    clearScheduled();
  }, [clearScheduled]);

  const toggle = useCallback(() => {
    setRunning((prev) => {
      const next = !prev;
      runningRef.current = next;
      if (next) {
        setError(null);
      } else {
        clearScheduled();
      }
      return next;
    });
  }, [clearScheduled]);

  const clear = useCallback(() => {
    setProbes([]);
    setError(null);
  }, []);

  useEffect(() => {
    if (!running) {
      clearScheduled();
      return;
    }

    let cancelled = false;
    runningRef.current = true;

    const runOne = async (): Promise<void> => {
      if (cancelled || !runningRef.current) {
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      const start = performance.now();
      const id = nextIdRef.current;
      nextIdRef.current += 1;

      let sample: PingProbeSample;
      try {
        const response = await fetch(`/api/ping?m=${id}&t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        const rttMs = Number(Math.max(0, performance.now() - start).toFixed(2));
        if (!response.ok) {
          sample = { id, timestamp: Date.now(), rttMs: null, ok: false };
          if (!cancelled) {
            setError(`Probe returned HTTP ${response.status}`);
          }
        } else {
          sample = { id, timestamp: Date.now(), rttMs, ok: true };
          if (!cancelled) {
            setError(null);
          }
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || cancelled) {
          return;
        }
        sample = { id, timestamp: Date.now(), rttMs: null, ok: false };
        const message =
          err instanceof Error && err.message ? err.message : 'Ping probe failed.';
        setError(message);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }

      if (cancelled || !runningRef.current) {
        return;
      }

      setProbes((prev) => {
        const updated = [...prev, sample];
        return updated.length > MAX_PING_PROBES
          ? updated.slice(updated.length - MAX_PING_PROBES)
          : updated;
      });

      const elapsed = performance.now() - start;
      const waitMs = Math.max(100, PROBE_INTERVAL_MS - elapsed);
      timerRef.current = window.setTimeout(() => {
        void runOne();
      }, waitMs);
    };

    void runOne();

    return () => {
      cancelled = true;
      runningRef.current = false;
      clearScheduled();
    };
  }, [running, clearScheduled]);

  return { probes, running, error, toggle, stop, clear };
}

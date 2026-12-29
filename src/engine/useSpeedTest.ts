import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConnectionInfo, SpeedEngineState, SpeedTestResult, TestProfile } from '../types/signal';
import { runSpeedTest } from './speedEngine';

export const INITIAL_SPEED_ENGINE_STATE: SpeedEngineState = {
  phase: 'idle',
  progress: 0,
  currentMbps: 0,
  livePingMs: null,
  liveJitterMs: null,
  downloadMbps: null,
  downloadPeakMbps: null,
  uploadMbps: null,
  uploadPeakMbps: null,
  downloadLoadedPingMs: null,
  uploadLoadedPingMs: null,
  packetLossPct: null,
  elapsedMs: 0,
  samples: [],
  pingSamples: [],
  error: null,
  lastResult: null,
};

export interface UseSpeedTestOptions {
  onComplete?: (result: SpeedTestResult) => void;
}

export interface UseSpeedTestResult {
  state: SpeedEngineState;
  startTest: (profile: TestProfile, connection: ConnectionInfo) => void;
  stopTest: () => void;
  resetError: () => void;
}

function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException === 'function' &&
      error instanceof DOMException &&
      error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

export function useSpeedTest(options: UseSpeedTestOptions = {}): UseSpeedTestResult {
  const [state, setState] = useState<SpeedEngineState>(INITIAL_SPEED_ENGINE_STATE);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const onCompleteRef = useRef(options.onComplete);

  useEffect(() => {
    onCompleteRef.current = options.onComplete;
  }, [options.onComplete]);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const stopTest = useCallback(() => {
    runIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setState((prev) => {
      if (prev.phase === 'idle' || prev.phase === 'complete') {
        return prev;
      }
      return {
        ...prev,
        phase: 'cancelled',
        currentMbps: 0,
        error: null,
      };
    });
  }, []);

  const resetError = useCallback(() => {
    setState((prev) => {
      if (prev.phase !== 'error' && prev.phase !== 'cancelled' && prev.error === null) {
        return prev;
      }
      return {
        ...prev,
        phase: prev.lastResult ? 'complete' : 'idle',
        error: null,
        currentMbps: 0,
      };
    });
  }, []);

  const startTest = useCallback((profile: TestProfile, connection: ConnectionInfo) => {
    runIdRef.current += 1;
    const activeRunId = runIdRef.current;

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setState({
      ...INITIAL_SPEED_ENGINE_STATE,
      phase: 'ping',
      progress: 0.01,
    });

    runSpeedTest({
      profile,
      connection,
      signal: controller.signal,
      onUpdate: (patch) => {
        if (runIdRef.current !== activeRunId) {
          return;
        }
        setState((prev) => ({ ...prev, ...patch }));
      },
    })
      .then((result) => {
        if (runIdRef.current !== activeRunId) {
          return;
        }
        abortRef.current = null;
        onCompleteRef.current?.(result);
      })
      .catch((error: unknown) => {
        if (runIdRef.current !== activeRunId) {
          return;
        }
        abortRef.current = null;
        if (controller.signal.aborted || isAbortError(error)) {
          setState((prev) => ({
            ...prev,
            phase: 'cancelled',
            currentMbps: 0,
            error: null,
          }));
          return;
        }
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Speed test failed unexpectedly.';
        setState((prev) => ({
          ...prev,
          phase: 'error',
          currentMbps: 0,
          error: message,
        }));
      });
  }, []);

  return { state, startTest, stopTest, resetError };
}

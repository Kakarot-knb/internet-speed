import type {
  ConnectionInfo,
  LatencyStats,
  SpeedEngineState,
  SpeedSample,
  SpeedTestResult,
  TestProfile,
} from '../types/signal';
import { maskIpAddress } from './historyStore';

export interface ProfileConfig {
  pingCount: number;
  downloadMs: number;
  uploadMs: number;
  downloadStreams: number;
  uploadStreams: number;
  downloadChunkBytes: number;
  uploadChunkBytes: number;
  label: string;
}

export const PROFILE_CONFIGS: Record<TestProfile, ProfileConfig> = {
  quick: {
    pingCount: 8,
    downloadMs: 4000,
    uploadMs: 3500,
    downloadStreams: 4,
    uploadStreams: 3,
    downloadChunkBytes: 16 * 1024 * 1024,
    uploadChunkBytes: 2 * 1024 * 1024,
    label: 'Quick',
  },
  standard: {
    pingCount: 10,
    downloadMs: 6000,
    uploadMs: 5000,
    downloadStreams: 4,
    uploadStreams: 3,
    downloadChunkBytes: 24 * 1024 * 1024,
    uploadChunkBytes: 4 * 1024 * 1024,
    label: 'Standard',
  },
  extended: {
    pingCount: 14,
    downloadMs: 9000,
    uploadMs: 8000,
    downloadStreams: 4,
    uploadStreams: 3,
    downloadChunkBytes: 32 * 1024 * 1024,
    uploadChunkBytes: 4 * 1024 * 1024,
    label: 'Extended',
  },
};

const RANDOM_FILL_STEP = 65536;
const SAMPLE_INTERVAL_MS = 120;
const LOADED_PING_INTERVAL_MS = 900;

export function computeMean(values: number[]): number {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return 0;
  }
  const sum = valid.reduce((acc, value) => acc + value, 0);
  return sum / valid.length;
}

export function computeMedian(values: number[]): number {
  const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) {
    return 0;
  }
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return valid[mid];
  }
  return (valid[mid - 1] + valid[mid]) / 2;
}

/**
 * Computes RFC 3550-style interarrival jitter as the mean absolute difference
 * between consecutive RTT samples.
 */
export function computeJitter(samples: number[]): number {
  const valid = samples.filter((v) => Number.isFinite(v));
  if (valid.length < 2) {
    return 0;
  }
  let diffSum = 0;
  for (let i = 1; i < valid.length; i += 1) {
    diffSum += Math.abs(valid[i] - valid[i - 1]);
  }
  return diffSum / (valid.length - 1);
}

/**
 * Drops the lowest `lowerTrim` fraction and highest `upperTrim` fraction when
 * at least 5 finite samples are available; otherwise falls back to the mean.
 */
export function computeTrimmedMean(
  values: number[],
  lowerTrim = 0.15,
  upperTrim = 0.1,
): number {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return 0;
  }
  if (valid.length < 5) {
    return computeMean(valid);
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const start = Math.floor(sorted.length * Math.max(0, lowerTrim));
  const end = sorted.length - Math.floor(sorted.length * Math.max(0, upperTrim));
  if (end <= start) {
    return computeMean(sorted);
  }
  return computeMean(sorted.slice(start, end));
}

export function computeLatencyStats(samples: number[], totalSent: number): LatencyStats {
  const valid = samples.filter((v) => Number.isFinite(v) && v >= 0);
  const safeSent = Math.max(0, Math.floor(totalSent));
  const lossPct =
    safeSent > 0 ? Math.min(100, Math.max(0, ((safeSent - valid.length) / safeSent) * 100)) : 0;

  if (valid.length === 0) {
    return {
      minMs: 0,
      medianMs: 0,
      maxMs: 0,
      meanMs: 0,
      jitterMs: 0,
      lossPct,
      samples: [],
    };
  }

  let minMs = valid[0];
  let maxMs = valid[0];
  for (let i = 1; i < valid.length; i += 1) {
    if (valid[i] < minMs) minMs = valid[i];
    if (valid[i] > maxMs) maxMs = valid[i];
  }

  return {
    minMs,
    medianMs: computeMedian(valid),
    maxMs,
    meanMs: computeMean(valid),
    jitterMs: computeJitter(valid),
    lossPct,
    samples: [...valid],
  };
}

/**
 * Generates an incompressible payload filled in 64 KB chunks so browser
 * `crypto.getRandomValues` never exceeds its 65,536-byte quota.
 */
export function createIncompressiblePayload(bytes: number): Uint8Array<ArrayBuffer> {
  const safeBytes = Math.max(0, Math.floor(bytes));
  const buffer = new Uint8Array(new ArrayBuffer(safeBytes));
  for (let offset = 0; offset < safeBytes; offset += RANDOM_FILL_STEP) {
    const end = Math.min(offset + RANDOM_FILL_STEP, safeBytes);
    globalThis.crypto.getRandomValues(buffer.subarray(offset, end));
  }
  return buffer;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function round2(value: number): number {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
}

function bytesToMbps(bytes: number, elapsedMs: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return 0;
  }
  return (bytes * 8) / (elapsedMs / 1000) / 1e6;
}

function createAbortError(): Error {
  if (typeof DOMException === 'function') {
    return new DOMException('Test cancelled', 'AbortError');
  }
  const err = new Error('Test cancelled');
  err.name = 'AbortError';
  return err;
}

function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException === 'function' && error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw createAbortError();
  }
}

function createResultId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `sig-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function linkAbortSignal(parent: AbortSignal, child: AbortController): () => void {
  if (parent.aborted) {
    child.abort();
    return () => {};
  }
  const onAbort = (): void => child.abort();
  parent.addEventListener('abort', onAbort, { once: true });
  return () => parent.removeEventListener('abort', onAbort);
}

async function probePing(signal: AbortSignal, query: string): Promise<number> {
  const start = nowMs();
  const response = await fetch(`/api/ping?${query}&t=${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, {
    method: 'GET',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) {
    throw new Error(`Ping probe failed with HTTP ${response.status}`);
  }
  return Math.max(0, nowMs() - start);
}

export interface RunSpeedTestOptions {
  profile: TestProfile;
  connection: ConnectionInfo;
  signal: AbortSignal;
  onUpdate: (patch: Partial<SpeedEngineState>) => void;
}

function uploadBlobWithXhr(
  blob: Blob,
  signal: AbortSignal,
  onProgressDelta: (deltaBytes: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    let reportedBytes = 0;
    let settled = false;

    const finish = (err?: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener('abort', onAbort);
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    };

    const onAbort = (): void => {
      xhr.abort();
      finish(createAbortError());
    };

    signal.addEventListener('abort', onAbort, { once: true });

    xhr.open('POST', `/api/upload?t=${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (event: ProgressEvent<EventTarget>) => {
      if (event.loaded > reportedBytes) {
        const delta = event.loaded - reportedBytes;
        reportedBytes = event.loaded;
        onProgressDelta(delta);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (blob.size > reportedBytes) {
          const delta = blob.size - reportedBytes;
          reportedBytes = blob.size;
          onProgressDelta(delta);
        }
        finish();
      } else {
        finish(new Error(`Upload failed with HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => finish(new Error('Upload network error'));
    xhr.onabort = () => finish(createAbortError());
    xhr.send(blob);
  });
}

export async function runSpeedTest({
  profile,
  connection,
  signal,
  onUpdate,
}: RunSpeedTestOptions): Promise<SpeedTestResult> {
  const config = PROFILE_CONFIGS[profile];
  const testStart = nowMs();
  const allSamples: SpeedSample[] = [];
  const pingSamples: number[] = [];

  throwIfAborted(signal);

  onUpdate({
    phase: 'ping',
    progress: 0.01,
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
  });

  // Phase 1: Ping (1 uncounted warmup + sequential measured probes)
  try {
    await probePing(signal, 'w=1');
  } catch (error) {
    if (signal.aborted || isAbortError(error)) {
      throw createAbortError();
    }
    // Proceed to measured probes so packet loss or unreachable errors are accurately recorded.
  }

  for (let i = 0; i < config.pingCount; i += 1) {
    throwIfAborted(signal);
    try {
      const rtt = await probePing(signal, `p=${i}`);
      pingSamples.push(round2(rtt));
    } catch (error) {
      if (signal.aborted || isAbortError(error)) {
        throw createAbortError();
      }
      // Missing probe counts toward packet loss.
    }

    const partialStats = computeLatencyStats(pingSamples, i + 1);
    onUpdate({
      phase: 'ping',
      progress: 0.02 + ((i + 1) / config.pingCount) * 0.13,
      livePingMs: partialStats.samples.length > 0 ? round2(partialStats.medianMs) : null,
      liveJitterMs: partialStats.samples.length > 1 ? round2(partialStats.jitterMs) : 0,
      packetLossPct: round2(partialStats.lossPct),
      pingSamples: [...pingSamples],
      elapsedMs: Math.round(nowMs() - testStart),
    });
  }

  throwIfAborted(signal);

  if (pingSamples.length === 0) {
    throw new Error('Unable to reach the measurement server. Check your connection and try again.');
  }

  const latencyStats = computeLatencyStats(pingSamples, config.pingCount);

  // Phase 2: Download (parallel streaming fetch)
  const downloadStart = nowMs();
  const downloadEnd = downloadStart + config.downloadMs;
  const downloadAbort = new AbortController();
  const unlinkDownload = linkAbortSignal(signal, downloadAbort);
  const downloadSamples: SpeedSample[] = [];
  const downloadLoadedPings: number[] = [];

  let bytesDownloaded = 0;
  let lastDownBytes = 0;
  let lastDownSampleTime = downloadStart;
  let downloadPeakMbps = 0;
  let latestDownLoadedPing: number | null = null;
  let downPingInFlight = false;

  onUpdate({
    phase: 'download',
    progress: 0.15,
    currentMbps: 0,
    elapsedMs: Math.round(downloadStart - testStart),
  });

  const downloadSampleTimer = globalThis.setInterval(() => {
    const now = nowMs();
    const dtMs = now - lastDownSampleTime;
    if (dtMs < 50) {
      return;
    }
    const deltaBytes = Math.max(0, bytesDownloaded - lastDownBytes);
    const elapsedPhase = now - downloadStart;
    if (bytesDownloaded === 0 && elapsedPhase < 300) {
      return;
    }
    lastDownBytes = bytesDownloaded;
    lastDownSampleTime = now;

    const instantMbps = bytesToMbps(deltaBytes, dtMs);
    if (instantMbps > downloadPeakMbps) {
      downloadPeakMbps = instantMbps;
    }
    const sample: SpeedSample = {
      t: Math.round(now - testStart),
      phase: 'download',
      mbps: round2(instantMbps),
      bytes: bytesDownloaded,
      ...(latestDownLoadedPing !== null ? { latencyMs: round2(latestDownLoadedPing) } : {}),
    };
    downloadSamples.push(sample);
    allSamples.push(sample);

    const progress = 0.15 + Math.min(1, elapsedPhase / config.downloadMs) * 0.43;
    onUpdate({
      phase: 'download',
      progress,
      currentMbps: round2(instantMbps),
      downloadPeakMbps: round2(downloadPeakMbps),
      downloadLoadedPingMs:
        downloadLoadedPings.length > 0 ? round2(computeMedian(downloadLoadedPings)) : null,
      elapsedMs: Math.round(now - testStart),
      samples: [...allSamples],
    });
  }, SAMPLE_INTERVAL_MS);

  const downloadLoadedPingTimer = globalThis.setInterval(() => {
    if (downloadAbort.signal.aborted || downPingInFlight) {
      return;
    }
    downPingInFlight = true;
    probePing(downloadAbort.signal, 'lp=d')
      .then((rtt) => {
        if (!downloadAbort.signal.aborted) {
          latestDownLoadedPing = rtt;
          downloadLoadedPings.push(rtt);
        }
      })
      .catch(() => {
        // Ignore loaded ping failures or aborts during active saturation.
      })
      .finally(() => {
        downPingInFlight = false;
      });
  }, LOADED_PING_INTERVAL_MS);

  const downloadEndTimer = globalThis.setTimeout(() => {
    downloadAbort.abort();
  }, config.downloadMs);

  let downloadError: unknown = null;
  const downloadWorkers = Array.from({ length: config.downloadStreams }, async (_, streamIndex) => {
    while (!downloadAbort.signal.aborted && nowMs() < downloadEnd) {
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      try {
        const response = await fetch(
          `/api/download?bytes=${config.downloadChunkBytes}&s=${streamIndex}&t=${Date.now()}`,
          {
            method: 'GET',
            cache: 'no-store',
            signal: downloadAbort.signal,
          },
        );
        if (!response.ok || !response.body) {
          throw new Error(`Download failed with HTTP ${response.status}`);
        }
        reader = response.body.getReader();
        while (!downloadAbort.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value) {
            bytesDownloaded += value.byteLength;
          }
        }
      } catch (error) {
        if (downloadAbort.signal.aborted || isAbortError(error)) {
          break;
        }
        downloadError = error;
        break;
      } finally {
        if (reader) {
          reader.cancel().catch(() => {});
        }
      }
    }
  });

  await Promise.allSettled(downloadWorkers);
  globalThis.clearInterval(downloadSampleTimer);
  globalThis.clearInterval(downloadLoadedPingTimer);
  globalThis.clearTimeout(downloadEndTimer);
  unlinkDownload();

  throwIfAborted(signal);

  const downloadElapsedMs = Math.max(1, nowMs() - downloadStart);
  if (bytesDownloaded === 0) {
    if (downloadError instanceof Error) {
      throw downloadError;
    }
    throw new Error('Download measurement received no data from the server.');
  }

  const overallDownloadMbps = bytesToMbps(bytesDownloaded, downloadElapsedMs);
  const positiveDownSamples = downloadSamples.map((s) => s.mbps).filter((v) => v > 0);
  const trimmedDownloadMbps =
    positiveDownSamples.length >= 3 ? computeTrimmedMean(positiveDownSamples) : overallDownloadMbps;
  const finalDownloadMbps = round2(trimmedDownloadMbps > 0 ? trimmedDownloadMbps : overallDownloadMbps);
  const finalDownloadPeakMbps = round2(Math.max(downloadPeakMbps, finalDownloadMbps));
  const downloadLoadedPingMs =
    downloadLoadedPings.length > 0 ? round2(computeMedian(downloadLoadedPings)) : null;

  onUpdate({
    phase: 'download',
    progress: 0.58,
    currentMbps: finalDownloadMbps,
    downloadMbps: finalDownloadMbps,
    downloadPeakMbps: finalDownloadPeakMbps,
    downloadLoadedPingMs,
    elapsedMs: Math.round(nowMs() - testStart),
    samples: [...allSamples],
  });

  // Phase 3: Upload (parallel XMLHttpRequest using reusable incompressible payload)
  const uploadPayload = createIncompressiblePayload(config.uploadChunkBytes);
  const uploadBlob = new Blob([uploadPayload], { type: 'application/octet-stream' });

  const uploadStart = nowMs();
  const uploadEnd = uploadStart + config.uploadMs;
  const uploadAbort = new AbortController();
  const unlinkUpload = linkAbortSignal(signal, uploadAbort);
  const uploadSamples: SpeedSample[] = [];
  const uploadLoadedPings: number[] = [];

  let bytesUploaded = 0;
  let lastUpBytes = 0;
  let lastUpSampleTime = uploadStart;
  let uploadPeakMbps = 0;
  let latestUpLoadedPing: number | null = null;
  let upPingInFlight = false;

  onUpdate({
    phase: 'upload',
    progress: 0.58,
    currentMbps: 0,
    elapsedMs: Math.round(uploadStart - testStart),
  });

  const uploadSampleTimer = globalThis.setInterval(() => {
    const now = nowMs();
    const dtMs = now - lastUpSampleTime;
    if (dtMs < 50) {
      return;
    }
    const deltaBytes = Math.max(0, bytesUploaded - lastUpBytes);
    const elapsedPhase = now - uploadStart;
    if (bytesUploaded === 0 && elapsedPhase < 300) {
      return;
    }
    lastUpBytes = bytesUploaded;
    lastUpSampleTime = now;

    const instantMbps = bytesToMbps(deltaBytes, dtMs);
    if (instantMbps > uploadPeakMbps) {
      uploadPeakMbps = instantMbps;
    }
    const sample: SpeedSample = {
      t: Math.round(now - testStart),
      phase: 'upload',
      mbps: round2(instantMbps),
      bytes: bytesUploaded,
      ...(latestUpLoadedPing !== null ? { latencyMs: round2(latestUpLoadedPing) } : {}),
    };
    uploadSamples.push(sample);
    allSamples.push(sample);

    const progress = 0.58 + Math.min(1, elapsedPhase / config.uploadMs) * 0.41;
    onUpdate({
      phase: 'upload',
      progress,
      currentMbps: round2(instantMbps),
      uploadPeakMbps: round2(uploadPeakMbps),
      uploadLoadedPingMs:
        uploadLoadedPings.length > 0 ? round2(computeMedian(uploadLoadedPings)) : null,
      elapsedMs: Math.round(now - testStart),
      samples: [...allSamples],
    });
  }, SAMPLE_INTERVAL_MS);

  const uploadLoadedPingTimer = globalThis.setInterval(() => {
    if (uploadAbort.signal.aborted || upPingInFlight) {
      return;
    }
    upPingInFlight = true;
    probePing(uploadAbort.signal, 'lp=u')
      .then((rtt) => {
        if (!uploadAbort.signal.aborted) {
          latestUpLoadedPing = rtt;
          uploadLoadedPings.push(rtt);
        }
      })
      .catch(() => {
        // Ignore loaded ping failures or aborts during active saturation.
      })
      .finally(() => {
        upPingInFlight = false;
      });
  }, LOADED_PING_INTERVAL_MS);

  const uploadEndTimer = globalThis.setTimeout(() => {
    uploadAbort.abort();
  }, config.uploadMs);

  let uploadError: unknown = null;
  const uploadWorkers = Array.from({ length: config.uploadStreams }, async () => {
    while (!uploadAbort.signal.aborted && nowMs() < uploadEnd) {
      try {
        await uploadBlobWithXhr(uploadBlob, uploadAbort.signal, (delta) => {
          bytesUploaded += delta;
        });
      } catch (error) {
        if (uploadAbort.signal.aborted || isAbortError(error)) {
          break;
        }
        uploadError = error;
        break;
      }
    }
  });

  await Promise.allSettled(uploadWorkers);
  globalThis.clearInterval(uploadSampleTimer);
  globalThis.clearInterval(uploadLoadedPingTimer);
  globalThis.clearTimeout(uploadEndTimer);
  unlinkUpload();

  throwIfAborted(signal);

  const uploadElapsedMs = Math.max(1, nowMs() - uploadStart);
  if (bytesUploaded === 0) {
    if (uploadError instanceof Error) {
      throw uploadError;
    }
    throw new Error('Upload measurement transferred no data to the server.');
  }

  const overallUploadMbps = bytesToMbps(bytesUploaded, uploadElapsedMs);
  const positiveUpSamples = uploadSamples.map((s) => s.mbps).filter((v) => v > 0);
  const trimmedUploadMbps =
    positiveUpSamples.length >= 3 ? computeTrimmedMean(positiveUpSamples) : overallUploadMbps;
  const finalUploadMbps = round2(trimmedUploadMbps > 0 ? trimmedUploadMbps : overallUploadMbps);
  const finalUploadPeakMbps = round2(Math.max(uploadPeakMbps, finalUploadMbps));
  const uploadLoadedPingMs =
    uploadLoadedPings.length > 0 ? round2(computeMedian(uploadLoadedPings)) : null;

  const durationMs = Math.max(1, Math.round(nowMs() - testStart));

  const result: SpeedTestResult = {
    id: createResultId(),
    timestamp: Date.now(),
    profile,
    downloadMbps: finalDownloadMbps,
    downloadPeakMbps: finalDownloadPeakMbps,
    uploadMbps: finalUploadMbps,
    uploadPeakMbps: finalUploadPeakMbps,
    pingMs: round2(latencyStats.medianMs),
    jitterMs: round2(latencyStats.jitterMs),
    packetLossPct: round2(latencyStats.lossPct),
    downloadLoadedPingMs,
    uploadLoadedPingMs,
    bytesDownloaded,
    bytesUploaded,
    durationMs,
    serverHost: connection.serverHost,
    protocol: connection.protocol,
    mode: connection.mode,
    connectionLabel: connection.label,
    networkType: connection.networkType,
    clientIpMasked: maskIpAddress(connection.clientIp),
    downloadSamples,
    uploadSamples,
    pingSamples: latencyStats.samples,
  };

  onUpdate({
    phase: 'complete',
    progress: 1,
    currentMbps: 0,
    livePingMs: result.pingMs,
    liveJitterMs: result.jitterMs,
    downloadMbps: result.downloadMbps,
    downloadPeakMbps: result.downloadPeakMbps,
    uploadMbps: result.uploadMbps,
    uploadPeakMbps: result.uploadPeakMbps,
    downloadLoadedPingMs: result.downloadLoadedPingMs,
    uploadLoadedPingMs: result.uploadLoadedPingMs,
    packetLossPct: result.packetLossPct,
    elapsedMs: durationMs,
    samples: [...allSamples],
    pingSamples: [...latencyStats.samples],
    error: null,
    lastResult: result,
  });

  return result;
}

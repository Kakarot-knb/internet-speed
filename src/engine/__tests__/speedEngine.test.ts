import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SpeedTestResult } from '../../types/signal';
import {
  DEFAULT_SETTINGS,
  HISTORY_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  appendHistory,
  exportHistoryCsv,
  exportHistoryJson,
  formatBytes,
  formatLatency,
  formatRelativeTime,
  formatSpeed,
  formatSpeedValue,
  formatTestSummary,
  loadHistory,
  loadSettings,
  maskIpAddress,
  removeHistoryById,
  saveHistory,
  saveSettings,
  speedUnitLabel,
} from '../historyStore';
import {
  PROFILE_CONFIGS,
  computeJitter,
  computeLatencyStats,
  computeMean,
  computeMedian,
  computeTrimmedMean,
  createIncompressiblePayload,
} from '../speedEngine';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function makeResult(overrides: Partial<SpeedTestResult> = {}): SpeedTestResult {
  return {
    id: overrides.id ?? 'test-1',
    timestamp: overrides.timestamp ?? 1767000000000,
    profile: overrides.profile ?? 'standard',
    downloadMbps: overrides.downloadMbps ?? 120.4,
    downloadPeakMbps: overrides.downloadPeakMbps ?? 148.2,
    uploadMbps: overrides.uploadMbps ?? 42.8,
    uploadPeakMbps: overrides.uploadPeakMbps ?? 51.0,
    pingMs: overrides.pingMs ?? 14.2,
    jitterMs: overrides.jitterMs ?? 2.3,
    packetLossPct: overrides.packetLossPct ?? 0,
    downloadLoadedPingMs:
      overrides.downloadLoadedPingMs === undefined ? 28.5 : overrides.downloadLoadedPingMs,
    uploadLoadedPingMs:
      overrides.uploadLoadedPingMs === undefined ? 35.1 : overrides.uploadLoadedPingMs,
    bytesDownloaded: overrides.bytesDownloaded ?? 64 * 1024 * 1024,
    bytesUploaded: overrides.bytesUploaded ?? 16 * 1024 * 1024,
    durationMs: overrides.durationMs ?? 12400,
    serverHost: overrides.serverHost ?? '127.0.0.1:4173',
    protocol: overrides.protocol ?? 'HTTP/1.1',
    mode: overrides.mode ?? 'local-loopback',
    connectionLabel: overrides.connectionLabel ?? 'Local loopback',
    networkType: overrides.networkType ?? null,
    clientIpMasked: overrides.clientIpMasked ?? '127.0.•••.•••',
    downloadSamples: overrides.downloadSamples ?? [
      { t: 1000, phase: 'download', mbps: 120.4, bytes: 1024 },
    ],
    uploadSamples: overrides.uploadSamples ?? [
      { t: 7000, phase: 'upload', mbps: 42.8, bytes: 1024 },
    ],
    pingSamples: overrides.pingSamples ?? [12, 14, 16],
  };
}

describe('speedEngine pure math helpers', () => {
  it('computes mean and median accurately', () => {
    expect(computeMean([])).toBe(0);
    expect(computeMean([10, 20, 30, Number.NaN])).toBe(20);
    expect(computeMedian([])).toBe(0);
    expect(computeMedian([30, 10, 20])).toBe(20);
    expect(computeMedian([40, 10, 30, 20])).toBe(25);
  });

  it('computes RFC 3550-style IPDV jitter', () => {
    expect(computeJitter([])).toBe(0);
    expect(computeJitter([12])).toBe(0);
    // |14-10| + |11-14| + |17-11| = 4 + 3 + 6 = 13 / 3
    expect(computeJitter([10, 14, 11, 17])).toBeCloseTo(13 / 3, 5);
  });

  it('computes trimmed mean dropping low/high outliers when length >= 5', () => {
    expect(computeTrimmedMean([])).toBe(0);
    expect(computeTrimmedMean([10, 20, 30, 40])).toBe(25);
    // 10 samples -> lowerTrim 0.15 drops 1, upperTrim 0.1 drops 1
    const samples = [1, 100, 100, 100, 100, 100, 100, 100, 100, 999];
    expect(computeTrimmedMean(samples)).toBe(100);
  });

  it('computes complete latency stats including packet loss', () => {
    const stats = computeLatencyStats([10, 20, 15, 25], 5);
    expect(stats.minMs).toBe(10);
    expect(stats.maxMs).toBe(25);
    expect(stats.medianMs).toBe(17.5);
    expect(stats.meanMs).toBe(17.5);
    expect(stats.jitterMs).toBeCloseTo((10 + 5 + 10) / 3, 5);
    expect(stats.lossPct).toBeCloseTo(20, 5);
    expect(stats.samples).toHaveLength(4);

    const empty = computeLatencyStats([], 4);
    expect(empty.lossPct).toBe(100);
    expect(empty.samples).toEqual([]);
  });

  it('defines all three test profiles cleanly', () => {
    expect(PROFILE_CONFIGS.quick.pingCount).toBe(8);
    expect(PROFILE_CONFIGS.standard.pingCount).toBe(10);
    expect(PROFILE_CONFIGS.extended.pingCount).toBe(14);
  });

  it('fills incompressible payloads larger than 64 KB without throwing QuotaExceededError', () => {
    const size = 256 * 1024 + 137;
    const payload = createIncompressiblePayload(size);
    expect(payload).toBeInstanceOf(Uint8Array);
    expect(payload.byteLength).toBe(size);
    // Verify tail chunk past multiple 64 KB boundaries is populated.
    let nonZeroTail = 0;
    for (let i = size - 137; i < size; i += 1) {
      if (payload[i] !== 0) nonZeroTail += 1;
    }
    expect(nonZeroTail).toBeGreaterThan(50);
  });
});

describe('historyStore formatting and masking', () => {
  it('masks IPv4, IPv4-mapped IPv6, IPv6, and null addresses', () => {
    expect(maskIpAddress('127.0.0.1')).toBe('127.0.•••.•••');
    expect(maskIpAddress('::ffff:192.168.1.42')).toBe('192.168.•••.•••');
    expect(maskIpAddress('::1')).toBe('::•••');
    expect(maskIpAddress('2001:db8:85a3:0:0:8a2e:370:7334')).toBe('2001:db8:••••:••••');
    expect(maskIpAddress(null)).toBe('Unavailable');
  });

  it('formats speeds, latencies, bytes, and relative times with non-breaking spaces and no em/en dashes', () => {
    const nbsp = '\u00A0';
    expect(speedUnitLabel('mbps')).toBe('Mbps');
    expect(speedUnitLabel('mbs')).toBe('MB/s');
    expect(formatSpeedValue(80, 'mbps')).toBe('80.0');
    expect(formatSpeedValue(80, 'mbs')).toBe('10.0');
    expect(formatSpeed(80, 'mbps')).toBe(`80.0${nbsp}Mbps`);
    expect(formatSpeed(80, 'mbs')).toBe(`10.0${nbsp}MB/s`);
    expect(formatSpeed(null, 'mbps')).toBe(`--${nbsp}Mbps`);

    expect(formatLatency(14.23)).toBe(`14.2${nbsp}ms`);
    expect(formatLatency(null)).toBe(`--${nbsp}ms`);

    expect(formatBytes(512)).toBe(`512${nbsp}B`);
    expect(formatBytes(4 * 1024)).toBe(`4.0${nbsp}KB`);
    expect(formatBytes(842 * 1024)).toBe(`842${nbsp}KB`);
    expect(formatBytes(12.4 * 1024 * 1024)).toBe(`12.4${nbsp}MB`);

    const base = 1767000000000;
    expect(formatRelativeTime(base - 10_000, base)).toBe('Just now');
    expect(formatRelativeTime(base - 4 * 60_000, base)).toBe(`4${nbsp}min ago`);
    expect(formatRelativeTime(base - 2 * 3600_000, base)).toBe(`2${nbsp}hr ago`);

    const outputs = [
      formatSpeed(null, 'mbps'),
      formatLatency(null),
      formatBytes(0),
      formatTestSummary(makeResult(), 'mbps'),
    ];
    for (const out of outputs) {
      expect(out).not.toMatch(/[–—]/);
    }
  });

  it('produces plain clipboard summaries without middle dots, arrows, or em/en dashes', () => {
    const summary = formatTestSummary(makeResult(), 'mbps');
    expect(summary).toContain('Download: 120.4\u00A0Mbps');
    expect(summary).toContain('Upload: 42.8\u00A0Mbps');
    expect(summary).toContain('Ping: 14.2\u00A0ms');
    expect(summary).not.toMatch(/[–—·→↑↓]/);
  });

  it('escapes RFC 4180 CSV fields and outputs valid JSON', () => {
    const r = makeResult({
      connectionLabel: 'Office, "North" Wi-Fi',
      serverHost: 'speed.example.com',
    });
    const csv = exportHistoryCsv([r]);
    expect(csv).toContain('"Office, ""North"" Wi-Fi"');
    expect(csv.split('\r\n')).toHaveLength(2);

    const json = exportHistoryJson([r]);
    const parsed = JSON.parse(json) as SpeedTestResult[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe(r.id);
  });
});

describe('historyStore localStorage persistence', () => {
  const originalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('saves, loads newest-first, removes by id, and caps history at 100 entries', () => {
    saveHistory([
      makeResult({ id: 'older', timestamp: 1000 }),
      makeResult({ id: 'newer', timestamp: 2000 }),
    ]);
    expect(loadHistory().map((r) => r.id)).toEqual(['newer', 'older']);

    const afterAppend = appendHistory(makeResult({ id: 'newest', timestamp: 3000 }));
    expect(afterAppend.map((r) => r.id)).toEqual(['newest', 'newer', 'older']);

    const afterRemove = removeHistoryById('newer');
    expect(afterRemove.map((r) => r.id)).toEqual(['newest', 'older']);

    const many = Array.from({ length: 120 }, (_, i) =>
      makeResult({ id: `item-${i}`, timestamp: 1000 + i }),
    );
    saveHistory(many);
    const loaded = loadHistory();
    expect(loaded).toHaveLength(100);
    expect(loaded[0].id).toBe('item-119');
    expect(loaded[99].id).toBe('item-20');
  });

  it('falls back safely on corrupted storage entries', () => {
    globalThis.localStorage.setItem(HISTORY_STORAGE_KEY, '{not-json');
    expect(loadHistory()).toEqual([]);

    globalThis.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([{ bad: true }]));
    expect(loadHistory()).toEqual([]);
  });

  it('persists and validates settings', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    saveSettings({ profile: 'extended', unit: 'mbs', maskIp: false });
    expect(loadSettings()).toEqual({ profile: 'extended', unit: 'mbs', maskIp: false });

    globalThis.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ profile: 'invalid', unit: 'mbs', maskIp: 'yes' }),
    );
    expect(loadSettings()).toEqual({
      profile: DEFAULT_SETTINGS.profile,
      unit: 'mbs',
      maskIp: DEFAULT_SETTINGS.maskIp,
    });
  });
});

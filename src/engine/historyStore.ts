import type {
  ConnectionMode,
  SpeedSample,
  SpeedTestResult,
  SpeedUnit,
  TestProfile,
  TestSettings,
} from '../types/signal';

export const HISTORY_STORAGE_KEY = 'signal:history:v1';
export const SETTINGS_STORAGE_KEY = 'signal:settings:v1';
const MAX_HISTORY_ENTRIES = 100;

export const DEFAULT_SETTINGS: TestSettings = {
  profile: 'standard',
  unit: 'mbps',
  maskIp: true,
};

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isValidProfile(value: unknown): value is TestProfile {
  return value === 'quick' || value === 'standard' || value === 'extended';
}

function isValidUnit(value: unknown): value is SpeedUnit {
  return value === 'mbps' || value === 'mbs';
}

function isValidMode(value: unknown): value is ConnectionMode {
  return value === 'local-loopback' || value === 'network-node';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidSample(value: unknown): value is SpeedSample {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const s = value as Record<string, unknown>;
  return (
    isFiniteNumber(s.t) &&
    (s.phase === 'download' || s.phase === 'upload') &&
    isFiniteNumber(s.mbps) &&
    isFiniteNumber(s.bytes) &&
    (s.latencyMs === undefined || isFiniteNumber(s.latencyMs))
  );
}

function isValidResult(value: unknown): value is SpeedTestResult {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    isFiniteNumber(r.timestamp) &&
    isValidProfile(r.profile) &&
    isFiniteNumber(r.downloadMbps) &&
    isFiniteNumber(r.downloadPeakMbps) &&
    isFiniteNumber(r.uploadMbps) &&
    isFiniteNumber(r.uploadPeakMbps) &&
    isFiniteNumber(r.pingMs) &&
    isFiniteNumber(r.jitterMs) &&
    isFiniteNumber(r.packetLossPct) &&
    (r.downloadLoadedPingMs === null || isFiniteNumber(r.downloadLoadedPingMs)) &&
    (r.uploadLoadedPingMs === null || isFiniteNumber(r.uploadLoadedPingMs)) &&
    isFiniteNumber(r.bytesDownloaded) &&
    isFiniteNumber(r.bytesUploaded) &&
    isFiniteNumber(r.durationMs) &&
    typeof r.serverHost === 'string' &&
    typeof r.protocol === 'string' &&
    isValidMode(r.mode) &&
    typeof r.connectionLabel === 'string' &&
    (r.networkType === null || typeof r.networkType === 'string') &&
    typeof r.clientIpMasked === 'string' &&
    Array.isArray(r.downloadSamples) &&
    r.downloadSamples.every(isValidSample) &&
    Array.isArray(r.uploadSamples) &&
    r.uploadSamples.every(isValidSample) &&
    Array.isArray(r.pingSamples) &&
    r.pingSamples.every(isFiniteNumber)
  );
}

function normalizeHistory(results: SpeedTestResult[]): SpeedTestResult[] {
  return [...results]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_HISTORY_ENTRIES);
}

export function loadHistory(): SpeedTestResult[] {
  const storage = getStorage();
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return normalizeHistory(parsed.filter(isValidResult));
  } catch {
    return [];
  }
}

export function saveHistory(results: SpeedTestResult[]): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(normalizeHistory(results)));
  } catch {
    // Ignore storage quota or private browsing write failures.
  }
}

export function appendHistory(result: SpeedTestResult): SpeedTestResult[] {
  const existing = loadHistory().filter((item) => item.id !== result.id);
  const next = normalizeHistory([result, ...existing]);
  saveHistory(next);
  return next;
}

export function removeHistoryById(id: string): SpeedTestResult[] {
  const next = loadHistory().filter((item) => item.id !== id);
  saveHistory(next);
  return next;
}

export function loadSettings(): TestSettings {
  const storage = getStorage();
  if (!storage) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_SETTINGS };
    }
    const obj = parsed as Record<string, unknown>;
    return {
      profile: isValidProfile(obj.profile) ? obj.profile : DEFAULT_SETTINGS.profile,
      unit: isValidUnit(obj.unit) ? obj.unit : DEFAULT_SETTINGS.unit,
      maskIp: typeof obj.maskIp === 'boolean' ? obj.maskIp : DEFAULT_SETTINGS.maskIp,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: TestSettings): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private browsing write failures.
  }
}

export function maskIpAddress(ip: string | null): string {
  if (!ip) {
    return 'Unavailable';
  }
  const trimmed = ip.trim();
  if (!trimmed) {
    return 'Unavailable';
  }
  const mappedMatch = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  const normalized = mappedMatch ? mappedMatch[1] : trimmed;

  const ipv4Parts = normalized.split('.');
  if (ipv4Parts.length === 4 && ipv4Parts.every((part) => /^\d{1,3}$/.test(part))) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.•••.•••`;
  }

  if (normalized.includes(':')) {
    if (normalized === '::1') {
      return '::•••';
    }
    const groups = normalized.split(':');
    const kept = groups.slice(0, 2).filter((g) => g.length > 0);
    if (kept.length === 0) {
      return '::•••';
    }
    return `${kept.join(':')}:••••:••••`;
  }

  return '•••';
}

export function speedUnitLabel(unit: SpeedUnit): string {
  return unit === 'mbs' ? 'MB/s' : 'Mbps';
}

export function formatSpeedValue(
  mbps: number | null | undefined,
  unit: SpeedUnit,
  decimals = 1,
): string {
  if (mbps === null || mbps === undefined || !Number.isFinite(mbps)) {
    return '--';
  }
  const safeMbps = Math.max(0, mbps);
  const converted = unit === 'mbs' ? safeMbps / 8 : safeMbps;
  return converted.toFixed(decimals);
}

export function formatSpeed(
  mbps: number | null | undefined,
  unit: SpeedUnit,
  decimals = 1,
): string {
  return `${formatSpeedValue(mbps, unit, decimals)}\u00A0${speedUnitLabel(unit)}`;
}

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '--\u00A0ms';
  }
  const safeMs = Math.max(0, ms);
  return `${safeMs.toFixed(1)}\u00A0ms`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0\u00A0B';
  }
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;

  if (bytes < kb) {
    return `${Math.round(bytes)}\u00A0B`;
  }
  if (bytes < mb) {
    const value = bytes / kb;
    return `${value.toFixed(value < 10 ? 1 : 0)}\u00A0KB`;
  }
  if (bytes < gb) {
    return `${(bytes / mb).toFixed(1)}\u00A0MB`;
  }
  return `${(bytes / gb).toFixed(2)}\u00A0GB`;
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp)) {
    return 'Unknown time';
  }
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) {
    return 'Just now';
  }
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return `${mins}\u00A0min ago`;
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return `${hrs}\u00A0hr ago`;
  }
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function formatTimestamp(timestamp: number): string {
  if (!Number.isFinite(timestamp)) {
    return 'Unknown date';
  }
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatTestSummary(result: SpeedTestResult, unit: SpeedUnit): string {
  const parts = [
    `SIGNAL speed test (${formatTimestamp(result.timestamp)}, ${result.profile})`,
    `Download: ${formatSpeed(result.downloadMbps, unit)} (peak ${formatSpeed(result.downloadPeakMbps, unit)})`,
    `Upload: ${formatSpeed(result.uploadMbps, unit)} (peak ${formatSpeed(result.uploadPeakMbps, unit)})`,
    `Ping: ${formatLatency(result.pingMs)}`,
    `Jitter: ${formatLatency(result.jitterMs)}`,
    `Packet loss: ${Math.max(0, result.packetLossPct).toFixed(1)}%`,
  ];
  if (result.downloadLoadedPingMs !== null) {
    parts.push(`Download loaded ping: ${formatLatency(result.downloadLoadedPingMs)}`);
  }
  if (result.uploadLoadedPingMs !== null) {
    parts.push(`Upload loaded ping: ${formatLatency(result.uploadLoadedPingMs)}`);
  }
  parts.push(`Data: ${formatBytes(result.bytesDownloaded)} down, ${formatBytes(result.bytesUploaded)} up`);
  parts.push(`Server: ${result.serverHost} (${result.connectionLabel})`);
  return parts.join(', ');
}

function escapeCsvCell(value: string | number | null): string {
  if (value === null) {
    return '';
  }
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportHistoryCsv(results: SpeedTestResult[]): string {
  const header = [
    'id',
    'timestamp',
    'isoTime',
    'profile',
    'downloadMbps',
    'downloadPeakMbps',
    'uploadMbps',
    'uploadPeakMbps',
    'pingMs',
    'jitterMs',
    'packetLossPct',
    'downloadLoadedPingMs',
    'uploadLoadedPingMs',
    'bytesDownloaded',
    'bytesUploaded',
    'durationMs',
    'serverHost',
    'protocol',
    'mode',
    'connectionLabel',
    'networkType',
    'clientIpMasked',
  ];

  const rows = results.map((r) =>
    [
      r.id,
      r.timestamp,
      new Date(r.timestamp).toISOString(),
      r.profile,
      r.downloadMbps,
      r.downloadPeakMbps,
      r.uploadMbps,
      r.uploadPeakMbps,
      r.pingMs,
      r.jitterMs,
      r.packetLossPct,
      r.downloadLoadedPingMs,
      r.uploadLoadedPingMs,
      r.bytesDownloaded,
      r.bytesUploaded,
      r.durationMs,
      r.serverHost,
      r.protocol,
      r.mode,
      r.connectionLabel,
      r.networkType,
      r.clientIpMasked,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header.join(','), ...rows].join('\r\n');
}

export function exportHistoryJson(results: SpeedTestResult[]): string {
  return JSON.stringify(results, null, 2);
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 0);
}

export type NavTab = 'test' | 'history' | 'network';

export type TestProfile = 'quick' | 'standard' | 'extended';

export type SpeedUnit = 'mbps' | 'mbs';

export type TestPhase =
  | 'idle'
  | 'ping'
  | 'download'
  | 'upload'
  | 'complete'
  | 'error'
  | 'cancelled';

export type ConnectionMode = 'local-loopback' | 'network-node';

export interface ConnectionInfo {
  online: boolean;
  clientIp: string | null;
  serverHost: string;
  protocol: string;
  tls: boolean;
  mode: ConnectionMode;
  effectiveType: string | null;
  downlinkHintMbps: number | null;
  rttHintMs: number | null;
  saveData: boolean | null;
  networkType: string | null;
  label: string;
  serverTimeIso: string | null;
  fetchedAt: number;
  error: string | null;
}

export interface SpeedSample {
  t: number;
  phase: 'download' | 'upload';
  mbps: number;
  bytes: number;
  latencyMs?: number;
}

export interface LatencyStats {
  minMs: number;
  medianMs: number;
  maxMs: number;
  meanMs: number;
  jitterMs: number;
  lossPct: number;
  samples: number[];
}

export interface SpeedTestResult {
  id: string;
  timestamp: number;
  profile: TestProfile;
  downloadMbps: number;
  downloadPeakMbps: number;
  uploadMbps: number;
  uploadPeakMbps: number;
  pingMs: number;
  jitterMs: number;
  packetLossPct: number;
  downloadLoadedPingMs: number | null;
  uploadLoadedPingMs: number | null;
  bytesDownloaded: number;
  bytesUploaded: number;
  durationMs: number;
  serverHost: string;
  protocol: string;
  mode: ConnectionMode;
  connectionLabel: string;
  networkType: string | null;
  clientIpMasked: string;
  downloadSamples: SpeedSample[];
  uploadSamples: SpeedSample[];
  pingSamples: number[];
}

export interface TestSettings {
  profile: TestProfile;
  unit: SpeedUnit;
  maskIp: boolean;
}

export interface PingProbeSample {
  id: number;
  timestamp: number;
  rttMs: number | null;
  ok: boolean;
}

export interface SpeedEngineState {
  phase: TestPhase;
  progress: number;
  currentMbps: number;
  livePingMs: number | null;
  liveJitterMs: number | null;
  downloadMbps: number | null;
  downloadPeakMbps: number | null;
  uploadMbps: number | null;
  uploadPeakMbps: number | null;
  downloadLoadedPingMs: number | null;
  uploadLoadedPingMs: number | null;
  packetLossPct: number | null;
  elapsedMs: number;
  samples: SpeedSample[];
  pingSamples: number[];
  error: string | null;
  lastResult: SpeedTestResult | null;
}

export interface SignalVisualizerProps {
  state: SpeedEngineState;
  connection: ConnectionInfo;
  unit: SpeedUnit;
  onMotionPausedChange?: (paused: boolean) => void;
}

export interface HistoryTrendChartProps {
  results: SpeedTestResult[];
  unit: SpeedUnit;
  onSelectResult?: (result: SpeedTestResult) => void;
  activeResultId?: string | null;
}

export interface LivePingStripChartProps {
  probes: PingProbeSample[];
  maxProbes?: number;
}

export interface ResultDetailWaveformProps {
  result: SpeedTestResult;
  unit: SpeedUnit;
}

export interface ConnectionSheetProps {
  result: SpeedTestResult | null;
  unit: SpeedUnit;
  open: boolean;
  onClose: () => void;
  onDelete: (id: string) => void;
  onCopySummary: (result: SpeedTestResult) => void;
}

export interface NavigationProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  connection: ConnectionInfo;
  phase: TestPhase;
  historyCount: number;
}

export interface HomeViewProps {
  state: SpeedEngineState;
  connection: ConnectionInfo;
  settings: TestSettings;
  recentResults: SpeedTestResult[];
  onStartTest: () => void;
  onStopTest: () => void;
  onToggleMaskIp: () => void;
  onSelectResult: (result: SpeedTestResult) => void;
  onOpenHistory: () => void;
  onCopySummary: (result: SpeedTestResult) => void;
  copiedId: string | null;
}

export interface HistoryViewProps {
  results: SpeedTestResult[];
  unit: SpeedUnit;
  pendingDelete: { result: SpeedTestResult; expiresAt: number } | null;
  onSelectResult: (result: SpeedTestResult) => void;
  onDeleteResult: (id: string) => void;
  onUndoDelete: () => void;
  onClearAll: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onRunTest: () => void;
}

export interface DiagnosticsViewProps {
  connection: ConnectionInfo;
  settings: TestSettings;
  pingProbes: PingProbeSample[];
  pingRunning: boolean;
  pingError: string | null;
  onTogglePingMonitor: () => void;
  onClearPingProbes: () => void;
  onRefreshConnection: () => void;
  onUpdateSettings: (patch: Partial<TestSettings>) => void;
}

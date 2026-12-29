import React, { useMemo } from 'react';
import type {
  DiagnosticsViewProps,
  SpeedUnit,
  TestProfile,
} from '../types/signal';
import { LivePingStripChart } from '../components/SpeedCharts';
import { IconPause, IconPlay, IconRefresh } from '../components/Icons';
import {
  formatLatency,
  formatSpeed,
  maskIpAddress,
} from '../engine/historyStore';
import { PROFILE_CONFIGS, computeLatencyStats } from '../engine/speedEngine';
import './DiagnosticsView.css';

const PROFILE_ORDER: TestProfile[] = ['quick', 'standard', 'extended'];
const UNIT_OPTIONS: Array<{ value: SpeedUnit; label: string; hint: string }> = [
  { value: 'mbps', label: 'Mbps', hint: 'Megabits per second' },
  { value: 'mbs', label: 'MB/s', hint: 'Megabytes per second' },
];

function formatDurationSeconds(ms: number): string {
  const sec = ms / 1000;
  return `${Number.isInteger(sec) ? String(sec) : sec.toFixed(1)}\u00A0s`;
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({
  connection,
  settings,
  pingProbes,
  pingRunning,
  pingError,
  onTogglePingMonitor,
  onClearPingProbes,
  onRefreshConnection,
  onUpdateSettings,
}) => {
  const okSamples = useMemo(
    () =>
      pingProbes
        .filter((probe) => probe.ok && probe.rttMs !== null)
        .map((probe) => probe.rttMs as number),
    [pingProbes]
  );

  const stats = useMemo(
    () => computeLatencyStats(okSamples, pingProbes.length),
    [okSamples, pingProbes.length]
  );

  const lostCount = pingProbes.length - okSamples.length;
  const hasSamples = okSamples.length > 0;
  const hasProbes = pingProbes.length > 0;

  const displayIp = settings.maskIp
    ? maskIpAddress(connection.clientIp)
    : connection.clientIp ?? 'Unavailable';

  return (
    <div className="diag-view">
      <header className="diag-header">
        <div className="diag-title-group">
          <h1 className="diag-title">Network</h1>
          <p className="diag-subtitle">
            {connection.online
              ? `${connection.label} connected`
              : 'No active network connection'}
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary diag-refresh-btn"
          onClick={onRefreshConnection}
        >
          <IconRefresh size={16} />
          <span>Refresh</span>
        </button>
      </header>

      <div className="diag-layout">
        <div className="diag-main-col">
          <section
            className="diag-section"
            aria-labelledby="diag-monitor-heading"
          >
            <div className="diag-section-head">
              <h2 id="diag-monitor-heading" className="diag-section-title">
                Latency monitor
              </h2>
              <div className="diag-monitor-actions">
                <button
                  type="button"
                  className="btn-primary diag-monitor-btn"
                  aria-pressed={pingRunning}
                  disabled={!connection.online && !pingRunning}
                  onClick={onTogglePingMonitor}
                >
                  {pingRunning ? (
                    <IconPause size={16} />
                  ) : (
                    <IconPlay size={16} />
                  )}
                  <span>{pingRunning ? 'Pause monitor' : 'Start monitor'}</span>
                </button>
                <button
                  type="button"
                  className="btn-ghost diag-clear-btn"
                  disabled={!hasProbes}
                  onClick={onClearPingProbes}
                >
                  Clear
                </button>
              </div>
            </div>

            {pingError && (
              <p className="diag-alert" role="alert">
                {pingError}
              </p>
            )}

            <div className="diag-chart-well">
              <LivePingStripChart probes={pingProbes} maxProbes={40} />

              <dl className="diag-stats-row">
                <div className="diag-stat-cell">
                  <dt className="diag-stat-label">Min</dt>
                  <dd className="diag-stat-value mono">
                    {hasSamples ? formatLatency(stats.minMs) : '--'}
                  </dd>
                </div>
                <div className="diag-stat-cell">
                  <dt className="diag-stat-label">Median</dt>
                  <dd className="diag-stat-value mono">
                    {hasSamples ? formatLatency(stats.medianMs) : '--'}
                  </dd>
                </div>
                <div className="diag-stat-cell">
                  <dt className="diag-stat-label">Max</dt>
                  <dd className="diag-stat-value mono">
                    {hasSamples ? formatLatency(stats.maxMs) : '--'}
                  </dd>
                </div>
                <div className="diag-stat-cell">
                  <dt className="diag-stat-label">Jitter</dt>
                  <dd className="diag-stat-value mono">
                    {hasSamples ? formatLatency(stats.jitterMs) : '--'}
                  </dd>
                </div>
              </dl>

              <div className="diag-loss-bar">
                <span>
                  Loss{' '}
                  <span className="mono diag-loss-value">
                    {hasProbes
                      ? `${lostCount} (${stats.lossPct.toFixed(0)}%)`
                      : '--'}
                  </span>
                </span>
                <span>
                  Samples{' '}
                  <span className="mono diag-loss-value">
                    {pingProbes.length}
                  </span>
                </span>
              </div>
            </div>
          </section>

          <section
            className="diag-section"
            aria-labelledby="diag-prefs-heading"
          >
            <h2 id="diag-prefs-heading" className="diag-section-title">
              Test preferences
            </h2>

            <div className="diag-pref-block">
              <div id="diag-profile-label" className="diag-pref-label">
                Test profile
              </div>
              <div
                className="diag-profile-grid"
                role="group"
                aria-labelledby="diag-profile-label"
              >
                {PROFILE_ORDER.map((profileKey) => {
                  const cfg = PROFILE_CONFIGS[profileKey];
                  const approxSeconds = Math.max(
                    1,
                    Math.round((cfg.downloadMs + cfg.uploadMs) / 1000)
                  );
                  const selected = settings.profile === profileKey;

                  return (
                    <button
                      key={profileKey}
                      type="button"
                      className="diag-option-card"
                      aria-pressed={selected}
                      onClick={() => onUpdateSettings({ profile: profileKey })}
                    >
                      <span className="diag-option-top">
                        <span className="diag-option-title">{cfg.label}</span>
                        <span className="diag-option-time">
                          <span className="mono">{`~${approxSeconds}`}</span>
                          {'\u00A0s'}
                        </span>
                      </span>
                      <span className="diag-option-desc">
                        {`${cfg.pingCount} pings, ${formatDurationSeconds(cfg.downloadMs)} down, ${formatDurationSeconds(cfg.uploadMs)} up`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="diag-pref-block">
              <div id="diag-unit-label" className="diag-pref-label">
                Speed unit
              </div>
              <div
                className="diag-unit-segmented"
                role="group"
                aria-labelledby="diag-unit-label"
              >
                {UNIT_OPTIONS.map((option) => {
                  const selected = settings.unit === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className="diag-unit-btn"
                      aria-pressed={selected}
                      onClick={() => onUpdateSettings({ unit: option.value })}
                    >
                      <span className="diag-unit-title">
                        {option.label}
                      </span>
                      <span className="diag-unit-hint">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="diag-switch-row">
              <div className="diag-switch-copy">
                <span id="diag-mask-ip-label" className="diag-pref-label">
                  Mask IP address
                </span>
                <span className="diag-switch-hint">
                  Hide trailing IP segments on screen and in saved test records.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.maskIp}
                aria-labelledby="diag-mask-ip-label"
                className="diag-switch-btn"
                onClick={() =>
                  onUpdateSettings({ maskIp: !settings.maskIp })
                }
              >
                <span className="diag-switch-track" aria-hidden="true">
                  <span className="diag-switch-thumb" />
                </span>
                <span className="sr-only">
                  {settings.maskIp ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          </section>
        </div>

        <aside className="diag-side-col" aria-label="Connection details">
          <section
            className="diag-section"
            aria-labelledby="diag-details-heading"
          >
            <h2 id="diag-details-heading" className="diag-section-title">
              Connection details
            </h2>

            {connection.error && (
              <p className="diag-alert" role="alert">
                {connection.error}
              </p>
            )}

            <dl className="diag-details-list">
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Status</dt>
                <dd className="diag-detail-val">
                  {connection.online ? 'Online' : 'Offline'}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Measurement mode</dt>
                <dd className="diag-detail-val">
                  {connection.mode === 'local-loopback'
                    ? 'Local loopback'
                    : 'Network node'}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Server host</dt>
                <dd className="diag-detail-val mono">{connection.serverHost}</dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Protocol</dt>
                <dd className="diag-detail-val mono">
                  {`${connection.protocol} (${connection.tls ? 'TLS' : 'Plaintext'})`}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Client IP</dt>
                <dd className="diag-detail-val mono">{displayIp}</dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Effective type</dt>
                <dd
                  className={
                    connection.effectiveType
                      ? 'diag-detail-val mono'
                      : 'diag-detail-val diag-detail-muted'
                  }
                >
                  {connection.effectiveType ?? 'Not reported by browser'}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Network type</dt>
                <dd
                  className={
                    connection.networkType
                      ? 'diag-detail-val'
                      : 'diag-detail-val diag-detail-muted'
                  }
                >
                  {connection.networkType ?? 'Not reported by browser'}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Downlink hint</dt>
                <dd
                  className={
                    connection.downlinkHintMbps !== null
                      ? 'diag-detail-val mono'
                      : 'diag-detail-val diag-detail-muted'
                  }
                >
                  {connection.downlinkHintMbps !== null
                    ? formatSpeed(connection.downlinkHintMbps, settings.unit)
                    : 'Not reported by browser'}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">RTT hint</dt>
                <dd
                  className={
                    connection.rttHintMs !== null
                      ? 'diag-detail-val mono'
                      : 'diag-detail-val diag-detail-muted'
                  }
                >
                  {connection.rttHintMs !== null
                    ? formatLatency(connection.rttHintMs)
                    : 'Not reported by browser'}
                </dd>
              </div>
              <div className="diag-detail-row">
                <dt className="diag-detail-key">Data saver</dt>
                <dd
                  className={
                    connection.saveData !== null
                      ? 'diag-detail-val'
                      : 'diag-detail-val diag-detail-muted'
                  }
                >
                  {connection.saveData === null
                    ? 'Not reported by browser'
                    : connection.saveData
                      ? 'Enabled'
                      : 'Off'}
                </dd>
              </div>
            </dl>

            {connection.mode === 'local-loopback' && (
              <p className="diag-mode-note">
                Loopback mode measures local browser-to-server throughput on
                this device, not external ISP bandwidth.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};

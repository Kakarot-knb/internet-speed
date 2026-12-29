import React from 'react';
import type { HomeViewProps, SpeedTestResult } from '../types/signal';
import { SignalVisualizer } from '../components/SignalVisualizer';
import {
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconOffline,
  IconPlay,
  IconStop,
  IconUpload,
} from '../components/Icons';
import {
  formatLatency,
  formatRelativeTime,
  formatSpeed,
  formatSpeedValue,
  maskIpAddress,
  speedUnitLabel,
} from '../engine/historyStore';
import { PROFILE_CONFIGS } from '../engine/speedEngine';
import './HomeView.css';

function normalizeErrorCopy(message: string): string {
  const trimmed = message.trim().replace(/!+$/g, '');
  if (!trimmed) return 'The speed test could not finish.';
  return /[.]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  state,
  connection,
  settings,
  recentResults,
  onStartTest,
  onStopTest,
  onToggleMaskIp,
  onSelectResult,
  onOpenHistory,
  onCopySummary,
  copiedId,
}) => {
  const isRunning =
    state.phase === 'ping' ||
    state.phase === 'download' ||
    state.phase === 'upload';

  const clampedProgress = Number.isFinite(state.progress)
    ? Math.max(0, Math.min(1, state.progress))
    : 0;

  const profileConfig = PROFILE_CONFIGS[settings.profile];
  const approxSeconds = Math.max(
    1,
    Math.round((profileConfig.downloadMs + profileConfig.uploadMs) / 1000)
  );

  const unitText = speedUnitLabel(settings.unit);
  const displayIp = settings.maskIp
    ? maskIpAddress(connection.clientIp)
    : connection.clientIp ?? 'Unavailable';

  const rttDisplay =
    state.livePingMs !== null
      ? { value: formatLatency(state.livePingMs), note: 'Live sample' }
      : connection.rttHintMs !== null
        ? { value: formatLatency(connection.rttHintMs), note: 'Browser estimate' }
        : { value: 'Pending test', note: null };

  const visibleResults: SpeedTestResult[] = recentResults.slice(0, 3);
  const lastResult = state.lastResult;
  const isCopied = Boolean(lastResult && copiedId === lastResult.id);

  const networkNotes: string[] = [];
  if (connection.effectiveType) {
    networkNotes.push(`Effective ${connection.effectiveType}`);
  }
  if (connection.saveData) {
    networkNotes.push('Save-Data on');
  }

  return (
    <div className="home-view">
      <div className="home-stage">
        <SignalVisualizer
          state={state}
          connection={connection}
          unit={settings.unit}
        />

        <div className="home-action-band">
          <div className="home-action-primary-row">
            {isRunning ? (
              <button
                type="button"
                className="btn-primary home-primary-btn"
                data-running="true"
                onClick={onStopTest}
              >
                <IconStop size={18} />
                <span>Stop test</span>
                <span className="home-progress-track" aria-hidden="true">
                  <span
                    className="home-progress-fill"
                    style={{ transform: `scaleX(${clampedProgress})` }}
                  />
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary home-primary-btn"
                disabled={!connection.online}
                onClick={onStartTest}
              >
                <IconPlay size={18} />
                <span>
                  {state.phase === 'complete' ? 'Run again' : 'Start test'}
                </span>
              </button>
            )}
          </div>

          <div className="home-profile-line">
            <span>{`${profileConfig.label} profile`}</span>
            <span>
              <span className="mono">{`~${approxSeconds}`}</span>
              {'\u00A0s'}
            </span>
          </div>

          {!connection.online && (
            <p className="home-inline-alert" role="alert">
              <IconOffline size={16} />
              <span>Connect to a network to run a speed test.</span>
            </p>
          )}

          {state.phase === 'error' && state.error && (
            <p className="home-inline-alert" role="alert">
              <span>
                {`${normalizeErrorCopy(state.error)} Check your connection and select Start test to retry.`}
              </span>
            </p>
          )}

          {lastResult && !isRunning && (
            <div className="home-secondary-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onSelectResult(lastResult)}
              >
                Inspect result
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => onCopySummary(lastResult)}
              >
                {isCopied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                <span>{isCopied ? 'Copied' : 'Copy summary'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <aside className="home-sidebar" aria-label="Connection and recent tests">
        <section
          className="home-section"
          aria-labelledby="home-connection-heading"
        >
          <div className="home-section-head">
            <h2 id="home-connection-heading" className="home-section-title">
              Connection
            </h2>
          </div>

          <dl className="home-connection-grid">
            <div className="home-conn-cell">
              <dt className="home-conn-label">Network</dt>
              <dd className="home-conn-value">{connection.label}</dd>
              {networkNotes.length > 0 && (
                <dd className="home-conn-sub">{networkNotes.join(', ')}</dd>
              )}
            </div>

            <div className="home-conn-cell">
              <dt className="home-conn-label">Node</dt>
              <dd className="home-conn-value">
                {connection.mode === 'local-loopback'
                  ? 'Local loopback'
                  : connection.serverHost}
              </dd>
              <dd className="home-conn-sub mono">
                {connection.tls
                  ? `${connection.protocol} TLS`
                  : connection.protocol}
              </dd>
            </div>

            <div className="home-conn-cell">
              <div className="home-conn-label-row">
                <dt className="home-conn-label">Client IP</dt>
                <button
                  type="button"
                  className="home-ip-toggle"
                  onClick={onToggleMaskIp}
                  aria-label={
                    settings.maskIp ? 'Show IP address' : 'Hide IP address'
                  }
                  aria-pressed={!settings.maskIp}
                  title={
                    settings.maskIp ? 'Show IP address' : 'Hide IP address'
                  }
                >
                  {settings.maskIp ? (
                    <IconEye size={16} />
                  ) : (
                    <IconEyeOff size={16} />
                  )}
                </button>
              </div>
              <dd className="home-conn-value home-conn-ip mono">{displayIp}</dd>
            </div>

            <div className="home-conn-cell">
              <dt className="home-conn-label">RTT estimate</dt>
              <dd
                className={
                  rttDisplay.value === 'Pending test'
                    ? 'home-conn-value home-conn-pending'
                    : 'home-conn-value mono'
                }
              >
                {rttDisplay.value}
              </dd>
              {rttDisplay.note && (
                <dd className="home-conn-sub">{rttDisplay.note}</dd>
              )}
            </div>
          </dl>
        </section>

        <section className="home-section" aria-labelledby="home-recent-heading">
          <div className="home-section-head">
            <h2 id="home-recent-heading" className="home-section-title">
              Recent tests
            </h2>
            {recentResults.length > 0 && (
              <button
                type="button"
                className="btn-ghost home-view-all"
                onClick={onOpenHistory}
              >
                <span>View all</span>
                <IconChevronRight size={16} />
              </button>
            )}
          </div>

          {visibleResults.length === 0 ? (
            <p className="home-empty">
              No saved tests yet. Run your first test to track speed over time.
            </p>
          ) : (
            <div className="home-recent-wrap">
              <div className="home-recent-columns" aria-hidden="true">
                <span className="home-col-time">Run</span>
                <span className="home-col-num">
                  <span className="home-col-label">
                    <IconDownload size={12} className="home-icon-down" />
                    <span>Down</span>
                  </span>
                  <span className="home-col-unit">{unitText}</span>
                </span>
                <span className="home-col-num">
                  <span className="home-col-label">
                    <IconUpload size={12} />
                    <span>Up</span>
                  </span>
                  <span className="home-col-unit">{unitText}</span>
                </span>
                <span className="home-col-num">
                  <span className="home-col-label">Ping</span>
                  <span className="home-col-unit">ms</span>
                </span>
                <span className="home-col-chevron" />
              </div>

              <ul className="home-recent-list">
                {visibleResults.map((result) => (
                  <li key={result.id} className="home-recent-item">
                    <button
                      type="button"
                      className="home-recent-row"
                      onClick={() => onSelectResult(result)}
                      aria-label={`Inspect test from ${formatRelativeTime(result.timestamp)}, download ${formatSpeed(result.downloadMbps, settings.unit)}, upload ${formatSpeed(result.uploadMbps, settings.unit)}, ping ${formatLatency(result.pingMs)}`}
                    >
                      <span className="home-recent-meta">
                        <span className="home-recent-time">
                          {formatRelativeTime(result.timestamp)}
                        </span>
                        <span className="home-recent-network">
                          {result.connectionLabel}
                        </span>
                      </span>

                      <span className="home-recent-metric home-recent-down mono">
                        {formatSpeedValue(result.downloadMbps, settings.unit)}
                      </span>
                      <span className="home-recent-metric mono">
                        {formatSpeedValue(result.uploadMbps, settings.unit)}
                      </span>
                      <span className="home-recent-metric mono">
                        {Math.round(result.pingMs)}
                      </span>
                      <IconChevronRight
                        size={16}
                        className="home-recent-chevron"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </aside>
    </div>
  );
};

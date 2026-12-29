import React, { useEffect, useMemo, useState } from 'react';
import type { HistoryViewProps, SpeedTestResult, SpeedUnit } from '../types/signal';
import { HistoryTrendChart } from '../components/SpeedCharts';
import {
  IconCompare,
  IconExport,
  IconTrash,
  IconUndo,
} from '../components/Icons';
import {
  formatLatency,
  formatRelativeTime,
  formatSpeed,
  formatSpeedValue,
  formatTimestamp,
  speedUnitLabel,
} from '../engine/historyStore';
import './HistoryView.css';

function formatSignedSpeedDelta(
  laterMbps: number,
  earlierMbps: number,
  unit: SpeedUnit
): string {
  const factor = unit === 'mbs' ? 1 / 8 : 1;
  const diff = (laterMbps - earlierMbps) * factor;
  const rounded = Math.abs(diff) < 0.05 ? 0 : diff;
  const prefix = rounded > 0 ? '+' : '';
  return `${prefix}${rounded.toFixed(1)}\u00A0${speedUnitLabel(unit)}`;
}

function formatSignedLatencyDelta(laterMs: number, earlierMs: number): string {
  const diff = laterMs - earlierMs;
  const rounded = Math.abs(diff) < 0.05 ? 0 : diff;
  const prefix = rounded > 0 ? '+' : '';
  return `${prefix}${rounded.toFixed(1)}\u00A0ms`;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  results,
  unit,
  pendingDelete,
  onSelectResult,
  onDeleteResult,
  onUndoDelete,
  onClearAll,
  onExportCsv,
  onExportJson,
  onRunTest,
}) => {
  const [activeFilter, setActiveFilter] = useState<string>('All');
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);

  const unitText = speedUnitLabel(unit);

  const filterLabels = useMemo(() => {
    const unique = Array.from(
      new Set(results.map((item) => item.connectionLabel).filter(Boolean))
    );
    return ['All', ...unique];
  }, [results]);

  useEffect(() => {
    if (activeFilter !== 'All' && !filterLabels.includes(activeFilter)) {
      setActiveFilter('All');
    }
  }, [activeFilter, filterLabels]);

  useEffect(() => {
    if (results.length === 0) {
      setConfirmClear(false);
      setCompareMode(false);
      setCompareIds([]);
    }
  }, [results.length]);

  const filteredResults = useMemo(() => {
    const list =
      activeFilter === 'All'
        ? results
        : results.filter((item) => item.connectionLabel === activeFilter);
    return [...list].sort((a, b) => b.timestamp - a.timestamp);
  }, [results, activeFilter]);

  useEffect(() => {
    if (filteredResults.length < 2 && compareMode) {
      setCompareMode(false);
      setCompareIds([]);
    }
  }, [filteredResults.length, compareMode]);

  const validCompareIds = useMemo(() => {
    const idSet = new Set(filteredResults.map((r) => r.id));
    return compareIds.filter((id) => idSet.has(id)).slice(-2);
  }, [compareIds, filteredResults]);

  const comparedPair = useMemo<[SpeedTestResult, SpeedTestResult] | null>(() => {
    if (!compareMode || validCompareIds.length !== 2) return null;
    const first = filteredResults.find((r) => r.id === validCompareIds[0]);
    const second = filteredResults.find((r) => r.id === validCompareIds[1]);
    if (!first || !second) return null;
    return first.timestamp <= second.timestamp
      ? [first, second]
      : [second, first];
  }, [compareMode, validCompareIds, filteredResults]);

  const handleToggleCompareMode = () => {
    setCompareMode((prev) => {
      if (prev) {
        setCompareIds([]);
        return false;
      }
      return true;
    });
  };

  const handleRowActivate = (result: SpeedTestResult) => {
    if (!compareMode) {
      onSelectResult(result);
      return;
    }

    setCompareIds((prev) => {
      const present = prev.filter((id) =>
        filteredResults.some((item) => item.id === id)
      );
      if (present.includes(result.id)) {
        return present.filter((id) => id !== result.id);
      }
      if (present.length >= 2) {
        return [present[1], result.id];
      }
      return [...present, result.id];
    });
  };

  const handleConfirmClearAll = () => {
    onClearAll();
    setConfirmClear(false);
  };

  const countLabel =
    results.length === 1 ? '1 saved test' : `${results.length} saved tests`;

  return (
    <div className="history-view">
      <header className="history-header">
        <div className="history-title-group">
          <h1 className="history-title">History</h1>
          <p className="history-count tabular">{countLabel}</p>
        </div>

        <div className="history-exports">
          <button
            type="button"
            className="btn-secondary history-export-btn"
            disabled={results.length === 0}
            onClick={onExportCsv}
          >
            <IconExport size={16} />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            className="btn-secondary history-export-btn"
            disabled={results.length === 0}
            onClick={onExportJson}
          >
            <IconExport size={16} />
            <span>Export JSON</span>
          </button>
        </div>
      </header>

      {pendingDelete && (
        <div className="history-undo-banner" role="status" aria-live="polite">
          <span>
            {`Removed test from ${formatRelativeTime(pendingDelete.result.timestamp)}.`}
          </span>
          <button
            type="button"
            className="btn-ghost history-undo-btn"
            onClick={onUndoDelete}
          >
            <IconUndo size={16} />
            <span>Undo</span>
          </button>
        </div>
      )}

      {results.length === 0 ? (
        <section className="history-empty-state" aria-label="Empty history">
          <h2 className="history-empty-title">No test history yet</h2>
          <p className="history-empty-copy">
            Completed tests are saved locally in this browser so you can compare
            speed and latency across networks.
          </p>
          <button
            type="button"
            className="btn-primary history-empty-cta"
            onClick={onRunTest}
          >
            Run a test
          </button>
        </section>
      ) : (
        <div className="history-layout">
          <div className="history-visual-col">
            <div className="history-chart-well">
              <HistoryTrendChart
                results={filteredResults}
                unit={unit}
                onSelectResult={handleRowActivate}
                activeResultId={
                  validCompareIds.length > 0
                    ? validCompareIds[validCompareIds.length - 1]
                    : null
                }
              />
            </div>

            {compareMode && (
              <section
                className="history-compare-panel"
                aria-label="Run comparison"
              >
                <div className="history-compare-head">
                  <h2 className="history-compare-title">Compare runs</h2>
                  <button
                    type="button"
                    className="btn-ghost history-compare-clear"
                    onClick={handleToggleCompareMode}
                  >
                    Done
                  </button>
                </div>

                {!comparedPair ? (
                  <p className="history-compare-hint">
                    {validCompareIds.length === 0
                      ? 'Select 2 saved runs to inspect their exact difference.'
                      : 'Select 1 more run to complete the comparison.'}
                  </p>
                ) : (
                  <>
                    <div className="history-compare-meta">
                      <div>
                        <span className="history-compare-tag">Earlier</span>
                        <span className="history-compare-time">
                          {formatTimestamp(comparedPair[0].timestamp)}
                        </span>
                        <span className="history-compare-net">
                          {comparedPair[0].connectionLabel}
                        </span>
                      </div>
                      <div>
                        <span className="history-compare-tag">Later</span>
                        <span className="history-compare-time">
                          {formatTimestamp(comparedPair[1].timestamp)}
                        </span>
                        <span className="history-compare-net">
                          {comparedPair[1].connectionLabel}
                        </span>
                      </div>
                    </div>

                    <div className="history-compare-grid">
                      <div className="history-compare-row history-compare-header-row">
                        <span>Metric</span>
                        <span className="history-align-end">Earlier</span>
                        <span className="history-align-end">Later</span>
                        <span className="history-align-end">Delta</span>
                      </div>
                      <div className="history-compare-row">
                        <span>Download</span>
                        <span className="mono history-align-end">
                          {formatSpeed(comparedPair[0].downloadMbps, unit)}
                        </span>
                        <span className="mono history-align-end">
                          {formatSpeed(comparedPair[1].downloadMbps, unit)}
                        </span>
                        <span className="mono history-align-end history-delta-accent">
                          {formatSignedSpeedDelta(
                            comparedPair[1].downloadMbps,
                            comparedPair[0].downloadMbps,
                            unit
                          )}
                        </span>
                      </div>
                      <div className="history-compare-row">
                        <span>Upload</span>
                        <span className="mono history-align-end">
                          {formatSpeed(comparedPair[0].uploadMbps, unit)}
                        </span>
                        <span className="mono history-align-end">
                          {formatSpeed(comparedPair[1].uploadMbps, unit)}
                        </span>
                        <span className="mono history-align-end">
                          {formatSignedSpeedDelta(
                            comparedPair[1].uploadMbps,
                            comparedPair[0].uploadMbps,
                            unit
                          )}
                        </span>
                      </div>
                      <div className="history-compare-row">
                        <span>Ping</span>
                        <span className="mono history-align-end">
                          {formatLatency(comparedPair[0].pingMs)}
                        </span>
                        <span className="mono history-align-end">
                          {formatLatency(comparedPair[1].pingMs)}
                        </span>
                        <span className="mono history-align-end">
                          {formatSignedLatencyDelta(
                            comparedPair[1].pingMs,
                            comparedPair[0].pingMs
                          )}
                        </span>
                      </div>
                      <div className="history-compare-row">
                        <span>Jitter</span>
                        <span className="mono history-align-end">
                          {formatLatency(comparedPair[0].jitterMs)}
                        </span>
                        <span className="mono history-align-end">
                          {formatLatency(comparedPair[1].jitterMs)}
                        </span>
                        <span className="mono history-align-end">
                          {formatSignedLatencyDelta(
                            comparedPair[1].jitterMs,
                            comparedPair[0].jitterMs
                          )}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </section>
            )}
          </div>

          <div className="history-list-col">
            <div className="history-toolbar">
              <div
                className="history-filters"
                data-no-swipe="true"
                role="group"
                aria-label="Filter tests by network"
              >
                {filterLabels.map((label) => (
                  <button
                    key={label}
                    type="button"
                    className="history-chip"
                    aria-pressed={activeFilter === label}
                    onClick={() => setActiveFilter(label)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn-ghost history-compare-toggle"
                aria-pressed={compareMode}
                disabled={filteredResults.length < 2 && !compareMode}
                onClick={handleToggleCompareMode}
              >
                <IconCompare size={16} />
                <span>{compareMode ? 'Comparing' : 'Compare'}</span>
              </button>
            </div>

            {filteredResults.length === 0 ? (
              <div className="history-filtered-empty">
                <p>No tests match this network filter.</p>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setActiveFilter('All')}
                >
                  Show all
                </button>
              </div>
            ) : (
              <div className="history-table-wrap">
                <div className="history-list-head" aria-hidden="true">
                  <span>Run</span>
                  <span className="history-col-num">
                    <span className="history-col-label">Down</span>
                    <span className="history-col-unit">{unitText}</span>
                  </span>
                  <span className="history-col-num">
                    <span className="history-col-label">Up</span>
                    <span className="history-col-unit">{unitText}</span>
                  </span>
                  <span className="history-col-num">
                    <span className="history-col-label">Ping</span>
                    <span className="history-col-unit">ms</span>
                  </span>
                  <span className="history-head-action" />
                </div>

                <ul className="history-list">
                  {filteredResults.map((result) => {
                    const compareIdx = validCompareIds.indexOf(result.id);
                    const isSelected = compareMode && compareIdx !== -1;

                    let selectionLabel: string | null = null;
                    if (isSelected && comparedPair) {
                      selectionLabel =
                        result.id === comparedPair[0].id ? 'Earlier' : 'Later';
                    } else if (isSelected) {
                      selectionLabel = 'Selected';
                    }

                    return (
                      <li
                        key={result.id}
                        className="history-row"
                        data-selected={isSelected ? 'true' : undefined}
                      >
                        <button
                          type="button"
                          className="history-row-main"
                          onClick={() => handleRowActivate(result)}
                          aria-pressed={compareMode ? isSelected : undefined}
                          aria-label={`${compareMode ? 'Toggle comparison for' : 'Inspect'} test from ${formatTimestamp(result.timestamp)}, download ${formatSpeed(result.downloadMbps, unit)}, upload ${formatSpeed(result.uploadMbps, unit)}, ping ${formatLatency(result.pingMs)}`}
                        >
                          <span className="history-row-meta">
                            <span className="history-row-time">
                              {formatRelativeTime(result.timestamp)}
                              {selectionLabel && (
                                <span className="history-compare-badge">
                                  {selectionLabel}
                                </span>
                              )}
                            </span>
                            <span className="history-row-network">
                              {result.connectionLabel}
                            </span>
                          </span>

                          <span className="history-row-metric history-row-down mono">
                            {formatSpeedValue(result.downloadMbps, unit)}
                          </span>
                          <span className="history-row-metric mono">
                            {formatSpeedValue(result.uploadMbps, unit)}
                          </span>
                          <span className="history-row-metric mono">
                            {Math.round(result.pingMs)}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="history-delete-btn"
                          aria-label="Delete test"
                          title={`Delete test from ${formatTimestamp(result.timestamp)}`}
                          onClick={() => onDeleteResult(result.id)}
                        >
                          <IconTrash size={17} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="history-footer-actions">
              {!confirmClear ? (
                <button
                  type="button"
                  className="btn-ghost history-clear-trigger"
                  onClick={() => setConfirmClear(true)}
                >
                  Clear all
                </button>
              ) : (
                <div className="history-clear-confirm" role="group" aria-label="Confirm clearing history">
                  <span className="history-clear-prompt">
                    Remove all saved tests?
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setConfirmClear(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    data-error="true"
                    onClick={handleConfirmClearAll}
                  >
                    Confirm clear
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

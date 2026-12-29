import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  HistoryTrendChartProps,
  LivePingStripChartProps,
  ResultDetailWaveformProps,
  SpeedSample,
  SpeedUnit,
} from '../types/signal';
import { formatLatency, formatSpeedValue, speedUnitLabel } from '../engine/historyStore';
import './SpeedCharts.css';

function toDisplaySpeed(mbps: number, unit: SpeedUnit): number {
  const safe = Number.isFinite(mbps) ? Math.max(0, mbps) : 0;
  return unit === 'mbs' ? safe / 8 : safe;
}

function computeNiceCeiling(rawMax: number, intervals = 3): { ceiling: number; ticks: number[] } {
  const safeMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 10;
  const padded = safeMax * 1.15;
  const roughStep = padded / intervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const fraction = roughStep / magnitude;

  let niceFraction = 1;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;

  const step = niceFraction * magnitude;
  const ceiling = step * intervals;
  const ticks: number[] = [];
  for (let i = 0; i <= intervals; i += 1) {
    ticks.push(Number((step * i).toFixed(2)));
  }
  return { ceiling, ticks };
}

function formatAxisTick(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  if (value >= 100) return Math.round(value).toString();
  if (Number.isInteger(value)) return value.toString();
  return value.toFixed(1);
}

function formatShortTime(timestamp: number, spanMs: number): string {
  if (!Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (spanMs < 10 * 60 * 1000) {
    return date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  if (spanMs < 36 * 60 * 60 * 1000) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function buildPolylinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

function buildAreaPath(points: Array<{ x: number; y: number }>, baselineY: number): string {
  if (points.length < 2) return '';
  const line = buildPolylinePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function useContainerWidth(initialWidth: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(initialWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}

export const HistoryTrendChart: React.FC<HistoryTrendChartProps> = ({
  results,
  unit,
  onSelectResult,
  activeResultId,
}) => {
  const { ref: frameRef, width } = useContainerWidth(340);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const chronological = useMemo(
    () => [...results].sort((a, b) => a.timestamp - b.timestamp).slice(-20),
    [results],
  );

  const unitLabel = speedUnitLabel(unit);
  const height = width >= 600 ? 220 : 196;
  const padLeft = 46;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 28;
  const plotW = Math.max(40, width - padLeft - padRight);
  const plotH = Math.max(40, height - padTop - padBottom);
  const baselineY = padTop + plotH;

  if (chronological.length === 0) {
    return (
      <div className="speed-chart">
        <div className="speed-chart__legend">
          <div className="speed-chart__legend-items">
            <span className="speed-chart__legend-item">
              <span className="speed-chart__swatch speed-chart__swatch--download" aria-hidden="true" />
              <span>Download</span>
            </span>
            <span className="speed-chart__legend-item">
              <span className="speed-chart__swatch speed-chart__swatch--upload" aria-hidden="true" />
              <span>Upload</span>
            </span>
          </div>
          <span className="speed-chart__legend-note">{unitLabel}</span>
        </div>
        <div ref={frameRef} className="speed-chart__frame">
          <div className="speed-chart__empty">No saved tests yet</div>
        </div>
      </div>
    );
  }

  const maxDisplay = Math.max(
    1,
    ...chronological.map((r) => Math.max(toDisplaySpeed(r.downloadMbps, unit), toDisplaySpeed(r.uploadMbps, unit))),
  );
  const { ceiling, ticks } = computeNiceCeiling(maxDisplay, 3);
  const spanMs =
    chronological.length > 1
      ? chronological[chronological.length - 1].timestamp - chronological[0].timestamp
      : 0;

  const pointInsetX = chronological.length > 1 ? 8 : 0;
  const innerPlotW = Math.max(24, plotW - pointInsetX * 2);
  const getX = (idx: number) =>
    chronological.length === 1
      ? padLeft + plotW / 2
      : padLeft + pointInsetX + (idx / (chronological.length - 1)) * innerPlotW;

  const getY = (mbps: number) =>
    baselineY - (Math.min(ceiling, toDisplaySpeed(mbps, unit)) / ceiling) * plotH;

  const downPoints = chronological.map((r, i) => ({ x: getX(i), y: getY(r.downloadMbps) }));
  const upPoints = chronological.map((r, i) => ({ x: getX(i), y: getY(r.uploadMbps) }));
  const downLine = buildPolylinePath(downPoints);
  const upLine = buildPolylinePath(upPoints);

  const focusedId = hoveredId ?? activeResultId ?? null;
  const focusedIdx = focusedId ? chronological.findIndex((r) => r.id === focusedId) : -1;
  const focusedRun = focusedIdx >= 0 ? chronological[focusedIdx] : null;
  const slotWidth =
    chronological.length === 1 ? plotW : Math.max(18, innerPlotW / (chronological.length - 1));

  const firstRun = chronological[0];
  const lastRun = chronological[chronological.length - 1];

  return (
    <div className="speed-chart">
      <div className="speed-chart__legend">
        <div className="speed-chart__legend-items">
          <span className="speed-chart__legend-item">
            <span className="speed-chart__swatch speed-chart__swatch--download" aria-hidden="true" />
            <span>Download</span>
          </span>
          <span className="speed-chart__legend-item">
            <span className="speed-chart__swatch speed-chart__swatch--upload" aria-hidden="true" />
            <span>Upload</span>
          </span>
        </div>
        <span className="speed-chart__legend-note">
          {chronological.length === 1
            ? `1 run (${unitLabel})`
            : `Last ${chronological.length} runs (${unitLabel})`}
        </span>
      </div>

      <div ref={frameRef} className="speed-chart__frame">
        <svg
          className="speed-chart__svg"
          viewBox={`0 0 ${width} ${height}`}
          role={onSelectResult ? 'group' : 'img'}
          aria-label={`Speed history trend chart across ${chronological.length} saved tests in ${unitLabel}`}
        >
          <title>Download and upload speed trend</title>

          {ticks.map((tick, idx) => {
            const y = Math.floor(baselineY - (tick / ceiling) * plotH) + 0.5;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className={idx === 0 ? 'speed-chart__baseline' : 'speed-chart__grid'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="speed-chart__axis-label"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {focusedIdx >= 0 && (
            <line
              x1={Math.floor(getX(focusedIdx)) + 0.5}
              y1={padTop}
              x2={Math.floor(getX(focusedIdx)) + 0.5}
              y2={baselineY}
              className="speed-chart__cursor"
            />
          )}

          {chronological.length > 1 && (
            <>
              <path d={upLine} className="speed-chart__line-upload" />
              <path d={downLine} className="speed-chart__line-download" />
            </>
          )}

          {chronological.map((run, idx) => {
            const active = focusedIdx === idx;
            const dp = downPoints[idx];
            const up = upPoints[idx];
            return (
              <g key={run.id}>
                <circle
                  cx={up.x}
                  cy={up.y}
                  r={active ? 4.5 : 3}
                  className={`speed-chart__dot-upload${active ? ' speed-chart__dot-upload--active' : ''}`}
                />
                <circle
                  cx={dp.x}
                  cy={dp.y}
                  r={active ? 4.5 : 3}
                  className={`speed-chart__dot-download${active ? ' speed-chart__dot-download--active' : ''}`}
                />
              </g>
            );
          })}

          {/* Chronological X-axis end labels */}
          {chronological.length === 1 ? (
            <text
              x={padLeft + plotW / 2}
              y={height - 8}
              textAnchor="middle"
              className="speed-chart__axis-label"
            >
              {formatShortTime(firstRun.timestamp, 0)}
            </text>
          ) : (
            <>
              <text
                x={padLeft}
                y={height - 8}
                textAnchor="start"
                className="speed-chart__axis-label"
              >
                {formatShortTime(firstRun.timestamp, spanMs)}
              </text>
              <text
                x={width - padRight}
                y={height - 8}
                textAnchor="end"
                className="speed-chart__axis-label"
              >
                {formatShortTime(lastRun.timestamp, spanMs)}
              </text>
            </>
          )}

          {/* Generous interactive hit targets for touch and keyboard selection */}
          {chronological.map((run, idx) => {
            const cx = getX(idx);
            const rawX = cx - slotWidth / 2;
            const rectX = Math.max(padLeft, rawX);
            const rectW = Math.min(width - padRight, rawX + slotWidth) - rectX;
            const label = `Run on ${new Date(run.timestamp).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}: Download ${formatSpeedValue(run.downloadMbps, unit)}\u00A0${unitLabel}, Upload ${formatSpeedValue(
              run.uploadMbps,
              unit,
            )}\u00A0${unitLabel}`;

            return (
              <rect
                key={`hit-${run.id}`}
                x={rectX}
                y={padTop}
                width={Math.max(12, rectW)}
                height={plotH}
                className="speed-chart__hit"
                tabIndex={onSelectResult ? 0 : undefined}
                role={onSelectResult ? 'button' : undefined}
                aria-label={label}
                onMouseEnter={() => setHoveredId(run.id)}
                onMouseLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(run.id)}
                onBlur={() => setHoveredId(null)}
                onClick={() => onSelectResult?.(run)}
                onKeyDown={(e) => {
                  if (onSelectResult && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectResult(run);
                  }
                }}
              />
            );
          })}
        </svg>
      </div>

      <p
        className={`speed-chart__readout${focusedRun ? '' : ' speed-chart__readout--muted'}`}
        aria-live="polite"
      >
        {focusedRun ? (
          <>
            {formatShortTime(focusedRun.timestamp, spanMs)}, Down{' '}
            <span className="speed-chart__readout-num">
              {formatSpeedValue(focusedRun.downloadMbps, unit)}
            </span>
            {`\u00A0${unitLabel}, Up `}
            <span className="speed-chart__readout-num">
              {formatSpeedValue(focusedRun.uploadMbps, unit)}
            </span>
            {`\u00A0${unitLabel}`}
          </>
        ) : chronological.length === 1 ? (
          'Run a second test to see trend over time'
        ) : (
          'Select any point to inspect that run'
        )}
      </p>
    </div>
  );
};

export const LivePingStripChart: React.FC<LivePingStripChartProps> = ({
  probes,
  maxProbes = 40,
}) => {
  const { ref: frameRef, width } = useContainerWidth(340);
  const [hoveredProbeId, setHoveredProbeId] = useState<number | null>(null);

  const slice = useMemo(() => probes.slice(-maxProbes), [probes, maxProbes]);
  const validRtts = useMemo(
    () => slice.filter((p) => p.ok && p.rttMs !== null && Number.isFinite(p.rttMs)).map((p) => p.rttMs as number),
    [slice],
  );
  const droppedCount = useMemo(() => slice.filter((p) => !p.ok || p.rttMs === null).length, [slice]);
  const medianRtt = useMemo(() => computeMedian(validRtts), [validRtts]);

  const height = 152;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 24;
  const plotW = Math.max(40, width - padLeft - padRight);
  const plotH = Math.max(40, height - padTop - padBottom);
  const baselineY = padTop + plotH;

  if (slice.length === 0) {
    return (
      <div className="speed-chart">
        <div className="speed-chart__legend">
          <div className="speed-chart__legend-items">
            <span className="speed-chart__legend-item">
              <span className="speed-chart__swatch speed-chart__swatch--download" aria-hidden="true" />
              <span>RTT (ms)</span>
            </span>
            <span className="speed-chart__legend-item">
              <span className="speed-chart__swatch speed-chart__swatch--dashed" aria-hidden="true" />
              <span>Median</span>
            </span>
          </div>
          <span className="speed-chart__legend-note">0 probes</span>
        </div>
        <div ref={frameRef} className="speed-chart__frame">
          <div className="speed-chart__empty">Waiting for ping probes</div>
        </div>
      </div>
    );
  }

  const maxRtt = Math.max(10, ...validRtts);
  const { ceiling, ticks } = computeNiceCeiling(maxRtt, 2);
  const totalSlots = Math.max(slice.length, maxProbes);
  const slotW = plotW / totalSlots;
  const startOffsetSlots = totalSlots - slice.length;

  const medianY =
    medianRtt !== null ? Math.floor(baselineY - (Math.min(ceiling, medianRtt) / ceiling) * plotH) + 0.5 : null;
  const hoveredProbe =
    hoveredProbeId !== null ? slice.find((p) => p.id === hoveredProbeId) ?? null : null;

  return (
    <div className="speed-chart">
      <div className="speed-chart__legend">
        <div className="speed-chart__legend-items">
          <span className="speed-chart__legend-item">
            <span className="speed-chart__swatch speed-chart__swatch--download" aria-hidden="true" />
            <span>RTT (ms)</span>
          </span>
          <span className="speed-chart__legend-item">
            <span className="speed-chart__swatch speed-chart__swatch--dashed" aria-hidden="true" />
            <span>Median</span>
          </span>
          <span className="speed-chart__legend-item">
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="speed-chart__swatch--drop">
              <path d="M2 2l6 6M8 2L2 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
            <span>Dropped</span>
          </span>
        </div>
        <span className="speed-chart__legend-note">
          {droppedCount > 0
            ? `${droppedCount} dropped`
            : `${slice.length} ${slice.length === 1 ? 'probe' : 'probes'}`}
        </span>
      </div>

      <div ref={frameRef} className="speed-chart__frame">
        <svg
          className="speed-chart__svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Live ping strip chart showing ${slice.length} probes, ${
            medianRtt !== null ? `median ${formatLatency(medianRtt)}` : 'no valid latency yet'
          }, ${droppedCount} dropped`}
        >
          <title>Live ping latency strip chart</title>

          {ticks.map((tick, idx) => {
            const y = Math.floor(baselineY - (tick / ceiling) * plotH) + 0.5;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className={idx === 0 ? 'speed-chart__baseline' : 'speed-chart__grid'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="speed-chart__axis-label"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {medianY !== null && medianRtt !== null && (
            <g>
              <line
                x1={padLeft}
                y1={medianY}
                x2={width - padRight}
                y2={medianY}
                className="speed-chart__median-line"
              />
              <text
                x={padLeft + 6}
                y={medianY > padTop + 14 ? medianY - 5 : medianY + 13}
                textAnchor="start"
                className="speed-chart__peak-label"
              >
                {`Median ${formatLatency(medianRtt)}`}
              </text>
            </g>
          )}

          {slice.map((probe, idx) => {
            const cx = padLeft + (startOffsetSlots + idx + 0.5) * slotW;
            const active = hoveredProbeId === probe.id;
            const isDrop = !probe.ok || probe.rttMs === null || !Number.isFinite(probe.rttMs);

            if (isDrop) {
              return (
                <g key={probe.id}>
                  <rect
                    x={cx - slotW * 0.45}
                    y={padTop}
                    width={Math.max(4, slotW * 0.9)}
                    height={plotH}
                    className="speed-chart__drop-slot"
                  />
                  <path
                    d={`M ${(cx - 3.5).toFixed(1)} ${(baselineY - 8).toFixed(1)} L ${(cx + 3.5).toFixed(1)} ${(baselineY - 1).toFixed(1)} M ${(cx + 3.5).toFixed(1)} ${(baselineY - 8).toFixed(1)} L ${(cx - 3.5).toFixed(1)} ${(baselineY - 1).toFixed(1)}`}
                    className="speed-chart__drop-mark"
                  />
                </g>
              );
            }

            const yTop = baselineY - (Math.min(ceiling, probe.rttMs as number) / ceiling) * plotH;
            return (
              <g key={probe.id}>
                <line
                  x1={cx}
                  y1={baselineY}
                  x2={cx}
                  y2={yTop}
                  className="speed-chart__ping-stem"
                />
                <circle
                  cx={cx}
                  cy={yTop}
                  r={active ? 3.5 : 2.1}
                  className={active ? 'speed-chart__ping-cap--active' : 'speed-chart__ping-cap'}
                />
              </g>
            );
          })}

          <text x={padLeft} y={height - 7} textAnchor="start" className="speed-chart__axis-label">
            Oldest
          </text>
          <text
            x={width - padRight}
            y={height - 7}
            textAnchor="end"
            className="speed-chart__axis-label"
          >
            Latest
          </text>

          {slice.map((probe, idx) => {
            const rx = padLeft + (startOffsetSlots + idx) * slotW;
            const ariaDesc =
              !probe.ok || probe.rttMs === null
                ? `Probe ${probe.id}: Packet dropped`
                : `Probe ${probe.id}: ${formatLatency(probe.rttMs)}`;
            return (
              <rect
                key={`hit-${probe.id}`}
                x={rx}
                y={padTop}
                width={Math.max(8, slotW)}
                height={plotH}
                className="speed-chart__hit"
                aria-label={ariaDesc}
                onMouseEnter={() => setHoveredProbeId(probe.id)}
                onMouseLeave={() => setHoveredProbeId(null)}
                onClick={() => setHoveredProbeId(probe.id)}
              />
            );
          })}
        </svg>
      </div>

      <p
        className={`speed-chart__readout${hoveredProbe ? '' : ' speed-chart__readout--muted'}`}
        aria-live="polite"
      >
        {hoveredProbe ? (
          hoveredProbe.ok && hoveredProbe.rttMs !== null ? (
            <>
              Probe {hoveredProbe.id}, RTT{' '}
              <span className="speed-chart__readout-num">{formatLatency(hoveredProbe.rttMs)}</span>
            </>
          ) : (
            `Probe ${hoveredProbe.id}, packet dropped`
          )
        ) : medianRtt !== null ? (
          <>
            Median <span className="speed-chart__readout-num">{formatLatency(medianRtt)}</span>
            {droppedCount > 0 ? `, ${droppedCount} dropped` : ', no packet loss'}
          </>
        ) : (
          'No successful echo replies yet'
        )}
      </p>
    </div>
  );
};

export const ResultDetailWaveform: React.FC<ResultDetailWaveformProps> = ({ result, unit }) => {
  const { ref: frameRef, width } = useContainerWidth(310);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const isDownRef = useRef(false);

  const down = result.downloadSamples;
  const up = result.uploadSamples;
  const combined: SpeedSample[] = useMemo(() => [...down, ...up], [down, up]);
  const downOrigin = down.length > 0 ? down[0].t : 0;
  const upOrigin = up.length > 0 ? up[0].t : 0;
  const unitLabel = speedUnitLabel(unit);

  const height = 160;
  const padLeft = 42;
  const padRight = 12;
  const padTop = 24;
  const padBottom = 22;
  const plotW = Math.max(40, width - padLeft - padRight);
  const plotH = Math.max(40, height - padTop - padBottom);
  const baselineY = padTop + plotH;

  const hasBoth = down.length > 0 && up.length > 0;
  const splitGap = hasBoth ? 12 : 0;
  const downW = hasBoth ? (plotW - splitGap) / 2 : down.length > 0 ? plotW : 0;
  const upW = hasBoth ? (plotW - splitGap) / 2 : up.length > 0 ? plotW : 0;
  const downStart = padLeft;
  const upStart = hasBoth ? padLeft + downW + splitGap : padLeft;

  useEffect(() => {
    setScrubIndex(null);
  }, [result.id]);

  if (combined.length === 0) {
    return (
      <div className="speed-chart">
        <div ref={frameRef} className="speed-chart__frame">
          <div className="speed-chart__empty">No sample trace recorded</div>
        </div>
      </div>
    );
  }

  const maxMbps = Math.max(
    result.downloadPeakMbps,
    result.uploadPeakMbps,
    ...combined.map((s) => s.mbps),
    1,
  );
  const { ceiling, ticks } = computeNiceCeiling(toDisplaySpeed(maxMbps, unit), 2);

  const mapSeries = (series: SpeedSample[], startX: number, spanW: number) =>
    series.map((s, idx) => {
      const rx = series.length === 1 ? 0.5 : idx / (series.length - 1);
      const ry = Math.min(1, Math.max(0, toDisplaySpeed(s.mbps, unit) / ceiling));
      return { x: startX + rx * spanW, y: baselineY - ry * plotH };
    });

  const downPts = down.length > 0 ? mapSeries(down, downStart, downW) : [];
  const upPts = up.length > 0 ? mapSeries(up, upStart, upW) : [];

  const mapClientX = (clientX: number): number | null => {
    const el = frameRef.current;
    if (!el || combined.length === 0) return null;
    const rect = el.getBoundingClientRect();
    const localX = clientX - rect.left;

    if (hasBoth) {
      const dividerX = downStart + downW + splitGap / 2;
      if (localX <= dividerX) {
        const ratio = Math.max(0, Math.min(1, (localX - downStart) / Math.max(1, downW)));
        return Math.round(ratio * Math.max(0, down.length - 1));
      }
      const ratio = Math.max(0, Math.min(1, (localX - upStart) / Math.max(1, upW)));
      return down.length + Math.round(ratio * Math.max(0, up.length - 1));
    }

    const ratio = Math.max(0, Math.min(1, (localX - padLeft) / Math.max(1, plotW)));
    return Math.round(ratio * Math.max(0, combined.length - 1));
  };

  const activeIdx =
    scrubIndex !== null ? Math.max(0, Math.min(combined.length - 1, scrubIndex)) : null;
  const activeSample = activeIdx !== null ? combined[activeIdx] : null;
  const activeIsDown = activeIdx !== null && activeIdx < down.length;
  const activePoint =
    activeIdx !== null
      ? activeIsDown
        ? downPts[activeIdx]
        : upPts[activeIdx - down.length]
      : null;

  const formatElapsed = (sample: SpeedSample, origin: number) =>
    `${Math.max(0, (sample.t - origin) / 1000).toFixed(1)}\u00A0s`;

  const valueText = activeSample
    ? `${activeIsDown ? 'Download' : 'Upload'}, ${formatElapsed(
        activeSample,
        activeIsDown ? downOrigin : upOrigin,
      )}, ${formatSpeedValue(activeSample.mbps, unit)}\u00A0${unitLabel}`
    : 'No sample selected';

  return (
    <div className="speed-chart">
      <div className="speed-chart__legend">
        <div className="speed-chart__legend-items">
          <span className="speed-chart__legend-item">
            <span className="speed-chart__swatch speed-chart__swatch--download" aria-hidden="true" />
            <span>Download</span>
          </span>
          <span className="speed-chart__legend-item">
            <span className="speed-chart__swatch speed-chart__swatch--upload" aria-hidden="true" />
            <span>Upload</span>
          </span>
        </div>
        <span className="speed-chart__legend-note">{unitLabel}</span>
      </div>

      <div
        ref={frameRef}
        className="speed-chart__frame speed-chart__frame--interactive"
        data-no-swipe="true"
        tabIndex={0}
        role="slider"
        aria-label="Inspect saved test waveform"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, combined.length - 1)}
        aria-valuenow={activeIdx ?? Math.max(0, combined.length - 1)}
        aria-valuetext={valueText}
        onPointerDown={(e) => {
          isDownRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const idx = mapClientX(e.clientX);
          if (idx !== null) setScrubIndex(idx);
        }}
        onPointerMove={(e) => {
          if (!isDownRef.current && e.pointerType !== 'mouse') return;
          const idx = mapClientX(e.clientX);
          if (idx !== null) setScrubIndex(idx);
        }}
        onPointerUp={(e) => {
          isDownRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !isDownRef.current) {
            setScrubIndex(null);
          }
        }}
        onPointerCancel={() => {
          isDownRef.current = false;
        }}
        onKeyDown={(e) => {
          const maxIdx = combined.length - 1;
          const step = e.shiftKey ? 5 : 1;
          const current = activeIdx ?? maxIdx;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            setScrubIndex(Math.max(0, current - step));
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            setScrubIndex(Math.min(maxIdx, current + step));
          } else if (e.key === 'Home') {
            e.preventDefault();
            setScrubIndex(0);
          } else if (e.key === 'End') {
            e.preventDefault();
            setScrubIndex(maxIdx);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setScrubIndex(null);
          }
        }}
      >
        <svg
          className="speed-chart__svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Recorded speed waveform. Download peak ${formatSpeedValue(
            result.downloadPeakMbps,
            unit,
          )}\u00A0${unitLabel}, upload peak ${formatSpeedValue(result.uploadPeakMbps, unit)}\u00A0${unitLabel}`}
        >
          <title>Recorded download and upload waveform</title>

          {ticks.map((tick, idx) => {
            const y = Math.floor(baselineY - (tick / ceiling) * plotH) + 0.5;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className={idx === 0 ? 'speed-chart__baseline' : 'speed-chart__grid'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="speed-chart__axis-label"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {downPts.length > 1 && (
            <>
              <path d={buildAreaPath(downPts, baselineY)} className="speed-chart__wash-download" />
              <path d={buildPolylinePath(downPts)} className="speed-chart__line-download" />
            </>
          )}
          {downPts.length === 1 && (
            <circle cx={downPts[0].x} cy={downPts[0].y} r={3.5} className="speed-chart__dot-download--active" />
          )}

          {upPts.length > 1 && (
            <>
              <path d={buildAreaPath(upPts, baselineY)} className="speed-chart__wash-upload" />
              <path d={buildPolylinePath(upPts)} className="speed-chart__line-upload" />
            </>
          )}
          {upPts.length === 1 && (
            <circle cx={upPts[0].x} cy={upPts[0].y} r={3.5} className="speed-chart__dot-upload--active" />
          )}

          {hasBoth && (
            <line
              x1={Math.floor(downStart + downW + splitGap / 2) + 0.5}
              y1={padTop - 6}
              x2={Math.floor(downStart + downW + splitGap / 2) + 0.5}
              y2={baselineY}
              className="speed-chart__divider"
            />
          )}

          {down.length > 0 && (
            <text x={downStart} y={padTop - 8} textAnchor="start" className="speed-chart__phase-label">
              {`Peak ${formatSpeedValue(result.downloadPeakMbps, unit)}`}
            </text>
          )}
          {up.length > 0 && (
            <text x={upStart} y={padTop - 8} textAnchor="start" className="speed-chart__phase-label">
              {`Peak ${formatSpeedValue(result.uploadPeakMbps, unit)}`}
            </text>
          )}

          {activePoint && (
            <g>
              <line
                x1={Math.floor(activePoint.x) + 0.5}
                y1={padTop}
                x2={Math.floor(activePoint.x) + 0.5}
                y2={baselineY}
                className="speed-chart__cursor"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r={4}
                className={
                  activeIsDown ? 'speed-chart__dot-download--active' : 'speed-chart__dot-upload--active'
                }
              />
            </g>
          )}

          <text x={padLeft} y={height - 6} textAnchor="start" className="speed-chart__axis-label">
            0
          </text>
          <text
            x={width - padRight}
            y={height - 6}
            textAnchor="end"
            className="speed-chart__axis-label"
          >
            {`${Math.max(0, result.durationMs / 1000).toFixed(1)}\u00A0s`}
          </text>
        </svg>
      </div>

      <p
        className={`speed-chart__readout${activeSample ? '' : ' speed-chart__readout--muted'}`}
        aria-live="polite"
      >
        {activeSample ? (
          <>
            {activeIsDown ? 'Download' : 'Upload'},{' '}
            {formatElapsed(activeSample, activeIsDown ? downOrigin : upOrigin)},{' '}
            <span className="speed-chart__readout-num">
              {formatSpeedValue(activeSample.mbps, unit)}
            </span>
            {`\u00A0${unitLabel}`}
          </>
        ) : (
          <>
            Drag to inspect. Peak down{' '}
            <span className="speed-chart__readout-num">
              {formatSpeedValue(result.downloadPeakMbps, unit)}
            </span>
            {`\u00A0${unitLabel}, up `}
            <span className="speed-chart__readout-num">
              {formatSpeedValue(result.uploadPeakMbps, unit)}
            </span>
            {`\u00A0${unitLabel}`}
          </>
        )}
      </p>
    </div>
  );
};

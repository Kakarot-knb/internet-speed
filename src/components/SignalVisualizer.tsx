import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SignalVisualizerProps, SpeedSample, SpeedUnit } from '../types/signal';
import { formatSpeedValue, speedUnitLabel } from '../engine/historyStore';
import { IconPause, IconPlay } from './Icons';
import './SignalVisualizer.css';

interface ResolvedTokens {
  paper: string;
  paper2: string;
  paper3: string;
  ink: string;
  ink2: string;
  muted: string;
  rule: string;
  ruleStrong: string;
  accent: string;
  accentSoft: string;
  error: string;
  fontBody: string;
  fontMono: string;
}

function readCssTokens(): ResolvedTokens {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string) => styles.getPropertyValue(name).trim();
  return {
    paper: read('--color-paper'),
    paper2: read('--color-paper-2'),
    paper3: read('--color-paper-3'),
    ink: read('--color-ink'),
    ink2: read('--color-ink-2'),
    muted: read('--color-muted'),
    rule: read('--color-rule'),
    ruleStrong: read('--color-rule-strong'),
    accent: read('--color-accent'),
    accentSoft: read('--color-accent-soft'),
    error: read('--color-error'),
    fontBody: read('--font-body'),
    fontMono: read('--font-mono'),
  };
}

function toDisplaySpeed(mbps: number, unit: SpeedUnit): number {
  const safe = Number.isFinite(mbps) ? Math.max(0, mbps) : 0;
  return unit === 'mbs' ? safe / 8 : safe;
}

function computeNiceCeiling(rawMax: number, tickIntervals = 3): { ceiling: number; ticks: number[] } {
  const safeMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 10;
  const padded = safeMax * 1.15;
  const roughStep = padded / tickIntervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const fraction = roughStep / magnitude;

  let niceFraction = 1;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 1.5) niceFraction = 1.5;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;

  const step = niceFraction * magnitude;
  const ceiling = step * tickIntervals;
  const ticks: number[] = [];
  for (let i = 0; i <= tickIntervals; i += 1) {
    ticks.push(Number((step * i).toFixed(2)));
  }
  return { ceiling, ticks };
}

function formatAxisTick(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value === 0) return '0';
  if (value >= 100) return Math.round(value).toString();
  if (Number.isInteger(value)) return value.toString();
  return value.toFixed(1);
}

function formatLatencyNumber(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--';
  return Math.max(0, ms).toFixed(1);
}

function formatPhaseElapsed(sample: SpeedSample, originMs: number): string {
  const deltaSec = Math.max(0, (sample.t - originMs) / 1000);
  return `${deltaSec.toFixed(1)}\u00A0s`;
}

function snapHalf(val: number): number {
  return Math.floor(val) + 0.5;
}

function traceSmoothArea(
  ctx: CanvasRenderingContext2D,
  points: Array<{ x: number; y: number }>,
  baselineY: number,
  strokeColor: string,
  washColor: string,
  paper2Color: string,
  strokeWidth: number,
  washAlpha: number,
) {
  if (points.length === 0) return;

  if (points.length === 1) {
    const p = points[0];
    ctx.save();
    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const buildCurve = () => {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const midX = (p0.x + p1.x) / 2;
      ctx.bezierCurveTo(midX, p0.y, midX, p1.y, p1.x, p1.y);
    }
  };

  // Single-hue wash below the trace
  let minY = baselineY;
  for (let i = 0; i < points.length; i += 1) {
    if (points[i].y < minY) minY = points[i].y;
  }

  ctx.save();
  buildCurve();
  ctx.lineTo(points[points.length - 1].x, baselineY);
  ctx.lineTo(points[0].x, baselineY);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, minY, 0, baselineY);
  grad.addColorStop(0, washColor);
  grad.addColorStop(1, paper2Color);
  ctx.globalAlpha = washAlpha;
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Crisp stroke
  ctx.save();
  buildCurve();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  if (h <= 0.5 || w <= 0.5) return;
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  padLeft: number,
  padRight: number,
  padTop: number,
  plotW: number,
  plotH: number,
  ticks: number[],
  ceiling: number,
  tokens: ResolvedTokens,
  width: number,
) {
  const baselineY = padTop + plotH;

  ctx.save();
  ctx.font = `400 12px ${tokens.fontBody}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';

  for (let i = 0; i < ticks.length; i += 1) {
    const t = ticks[i];
    const ratio = ceiling > 0 ? t / ceiling : 0;
    const y = snapHalf(baselineY - ratio * plotH);

    ctx.beginPath();
    ctx.strokeStyle = i === 0 ? tokens.ruleStrong : tokens.rule;
    ctx.lineWidth = 1;
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();

    // Outer subtle vernier tick on right edge
    ctx.beginPath();
    ctx.strokeStyle = tokens.ruleStrong;
    ctx.moveTo(width - padRight - 4, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();

    // Axis label in muted body font (never dyed with data color)
    ctx.fillStyle = tokens.muted;
    ctx.fillText(formatAxisTick(t), padLeft - 8, y);
  }

  // Zero-clipping guard line left edge tick
  ctx.beginPath();
  ctx.strokeStyle = tokens.ruleStrong;
  ctx.moveTo(padLeft, padTop);
  ctx.lineTo(padLeft, baselineY);
  ctx.stroke();
  ctx.restore();

  // Keep plotW referenced clearly in callers
  void plotW;
}

function drawSpectrumAndTrace(
  ctx: CanvasRenderingContext2D,
  samples: SpeedSample[],
  liveMbps: number,
  padLeft: number,
  padTop: number,
  plotW: number,
  plotH: number,
  ceilingDisplay: number,
  unit: SpeedUnit,
  barColor: string,
  traceColor: string,
  washColor: string,
  paper2Color: string,
  mirrorBelow: boolean,
  timeSec: number,
  animateTail: boolean,
) {
  const baselineY = padTop + plotH;
  const barCount = Math.max(24, Math.min(64, Math.floor(plotW / 7)));
  const gap = 2;
  const barW = Math.max(2, (plotW - gap * (barCount - 1)) / barCount);

  const valuesDisplay = samples.map((s) => toDisplaySpeed(s.mbps, unit));
  const currentDisplay = toDisplaySpeed(liveMbps, unit);
  const effectiveSeries =
    valuesDisplay.length > 0 ? valuesDisplay : currentDisplay > 0 ? [currentDisplay] : [];

  if (effectiveSeries.length > 0) {
    const activeSlots = Math.max(
      2,
      Math.min(barCount, Math.max(effectiveSeries.length, Math.round(barCount * 0.72))),
    );

    ctx.save();
    for (let i = 0; i < barCount; i += 1) {
      const bx = padLeft + i * (barW + gap);
      let normVal = 0;

      if (i < activeSlots) {
        const mapped = (i / Math.max(1, activeSlots - 1)) * (effectiveSeries.length - 1);
        const idx0 = Math.floor(mapped);
        const idx1 = Math.min(effectiveSeries.length - 1, idx0 + 1);
        const frac = mapped - idx0;
        let v = effectiveSeries[idx0] * (1 - frac) + effectiveSeries[idx1] * frac;
        if (animateTail && i >= activeSlots - 5) {
          const tailWeight = (i - (activeSlots - 5)) / 5;
          v *= 0.94 + Math.sin(timeSec * 6.5 + i * 0.9) * 0.06 * tailWeight;
        }
        normVal = ceilingDisplay > 0 ? Math.min(1, Math.max(0, v / ceilingDisplay)) : 0;
      } else if (animateTail) {
        // Gentle quiet baseline breathing ahead of the live sweep
        normVal = 0.02 + Math.abs(Math.sin(timeSec * 3.1 + i * 0.45)) * 0.025;
      } else {
        continue;
      }

      const barH = Math.max(2, normVal * plotH);
      const isLiveTail = i < activeSlots;

      ctx.globalAlpha = isLiveTail ? 0.19 : 0.08;
      ctx.fillStyle = barColor;
      drawRoundedBar(ctx, bx, baselineY - barH, barW, barH, 1.5);

      if (isLiveTail) {
        // Crisp 2px top cap tick on each spectrum bar
        ctx.globalAlpha = 0.75;
        ctx.fillRect(bx, baselineY - barH, barW, 2);
      }

      if (mirrorBelow && isLiveTail) {
        const mirrorH = Math.min(14, barH * 0.2);
        ctx.globalAlpha = 0.22;
        ctx.fillRect(bx, baselineY + 2, barW, mirrorH);
      }
    }
    ctx.restore();

    // Smooth throughput envelope trace overlaid across active samples
    const traceSpan = ((activeSlots - 1) / Math.max(1, barCount - 1)) * plotW;
    const tracePoints = effectiveSeries.map((v, idx) => {
      const ratioX = effectiveSeries.length === 1 ? 0.5 : idx / (effectiveSeries.length - 1);
      const ratioY = ceilingDisplay > 0 ? Math.min(1, Math.max(0, v / ceilingDisplay)) : 0;
      return {
        x: padLeft + ratioX * traceSpan,
        y: baselineY - ratioY * plotH,
      };
    });

    if (tracePoints.length === 1 && currentDisplay > 0) {
      tracePoints.push({
        x: padLeft + traceSpan,
        y: tracePoints[0].y,
      });
    }

    traceSmoothArea(ctx, tracePoints, baselineY, traceColor, washColor, paper2Color, 2.5, 0.55);
  }
}

function drawDashedReference(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y: number,
  label: string,
  color: string,
  textColor: string,
  paper2Color: string,
  fontBody: string,
  alpha: number,
) {
  const snappedY = snapHalf(y);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x0, snappedY);
  ctx.lineTo(x1, snappedY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  if (label) {
    ctx.font = `500 12px ${fontBody}`;
    const textW = ctx.measureText(label).width;
    const labelX = x1 - textW - 2;
    const labelY = snappedY > 26 ? snappedY - 10 : snappedY + 12;

    ctx.fillStyle = paper2Color;
    ctx.globalAlpha = 0.88;
    ctx.fillRect(labelX - 4, labelY - 8, textW + 8, 16);
    ctx.globalAlpha = 1;

    ctx.fillStyle = textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, labelX, labelY);
  }
  ctx.restore();
}

export const SignalVisualizer: React.FC<SignalVisualizerProps> = ({
  state,
  connection,
  unit,
  onMotionPausedChange,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tokensRef = useRef<ResolvedTokens | null>(null);
  const sizeRef = useRef({ width: 340, height: 236, dpr: 1 });
  const visibleRef = useRef(true);
  const hiddenRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const phaseStartRef = useRef<number>(performance.now());
  const isPointerDownRef = useRef(false);

  const [motionPaused, setMotionPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const [isPageHidden, setIsPageHidden] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false,
  );

  // Derive split download/upload series for completed or halted views
  const { downloadSamples, uploadSamples, combinedSamples, downloadOriginMs, uploadOriginMs } =
    useMemo(() => {
      const source =
        state.samples.length > 0
          ? state.samples
          : state.lastResult
            ? [...state.lastResult.downloadSamples, ...state.lastResult.uploadSamples]
            : [];
      const down = source.filter((s) => s.phase === 'download');
      const up = source.filter((s) => s.phase === 'upload');
      return {
        downloadSamples: down,
        uploadSamples: up,
        combinedSamples: [...down, ...up],
        downloadOriginMs: down.length > 0 ? down[0].t : 0,
        uploadOriginMs: up.length > 0 ? up[0].t : 0,
      };
    }, [state.samples, state.lastResult]);

  const isOffline = !connection.online && state.phase === 'idle';
  const isScrubbable = state.phase === 'complete' && combinedSamples.length > 0;
  const activeScrubIndex =
    isScrubbable && scrubIndex !== null
      ? Math.max(0, Math.min(combinedSamples.length - 1, scrubIndex))
      : null;
  const scrubbedSample = activeScrubIndex !== null ? combinedSamples[activeScrubIndex] : null;

  // Reset scrub index whenever leaving complete state or starting a fresh test
  useEffect(() => {
    if (state.phase !== 'complete') {
      setScrubIndex(null);
    }
  }, [state.phase]);

  // Listen to prefers-reduced-motion media query
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Listen to document visibilitychange
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      hiddenRef.current = document.hidden;
      setIsPageHidden(document.hidden);
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Pause rAF when off-screen using IntersectionObserver
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const nextVisible = entry ? entry.isIntersecting : true;
        visibleRef.current = nextVisible;
        setIsVisible(nextVisible);
      },
      { threshold: 0.05 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const effectivePaused = reducedMotion || motionPaused;

  const propsRef = useRef({
    state,
    connection,
    unit,
    downloadSamples,
    uploadSamples,
    combinedSamples,
    downloadOriginMs,
    uploadOriginMs,
    activeScrubIndex,
    isOffline,
    effectivePaused,
    reducedMotion,
  });
  propsRef.current = {
    state,
    connection,
    unit,
    downloadSamples,
    uploadSamples,
    combinedSamples,
    downloadOriginMs,
    uploadOriginMs,
    activeScrubIndex,
    isOffline,
    effectivePaused,
    reducedMotion,
  };

  // Compute screen-coordinate mapping for completed waveform (shared between draw and pointer scrub)
  const computeCompleteLayout = useCallback((width: number, height: number) => {
    const padLeft = 44;
    const padRight = 14;
    const padTop = 28;
    const padBottom = 26;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);
    const { downloadSamples: down, uploadSamples: up } = propsRef.current;
    const hasBoth = down.length > 0 && up.length > 0;
    const splitGap = hasBoth ? 12 : 0;
    const downW = hasBoth ? (plotW - splitGap) / 2 : down.length > 0 ? plotW : 0;
    const upW = hasBoth ? (plotW - splitGap) / 2 : up.length > 0 ? plotW : 0;
    const downStart = padLeft;
    const upStart = hasBoth ? padLeft + downW + splitGap : padLeft;
    return { padLeft, padRight, padTop, padBottom, plotW, plotH, hasBoth, splitGap, downStart, downW, upStart, upW };
  }, []);

  const mapClientXToScrubIndex = useCallback(
    (clientX: number): number | null => {
      const stage = stageRef.current;
      const { combinedSamples: combined, downloadSamples: down, uploadSamples: up } = propsRef.current;
      if (!stage || combined.length === 0) return null;

      const rect = stage.getBoundingClientRect();
      const localX = clientX - rect.left;
      const layout = computeCompleteLayout(rect.width, rect.height);

      if (layout.hasBoth) {
        const dividerX = layout.downStart + layout.downW + layout.splitGap / 2;
        if (localX <= dividerX) {
          const ratio = Math.max(0, Math.min(1, (localX - layout.downStart) / Math.max(1, layout.downW)));
          return Math.round(ratio * Math.max(0, down.length - 1));
        }
        const ratio = Math.max(0, Math.min(1, (localX - layout.upStart) / Math.max(1, layout.upW)));
        return down.length + Math.round(ratio * Math.max(0, up.length - 1));
      }

      const ratio = Math.max(0, Math.min(1, (localX - layout.padLeft) / Math.max(1, layout.plotW)));
      return Math.round(ratio * Math.max(0, combined.length - 1));
    },
    [computeCompleteLayout],
  );

  const drawFrame = useCallback(
    (nowMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (!tokensRef.current) {
        tokensRef.current = readCssTokens();
      }
      const tokens = tokensRef.current;
      const { width, height, dpr } = sizeRef.current;
      const {
        state: st,
        unit: activeUnit,
        downloadSamples: down,
        uploadSamples: up,
        combinedSamples: combined,
        downloadOriginMs: dOrigin,
        uploadOriginMs: uOrigin,
        activeScrubIndex: scrubIdx,
        isOffline: offline,
        effectivePaused: paused,
      } = propsRef.current;

      const timeSec = paused ? 0.65 : (nowMs - phaseStartRef.current) / 1000;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Base mineral paper background fill
      ctx.fillStyle = tokens.paper2;
      ctx.fillRect(0, 0, width, height);

      // 1. Offline state: calm broken-carrier baseline
      if (offline) {
        const midY = snapHalf(height * 0.5);
        const padX = 20;

        ctx.save();
        // Faint side ticks
        ctx.strokeStyle = tokens.rule;
        ctx.lineWidth = 1;
        for (let i = 0; i <= 6; i += 1) {
          const x = snapHalf(padX + (i / 6) * (width - padX * 2));
          ctx.beginPath();
          ctx.moveTo(x, midY - 6);
          ctx.lineTo(x, midY + 6);
          ctx.stroke();
        }

        // Broken carrier line
        ctx.strokeStyle = tokens.muted;
        ctx.lineWidth = 1.75;
        ctx.setLineDash([7, 9]);
        ctx.beginPath();
        ctx.moveTo(padX, midY);
        ctx.lineTo(width - padX, midY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = `400 12px ${tokens.fontBody}`;
        ctx.fillStyle = tokens.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('Signal unavailable', width / 2, midY + 18);
        ctx.restore();
        ctx.restore();
        return;
      }

      // 2. Idle state (online): layered harmonic carrier waves
      if (st.phase === 'idle') {
        const padX = 16;
        const innerW = Math.max(40, width - padX * 2);
        const centerY = height * 0.5;
        const ampMax = Math.min(48, height * 0.22);

        // Restrained horizontal reference rules
        ctx.save();
        ctx.strokeStyle = tokens.rule;
        ctx.lineWidth = 1;
        const offsets = [-0.62, -0.31, 0, 0.31, 0.62];
        for (let i = 0; i < offsets.length; i += 1) {
          const ry = snapHalf(centerY + offsets[i] * ampMax * 2.1);
          ctx.beginPath();
          ctx.moveTo(padX, ry);
          ctx.lineTo(width - padX, ry);
          ctx.stroke();
        }

        // RF vernier tick notches along center axis
        ctx.strokeStyle = tokens.ruleStrong;
        const notchCount = Math.max(12, Math.floor(innerW / 24));
        for (let i = 0; i <= notchCount; i += 1) {
          const nx = snapHalf(padX + (i / notchCount) * innerW);
          const tall = i % 4 === 0 ? 5 : 2.5;
          ctx.beginPath();
          ctx.moveTo(nx, centerY - tall);
          ctx.lineTo(nx, centerY + tall);
          ctx.stroke();
        }

        // Layered harmonic sine carrier envelope
        const layers = [
          { color: tokens.ruleStrong, width: 1, alpha: 0.7, freq: 2.1, speed: 0.55, scale: 0.85, phase: 1.2 },
          { color: tokens.ink2, width: 1.25, alpha: 0.28, freq: 3.1, speed: -0.78, scale: 0.62, phase: 2.6 },
          { color: tokens.accent, width: 2, alpha: 0.92, freq: 2.6, speed: 1.05, scale: 1.0, phase: 0 },
        ];

        const steps = Math.min(180, Math.max(96, Math.floor(innerW / 2.2)));
        for (let l = 0; l < layers.length; l += 1) {
          const layer = layers[l];
          ctx.beginPath();
          for (let i = 0; i <= steps; i += 1) {
            const u = i / steps;
            const x = padX + u * innerW;
            // Smooth Hann window tapering cleanly to baseline at left/right edges
            const windowEnv = 0.5 * (1 - Math.cos(2 * Math.PI * u));
            const carrier =
              Math.sin(u * Math.PI * 2 * layer.freq - timeSec * layer.speed + layer.phase) * 0.76 +
              Math.sin(u * Math.PI * 2 * (layer.freq * 2.05) + timeSec * layer.speed * 0.6) * 0.24;
            const y = centerY + carrier * ampMax * layer.scale * (0.14 + 0.86 * windowEnv);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = layer.color;
          ctx.globalAlpha = layer.alpha;
          ctx.lineWidth = layer.width;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        // Quiet bottom-edge instrument label
        ctx.globalAlpha = 1;
        ctx.font = `400 12px ${tokens.fontBody}`;
        ctx.fillStyle = tokens.muted;
        ctx.textBaseline = 'bottom';
        ctx.textAlign = 'left';
        ctx.fillText('Carrier standby', padX, height - 10);
        ctx.textAlign = 'right';
        ctx.fillText(speedUnitLabel(activeUnit), width - padX, height - 10);
        ctx.restore();
        ctx.restore();
        return;
      }

      // 3. Ping phase: acoustic radar echo ticks along horizontal axis
      if (st.phase === 'ping') {
        const padLeft = 44;
        const padRight = 16;
        const padTop = 24;
        const padBottom = 26;
        const plotW = Math.max(40, width - padLeft - padRight);
        const plotH = Math.max(40, height - padTop - padBottom);
        const centerY = padTop + plotH * 0.5;
        const halfH = plotH * 0.44;
        const samples = st.pingSamples;
        const maxPing = Math.max(20, ...samples);
        const { ceiling } = computeNiceCeiling(maxPing, 2);

        ctx.save();
        // Faint horizontal envelope rules
        const ruleYs = [centerY - halfH, centerY, centerY + halfH];
        for (let i = 0; i < ruleYs.length; i += 1) {
          const y = snapHalf(ruleYs[i]);
          ctx.strokeStyle = i === 1 ? tokens.ruleStrong : tokens.rule;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(padLeft, y);
          ctx.lineTo(width - padRight, y);
          ctx.stroke();
        }

        ctx.font = `400 12px ${tokens.fontBody}`;
        ctx.fillStyle = tokens.muted;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.round(ceiling)}`, padLeft - 8, centerY - halfH);
        ctx.fillText('0', padLeft - 8, centerY);

        // Symmetric acoustic echo brackets sweeping outward from center
        if (!paused) {
          const centerX = padLeft + plotW / 2;
          for (let ring = 0; ring < 2; ring += 1) {
            const p = (timeSec * 0.65 + ring * 0.5) % 1;
            const dx = p * (plotW * 0.48);
            const alpha = (1 - p) * 0.35;
            ctx.strokeStyle = tokens.accent;
            ctx.globalAlpha = alpha;
            ctx.lineWidth = 1.25;
            const bh = halfH * (0.38 + p * 0.45);
            ctx.beginPath();
            ctx.moveTo(centerX - dx, centerY - bh);
            ctx.lineTo(centerX - dx, centerY + bh);
            ctx.moveTo(centerX + dx, centerY - bh);
            ctx.lineTo(centerX + dx, centerY + bh);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }

        // Recorded echo stems scaled to RTT ms
        const slots = Math.max(8, samples.length);
        const slotW = plotW / slots;
        for (let i = 0; i < samples.length; i += 1) {
          const ms = Math.max(0, samples[i]);
          const norm = Math.min(1, ms / ceiling);
          const stemHalf = Math.max(8, norm * halfH);
          const sx = padLeft + slotW * (i + 0.5);
          const isLatest = i === samples.length - 1;

          ctx.strokeStyle = isLatest ? tokens.accent : tokens.ink2;
          ctx.globalAlpha = isLatest ? 1 : 0.72;
          ctx.lineWidth = isLatest ? 2.5 : 1.75;
          ctx.beginPath();
          ctx.moveTo(sx, centerY - stemHalf);
          ctx.lineTo(sx, centerY + stemHalf);
          ctx.stroke();

          // Horizontal echo end-caps
          const cap = isLatest ? 5 : 3.5;
          ctx.beginPath();
          ctx.moveTo(sx - cap, centerY - stemHalf);
          ctx.lineTo(sx + cap, centerY - stemHalf);
          ctx.moveTo(sx - cap, centerY + stemHalf);
          ctx.lineTo(sx + cap, centerY + stemHalf);
          ctx.stroke();
        }

        ctx.globalAlpha = 1;
        ctx.fillStyle = tokens.muted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('Echo latency (ms)', padLeft, height - 8);
        ctx.textAlign = 'right';
        ctx.fillText(`${samples.length} received`, width - padRight, height - 8);
        ctx.restore();
        ctx.restore();
        return;
      }

      // 4. Download live spectrum & throughput envelope
      if (st.phase === 'download') {
        const padLeft = 44;
        const padRight = 14;
        const padTop = 26;
        const padBottom = 26;
        const plotW = Math.max(40, width - padLeft - padRight);
        const plotH = Math.max(40, height - padTop - padBottom);
        const peakMbps = Math.max(st.downloadPeakMbps ?? 0, st.currentMbps, ...down.map((s) => s.mbps));
        const { ceiling, ticks } = computeNiceCeiling(toDisplaySpeed(peakMbps, activeUnit), 3);

        drawGrid(ctx, padLeft, padRight, padTop, plotW, plotH, ticks, ceiling, tokens, width);
        drawSpectrumAndTrace(
          ctx,
          down,
          st.currentMbps,
          padLeft,
          padTop,
          plotW,
          plotH,
          ceiling,
          activeUnit,
          tokens.accent,
          tokens.accent,
          tokens.accentSoft,
          tokens.paper2,
          false,
          timeSec,
          !paused,
        );

        const peakDisplay = toDisplaySpeed(peakMbps, activeUnit);
        if (peakDisplay > 0) {
          const peakY = padTop + plotH - (Math.min(ceiling, peakDisplay) / ceiling) * plotH;
          drawDashedReference(
            ctx,
            padLeft,
            width - padRight,
            peakY,
            `Peak ${formatSpeedValue(peakMbps, activeUnit)}`,
            tokens.ruleStrong,
            tokens.muted,
            tokens.paper2,
            tokens.fontBody,
            0.95,
          );
        }

        ctx.save();
        ctx.font = `400 12px ${tokens.fontBody}`;
        ctx.fillStyle = tokens.muted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`Throughput (${speedUnitLabel(activeUnit)})`, padLeft, height - 8);
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(st.progress * 100)}%`, width - padRight, height - 8);
        ctx.restore();
        ctx.restore();
        return;
      }

      // 5. Upload live mirror waveform with completed download peak reference
      if (st.phase === 'upload') {
        const padLeft = 44;
        const padRight = 14;
        const padTop = 26;
        const padBottom = 26;
        const plotW = Math.max(40, width - padLeft - padRight);
        const plotH = Math.max(40, height - padTop - padBottom);
        const downPeakMbps = st.downloadPeakMbps ?? 0;
        const upPeakMbps = Math.max(st.uploadPeakMbps ?? 0, st.currentMbps, ...up.map((s) => s.mbps));
        const sharedMaxMbps = Math.max(downPeakMbps, upPeakMbps);
        const { ceiling, ticks } = computeNiceCeiling(toDisplaySpeed(sharedMaxMbps, activeUnit), 3);

        drawGrid(ctx, padLeft, padRight, padTop, plotW, plotH, ticks, ceiling, tokens, width);

        // Keep completed download peak as a quiet vermilion reference hairline
        const downPeakDisplay = toDisplaySpeed(downPeakMbps, activeUnit);
        if (downPeakDisplay > 0) {
          const refY = padTop + plotH - (Math.min(ceiling, downPeakDisplay) / ceiling) * plotH;
          drawDashedReference(
            ctx,
            padLeft,
            width - padRight,
            refY,
            `Down peak ${formatSpeedValue(downPeakMbps, activeUnit)}`,
            tokens.accent,
            tokens.accent,
            tokens.paper2,
            tokens.fontBody,
            0.55,
          );
        }

        drawSpectrumAndTrace(
          ctx,
          up,
          st.currentMbps,
          padLeft,
          padTop,
          plotW,
          plotH,
          ceiling,
          activeUnit,
          tokens.ink2,
          tokens.ink2,
          tokens.paper3,
          tokens.paper2,
          true,
          timeSec,
          !paused,
        );

        ctx.save();
        ctx.font = `400 12px ${tokens.fontBody}`;
        ctx.fillStyle = tokens.muted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`Upload (${speedUnitLabel(activeUnit)})`, padLeft, height - 8);
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(st.progress * 100)}%`, width - padRight, height - 8);
        ctx.restore();
        ctx.restore();
        return;
      }

      // 6. Complete / Error / Cancelled: static recorded waveform (scrubbable when complete)
      const isComplete = st.phase === 'complete';
      const layout = computeCompleteLayout(width, height);
      const { padLeft, padRight, padTop, plotW, plotH, hasBoth, downStart, downW, upStart, upW, splitGap } =
        layout;
      const baselineY = padTop + plotH;

      const allMbps = combined.map((s) => s.mbps);
      const maxMbps =
        allMbps.length > 0
          ? Math.max(...allMbps, st.downloadPeakMbps ?? 0, st.uploadPeakMbps ?? 0)
          : 10;
      const { ceiling, ticks } = computeNiceCeiling(toDisplaySpeed(maxMbps, activeUnit), 2);

      drawGrid(ctx, padLeft, padRight, padTop, plotW, plotH, ticks, ceiling, tokens, width);

      if (combined.length === 0) {
        ctx.save();
        ctx.font = `400 12px ${tokens.fontBody}`;
        ctx.fillStyle = tokens.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('No throughput samples recorded', padLeft + plotW / 2, padTop + plotH * 0.5);
        ctx.restore();
        ctx.restore();
        return;
      }

      const mapSeriesPoints = (series: SpeedSample[], xStart: number, spanW: number) =>
        series.map((sample, idx) => {
          const rx = series.length === 1 ? 0.5 : idx / (series.length - 1);
          const ry = ceiling > 0 ? Math.min(1, Math.max(0, toDisplaySpeed(sample.mbps, activeUnit) / ceiling)) : 0;
          return { x: xStart + rx * spanW, y: baselineY - ry * plotH };
        });

      const downPts = down.length > 0 ? mapSeriesPoints(down, downStart, downW) : [];
      const upPts = up.length > 0 ? mapSeriesPoints(up, upStart, upW) : [];

      if (isComplete) {
        if (downPts.length > 0) {
          traceSmoothArea(
            ctx,
            downPts,
            baselineY,
            tokens.accent,
            tokens.accentSoft,
            tokens.paper2,
            2.25,
            0.65,
          );
        }
        if (upPts.length > 0) {
          traceSmoothArea(ctx, upPts, baselineY, tokens.ink2, tokens.paper3, tokens.paper2, 2.25, 0.72);
        }
      } else {
        // Error or cancelled: calm halted partial trace in muted ink
        if (downPts.length > 0) {
          traceSmoothArea(ctx, downPts, baselineY, tokens.muted, tokens.paper3, tokens.paper2, 1.75, 0.6);
        }
        if (upPts.length > 0) {
          traceSmoothArea(ctx, upPts, baselineY, tokens.muted, tokens.paper3, tokens.paper2, 1.75, 0.6);
        }
      }

      // Vertical divider and phase labels when both series exist
      ctx.save();
      ctx.font = `500 12px ${tokens.fontBody}`;
      ctx.textBaseline = 'bottom';
      if (hasBoth) {
        const divX = snapHalf(downStart + downW + splitGap / 2);
        ctx.strokeStyle = tokens.ruleStrong;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(divX, padTop - 4);
        ctx.lineTo(divX, baselineY);
        ctx.stroke();

        ctx.fillStyle = isComplete ? tokens.accent : tokens.muted;
        ctx.textAlign = 'left';
        ctx.fillText('Download', downStart, padTop - 8);

        ctx.fillStyle = isComplete ? tokens.ink2 : tokens.muted;
        ctx.textAlign = 'left';
        ctx.fillText('Upload', upStart, padTop - 8);
      } else if (down.length > 0) {
        ctx.fillStyle = isComplete ? tokens.accent : tokens.muted;
        ctx.textAlign = 'left';
        ctx.fillText('Download', downStart, padTop - 8);
      } else {
        ctx.fillStyle = isComplete ? tokens.ink2 : tokens.muted;
        ctx.textAlign = 'left';
        ctx.fillText('Upload', upStart, padTop - 8);
      }

      // Quiet bottom hint
      ctx.font = `400 12px ${tokens.fontBody}`;
      ctx.fillStyle = tokens.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(speedUnitLabel(activeUnit), padLeft, height - 8);
      if (isComplete && scrubIdx === null) {
        ctx.textAlign = 'right';
        ctx.fillText('Drag waveform to inspect', width - padRight, height - 8);
      }
      ctx.restore();

      // Interactive scrub cursor when inspecting a completed run
      if (isComplete && scrubIdx !== null && scrubIdx >= 0 && scrubIdx < combined.length) {
        const isDown = scrubIdx < down.length;
        const point = isDown ? downPts[scrubIdx] : upPts[scrubIdx - down.length];
        const sample = combined[scrubIdx];
        const origin = isDown ? dOrigin : uOrigin;

        if (point && sample) {
          const cx = snapHalf(point.x);
          ctx.save();
          ctx.strokeStyle = tokens.ink;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, padTop);
          ctx.lineTo(cx, baselineY);
          ctx.stroke();

          ctx.fillStyle = isDown ? tokens.accent : tokens.ink2;
          ctx.strokeStyle = tokens.paper2;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(point.x, point.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Compact inline readout chip inside canvas header space
          const chipLabel = `${isDown ? 'Down' : 'Up'} ${formatPhaseElapsed(sample, origin)}  ${formatSpeedValue(sample.mbps, activeUnit)}\u00A0${speedUnitLabel(activeUnit)}`;
          ctx.font = `500 12px ${tokens.fontBody}`;
          const textW = ctx.measureText(chipLabel).width;
          const chipW = textW + 14;
          const chipH = 22;
          const desiredX = cx + 8;
          const chipX =
            desiredX + chipW > width - padRight ? Math.max(padLeft, cx - chipW - 8) : desiredX;
          const chipY = padTop + 4;

          ctx.fillStyle = tokens.paper;
          ctx.strokeStyle = tokens.ruleStrong;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(chipX, chipY, chipW, chipH, 4);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = tokens.ink;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(chipLabel, chipX + 7, chipY + chipH / 2 + 0.5);
          ctx.restore();
        }
      }

      ctx.restore();
    },
    [computeCompleteLayout],
  );

  // ResizeObserver keeps canvas buffer razor-sharp on any portrait or desktop viewport
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const updateSize = () => {
      const rect = stage.getBoundingClientRect();
      const width = Math.max(120, Math.round(rect.width));
      const height = Math.max(120, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 3);

      sizeRef.current = { width, height, dpr };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      tokensRef.current = readCssTokens();
      drawFrame(performance.now());
    };

    updateSize();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }

    const observer = new ResizeObserver(updateSize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [drawFrame]);

  // Decide whether rAF should run continuously or render once statically
  const needsContinuousLoop =
    !isOffline &&
    !effectivePaused &&
    isVisible &&
    !isPageHidden &&
    (state.phase === 'idle' ||
      state.phase === 'ping' ||
      state.phase === 'download' ||
      state.phase === 'upload');

  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!needsContinuousLoop) {
      drawFrame(performance.now());
      return;
    }

    const tick = (now: number) => {
      if (!visibleRef.current || hiddenRef.current) {
        rafRef.current = null;
        return;
      }
      drawFrame(now);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [needsContinuousLoop, drawFrame]);

  // Redraw immediately when state data or scrub cursor updates while paused or static
  useEffect(() => {
    if (!needsContinuousLoop) {
      drawFrame(performance.now());
    }
  }, [state, connection.online, unit, activeScrubIndex, effectivePaused, needsContinuousLoop, drawFrame]);

  const handleToggleMotion = () => {
    if (reducedMotion) return;
    setMotionPaused((prev) => {
      const next = !prev;
      onMotionPausedChange?.(next);
      return next;
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbable) return;
    isPointerDownRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const idx = mapClientXToScrubIndex(event.clientX);
    if (idx !== null) setScrubIndex(idx);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbable) return;
    if (!isPointerDownRef.current && event.pointerType !== 'mouse') return;
    const idx = mapClientXToScrubIndex(event.clientX);
    if (idx !== null) setScrubIndex(idx);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbable) return;
    isPointerDownRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handlePointerLeave = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbable) return;
    if (event.pointerType === 'mouse' && !isPointerDownRef.current) {
      setScrubIndex(null);
    }
  };

  const handlePointerCancel = () => {
    isPointerDownRef.current = false;
  };

  const handleStageKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isScrubbable || combinedSamples.length === 0) return;
    const maxIdx = combinedSamples.length - 1;
    const step = event.shiftKey ? 5 : 1;
    const current = activeScrubIndex ?? maxIdx;

    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        event.preventDefault();
        setScrubIndex(Math.max(0, current - step));
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        event.preventDefault();
        setScrubIndex(Math.min(maxIdx, current + step));
        break;
      case 'Home':
        event.preventDefault();
        setScrubIndex(0);
        break;
      case 'End':
        event.preventDefault();
        setScrubIndex(maxIdx);
        break;
      case 'Escape':
        event.preventDefault();
        setScrubIndex(null);
        break;
      default:
        break;
    }
  };

  // Derive top readout values and crisp status line
  const activeUnitLabel = speedUnitLabel(unit);
  let readoutNumber = '--';
  let readoutUnit = activeUnitLabel;
  let readoutMuted = true;
  let statusText = 'Ready to test';
  let statusTone: 'default' | 'error' | 'offline' = 'default';

  if (isOffline) {
    statusText = 'Connection offline';
    statusTone = 'offline';
  } else if (state.phase === 'ping') {
    readoutUnit = 'ms';
    if (state.livePingMs !== null && Number.isFinite(state.livePingMs)) {
      readoutNumber = formatLatencyNumber(state.livePingMs);
      readoutMuted = false;
    }
    statusText =
      state.pingSamples.length > 0
        ? `Measuring ping (${state.pingSamples.length} ${state.pingSamples.length === 1 ? 'echo' : 'echoes'})`
        : 'Measuring ping';
  } else if (state.phase === 'download') {
    readoutNumber = formatSpeedValue(state.currentMbps, unit);
    readoutMuted = false;
    statusText = 'Testing download';
  } else if (state.phase === 'upload') {
    readoutNumber = formatSpeedValue(state.currentMbps, unit);
    readoutMuted = false;
    statusText = 'Testing upload';
  } else if (state.phase === 'complete') {
    if (scrubbedSample) {
      readoutNumber = formatSpeedValue(scrubbedSample.mbps, unit);
      readoutMuted = false;
      const isDown = scrubbedSample.phase === 'download';
      const origin = isDown ? downloadOriginMs : uploadOriginMs;
      statusText = `${isDown ? 'Download' : 'Upload'}, ${formatPhaseElapsed(scrubbedSample, origin)}, ${readoutNumber}\u00A0${activeUnitLabel}`;
    } else if (state.downloadMbps !== null) {
      readoutNumber = formatSpeedValue(state.downloadMbps, unit);
      readoutMuted = false;
      statusText = 'Test complete';
    } else {
      statusText = 'Test complete';
    }
  } else if (state.phase === 'cancelled') {
    if (state.downloadMbps !== null) {
      readoutNumber = formatSpeedValue(state.downloadMbps, unit);
      readoutMuted = true;
    }
    statusText = 'Test cancelled';
  } else if (state.phase === 'error') {
    statusText = state.error ? state.error : 'Test failed';
    statusTone = 'error';
  }

  const sliderAriaValueText =
    scrubbedSample && activeScrubIndex !== null
      ? `${scrubbedSample.phase === 'download' ? 'Download' : 'Upload'} at ${formatPhaseElapsed(
          scrubbedSample,
          scrubbedSample.phase === 'download' ? downloadOriginMs : uploadOriginMs,
        )}, ${formatSpeedValue(scrubbedSample.mbps, unit)}\u00A0${activeUnitLabel}`
      : 'No sample selected';

  const progressActive =
    state.phase === 'ping' || state.phase === 'download' || state.phase === 'upload';
  const progressClamped = Math.max(0, Math.min(1, state.progress));

  const showLastResult = state.phase === 'complete';
  const pingMetric = formatLatencyNumber(
    state.livePingMs ?? (showLastResult ? state.lastResult?.pingMs ?? null : null),
  );
  const jitterMetric = formatLatencyNumber(
    state.liveJitterMs ?? (showLastResult ? state.lastResult?.jitterMs ?? null : null),
  );
  const downVal =
    state.downloadMbps ?? (showLastResult ? state.lastResult?.downloadMbps ?? null : null);
  const upVal = state.uploadMbps ?? (showLastResult ? state.lastResult?.uploadMbps ?? null : null);
  const downMetric = downVal !== null ? formatSpeedValue(downVal, unit) : '--';
  const upMetric = upVal !== null ? formatSpeedValue(upVal, unit) : '--';

  const motionButtonLabel = reducedMotion
    ? 'Wave motion paused by system preference'
    : motionPaused
      ? 'Resume wave motion'
      : 'Pause wave motion';

  return (
    <section className="signal-viz" aria-label="Signal speed visualizer">
      <div className="signal-viz__header">
        <div className="signal-viz__readout-group">
          <div className="signal-viz__value-row">
            <span
              className={`signal-viz__value${readoutMuted ? ' signal-viz__value--muted' : ''}`}
            >
              {readoutNumber}
            </span>
            <span className="signal-viz__unit">{readoutUnit}</span>
          </div>
          <p
            className={`signal-viz__status${
              statusTone === 'error'
                ? ' signal-viz__status--error'
                : statusTone === 'offline'
                  ? ' signal-viz__status--offline'
                  : ''
            }`}
            role="status"
            aria-live="polite"
          >
            {statusText}
          </p>
        </div>

        <button
          type="button"
          className="signal-viz__motion-toggle"
          onClick={handleToggleMotion}
          disabled={reducedMotion}
          aria-pressed={effectivePaused}
          aria-label={motionButtonLabel}
          title={motionButtonLabel}
        >
          {effectivePaused ? <IconPlay size={18} /> : <IconPause size={18} />}
        </button>
      </div>

      <div className="signal-viz__progress-track" aria-hidden="true">
        <div
          className={`signal-viz__progress-fill${
            progressActive ? ' signal-viz__progress-fill--active' : ''
          }${state.phase === 'upload' ? ' signal-viz__progress-fill--upload' : ''}`}
          style={{ transform: `scaleX(${progressActive ? progressClamped : 0})` }}
        />
      </div>

      <div
        ref={stageRef}
        className={`signal-viz__stage${isScrubbable ? ' signal-viz__stage--interactive' : ''}`}
        data-no-swipe={isScrubbable ? 'true' : undefined}
        tabIndex={isScrubbable ? 0 : undefined}
        role={isScrubbable ? 'slider' : undefined}
        aria-label={isScrubbable ? 'Inspect recorded speed waveform' : undefined}
        aria-valuemin={isScrubbable ? 0 : undefined}
        aria-valuemax={isScrubbable ? Math.max(0, combinedSamples.length - 1) : undefined}
        aria-valuenow={
          isScrubbable ? (activeScrubIndex ?? Math.max(0, combinedSamples.length - 1)) : undefined
        }
        aria-valuetext={isScrubbable ? sliderAriaValueText : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleStageKeyDown}
      >
        <canvas ref={canvasRef} className="signal-viz__canvas" aria-hidden="true" />
      </div>

      <dl className="signal-viz__metrics" aria-label="Live connection metrics">
        <div className="signal-viz__metric">
          <dt className="signal-viz__metric-label">Ping</dt>
          <dd className="signal-viz__metric-value">
            <span
              className={`signal-viz__metric-num${
                pingMetric === '--' ? ' signal-viz__metric-num--empty' : ''
              }`}
            >
              {pingMetric}
            </span>
            <span className="signal-viz__metric-unit">ms</span>
          </dd>
        </div>
        <div className="signal-viz__metric">
          <dt className="signal-viz__metric-label">Jitter</dt>
          <dd className="signal-viz__metric-value">
            <span
              className={`signal-viz__metric-num${
                jitterMetric === '--' ? ' signal-viz__metric-num--empty' : ''
              }`}
            >
              {jitterMetric}
            </span>
            <span className="signal-viz__metric-unit">ms</span>
          </dd>
        </div>
        <div className="signal-viz__metric">
          <dt className="signal-viz__metric-label">Down</dt>
          <dd className="signal-viz__metric-value">
            <span
              className={`signal-viz__metric-num${
                downMetric === '--' ? ' signal-viz__metric-num--empty' : ''
              }`}
            >
              {downMetric}
            </span>
            <span className="signal-viz__metric-unit">{activeUnitLabel}</span>
          </dd>
        </div>
        <div className="signal-viz__metric">
          <dt className="signal-viz__metric-label">Up</dt>
          <dd className="signal-viz__metric-value">
            <span
              className={`signal-viz__metric-num${
                upMetric === '--' ? ' signal-viz__metric-num--empty' : ''
              }`}
            >
              {upMetric}
            </span>
            <span className="signal-viz__metric-unit">{activeUnitLabel}</span>
          </dd>
        </div>
      </dl>
    </section>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import type { ConnectionSheetProps } from '../types/signal';
import { ResultDetailWaveform } from './SpeedCharts';
import {
  IconCheck,
  IconClose,
  IconCopy,
  IconDownload,
  IconTrash,
  IconUpload,
} from './Icons';
import {
  formatBytes,
  formatLatency,
  formatSpeed,
  formatSpeedValue,
  formatTimestamp,
  speedUnitLabel,
} from '../engine/historyStore';
import './ConnectionSheet.css';

function formatLoadedPing(
  loadedMs: number | null,
  unloadedMs: number
): string {
  if (loadedMs === null) return 'Not measured';
  const delta = loadedMs - unloadedMs;
  const roundedDelta = Math.abs(delta) < 0.05 ? 0 : delta;
  const sign = roundedDelta > 0 ? '+' : '';
  return `${formatLatency(loadedMs)} (${sign}${roundedDelta.toFixed(1)}\u00A0ms)`;
}

export const ConnectionSheet: React.FC<ConnectionSheetProps> = ({
  result,
  unit,
  open,
  onClose,
  onDelete,
  onCopySummary,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [dragOffset, setDragOffset] = useState<number>(0);
  const [dragging, setDragging] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && result) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setDragOffset(0);
      setDragging(false);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, result]);

  useEffect(() => {
    setCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [result?.id, open]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = () => {
    if (!result) return;
    onCopySummary(result);
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleDelete = () => {
    if (!result) return;
    const id = result.id;
    onClose();
    onDelete(id);
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) {
      onClose();
    }
  };

  const handleCancel = (event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onClose();
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) return;
    dragStartYRef.current = event.touches[0].clientY;
    setDragging(true);
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || event.touches.length !== 1) return;
    const deltaY = event.touches[0].clientY - dragStartYRef.current;
    if (deltaY > 0) {
      setDragOffset(deltaY);
    } else {
      setDragOffset(0);
    }
  };

  const handleTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setDragging(false);
    if (dragOffset > 96) {
      setDragOffset(0);
      onClose();
    } else {
      setDragOffset(0);
    }
  };

  const unitText = speedUnitLabel(unit);

  return (
    <dialog
      ref={dialogRef}
      className="connection-sheet"
      aria-labelledby="connection-sheet-title"
      onClick={handleBackdropClick}
      onCancel={handleCancel}
      data-no-swipe="true"
      data-dragging={dragging ? 'true' : undefined}
      style={
        dragOffset > 0
          ? { transform: `translateY(${dragOffset}px)` }
          : undefined
      }
    >
      {result && (
        <div ref={surfaceRef} className="sheet-surface">
          <div
            className="sheet-handle-zone"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
          >
            <span className="sheet-grab-bar" aria-hidden="true" />
            <div className="sheet-header">
              <div className="sheet-title-group">
                <h2 id="connection-sheet-title" className="sheet-title">
                  Test result
                </h2>
                <p className="sheet-meta">
                  <span>{formatTimestamp(result.timestamp)}</span>
                  <span className="sheet-meta-net">
                    {result.connectionLabel}
                  </span>
                </p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                aria-label="Close test result"
                onClick={onClose}
              >
                <IconClose size={20} />
              </button>
            </div>
          </div>

          <div className="sheet-body">
            <div className="sheet-primary-metrics">
              <div className="sheet-metric-col">
                <span className="sheet-metric-label">
                  <IconDownload size={14} className="sheet-icon-down" />
                  <span>Download</span>
                </span>
                <span className="sheet-metric-value mono">
                  {formatSpeedValue(result.downloadMbps, unit)}
                  <span className="sheet-metric-unit">{`\u00A0${unitText}`}</span>
                </span>
                <span className="sheet-metric-peak mono">
                  {`Peak ${formatSpeed(result.downloadPeakMbps, unit)}`}
                </span>
              </div>

              <div className="sheet-metric-col">
                <span className="sheet-metric-label">
                  <IconUpload size={14} />
                  <span>Upload</span>
                </span>
                <span className="sheet-metric-value mono">
                  {formatSpeedValue(result.uploadMbps, unit)}
                  <span className="sheet-metric-unit">{`\u00A0${unitText}`}</span>
                </span>
                <span className="sheet-metric-peak mono">
                  {`Peak ${formatSpeed(result.uploadPeakMbps, unit)}`}
                </span>
              </div>
            </div>

            <div className="sheet-waveform-well" data-no-swipe="true">
              <ResultDetailWaveform result={result} unit={unit} />
            </div>

            <dl className="sheet-details">
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Unloaded ping</dt>
                <dd className="sheet-detail-val mono">
                  {formatLatency(result.pingMs)}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Loaded ping (down)</dt>
                <dd className="sheet-detail-val mono">
                  {formatLoadedPing(result.downloadLoadedPingMs, result.pingMs)}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Loaded ping (up)</dt>
                <dd className="sheet-detail-val mono">
                  {formatLoadedPing(result.uploadLoadedPingMs, result.pingMs)}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Jitter</dt>
                <dd className="sheet-detail-val mono">
                  {formatLatency(result.jitterMs)}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Packet loss</dt>
                <dd className="sheet-detail-val mono">
                  {`${result.packetLossPct.toFixed(1)}%`}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Data transferred</dt>
                <dd className="sheet-detail-val mono">
                  {`${formatBytes(result.bytesDownloaded)} down, ${formatBytes(result.bytesUploaded)} up`}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Test duration</dt>
                <dd className="sheet-detail-val mono">
                  {`${(result.durationMs / 1000).toFixed(1)}\u00A0s`}
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Server node</dt>
                <dd className="sheet-detail-val">
                  <span>
                    {result.mode === 'local-loopback'
                      ? 'Local loopback'
                      : result.serverHost}
                  </span>
                  <span className="sheet-detail-sub mono">
                    {result.protocol}
                  </span>
                </dd>
              </div>
              <div className="sheet-detail-row">
                <dt className="sheet-detail-key">Client IP</dt>
                <dd className="sheet-detail-val mono">
                  {result.clientIpMasked}
                </dd>
              </div>
            </dl>
          </div>

          <footer className="sheet-footer">
            <button
              type="button"
              className="btn-secondary sheet-copy-btn"
              onClick={handleCopy}
            >
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              <span>{copied ? 'Copied' : 'Copy summary'}</span>
            </button>
            <button
              type="button"
              className="btn-ghost sheet-delete-btn"
              onClick={handleDelete}
            >
              <IconTrash size={16} />
              <span>Delete</span>
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
};

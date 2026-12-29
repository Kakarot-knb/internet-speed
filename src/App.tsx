import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConnectionSheet } from './components/ConnectionSheet';
import { Navigation } from './components/Navigation';
import {
  appendHistory,
  exportHistoryCsv,
  exportHistoryJson,
  formatTestSummary,
  loadHistory,
  loadSettings,
  saveHistory,
  saveSettings,
  triggerFileDownload,
} from './engine/historyStore';
import { useConnectionInfo } from './engine/useConnectionInfo';
import { usePingMonitor } from './engine/usePingMonitor';
import { useSpeedTest } from './engine/useSpeedTest';
import type { NavTab, SpeedTestResult, TestSettings } from './types/signal';
import { DiagnosticsView } from './views/DiagnosticsView';
import { HistoryView } from './views/HistoryView';
import { HomeView } from './views/HomeView';

const TAB_ORDER: readonly NavTab[] = ['test', 'history', 'network'];
const MAX_HISTORY_ENTRIES = 100;
const DELETE_UNDO_MS = 6000;
const COPY_FEEDBACK_MS = 2000;
const SWIPE_MIN_PX = 64;
const SWIPE_DIRECTION_RATIO = 1.6;

function parseTabFromHash(hash: string): NavTab {
  const cleaned = hash.replace(/^#/, '').trim().toLowerCase();
  if (cleaned === 'history' || cleaned === 'network' || cleaned === 'test') {
    return cleaned;
  }
  return 'test';
}

function formatExportDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below handles non-secure contexts and restricted permissions.
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function isHorizontallyScrollable(el: Element): boolean {
  if (el.scrollWidth <= el.clientWidth + 2) {
    return false;
  }
  const style = window.getComputedStyle(el);
  return style.overflowX === 'auto' || style.overflowX === 'scroll';
}

function shouldIgnoreSwipe(target: EventTarget | null, boundary: Element): boolean {
  if (!(target instanceof Element)) {
    return true;
  }
  if (target.closest('[data-no-swipe], input, select, textarea, dialog, .history-filters')) {
    return true;
  }
  let node: Element | null = target;
  while (node && node !== boundary) {
    if (isHorizontallyScrollable(node)) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function App(): React.ReactElement {
  const [activeTab, setActiveTab] = useState<NavTab>(() =>
    typeof window !== 'undefined' ? parseTabFromHash(window.location.hash) : 'test',
  );
  const [results, setResults] = useState<SpeedTestResult[]>(() => loadHistory());
  const [settings, setSettings] = useState<TestSettings>(() => loadSettings());
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    result: SpeedTestResult;
    expiresAt: number;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const deleteTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const { connection, refresh: refreshConnection } = useConnectionInfo();
  const {
    probes: pingProbes,
    running: pingRunning,
    error: pingError,
    toggle: togglePingMonitor,
    stop: stopPingMonitor,
    clear: clearPingProbes,
  } = usePingMonitor();

  const handleTestComplete = useCallback((result: SpeedTestResult) => {
    const next = appendHistory(result);
    setResults(next);
  }, []);

  const { state: testState, startTest, stopTest } = useSpeedTest({
    onComplete: handleTestComplete,
  });

  useEffect(() => {
    const handleHashChange = () => {
      setActiveTab(parseTabFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (deleteTimerRef.current !== null) {
        window.clearTimeout(deleteTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const selectTab = useCallback((tab: NavTab) => {
    setActiveTab((current) => {
      if (current !== tab) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      return tab;
    });
    const nextHash = `#${tab}`;
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const handleStartTest = useCallback(() => {
    stopPingMonitor();
    startTest(settings.profile, connection);
  }, [connection, settings.profile, startTest, stopPingMonitor]);

  const handleUpdateSettings = useCallback((patch: Partial<TestSettings>) => {
    setSettings((prev) => {
      const next: TestSettings = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleToggleMaskIp = useCallback(() => {
    setSettings((prev) => {
      const next: TestSettings = { ...prev, maskIp: !prev.maskIp };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSelectResult = useCallback((result: SpeedTestResult) => {
    setSelectedResultId(result.id);
  }, []);

  const handleCloseSheet = useCallback(() => {
    setSelectedResultId(null);
  }, []);

  const handleDeleteResult = useCallback(
    (id: string) => {
      const target = results.find((entry) => entry.id === id);
      if (!target) {
        return;
      }

      if (deleteTimerRef.current !== null) {
        window.clearTimeout(deleteTimerRef.current);
        deleteTimerRef.current = null;
      }

      const next = results.filter((entry) => entry.id !== id);
      setResults(next);
      saveHistory(next);
      setSelectedResultId((current) => (current === id ? null : current));

      setPendingDelete({ result: target, expiresAt: Date.now() + DELETE_UNDO_MS });
      deleteTimerRef.current = window.setTimeout(() => {
        deleteTimerRef.current = null;
        setPendingDelete(null);
      }, DELETE_UNDO_MS);
    },
    [results],
  );

  const handleUndoDelete = useCallback(() => {
    if (!pendingDelete) {
      return;
    }
    if (deleteTimerRef.current !== null) {
      window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }

    const restored = pendingDelete.result;
    setResults((prev) => {
      const deduped = prev.filter((entry) => entry.id !== restored.id);
      const next = [...deduped, restored]
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, MAX_HISTORY_ENTRIES);
      saveHistory(next);
      return next;
    });
    setPendingDelete(null);
  }, [pendingDelete]);

  const handleClearAll = useCallback(() => {
    if (deleteTimerRef.current !== null) {
      window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }
    setPendingDelete(null);
    setSelectedResultId(null);
    setResults([]);
    saveHistory([]);
  }, []);

  const handleCopySummary = useCallback(
    async (result: SpeedTestResult) => {
      const summary = formatTestSummary(result, settings.unit);
      const ok = await copyTextToClipboard(summary);
      if (!ok) {
        return;
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedId(result.id);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId(null);
      }, COPY_FEEDBACK_MS);
    },
    [settings.unit],
  );

  const handleExportCsv = useCallback(() => {
    const filename = `signal-history-${formatExportDate(new Date())}.csv`;
    triggerFileDownload(filename, exportHistoryCsv(results), 'text/csv;charset=utf-8');
  }, [results]);

  const handleExportJson = useCallback(() => {
    const filename = `signal-history-${formatExportDate(new Date())}.json`;
    triggerFileDownload(
      filename,
      exportHistoryJson(results),
      'application/json;charset=utf-8',
    );
  }, [results]);

  const handleTouchStart = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      if (selectedResultId !== null || event.touches.length !== 1) {
        touchStartRef.current = null;
        return;
      }
      if (shouldIgnoreSwipe(event.target, event.currentTarget)) {
        touchStartRef.current = null;
        return;
      }
      const touch = event.touches[0];
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    },
    [selectedResultId],
  );

  const handleTouchCancel = useCallback(() => {
    touchStartRef.current = null;
  }, []);

  const handleTouchEnd = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || event.changedTouches.length !== 1) {
        return;
      }

      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;

      if (
        Math.abs(deltaX) < SWIPE_MIN_PX ||
        Math.abs(deltaX) <= Math.abs(deltaY) * SWIPE_DIRECTION_RATIO
      ) {
        return;
      }

      const currentIndex = TAB_ORDER.indexOf(activeTab);
      if (currentIndex === -1) {
        return;
      }
      if (deltaX < 0 && currentIndex < TAB_ORDER.length - 1) {
        selectTab(TAB_ORDER[currentIndex + 1]);
      } else if (deltaX > 0 && currentIndex > 0) {
        selectTab(TAB_ORDER[currentIndex - 1]);
      }
    },
    [activeTab, selectTab],
  );

  const selectedResult = useMemo(
    () =>
      selectedResultId
        ? results.find((entry) => entry.id === selectedResultId) ?? null
        : null,
    [results, selectedResultId],
  );

  const recentResults = useMemo(() => results.slice(0, 3), [results]);

  return (
    <div className="app-shell">
      <Navigation
        activeTab={activeTab}
        onSelectTab={selectTab}
        connection={connection}
        phase={testState.phase}
        historyCount={results.length}
      />

      <main
        className="app-main"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        <div key={activeTab} className="view-stage">
          {activeTab === 'test' ? (
            <HomeView
              state={testState}
              connection={connection}
              settings={settings}
              recentResults={recentResults}
              onStartTest={handleStartTest}
              onStopTest={stopTest}
              onToggleMaskIp={handleToggleMaskIp}
              onSelectResult={handleSelectResult}
              onOpenHistory={() => selectTab('history')}
              onCopySummary={handleCopySummary}
              copiedId={copiedId}
            />
          ) : null}

          {activeTab === 'history' ? (
            <HistoryView
              results={results}
              unit={settings.unit}
              pendingDelete={pendingDelete}
              onSelectResult={handleSelectResult}
              onDeleteResult={handleDeleteResult}
              onUndoDelete={handleUndoDelete}
              onClearAll={handleClearAll}
              onExportCsv={handleExportCsv}
              onExportJson={handleExportJson}
              onRunTest={() => selectTab('test')}
            />
          ) : null}

          {activeTab === 'network' ? (
            <DiagnosticsView
              connection={connection}
              settings={settings}
              pingProbes={pingProbes}
              pingRunning={pingRunning}
              pingError={pingError}
              onTogglePingMonitor={togglePingMonitor}
              onClearPingProbes={clearPingProbes}
              onRefreshConnection={refreshConnection}
              onUpdateSettings={handleUpdateSettings}
            />
          ) : null}
        </div>
      </main>

      <ConnectionSheet
        result={selectedResult}
        unit={settings.unit}
        open={selectedResult !== null}
        onClose={handleCloseSheet}
        onDelete={handleDeleteResult}
        onCopySummary={handleCopySummary}
      />
    </div>
  );
}

export default App;

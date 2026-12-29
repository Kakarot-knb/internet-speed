import React from 'react';
import type { ConnectionInfo, NavTab, NavigationProps, TestPhase } from '../types/signal';
import {
  IconGauge,
  IconHistory,
  IconNetwork,
  IconOffline,
  IconSignal,
} from './Icons';
import './Navigation.css';

type StatusTone = 'offline' | 'testing' | 'loopback' | 'online';

interface StatusDisplay {
  label: string;
  tone: StatusTone;
  offline: boolean;
}

const KNOWN_NETWORK_TYPES: Record<string, string> = {
  wifi: 'Wi-Fi',
  cellular: 'Cellular',
  ethernet: 'Ethernet',
  bluetooth: 'Bluetooth',
  wimax: 'WiMAX',
};

function formatNetworkType(raw: string | null): string {
  if (!raw) return 'Online';
  const trimmed = raw.trim();
  const normalized = trimmed.toLowerCase();
  if (!trimmed || normalized === 'none' || normalized === 'unknown' || normalized === 'other') {
    return 'Online';
  }
  return KNOWN_NETWORK_TYPES[normalized] ?? trimmed;
}

function getStatusDisplay(connection: ConnectionInfo, phase: TestPhase): StatusDisplay {
  if (!connection.online) {
    return { label: 'Offline', tone: 'offline', offline: true };
  }
  if (phase === 'ping' || phase === 'download' || phase === 'upload') {
    return { label: 'Testing\u2026', tone: 'testing', offline: false };
  }
  if (connection.mode === 'local-loopback') {
    return { label: 'Loopback', tone: 'loopback', offline: false };
  }
  return {
    label: formatNetworkType(connection.networkType),
    tone: 'online',
    offline: false,
  };
}

const NAV_ITEMS: ReadonlyArray<{
  id: NavTab;
  label: string;
  renderIcon: (size: number) => React.ReactNode;
}> = [
  { id: 'test', label: 'Test', renderIcon: (size) => <IconGauge size={size} /> },
  { id: 'history', label: 'History', renderIcon: (size) => <IconHistory size={size} /> },
  { id: 'network', label: 'Network', renderIcon: (size) => <IconNetwork size={size} /> },
];

export function Navigation({
  activeTab,
  onSelectTab,
  connection,
  phase,
  historyCount,
}: NavigationProps): React.ReactElement {
  const status = getStatusDisplay(connection, phase);

  return (
    <>
      <header className="nav-header">
        <div className="nav-header-inner">
          <button
            type="button"
            className="nav-wordmark"
            aria-label="SIGNAL home"
            onClick={() => onSelectTab('test')}
          >
            SIGNAL
          </button>

          <nav className="nav-desktop" aria-label="Primary">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              const showCount = item.id === 'history' && historyCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="nav-desktop-item"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectTab(item.id)}
                >
                  <span className="nav-item-icon">{item.renderIcon(18)}</span>
                  <span className="nav-item-label">
                    {item.label}
                    {showCount ? (
                      <>
                        {' '}
                        <span className="nav-count tabular" aria-hidden="true">
                          {historyCount}
                        </span>
                        <span className="sr-only"> ({historyCount} saved)</span>
                      </>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </nav>

          <div
            className="nav-status"
            data-tone={status.tone}
            role="status"
            aria-live="polite"
          >
            {status.offline ? <IconOffline size={15} /> : <IconSignal size={15} />}
            <span className="nav-status-label">{status.label}</span>
          </div>
        </div>
      </header>

      <nav className="nav-bottom" aria-label="Primary">
        <div className="nav-bottom-inner">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const showCount = item.id === 'history' && historyCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                className="nav-bottom-item"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
              >
                <span className="nav-item-icon">{item.renderIcon(20)}</span>
                <span className="nav-bottom-label">
                  {item.label}
                  {showCount ? (
                    <>
                      {' '}
                      <span className="nav-count tabular" aria-hidden="true">
                        {historyCount}
                      </span>
                      <span className="sr-only"> ({historyCount} saved)</span>
                    </>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}

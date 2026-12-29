import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConnectionInfo, ConnectionMode } from '../types/signal';

interface NetworkInformationLike extends EventTarget {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  type?: string;
}

interface NavigatorWithConnection extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
}

interface ServerConnectionPayload {
  clientIp?: string | null;
  serverHost?: string;
  protocol?: string;
  tls?: boolean;
  mode?: ConnectionMode;
  serverTimeIso?: string | null;
}

function getNetworkConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') {
    return null;
  }
  const nav = navigator as NavigatorWithConnection;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

function readNavigatorHints() {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const conn = getNetworkConnection();
  return {
    online,
    effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : null,
    downlinkHintMbps:
      typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : null,
    rttHintMs: typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : null,
    saveData: typeof conn?.saveData === 'boolean' ? conn.saveData : null,
    networkType: typeof conn?.type === 'string' ? conn.type : null,
  };
}

function formatConnectionLabel(
  online: boolean,
  mode: ConnectionMode,
  networkType: string | null,
  effectiveType: string | null,
): string {
  if (!online || networkType === 'none') {
    return 'Offline';
  }
  if (mode === 'local-loopback') {
    return 'Local loopback';
  }
  if (networkType) {
    const normalized = networkType.toLowerCase();
    if (normalized === 'wifi') return 'Wi-Fi';
    if (normalized === 'ethernet') return 'Ethernet';
    if (normalized === 'cellular') {
      return effectiveType ? `Cellular (${effectiveType})` : 'Cellular';
    }
    if (normalized === 'bluetooth') return 'Bluetooth';
    if (normalized === 'wimax') return 'WiMAX';
    return normalized.charAt(0).toUpperCase() + normalized.slice(1);
  }
  if (effectiveType) {
    return `Online (${effectiveType})`;
  }
  return 'Online';
}

function buildInitialConnection(): ConnectionInfo {
  const hints = readNavigatorHints();
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost';
  const tls = typeof window !== 'undefined' ? window.location.protocol === 'https:' : false;
  const isLocalHost =
    host.startsWith('localhost') || host.startsWith('127.') || host.startsWith('[::1]');
  const mode: ConnectionMode = isLocalHost ? 'local-loopback' : 'network-node';

  return {
    online: hints.online,
    clientIp: null,
    serverHost: host,
    protocol: 'HTTP/1.1',
    tls,
    mode,
    effectiveType: hints.effectiveType,
    downlinkHintMbps: hints.downlinkHintMbps,
    rttHintMs: hints.rttHintMs,
    saveData: hints.saveData,
    networkType: hints.networkType,
    label: formatConnectionLabel(hints.online, mode, hints.networkType, hints.effectiveType),
    serverTimeIso: null,
    fetchedAt: Date.now(),
    error: null,
  };
}

export interface UseConnectionInfoResult {
  connection: ConnectionInfo;
  refresh: () => Promise<void>;
}

export function useConnectionInfo(): UseConnectionInfoResult {
  const [connection, setConnection] = useState<ConnectionInfo>(() => buildInitialConnection());
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async (): Promise<void> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const hints = readNavigatorHints();
    try {
      const response = await fetch(`/api/connection-info?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Connection check failed (HTTP ${response.status})`);
      }
      const data = (await response.json()) as ServerConnectionPayload;
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }

      const mode: ConnectionMode =
        data.mode === 'local-loopback' || data.mode === 'network-node'
          ? data.mode
          : buildInitialConnection().mode;
      const serverHost =
        typeof data.serverHost === 'string' && data.serverHost.length > 0
          ? data.serverHost
          : typeof window !== 'undefined'
            ? window.location.host
            : 'localhost';
      const protocol =
        typeof data.protocol === 'string' && data.protocol.length > 0 ? data.protocol : 'HTTP/1.1';
      const tls = Boolean(data.tls);
      const clientIp = typeof data.clientIp === 'string' ? data.clientIp : null;
      const serverTimeIso = typeof data.serverTimeIso === 'string' ? data.serverTimeIso : null;

      setConnection({
        online: hints.online,
        clientIp,
        serverHost,
        protocol,
        tls,
        mode,
        effectiveType: hints.effectiveType,
        downlinkHintMbps: hints.downlinkHintMbps,
        rttHintMs: hints.rttHintMs,
        saveData: hints.saveData,
        networkType: hints.networkType,
        label: formatConnectionLabel(hints.online, mode, hints.networkType, hints.effectiveType),
        serverTimeIso,
        fetchedAt: Date.now(),
        error: null,
      });
    } catch (error: unknown) {
      if (controller.signal.aborted || !mountedRef.current) {
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Unable to reach connection info endpoint.';
      setConnection((prev) => ({
        ...prev,
        online: hints.online,
        effectiveType: hints.effectiveType,
        downlinkHintMbps: hints.downlinkHintMbps,
        rttHintMs: hints.rttHintMs,
        saveData: hints.saveData,
        networkType: hints.networkType,
        label: formatConnectionLabel(
          hints.online,
          prev.mode,
          hints.networkType,
          hints.effectiveType,
        ),
        fetchedAt: Date.now(),
        error: message,
      }));
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();

    const onOnlineOrOffline = (): void => {
      const hints = readNavigatorHints();
      setConnection((prev) => ({
        ...prev,
        online: hints.online,
        label: formatConnectionLabel(
          hints.online,
          prev.mode,
          hints.networkType,
          hints.effectiveType,
        ),
      }));
      void refresh();
    };

    window.addEventListener('online', onOnlineOrOffline);
    window.addEventListener('offline', onOnlineOrOffline);

    const netConn = getNetworkConnection();
    const onConnectionChange = (): void => {
      const hints = readNavigatorHints();
      setConnection((prev) => ({
        ...prev,
        online: hints.online,
        effectiveType: hints.effectiveType,
        downlinkHintMbps: hints.downlinkHintMbps,
        rttHintMs: hints.rttHintMs,
        saveData: hints.saveData,
        networkType: hints.networkType,
        label: formatConnectionLabel(
          hints.online,
          prev.mode,
          hints.networkType,
          hints.effectiveType,
        ),
      }));
      void refresh();
    };

    netConn?.addEventListener('change', onConnectionChange);

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      window.removeEventListener('online', onOnlineOrOffline);
      window.removeEventListener('offline', onOnlineOrOffline);
      netConn?.removeEventListener('change', onConnectionChange);
    };
  }, [refresh]);

  return { connection, refresh };
}

import {
  type WsClientEvent,
  type WsServerEvent,
  WsServerEventSchema,
} from '@samplewave-51bit/dispatch-core';
import { simStore } from '../mocks/simStore';

type EventCallback = (event: WsServerEvent) => void;

const USE_MOCK = (import.meta.env.VITE_USE_MOCK_API ?? 'true') !== 'false';

function resolveWsUrl(): string {
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  return 'ws://localhost:3000/ws';
}

export class ResQNetWsClient {
  private listeners = new Set<EventCallback>();
  private unsubMock: (() => void) | null = null;
  private socket: WebSocket | null = null;
  private activeMockUserId: string | null = null;
  private activeBearerToken: string | null = null;
  private pendingEvents: WsClientEvent[] = [];

  public connect(tokenOrUserId: string | null = null): void {
    if (USE_MOCK) {
      this.activeMockUserId = tokenOrUserId;
      if (!this.unsubMock) {
        this.unsubMock = simStore.subscribeWs((event) => {
          const parsed = WsServerEventSchema.safeParse(event);
          if (parsed.success) {
            for (const cb of this.listeners) cb(parsed.data);
          }
        });
      }
      return;
    }

    if (!tokenOrUserId) return;
    if (
      this.socket &&
      this.activeBearerToken === tokenOrUserId &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }

    this.activeBearerToken = tokenOrUserId;
    // road-safety-api extracts the JWT from Sec-WebSocket-Protocol: bearer, <token>
    const ws = new WebSocket(resolveWsUrl(), ['bearer', tokenOrUserId]);
    this.socket = ws;

    ws.onopen = () => {
      const queued = [...this.pendingEvents];
      this.pendingEvents = [];
      for (const evt of queued) {
        ws.send(JSON.stringify(evt));
      }
    };

    ws.onmessage = (msg) => {
      try {
        const raw = JSON.parse(String(msg.data));
        const parsed = WsServerEventSchema.safeParse(raw);
        if (parsed.success) {
          for (const cb of this.listeners) cb(parsed.data);
        }
      } catch {
        // Ignore malformed messages
      }
    };
  }

  public send(event: WsClientEvent): void {
    if (USE_MOCK) {
      if (event.type === 'responder.heartbeat' && this.activeMockUserId) {
        simStore.updateResponderLocation(this.activeMockUserId, event.location);
      }
      return;
    }
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(event));
    } else if (this.socket && this.socket.readyState === WebSocket.CONNECTING) {
      this.pendingEvents.push(event);
    }
  }

  public subscribe(cb: EventCallback): () => void {
    if (USE_MOCK) {
      this.connect(this.activeMockUserId);
    }
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public disconnect(): void {
    if (this.unsubMock) {
      this.unsubMock();
      this.unsubMock = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.activeBearerToken = null;
    this.pendingEvents = [];
  }
}

export const wsClient = new ResQNetWsClient();

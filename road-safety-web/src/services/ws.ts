import {
  type WsClientEvent,
  type WsServerEvent,
  WsServerEventSchema,
} from '@samplewave-51bit/dispatch-core';
import { simStore } from '../mocks/simStore';

type EventCallback = (event: WsServerEvent) => void;

const USE_MOCK = (import.meta.env.VITE_USE_MOCK_API ?? 'true') !== 'false';
const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:3001/ws';

export class ResQNetWsClient {
  private listeners = new Set<EventCallback>();
  private unsubMock: (() => void) | null = null;
  private socket: WebSocket | null = null;
  private activeUserId: string | null = null;

  public connect(userId: string | null = null): void {
    this.activeUserId = userId;
    if (USE_MOCK) {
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

    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    this.socket = new WebSocket(WS_URL);
    this.socket.onmessage = (msg) => {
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
      if (event.type === 'responder.heartbeat' && this.activeUserId) {
        simStore.updateResponderLocation(this.activeUserId, event.location);
      }
      return;
    }
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(event));
    }
  }

  public subscribe(cb: EventCallback): () => void {
    this.connect(this.activeUserId);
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
  }
}

export const wsClient = new ResQNetWsClient();

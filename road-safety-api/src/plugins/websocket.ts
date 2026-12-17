import fp from 'fastify-plugin';
import websocket from '@fastify/websocket';
import { Redis } from 'ioredis';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { WebSocket } from 'ws';
import {
  getGridId,
  WsClientEventSchema,
  type WsServerEvent,
} from '@samplewave-51bit/dispatch-core';
import type { AppEnv } from '../config/env.js';
import type { AuthContext } from './auth.js';

export interface WsGateway {
  emitToResponder: (userId: string, event: WsServerEvent) => void;
  emitToIncident: (incidentId: string, event: WsServerEvent) => void;
  emitToOps: (event: WsServerEvent) => void;
  closeAll: () => void;
}

declare module 'fastify' {
  interface FastifyInstance {
    wsGateway: WsGateway;
  }
}

const MAX_BUFFERED_BYTES = 1_048_576; // 1 MB backpressure limit
const MAX_PAYLOAD_BYTES = 65_536; // 64 KB
const MSG_RATE_LIMIT_WINDOW_MS = 10_000;
const MSG_RATE_LIMIT_MAX = 20;
const REDIS_CHANNEL_PREFIX = 'rs:room:';

function extractWsToken(request: FastifyRequest): string {
  const authHeader = request.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const protoHeader = request.headers['sec-websocket-protocol'];
  if (typeof protoHeader === 'string') {
    const parts = protoHeader.split(',').map((p) => p.trim());
    if (parts.length >= 2 && parts[0].toLowerCase() === 'bearer' && parts[1]) {
      return parts[1];
    }
  }
  return '';
}

export const websocketPlugin = fp(
  async (app: FastifyInstance, opts: { pool: Pool; env: AppEnv }) => {
    const { pool, env } = opts;

    await app.register(websocket, {
      options: {
        maxPayload: MAX_PAYLOAD_BYTES,
        handleProtocols: (protocols: Set<string>) => {
          if (protocols.has('bearer')) return 'bearer';
          return false;
        },
      },
    });

    const rooms = new Map<string, Set<WebSocket>>();
    const socketRooms = new Map<WebSocket, Set<string>>();
    const aliveMap = new WeakMap<WebSocket, boolean>();

    let pubClient: Redis | null = null;
    let subClient: Redis | null = null;

    if (env.REDIS_URL) {
      pubClient = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3, lazyConnect: true });
      subClient = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3, lazyConnect: true });

      pubClient.on('error', (err) => app.log.error({ err }, 'Redis WS pub error'));
      subClient.on('error', (err) => app.log.error({ err }, 'Redis WS sub error'));

      await Promise.all([pubClient.connect(), subClient.connect()]);

      subClient.on('message', (channel: string, message: string) => {
        if (!channel.startsWith(REDIS_CHANNEL_PREFIX)) return;
        const roomName = channel.slice(REDIS_CHANNEL_PREFIX.length);
        deliverLocal(roomName, message);
      });
    }

    function deliverLocal(roomName: string, serialized: string): void {
      const members = rooms.get(roomName);
      if (!members || members.size === 0) return;
      for (const ws of members) {
        if (ws.readyState !== 1) continue;
        if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
          ws.close(1008, 'Slow consumer backpressure limit exceeded');
          continue;
        }
        ws.send(serialized);
      }
    }

    function joinRoom(socket: WebSocket, roomName: string): void {
      let members = rooms.get(roomName);
      const isNewRoom = !members || members.size === 0;
      if (!members) {
        members = new Set();
        rooms.set(roomName, members);
      }
      members.add(socket);

      if (isNewRoom && subClient) {
        subClient.subscribe(`${REDIS_CHANNEL_PREFIX}${roomName}`).catch((err) => {
          app.log.error({ err, roomName }, 'Failed to subscribe Redis WS room');
        });
      }

      let joined = socketRooms.get(socket);
      if (!joined) {
        joined = new Set();
        socketRooms.set(socket, joined);
      }
      joined.add(roomName);
    }

    function leaveAllRooms(socket: WebSocket): void {
      const joined = socketRooms.get(socket);
      if (!joined) return;
      for (const roomName of joined) {
        const members = rooms.get(roomName);
        if (members) {
          members.delete(socket);
          if (members.size === 0) {
            rooms.delete(roomName);
            if (subClient) {
              subClient.unsubscribe(`${REDIS_CHANNEL_PREFIX}${roomName}`).catch(() => undefined);
            }
          }
        }
      }
      socketRooms.delete(socket);
    }

    function broadcast(roomName: string, event: WsServerEvent): void {
      const serialized = JSON.stringify(event);
      if (pubClient) {
        pubClient.publish(`${REDIS_CHANNEL_PREFIX}${roomName}`, serialized).catch((err) => {
          app.log.error({ err, roomName }, 'Redis WS publish failed; falling back to local');
          deliverLocal(roomName, serialized);
        });
      } else {
        deliverLocal(roomName, serialized);
      }
    }

    const pingInterval = setInterval(() => {
      for (const ws of socketRooms.keys()) {
        if (aliveMap.get(ws) === false) {
          ws.terminate();
          continue;
        }
        aliveMap.set(ws, false);
        try {
          ws.ping();
        } catch {
          ws.terminate();
        }
      }
    }, 30_000);
    pingInterval.unref();

    const gateway: WsGateway = {
      emitToResponder: (userId, event) => broadcast(`responder:${userId}`, event),
      emitToIncident: (incidentId, event) => broadcast(`incident:${incidentId}`, event),
      emitToOps: (event) => broadcast('ops', event),
      closeAll: () => {
        clearInterval(pingInterval);
        for (const ws of socketRooms.keys()) {
          try {
            ws.close(1001, 'Server shutting down');
          } catch {
            // ignore close errors
          }
        }
        rooms.clear();
        socketRooms.clear();
      },
    };

    app.decorate('wsGateway', gateway);

    app.get('/ws', { websocket: true }, (socket, request) => {
      const rawToken = extractWsToken(request);
      if (!rawToken) {
        socket.close(4001, 'Missing authentication token');
        return;
      }

      let auth: AuthContext;
      try {
        auth = app.verifyAnyToken(rawToken);
      } catch {
        socket.close(4001, 'Invalid or expired token');
        return;
      }

      aliveMap.set(socket, true);
      app.metrics.wsActiveConnections.inc();

      socket.on('pong', () => {
        aliveMap.set(socket, true);
      });

      if (auth.kind === 'BYSTANDER') {
        joinRoom(socket, `incident:${auth.incidentId}`);
      } else {
        if (auth.role === 'AMBULANCE' || auth.role === 'PROFESSIONAL') {
          joinRoom(socket, `responder:${auth.userId}`);
        }
        if (auth.role === 'ADMIN') {
          joinRoom(socket, 'ops');
        }
      }

      let msgWindowStart = Date.now();
      let msgCount = 0;

      socket.on('message', async (raw: Buffer | ArrayBuffer | Buffer[]) => {
        const now = Date.now();
        if (now - msgWindowStart > MSG_RATE_LIMIT_WINDOW_MS) {
          msgWindowStart = now;
          msgCount = 0;
        }
        msgCount += 1;
        if (msgCount > MSG_RATE_LIMIT_MAX) {
          socket.close(1008, 'WebSocket message rate limit exceeded');
          return;
        }

        try {
          const parsedJson = JSON.parse(raw.toString());
          const parsedEvent = WsClientEventSchema.safeParse(parsedJson);
          if (!parsedEvent.success) return;

          const msg = parsedEvent.data;
          if (msg.type === 'subscribe.responder' && auth.kind === 'USER') {
            if (auth.role === 'AMBULANCE' || auth.role === 'PROFESSIONAL') {
              joinRoom(socket, `responder:${auth.userId}`);
            }
          } else if (msg.type === 'subscribe.ops' && auth.kind === 'USER') {
            if (auth.role === 'ADMIN') {
              joinRoom(socket, 'ops');
            }
          } else if (msg.type === 'subscribe.incident') {
            if (auth.kind === 'BYSTANDER' && auth.incidentId === msg.incidentId) {
              joinRoom(socket, `incident:${msg.incidentId}`);
            } else if (auth.kind === 'USER') {
              if (auth.role === 'ADMIN') {
                joinRoom(socket, `incident:${msg.incidentId}`);
              } else {
                const check = await pool.query(
                  `SELECT 1 FROM incidents i
                   LEFT JOIN incident_assignments ia
                     ON ia.incident_id = i.id AND ia.responder_id = $2 AND ia.status = 'ACTIVE'
                   WHERE i.id = $1 AND (i.bystander_user_id = $2 OR ia.id IS NOT NULL)`,
                  [msg.incidentId, auth.userId],
                );
                if ((check.rowCount ?? 0) > 0) {
                  joinRoom(socket, `incident:${msg.incidentId}`);
                }
              }
            }
          } else if (
            msg.type === 'responder.heartbeat' &&
            auth.kind === 'USER' &&
            (auth.role === 'AMBULANCE' || auth.role === 'PROFESSIONAL')
          ) {
            const gridId = getGridId(msg.location);
            const upd = await pool.query<{ operational_status: string }>(
              `UPDATE responder_profiles
               SET current_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
                   current_grid_id = $4,
                   last_seen_at = NOW()
               WHERE user_id = $1 AND verification_status = 'VERIFIED'
               RETURNING operational_status`,
              [auth.userId, msg.location.longitude, msg.location.latitude, gridId],
            );

            if ((upd.rowCount ?? 0) > 0) {
              const activeAssignments = await pool.query<{ incident_id: string }>(
                `SELECT incident_id FROM incident_assignments
                 WHERE responder_id = $1 AND status = 'ACTIVE'`,
                [auth.userId],
              );
              for (const row of activeAssignments.rows) {
                gateway.emitToIncident(row.incident_id, {
                  type: 'responder.location',
                  incidentId: row.incident_id,
                  responderId: auth.userId,
                  operationalStatus: upd.rows[0].operational_status as any,
                  location: msg.location,
                  updatedAt: new Date().toISOString(),
                });
              }
            }
          }
        } catch (err) {
          app.log.warn({ err }, 'Malformed WS client message');
        }
      });

      socket.on('close', () => {
        app.metrics.wsActiveConnections.dec();
        leaveAllRooms(socket);
      });
    });

    app.addHook('onClose', async () => {
      gateway.closeAll();
      if (subClient) {
        await subClient.quit().catch(() => undefined);
      }
      if (pubClient) {
        await pubClient.quit().catch(() => undefined);
      }
    });
  },
);

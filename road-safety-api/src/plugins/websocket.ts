import fp from 'fastify-plugin';
import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { WebSocket } from 'ws';
import {
  getGridId,
  WsClientEventSchema,
  type WsServerEvent,
} from '@samplewave-51bit/dispatch-core';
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

export const websocketPlugin = fp(
  async (app: FastifyInstance, opts: { pool: Pool }) => {
    const { pool } = opts;

    await app.register(websocket);

    const rooms = new Map<string, Set<WebSocket>>();
    const socketRooms = new Map<WebSocket, Set<string>>();

    function joinRoom(socket: WebSocket, roomName: string): void {
      let members = rooms.get(roomName);
      if (!members) {
        members = new Set();
        rooms.set(roomName, members);
      }
      members.add(socket);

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
          }
        }
      }
      socketRooms.delete(socket);
    }

    function broadcast(roomName: string, event: WsServerEvent): void {
      const members = rooms.get(roomName);
      if (!members || members.size === 0) return;
      const serialized = JSON.stringify(event);
      for (const ws of members) {
        if (ws.readyState === 1) {
          ws.send(serialized);
        }
      }
    }

    const gateway: WsGateway = {
      emitToResponder: (userId, event) => broadcast(`responder:${userId}`, event),
      emitToIncident: (incidentId, event) => broadcast(`incident:${incidentId}`, event),
      emitToOps: (event) => broadcast('ops', event),
      closeAll: () => {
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
      const query = request.query as { token?: string };
      const authHeader = request.headers.authorization;
      const rawToken =
        query?.token ||
        (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');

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

      socket.on('message', async (raw: Buffer | ArrayBuffer | Buffer[]) => {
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
               WHERE user_id = $1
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
        leaveAllRooms(socket);
      });
    });

    app.addHook('onClose', async () => {
      gateway.closeAll();
    });
  },
);

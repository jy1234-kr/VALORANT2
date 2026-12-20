/**
 * Cloudflare Workers + WebSocket Hibernation Durable Object Signaling Server
 *
 * Cost-optimization design (minimizes DO requests & duration billing):
 * 1. Only handles room membership, WebRTC SDP/ICE signaling, and optional NAT-fallback relay.
 * 2. All high-frequency gameplay (20-30Hz position/aim, shots, hits, Spike, abilities) flows over
 *    direct peer-to-peer WebRTC DataChannels — ZERO game packets touch the Durable Object.
 * 3. Uses WebSocket Hibernation API (`ctx.acceptWebSocket` + `serializeAttachment`) so:
 *    - Idle rooms hibernate with 0ms billable duration.
 *    - Incoming WS messages are billed at Cloudflare's 20:1 Hibernation ratio.
 *    - Room roster lives in socket attachments: 0 DO Storage read/write operations per match.
 * 4. Once all peers have open P2P DataChannels on match start, clients cleanly close this WS
 *    for the entire match (0 ongoing DO requests).
 */

interface CfWebSocket extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

interface CfWebSocketPair {
  0: CfWebSocket;
  1: CfWebSocket;
}

declare const WebSocketPair: {
  new (): CfWebSocketPair;
};

interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

interface DurableObjectState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): CfWebSocket[];
}

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  VALIANCE_ROOM: DurableObjectNamespace;
  ASSETS: AssetsBinding;
  ALLOWED_ORIGINS?: string;
}

type Team = 'ally' | 'enemy';
type AgentId = 'zephyr' | 'ember' | 'aegis';

interface PeerAttachment {
  peerId: string;
  name: string;
  team: Team;
  agentId: AgentId;
  ready: boolean;
  isHost: boolean;
  joinedAt: number;
  relayWindowStart: number;
  relayCount: number;
}

interface IncomingMessage {
  type: 'join' | 'update' | 'start' | 'signal' | 'relay' | 'leave' | 'ping';
  name?: unknown;
  team?: unknown;
  agentId?: unknown;
  ready?: unknown;
  targetId?: unknown;
  signalType?: unknown;
  data?: unknown;
  payload?: unknown;
  matchConfig?: unknown;
}

const MAX_PLAYERS = 8;
const MAX_MSG_BYTES = 16_384; // 16 KB cap for SDP/ICE safety
const MAX_RELAY_PER_SEC = 25; // Rate limit for fallback relay only
const ROOM_CODE_RE = /^[A-Z0-9]{4,12}$/;
const VALID_TEAMS = new Set<Team>(['ally', 'enemy']);
const VALID_AGENTS = new Set<AgentId>(['zephyr', 'ember', 'aegis']);

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Agent';
  const cleaned = raw.replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Agent';
}

function isOriginAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Non-browser clients
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  const reqUrl = new URL(request.url);
  if (originUrl.host === reqUrl.host) return true;

  // Allow local development
  if (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1') {
    return true;
  }

  if (env.ALLOWED_ORIGINS) {
    const allowed = env.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.includes(origin) || allowed.includes(originUrl.origin)) {
      return true;
    }
  }
  return false;
}

function safeSend(ws: CfWebSocket, payload: Record<string, unknown>): void {
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Socket may already be closing
  }
}

export class ValianceRoom {
  private ctx: DurableObjectState;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(JSON.stringify({ error: 'Expected WebSocket upgrade' }), {
        status: 426,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const activeSockets = this.ctx.getWebSockets();
    if (activeSockets.length >= MAX_PLAYERS) {
      return new Response(JSON.stringify({ error: 'Room is full' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const peerId = crypto.randomUUID().slice(0, 8);
    const hasHost = activeSockets.some((s) => {
      const att = s.deserializeAttachment() as PeerAttachment | null;
      return Boolean(att?.isHost);
    });

    // Balance initial team assignment
    let allyCount = 0;
    let enemyCount = 0;
    for (const s of activeSockets) {
      const att = s.deserializeAttachment() as PeerAttachment | null;
      if (att?.team === 'ally') allyCount++;
      else if (att?.team === 'enemy') enemyCount++;
    }

    const attachment: PeerAttachment = {
      peerId,
      name: 'Agent',
      team: allyCount <= enemyCount ? 'ally' : 'enemy',
      agentId: 'zephyr',
      ready: false,
      isHost: !hasHost,
      joinedAt: Date.now(),
      relayWindowStart: Date.now(),
      relayCount: 0,
    };

    server.serializeAttachment(attachment);
    this.ctx.acceptWebSocket(server, [peerId]);

    // Send welcome packet immediately with assigned peerId and current roster
    const peers = this.getRoster();
    safeSend(server, {
      type: 'welcome',
      selfId: peerId,
      isHost: attachment.isHost,
      peers,
    });

    // Notify existing peers
    this.broadcast(
      {
        type: 'peer:joined',
        peer: this.publicPeer(attachment),
      },
      peerId
    );

    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit & { webSocket: WebSocket });
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    if (message.length > MAX_MSG_BYTES) {
      safeSend(ws, { type: 'error', error: 'Message too large' });
      return;
    }

    const sender = ws.deserializeAttachment() as PeerAttachment | null;
    if (!sender) return;

    let msg: IncomingMessage;
    try {
      msg = JSON.parse(message) as IncomingMessage;
    } catch {
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'ping': {
        safeSend(ws, { type: 'pong', t: Date.now() });
        break;
      }

      case 'join':
      case 'update': {
        if (msg.name !== undefined) sender.name = sanitizeName(msg.name);
        if (typeof msg.team === 'string' && VALID_TEAMS.has(msg.team as Team)) {
          sender.team = msg.team as Team;
        }
        if (typeof msg.agentId === 'string' && VALID_AGENTS.has(msg.agentId as AgentId)) {
          sender.agentId = msg.agentId as AgentId;
        }
        if (typeof msg.ready === 'boolean') {
          sender.ready = msg.ready;
        }
        ws.serializeAttachment(sender);
        this.broadcast({
          type: 'peer:updated',
          peer: this.publicPeer(sender),
        });
        break;
      }

      case 'start': {
        if (!sender.isHost) {
          safeSend(ws, { type: 'error', error: 'Only host can start the match' });
          return;
        }
        const rawCfg =
          msg.matchConfig && typeof msg.matchConfig === 'object'
            ? (msg.matchConfig as Record<string, unknown>)
            : {};
        this.broadcast({
          type: 'match:start',
          hostId: sender.peerId,
          peers: this.getRoster(),
          matchConfig: {
            autoDisconnectSignaling:
              typeof rawCfg.autoDisconnectSignaling === 'boolean'
                ? rawCfg.autoDisconnectSignaling
                : true,
            maxRounds:
              typeof rawCfg.maxRounds === 'number'
                ? Math.min(13, Math.max(1, Math.round(rawCfg.maxRounds)))
                : 7,
            fillBots: false,
          },
        });
        break;
      }

      case 'signal': {
        // Point-to-point WebRTC SDP/ICE forwarding strictly within this room
        if (typeof msg.targetId !== 'string' || typeof msg.signalType !== 'string') return;
        if (
          msg.signalType !== 'offer' &&
          msg.signalType !== 'answer' &&
          msg.signalType !== 'ice'
        ) {
          return;
        }
        const target = this.findSocketByPeerId(msg.targetId);
        if (!target) return;
        safeSend(target, {
          type: 'signal',
          fromId: sender.peerId,
          signalType: msg.signalType,
          data: msg.data,
        });
        break;
      }

      case 'relay': {
        // Fallback relay ONLY for peers whose direct WebRTC ICE failed
        const now = Date.now();
        if (now - sender.relayWindowStart > 1000) {
          sender.relayWindowStart = now;
          sender.relayCount = 0;
        }
        sender.relayCount++;
        ws.serializeAttachment(sender);
        if (sender.relayCount > MAX_RELAY_PER_SEC) return;

        if (typeof msg.targetId === 'string') {
          const target = this.findSocketByPeerId(msg.targetId);
          if (target) {
            safeSend(target, {
              type: 'relay',
              fromId: sender.peerId,
              payload: msg.payload,
            });
          }
        } else {
          this.broadcast(
            {
              type: 'relay',
              fromId: sender.peerId,
              payload: msg.payload,
            },
            sender.peerId
          );
        }
        break;
      }

      case 'leave': {
        this.handleDisconnect(ws);
        try {
          ws.close(1000, 'User left');
        } catch {
          // ignore
        }
        break;
      }
    }
  }

  async webSocketClose(ws: CfWebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  async webSocketError(ws: CfWebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  private handleDisconnect(ws: CfWebSocket): void {
    const departed = ws.deserializeAttachment() as PeerAttachment | null;
    if (!departed) return;
    ws.serializeAttachment(null);

    const remaining = this.ctx.getWebSockets().filter((s) => s !== ws);
    let newHostId: string | null = null;

    if (departed.isHost && remaining.length > 0) {
      // Promote oldest remaining peer as new host
      let oldest = remaining[0];
      let oldestTime = Infinity;
      for (const s of remaining) {
        const att = s.deserializeAttachment() as PeerAttachment | null;
        if (att && att.joinedAt < oldestTime) {
          oldestTime = att.joinedAt;
          oldest = s;
        }
      }
      const nextHost = oldest.deserializeAttachment() as PeerAttachment | null;
      if (nextHost) {
        nextHost.isHost = true;
        oldest.serializeAttachment(nextHost);
        newHostId = nextHost.peerId;
      }
    }

    for (const s of remaining) {
      safeSend(s, {
        type: 'peer:left',
        peerId: departed.peerId,
        newHostId,
      });
    }
  }

  private findSocketByPeerId(peerId: string): CfWebSocket | null {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as PeerAttachment | null;
      if (att?.peerId === peerId) return ws;
    }
    return null;
  }

  private publicPeer(att: PeerAttachment) {
    return {
      peerId: att.peerId,
      name: att.name,
      team: att.team,
      agentId: att.agentId,
      ready: att.ready,
      isHost: att.isHost,
    };
  }

  private getRoster() {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as PeerAttachment | null;
      if (att) list.push(this.publicPeer(att));
    }
    return list;
  }

  private broadcast(payload: Record<string, unknown>, excludePeerId?: string): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as PeerAttachment | null;
      if (!att) continue;
      if (excludePeerId && att.peerId === excludePeerId) continue;
      safeSend(ws, payload);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health endpoint (does NOT hit any Durable Object)
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, mode: 'p2p-hibernation-do' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Signaling WebSocket endpoint: /api/room/:roomCode/ws
    const wsMatch = url.pathname.match(/^\/api\/room\/([A-Za-z0-9]{4,12})\/ws$/);
    if (wsMatch) {
      if (!isOriginAllowed(request, env)) {
        return new Response('Forbidden origin', { status: 403 });
      }
      const roomCode = wsMatch[1].toUpperCase();
      if (!ROOM_CODE_RE.test(roomCode)) {
        return new Response('Invalid room code', { status: 400 });
      }
      const id = env.VALIANCE_ROOM.idFromName(roomCode);
      const stub = env.VALIANCE_ROOM.get(id);
      return stub.fetch(request);
    }

    // Serve Vite SPA static assets from ./dist (0 DO requests)
    return env.ASSETS.fetch(request);
  },
};

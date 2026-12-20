import { AgentId, Team } from '../types';
import {
  LobbyPeer,
  LobbySnapshot,
  NetEventPacket,
  NetMatchConfig,
  NetPacket,
  PlayerStatePacket,
} from './types';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

function parseIceServers(): RTCIceServer[] {
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (!raw) return DEFAULT_ICE_SERVERS;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as RTCIceServer[];
  } catch {
    // Fallback to default public STUN servers
  }
  return DEFAULT_ICE_SERVERS;
}

function buildSignalingUrl(roomCode: string): string {
  const override = (import.meta.env.VITE_SIGNALING_URL as string | undefined)?.trim();
  if (override) {
    const base = override.replace(/\/+$/, '');
    const wsBase = base.startsWith('ws')
      ? base
      : base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/api/room/${roomCode}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/room/${roomCode}/ws`;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  for (let i = 0; i < 6; i++) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

interface PeerConnectionEntry {
  peerId: string;
  pc: RTCPeerConnection;
  stateChannel: RTCDataChannel | null; // unordered, maxRetransmits=0 (UDP-like 20Hz transforms)
  eventChannel: RTCDataChannel | null; // ordered, reliable (shots, hits, Spike, round sync)
  iceQueue: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  needsRelay: boolean;
}

export interface P2PRoomCallbacks {
  onLobbyChange: (snap: LobbySnapshot) => void;
  onMatchStart: (peers: LobbyPeer[], hostId: string, config: NetMatchConfig) => void;
  onStatePacket: (packet: PlayerStatePacket) => void;
  onEventPacket: (packet: NetEventPacket) => void;
  onPeerDisconnected: (peerId: string, newHostId: string | null) => void;
}

const MAX_SEEN_EVENTS = 600;

export class P2PRoomClient {
  private callbacks: P2PRoomCallbacks;
  private iceServers: RTCIceServer[];

  private ws: WebSocket | null = null;
  private status: LobbySnapshot['status'] = 'idle';
  private errorMessage = '';
  private roomCode = '';
  private selfId = '';
  private isHost = false;
  private autoDisconnectSignaling = true;
  private fillBots = false;
  private matchActive = false;

  private peers = new Map<string, LobbyPeer>();
  private connections = new Map<string, PeerConnectionEntry>();
  private seenEvents = new Set<string>();
  private seenOrder: string[] = [];

  private doRequestsSent = 0;
  private p2pPacketsSent = 0;
  private p2pPacketsReceived = 0;
  private relayFallbackCount = 0;

  private seqCounter = 0;
  private wsCloseTimer: number | null = null;
  private localName = 'Agent';
  private localAgent: AgentId = 'zephyr';
  private localTeam: Team = 'ally';
  private localReady = false;

  constructor(callbacks: P2PRoomCallbacks) {
    this.callbacks = callbacks;
    this.iceServers = parseIceServers();
  }

  public getSelfId(): string {
    return this.selfId;
  }

  public getIsHost(): boolean {
    return this.isHost;
  }

  public getPeers(): LobbyPeer[] {
    return Array.from(this.peers.values());
  }

  public getSnapshot(): LobbySnapshot {
    return {
      status: this.status,
      errorMessage: this.errorMessage,
      roomCode: this.roomCode,
      selfId: this.selfId,
      isHost: this.isHost,
      signalingOpen: Boolean(this.ws && this.ws.readyState === WebSocket.OPEN),
      autoDisconnectSignaling: this.autoDisconnectSignaling,
      doRequestsSent: this.doRequestsSent,
      p2pPacketsSent: this.p2pPacketsSent,
      p2pPacketsReceived: this.p2pPacketsReceived,
      relayFallbackCount: this.relayFallbackCount,
      peers: Array.from(this.peers.values()),
      fillBots: this.fillBots,
    };
  }

  private emitLobby(): void {
    this.callbacks.onLobbyChange(this.getSnapshot());
  }

  public setAutoDisconnectSignaling(val: boolean): void {
    this.autoDisconnectSignaling = val;
    this.emitLobby();
  }

  public setFillBots(val: boolean): void {
    this.fillBots = val;
    this.emitLobby();
  }

  public connect(rawRoomCode: string, name: string, agentId: AgentId): void {
    const code = sanitizeRoomCode(rawRoomCode);
    if (code.length < 4) {
      this.status = 'error';
      this.errorMessage = '방 코드는 영문/숫자 4~12자리여야 합니다.';
      this.emitLobby();
      return;
    }

    this.disconnect();
    this.roomCode = code;
    this.localName = name.trim().slice(0, 16) || 'Agent';
    this.localAgent = agentId;
    this.status = 'connecting';
    this.errorMessage = '';
    this.doRequestsSent = 1; // 1 WebSocket upgrade
    this.p2pPacketsSent = 0;
    this.p2pPacketsReceived = 0;
    this.relayFallbackCount = 0;
    this.emitLobby();

    const url = buildSignalingUrl(code);
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.status = 'error';
      this.errorMessage = '시그널링 서버에 연결할 수 없습니다. Cloudflare Workers 배포 후 시도하세요.';
      this.emitLobby();
      return;
    }

    this.ws = ws;

    ws.onopen = () => {
      this.sendWs({
        type: 'join',
        name: this.localName,
        agentId: this.localAgent,
      });
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handleSignalingMessage(msg);
    };

    ws.onerror = () => {
      if (!this.matchActive) {
        this.status = 'error';
        this.errorMessage =
          'Workers Durable Object 시그널링에 연결하지 못했습니다. wrangler deploy로 배포하거나 VITE_SIGNALING_URL을 설정하세요.';
        this.emitLobby();
      }
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      if (!this.matchActive && this.status === 'connecting') {
        this.status = 'error';
        this.errorMessage =
          '시그널링 서버 연결이 종료되었습니다. Cloudflare Workers 환경인지 확인하세요.';
      }
      this.emitLobby();
    };
  }

  public disconnect(): void {
    if (this.wsCloseTimer !== null) {
      window.clearTimeout(this.wsCloseTimer);
      this.wsCloseTimer = null;
    }
    this.matchActive = false;

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'leave' }));
        }
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    for (const entry of this.connections.values()) {
      this.closePeerEntry(entry);
    }
    this.connections.clear();
    this.peers.clear();
    this.seenEvents.clear();
    this.seenOrder = [];
    this.selfId = '';
    this.isHost = false;
    this.localReady = false;
    this.status = 'idle';
    this.emitLobby();
  }

  public updateProfile(updates: { name?: string; agentId?: AgentId; team?: Team; ready?: boolean }): void {
    if (updates.name !== undefined) this.localName = updates.name.trim().slice(0, 16) || 'Agent';
    if (updates.agentId !== undefined) this.localAgent = updates.agentId;
    if (updates.team !== undefined) this.localTeam = updates.team;
    if (updates.ready !== undefined) this.localReady = updates.ready;

    const selfPeer = this.peers.get(this.selfId);
    if (selfPeer) {
      selfPeer.name = this.localName;
      selfPeer.agentId = this.localAgent;
      selfPeer.team = this.localTeam;
      selfPeer.ready = this.localReady;
      this.emitLobby();
    }

    this.sendWs({
      type: 'update',
      name: this.localName,
      agentId: this.localAgent,
      team: this.localTeam,
      ready: this.localReady,
    });
  }

  public startMatch(): void {
    if (!this.isHost) return;
    const config: NetMatchConfig = {
      autoDisconnectSignaling: this.autoDisconnectSignaling,
      maxRounds: 7,
      fillBots: this.fillBots,
    };
    this.sendWs({
      type: 'start',
      matchConfig: config,
    });
  }

  /** High-frequency unreliable transform/aim snapshot sent ONLY via P2P DataChannel (or fallback relay if ICE failed) */
  public sendState(packet: Omit<PlayerStatePacket, 't' | 'id' | 'seq'>): void {
    if (!this.selfId) return;
    const full: PlayerStatePacket = {
      t: 'state',
      id: this.selfId,
      seq: this.seqCounter++,
      ...packet,
    };
    const encoded = JSON.stringify(full);

    for (const entry of this.connections.values()) {
      if (entry.stateChannel && entry.stateChannel.readyState === 'open') {
        try {
          entry.stateChannel.send(encoded);
          this.p2pPacketsSent++;
        } catch {
          // drop stale unreliable frame
        }
      } else if (entry.needsRelay && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.relayFallbackCount++;
        this.sendWs({ type: 'relay', targetId: entry.peerId, payload: full });
      }
    }
  }

  /** Reliable match-critical event (shot, hit, kill, Spike, ability, round sync) */
  public sendEvent(event: NetEventPacket, targetPeerId?: string): void {
    this.markEventSeen(event.evId);
    const encoded = JSON.stringify(event);

    const targets = targetPeerId
      ? [this.connections.get(targetPeerId)].filter(Boolean)
      : Array.from(this.connections.values());

    for (const entry of targets) {
      if (!entry) continue;
      if (entry.eventChannel && entry.eventChannel.readyState === 'open') {
        try {
          entry.eventChannel.send(encoded);
          this.p2pPacketsSent++;
        } catch {
          this.fallbackRelayEvent(entry.peerId, event);
        }
      } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.fallbackRelayEvent(entry.peerId, event);
      }
    }
  }

  private fallbackRelayEvent(targetId: string, event: NetEventPacket): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.relayFallbackCount++;
    this.sendWs({ type: 'relay', targetId, payload: event });
  }

  private sendWs(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
      this.doRequestsSent++;
    } catch {
      // ignore
    }
  }

  private handleSignalingMessage(msg: Record<string, unknown>): void {
    const type = msg.type as string;

    if (type === 'welcome') {
      this.selfId = String(msg.selfId || '');
      this.isHost = Boolean(msg.isHost);
      this.status = 'connected';
      this.peers.clear();

      const roster = Array.isArray(msg.peers) ? (msg.peers as Array<Record<string, unknown>>) : [];
      for (const p of roster) {
        const peerId = String(p.peerId || '');
        if (!peerId) continue;
        const peer: LobbyPeer = {
          peerId,
          name: String(p.name || 'Agent'),
          team: p.team === 'enemy' ? 'enemy' : 'ally',
          agentId: (p.agentId as AgentId) || 'zephyr',
          ready: Boolean(p.ready),
          isHost: Boolean(p.isHost),
          transport: peerId === this.selfId ? 'p2p' : 'connecting',
        };
        this.peers.set(peerId, peer);
        if (peerId !== this.selfId) {
          this.ensurePeerConnection(peerId);
        } else {
          this.localTeam = peer.team;
        }
      }
      this.emitLobby();
      return;
    }

    if (type === 'peer:joined') {
      const p = msg.peer as Record<string, unknown> | undefined;
      if (!p) return;
      const peerId = String(p.peerId || '');
      if (!peerId || peerId === this.selfId) return;
      this.peers.set(peerId, {
        peerId,
        name: String(p.name || 'Agent'),
        team: p.team === 'enemy' ? 'enemy' : 'ally',
        agentId: (p.agentId as AgentId) || 'zephyr',
        ready: Boolean(p.ready),
        isHost: Boolean(p.isHost),
        transport: 'connecting',
      });
      this.ensurePeerConnection(peerId);
      this.emitLobby();
      return;
    }

    if (type === 'peer:updated') {
      const p = msg.peer as Record<string, unknown> | undefined;
      if (!p) return;
      const peerId = String(p.peerId || '');
      const existing = this.peers.get(peerId);
      if (!existing) return;
      existing.name = String(p.name || existing.name);
      existing.team = p.team === 'enemy' ? 'enemy' : 'ally';
      existing.agentId = (p.agentId as AgentId) || existing.agentId;
      existing.ready = Boolean(p.ready);
      existing.isHost = Boolean(p.isHost);
      this.emitLobby();
      return;
    }

    if (type === 'peer:left') {
      const peerId = String(msg.peerId || '');
      const newHostId = typeof msg.newHostId === 'string' ? msg.newHostId : null;
      this.handlePeerGone(peerId, newHostId);
      return;
    }

    if (type === 'signal') {
      const fromId = String(msg.fromId || '');
      const signalType = msg.signalType as 'offer' | 'answer' | 'ice';
      const data = msg.data;
      if (!fromId || !signalType) return;
      this.handleWebRtcSignal(fromId, signalType, data).catch(() => {});
      return;
    }

    if (type === 'relay') {
      const payload = msg.payload as NetPacket | undefined;
      if (payload) {
        this.handleIncomingPacket(payload);
      }
      return;
    }

    if (type === 'match:start') {
      this.matchActive = true;
      this.status = 'inMatch';
      const hostId = String(msg.hostId || '');
      const rawCfg = (msg.matchConfig as Partial<NetMatchConfig>) || {};
      const config: NetMatchConfig = {
        autoDisconnectSignaling: rawCfg.autoDisconnectSignaling ?? this.autoDisconnectSignaling,
        maxRounds: rawCfg.maxRounds ?? 7,
        fillBots: Boolean(rawCfg.fillBots),
      };
      this.autoDisconnectSignaling = config.autoDisconnectSignaling;
      this.fillBots = config.fillBots;

      const roster = Array.isArray(msg.peers) ? (msg.peers as Array<Record<string, unknown>>) : [];
      for (const p of roster) {
        const peerId = String(p.peerId || '');
        const existing = this.peers.get(peerId);
        if (existing) {
          existing.name = String(p.name || existing.name);
          existing.team = p.team === 'enemy' ? 'enemy' : 'ally';
          existing.agentId = (p.agentId as AgentId) || existing.agentId;
          existing.isHost = peerId === hostId;
        }
      }

      this.callbacks.onMatchStart(this.getPeers(), hostId, config);
      this.emitLobby();

      // If DO-saving mode is enabled, schedule closing the signaling WS once all peers are direct P2P
      this.maybeCloseSignalingWs();
      return;
    }

    if (type === 'error') {
      this.errorMessage = String(msg.error || 'Unknown signaling error');
      this.emitLobby();
    }
  }

  private ensurePeerConnection(peerId: string): PeerConnectionEntry {
    const existing = this.connections.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const entry: PeerConnectionEntry = {
      peerId,
      pc,
      stateChannel: null,
      eventChannel: null,
      iceQueue: [],
      remoteDescSet: false,
      needsRelay: false,
    };
    this.connections.set(peerId, entry);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendWs({
          type: 'signal',
          targetId: peerId,
          signalType: 'ice',
          data: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const peer = this.peers.get(peerId);
      if (!peer) return;
      if (pc.connectionState === 'connected') {
        peer.transport = 'p2p';
        entry.needsRelay = false;
        this.maybeCloseSignalingWs();
      } else if (pc.connectionState === 'failed') {
        // Only fall back to DO relay when direct P2P ICE fails (e.g. symmetric NAT)
        peer.transport = this.ws && this.ws.readyState === WebSocket.OPEN ? 'relay' : 'disconnected';
        entry.needsRelay = true;
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        if (this.matchActive) {
          this.handlePeerGone(peerId, null);
        } else {
          peer.transport = 'disconnected';
        }
      }
      this.emitLobby();
    };

    // Deterministic glare-free offerer selection: smaller peerId initiates
    const isOfferer = this.selfId < peerId;
    if (isOfferer) {
      const stateCh = pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 });
      const eventCh = pc.createDataChannel('events', { ordered: true });
      this.bindDataChannel(entry, stateCh, 'state');
      this.bindDataChannel(entry, eventCh, 'events');

      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          this.sendWs({
            type: 'signal',
            targetId: peerId,
            signalType: 'offer',
            data: pc.localDescription,
          });
        })
        .catch(() => {});
    } else {
      pc.ondatachannel = (ev) => {
        if (ev.channel.label === 'state') {
          this.bindDataChannel(entry, ev.channel, 'state');
        } else {
          this.bindDataChannel(entry, ev.channel, 'events');
        }
      };
    }

    return entry;
  }

  private bindDataChannel(
    entry: PeerConnectionEntry,
    channel: RTCDataChannel,
    kind: 'state' | 'events'
  ): void {
    if (kind === 'state') entry.stateChannel = channel;
    else entry.eventChannel = channel;

    channel.onopen = () => {
      const peer = this.peers.get(entry.peerId);
      if (peer) {
        peer.transport = 'p2p';
        entry.needsRelay = false;
      }
      this.emitLobby();
      this.maybeCloseSignalingWs();
    };

    channel.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let pkt: NetPacket;
      try {
        pkt = JSON.parse(ev.data) as NetPacket;
      } catch {
        return;
      }
      this.p2pPacketsReceived++;
      this.handleIncomingPacket(pkt);
    };

    channel.onclose = () => {
      if (kind === 'state' && entry.stateChannel === channel) entry.stateChannel = null;
      if (kind === 'events' && entry.eventChannel === channel) entry.eventChannel = null;
    };
  }

  private async handleWebRtcSignal(
    fromId: string,
    signalType: 'offer' | 'answer' | 'ice',
    data: unknown
  ): Promise<void> {
    const entry = this.ensurePeerConnection(fromId);
    const pc = entry.pc;

    if (signalType === 'offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      entry.remoteDescSet = true;
      for (const cand of entry.iceQueue) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      entry.iceQueue = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.sendWs({
        type: 'signal',
        targetId: fromId,
        signalType: 'answer',
        data: pc.localDescription,
      });
    } else if (signalType === 'answer') {
      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      entry.remoteDescSet = true;
      for (const cand of entry.iceQueue) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      entry.iceQueue = [];
    } else if (signalType === 'ice' && data) {
      const cand = data as RTCIceCandidateInit;
      if (entry.remoteDescSet) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      } else {
        entry.iceQueue.push(cand);
      }
    }
  }

  private handleIncomingPacket(pkt: NetPacket): void {
    if (!pkt || typeof pkt.t !== 'string') return;
    if (pkt.t === 'state') {
      this.callbacks.onStatePacket(pkt);
      return;
    }
    if (this.seenEvents.has(pkt.evId)) return; // Idempotency guard
    this.markEventSeen(pkt.evId);
    this.callbacks.onEventPacket(pkt);
  }

  private markEventSeen(evId: string): void {
    if (this.seenEvents.has(evId)) return;
    this.seenEvents.add(evId);
    this.seenOrder.push(evId);
    if (this.seenOrder.length > MAX_SEEN_EVENTS) {
      const oldest = this.seenOrder.shift();
      if (oldest) this.seenEvents.delete(oldest);
    }
  }

  /**
   * Key Cloudflare DO cost optimization:
   * Once the match has started AND every remote peer has established direct WebRTC DataChannels,
   * close the Durable Object signaling WebSocket so ongoing gameplay incurs 0 DO requests!
   */
  private maybeCloseSignalingWs(): void {
    if (!this.matchActive || !this.autoDisconnectSignaling || !this.ws) return;
    const remotePeers = Array.from(this.peers.values()).filter((p) => p.peerId !== this.selfId);
    const anyNeedsRelay = Array.from(this.connections.values()).some((c) => c.needsRelay);
    if (anyNeedsRelay) return;

    const allP2POpen =
      remotePeers.length === 0 ||
      remotePeers.every((p) => {
        const entry = this.connections.get(p.peerId);
        return (
          entry &&
          entry.stateChannel?.readyState === 'open' &&
          entry.eventChannel?.readyState === 'open'
        );
      });

    if (allP2POpen && this.wsCloseTimer === null) {
      this.wsCloseTimer = window.setTimeout(() => {
        this.wsCloseTimer = null;
        if (!this.matchActive || !this.autoDisconnectSignaling) return;
        const stillNeedsRelay = Array.from(this.connections.values()).some((c) => c.needsRelay);
        if (!stillNeedsRelay && this.ws) {
          try {
            this.ws.close(1000, 'P2P mesh ready - DO hibernation complete');
          } catch {
            // ignore
          }
          this.ws = null;
          this.emitLobby();
        }
      }, 1500);
    }
  }

  private handlePeerGone(peerId: string, explicitNewHostId: string | null): void {
    const entry = this.connections.get(peerId);
    if (entry) {
      this.closePeerEntry(entry);
      this.connections.delete(peerId);
    }
    this.peers.delete(peerId);

    let newHostId = explicitNewHostId;
    if (!newHostId && this.peers.size > 0) {
      const hasHost = Array.from(this.peers.values()).some((p) => p.isHost);
      if (!hasHost) {
        const sorted = Array.from(this.peers.values()).sort((a, b) =>
          a.peerId.localeCompare(b.peerId)
        );
        sorted[0].isHost = true;
        newHostId = sorted[0].peerId;
      }
    }

    if (newHostId === this.selfId) {
      this.isHost = true;
    }

    this.callbacks.onPeerDisconnected(peerId, newHostId);
    this.emitLobby();
  }

  private closePeerEntry(entry: PeerConnectionEntry): void {
    try {
      entry.stateChannel?.close();
    } catch {
      // ignore
    }
    try {
      entry.eventChannel?.close();
    } catch {
      // ignore
    }
    try {
      entry.pc.close();
    } catch {
      // ignore
    }
  }
}

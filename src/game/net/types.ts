import { AgentId, RoundPhase, Team, WeaponId } from '../types';

export type PeerTransport = 'connecting' | 'p2p' | 'relay' | 'disconnected';

export interface LobbyPeer {
  peerId: string;
  name: string;
  team: Team;
  agentId: AgentId;
  ready: boolean;
  isHost: boolean;
  transport: PeerTransport;
}

export interface NetMatchConfig {
  autoDisconnectSignaling: boolean;
  maxRounds: number;
  fillBots: boolean;
}

export interface PlayerStatePacket {
  t: 'state';
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  shield: number;
  alive: boolean;
  weapon: WeaponId;
  crouch: boolean;
  walk: boolean;
  flashed: boolean;
  seq: number;
}

export type NetEventPacket =
  | {
      t: 'shot';
      evId: string;
      fromId: string;
      weaponId: WeaponId;
      sx: number;
      sy: number;
      sz: number;
      ex: number;
      ey: number;
      ez: number;
    }
  | {
      t: 'hit';
      evId: string;
      fromId: string;
      fromName: string;
      fromTeam: Team;
      targetId: string;
      dmg: number;
      headshot: boolean;
      wallbang: boolean;
      weaponName: string;
      ax: number;
      az: number;
    }
  | {
      t: 'kill';
      evId: string;
      killerId: string;
      killerName: string;
      killerTeam: Team;
      victimId: string;
      victimName: string;
      victimTeam: Team;
      weaponName: string;
      headshot: boolean;
      wallbang: boolean;
    }
  | {
      t: 'ability';
      evId: string;
      fromId: string;
      team: Team;
      kind: 'smoke' | 'fire' | 'wall' | 'flash' | 'orbital';
      x: number;
      y: number;
      z: number;
      radius: number;
      colorHex: number;
      dirX?: number;
      dirZ?: number;
      ttl?: number;
    }
  | {
      t: 'spike:plant';
      evId: string;
      byId: string;
      x: number;
      z: number;
    }
  | {
      t: 'spike:defuse';
      evId: string;
      byId: string;
    }
  | {
      t: 'spike:drop';
      evId: string;
      x: number;
      z: number;
    }
  | {
      t: 'spike:pickup';
      evId: string;
      byId: string;
    }
  | {
      t: 'round:sync';
      evId: string;
      roundNumber: number;
      allyScore: number;
      enemyScore: number;
      phase: RoundPhase;
      phaseTimer: number;
      attackerTeam: Team;
      spikeCarrierId: string | null;
      resetPlayers?: boolean;
      roundWinner?: Team | null;
      roundEndReason?: string;
    }
  | {
      t: 'buy:skip';
      evId: string;
      fromId: string;
    };

export type NetPacket = PlayerStatePacket | NetEventPacket;

export interface LobbySnapshot {
  status: 'idle' | 'connecting' | 'connected' | 'inMatch' | 'error';
  errorMessage: string;
  roomCode: string;
  selfId: string;
  isHost: boolean;
  signalingOpen: boolean;
  autoDisconnectSignaling: boolean;
  doRequestsSent: number;
  p2pPacketsSent: number;
  p2pPacketsReceived: number;
  relayFallbackCount: number;
  peers: LobbyPeer[];
  fillBots: boolean;
}

export type AgentId = 'zephyr' | 'ember' | 'aegis';
export type WeaponId =
  | 'classic'
  | 'shorty'
  | 'frenzy'
  | 'ghost'
  | 'bandit'
  | 'sheriff'
  | 'stinger'
  | 'spectre'
  | 'bucky'
  | 'judge'
  | 'bulldog'
  | 'guardian'
  | 'phantom'
  | 'vandal'
  | 'warden'
  | 'marshal'
  | 'outlaw'
  | 'operator'
  | 'ares'
  | 'odin'
  | 'knife'
  | 'kunai';

export type WeaponCategory =
  | 'sidearm'
  | 'smg'
  | 'shotgun'
  | 'rifle'
  | 'sniper'
  | 'heavy'
  | 'melee';

export type PenetrationLevel = 'low' | 'medium' | 'high';

export type Team = 'ally' | 'enemy';
export type GameMode = 'tactical' | 'clutch' | 'skirmish' | 'multiplayer';
export type RoundPhase = 'buy' | 'combat' | 'planted' | 'roundEnd';
export type ScreenState = 'title' | 'playing' | 'paused' | 'matchEnd';

export interface AbilitySpec {
  slot: 'C' | 'Q' | 'E' | 'X';
  name: string;
  description: string;
  cost: number;
  maxCharges: number;
  isUlt?: boolean;
  ultPointsRequired?: number;
}

export interface AgentSpec {
  id: AgentId;
  name: string;
  role: 'Duelist' | 'Initiator' | 'Controller';
  tagline: string;
  color: string;
  accentHex: number;
  abilities: AbilitySpec[];
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  nameKo: string;
  tipKo: string;
  category: WeaponCategory;
  cost: number;
  penetration: PenetrationLevel;
  damageBody: number;
  damageHead: number;
  damageLeg: number;
  pellets?: number;
  fireRate: number; // shots per second
  automatic: boolean;
  magSize: number;
  reserveAmmo: number;
  reloadTime: number;
  baseSpread: number;
  moveSpread: number;
  recoilPerShot: number;
  range: number;
  moveSpeedMult: number;
  hasScope?: boolean;
  scopeFov?: number;
  adsZoomFov?: number;
  burstAlt?: number; // number of shots in right-click burst
  altTightPellets?: boolean; // Bucky alt-fire tight choke
  silenced?: boolean;
  falloffRange?: number; // e.g. Sheriff 30m headshot falloff
  crouchRecoilBonus?: number;
}

export interface KillfeedEntry {
  id: number;
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weaponName: string;
  headshot: boolean;
  wallbang?: boolean;
  timestamp: number;
}

export interface AgentAliveStatus {
  id: string;
  name: string;
  team: Team;
  alive: boolean;
  hp: number;
  isPlayer?: boolean;
  isRemote?: boolean;
}

export interface MinimapEntity {
  x: number;
  z: number;
  yaw?: number;
  team: Team;
  alive: boolean;
  isPlayer?: boolean;
  spotted?: boolean;
}

export interface MinimapSmoke {
  x: number;
  z: number;
  radius: number;
  color: string;
}

export interface WallBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind: 'wall' | 'crate' | 'radianite' | 'platform' | 'pillar';
  climbable?: boolean;
}

export interface HudSnapshot {
  screen: ScreenState;
  mode: GameMode;
  agentId: AgentId;
  playerTeam: Team;
  playerRole: 'attacker' | 'defender';
  roundNumber: number;
  maxRounds: number;
  allyScore: number;
  enemyScore: number;
  phase: RoundPhase;
  phaseTimer: number;
  roundEndReason: string;
  roundWinner: Team | null;
  hp: number;
  shield: number;
  maxShield: number;
  credits: number;
  alive: boolean;
  isCrouching: boolean;
  isWalking: boolean;
  isScoped: boolean;
  isAdsZoomed: boolean;
  isFlashed: number; // 0..1
  inStim: boolean;
  phoenixUltActive: boolean;
  phoenixUltTimer: number;
  equippedSlot: 'primary' | 'secondary' | 'melee' | 'ult';
  primaryWeapon: WeaponId | null;
  secondaryWeapon: WeaponId;
  currentWeaponId: WeaponId;
  ammoInMag: number;
  ammoReserve: number;
  reloading: boolean;
  reloadProgress: number;
  kunaiCount: number;
  abilityCharges: Record<'C' | 'Q' | 'E', number>;
  abilityCooldowns: Record<'C' | 'Q' | 'E', number>;
  ultPoints: number;
  ultRequired: number;
  spikeState: 'carried' | 'dropped' | 'planted';
  spikeCarrierIsPlayer: boolean;
  spikePos: { x: number; z: number } | null;
  plantProgress: number; // 0..1
  defuseProgress: number; // 0..1
  canPlant: boolean;
  canDefuse: boolean;
  crosshairSpread: number;
  hitmarkerType: 'none' | 'body' | 'head' | 'kill';
  damageDirectionAngle: number | null;
  damageFlash: number;
  killBannerCount: number;
  killBannerText: string;
  playerKills: number;
  playerDeaths: number;
  playerAssists: number;
  pointerLocked: boolean;
  agentsStatus: AgentAliveStatus[];
  killfeed: KillfeedEntry[];
  minimapEntities: MinimapEntity[];
  minimapSmokes: MinimapSmoke[];
  playerPos: { x: number; z: number; yaw: number };
  buyMenuOpen: boolean;
  scoreBoardOpen: boolean;
  netSummary?: {
    roomCode: string;
    isHost: boolean;
    signalingOpen: boolean;
    p2pPeers: number;
    relayPeers: number;
    doRequestsSent: number;
  };
}

export interface CareerStats {
  matchesPlayed: number;
  matchesWon: number;
  totalKills: number;
  totalHeadshots: number;
  roundsWon: number;
}

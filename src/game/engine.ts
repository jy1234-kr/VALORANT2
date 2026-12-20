import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { audio } from './audio';
import {
  AGENTS,
  ATTACKER_SPAWNS,
  BOT_WAYPOINTS,
  DEFENDER_SPAWNS,
  loadCareerStats,
  MAP_BOUNDS,
  MAP_WALLS,
  saveCareerStats,
  SITE_A,
  SITE_B,
  WEAPONS,
} from './data';
import { buildTacticalMap, TacticalMapScene } from './map';
import {
  AgentRig,
  createAgentMesh,
  createSpikeModel,
  createWeaponViewModel,
  SpikeProp,
  WeaponViewModel,
} from './models';
import { P2PRoomClient } from './net/p2pRoom';
import {
  LobbyPeer,
  NetEventPacket,
  NetMatchConfig,
  PlayerStatePacket,
} from './net/types';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import {
  AgentAliveStatus,
  AgentId,
  GameMode,
  HudSnapshot,
  KillfeedEntry,
  MinimapEntity,
  MinimapSmoke,
  RoundPhase,
  ScreenState,
  Team,
  WeaponId,
} from './types';

// Pre-allocated scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

interface BotEntity {
  id: string;
  name: string;
  team: Team;
  rig: AgentRig;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  shield: number;
  alive: boolean;
  weaponId: WeaponId;
  fireCooldown: number;
  blindTimer: number;
  currentWp: string;
  targetWp: string;
  repathTimer: number;
  strafeDir: number;
  strafeTimer: number;
  spotTimer: number;
  lastSpotted: number;
  walkPhase: number;
  defuseProgress: number;
  plantProgress: number;
  respawnTimer: number;
}

interface ActiveSmoke {
  x: number;
  y: number;
  z: number;
  radius: number;
  ttl: number;
  maxTtl: number;
  color: string;
  mesh: THREE.Mesh;
}

interface ActiveFireZone {
  x: number;
  y: number;
  z: number;
  radius: number;
  dps: number;
  healOwner: boolean;
  ownerTeam: Team;
  ttl: number;
  mesh: THREE.Mesh;
}

interface ActiveWallZone {
  x: number;
  z: number;
  nx: number;
  nz: number;
  length: number;
  ownerTeam: Team;
  ttl: number;
  mesh: THREE.Mesh;
}

interface ActiveProjectile {
  kind: 'smoke' | 'flash' | 'molly' | 'orbital';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttl: number;
  colorHex: number;
  radius: number;
  ownerTeam: Team;
  mesh: THREE.Mesh;
}

interface ActiveTracer {
  line: THREE.Line;
  ttl: number;
  maxTtl: number;
}

interface ActiveOrbitalStrike {
  x: number;
  z: number;
  radius: number;
  delay: number;
  duration: number;
  ownerTeam: Team;
  ringMesh: THREE.Mesh;
  beamMesh: THREE.Mesh;
}

interface RemotePlayerEntity {
  peerId: string;
  name: string;
  team: Team;
  agentId: AgentId;
  rig: AgentRig;
  labelSprite: THREE.Sprite | null;
  labelTex: THREE.CanvasTexture | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  tx: number;
  ty: number;
  tz: number;
  tyaw: number;
  tpitch: number;
  hp: number;
  shield: number;
  alive: boolean;
  weaponId: WeaponId;
  crouch: boolean;
  walk: boolean;
  flashed: boolean;
  walkPhase: number;
  lastSpotted: number;
}

const BOT_NAMES_ALLY = ['Viper-AI', 'Sova-AI', 'Sage-AI'];
const BOT_NAMES_ENEMY = ['Omen-Bot', 'Reyna-Bot', 'Cypher-Bot', 'Raze-Bot'];

export class ValianceEngine {
  private container: HTMLElement;
  private onHudUpdate: (hud: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private mapScene: TacticalMapScene;
  private spikeProp: SpikeProp;

  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();
  private hudEmitAccum = 0;

  // Game State
  private screen: ScreenState = 'title';
  private mode: GameMode = 'tactical';
  private agentId: AgentId = 'zephyr';
  private playerTeam: Team = 'ally';
  private playerRole: 'attacker' | 'defender' = 'attacker';
  private roundNumber = 1;
  private readonly maxRounds = 7;
  private allyScore = 0;
  private enemyScore = 0;
  private phase: RoundPhase = 'buy';
  private phaseTimer = 12;
  private roundEndReason = '';
  private roundWinner: Team | null = null;

  // Player Physics & Aim
  private px = 0;
  private py = 0;
  private pz = 31;
  private vy = 0;
  private grounded = true;
  private yaw = 0;
  private pitch = 0;
  private eyeHeight = 1.68;
  private sensitivity = 0.0021;
  private pointerLocked = false;
  private isMouseDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private dashTimer = 0;
  private dashVx = 0;
  private dashVz = 0;
  private footstepTimer = 0;
  private walkBobPhase = 0;

  // Player Combat & Economy
  private hp = 100;
  private shield = 0;
  private maxShield = 0;
  private credits = 800;
  private alive = true;
  private isScoped = false;
  private isAdsZoomed = false;
  private isFlashed = 0;
  private damageFlash = 0;
  private damageDirectionAngle: number | null = null;
  private damageDirTimer = 0;
  private hitstopTimer = 0;
  private screenShake = 0;

  private equippedSlot: 'primary' | 'secondary' | 'melee' | 'ult' = 'secondary';
  private primaryWeapon: WeaponId | null = null;
  private secondaryWeapon: WeaponId = 'classic';
  private ammoState: Record<'primary' | 'secondary', { mag: number; reserve: number }> = {
    primary: { mag: 25, reserve: 75 },
    secondary: { mag: 12, reserve: 36 },
  };
  private reloading = false;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private recoilAccum = 0;
  private recoilPitch = 0;
  private weaponKick = 0;
  private hitmarkerType: 'none' | 'body' | 'head' | 'kill' = 'none';
  private hitmarkerTimer = 0;
  private roundKills = 0;
  private killBannerTimer = 0;
  private killBannerText = '';
  private playerKills = 0;
  private playerDeaths = 0;
  private playerAssists = 0;
  private totalHeadshots = 0;

  // Abilities
  private abilityCharges: Record<'C' | 'Q' | 'E', number> = { C: 1, Q: 1, E: 1 };
  private abilityCooldowns: Record<'C' | 'Q' | 'E', number> = { C: 0, Q: 0, E: 0 };
  private ultPoints = 0;
  private readonly ultRequired = 6;
  private kunaiCount = 0;
  private tailwindKills = 0;
  private stimPos: { x: number; z: number; ttl: number } | null = null;
  private stimMesh: THREE.Mesh | null = null;
  private phoenixUltActive = false;
  private phoenixUltTimer = 0;
  private phoenixAnchor = { x: 0, y: 0, z: 0, yaw: 0 };

  // Spike State
  private spikeState: 'carried' | 'dropped' | 'planted' = 'carried';
  private spikeCarrierId: string | null = 'player';
  private spikePos = new THREE.Vector3(0, 0, 28);
  private plantProgress = 0;
  private defuseProgress = 0;
  private defuseCheckpoint = false;
  private spikeBeepTimer = 0;

  // Viewmodel & FX
  private weaponHolder: THREE.Group;
  private currentViewModel: WeaponViewModel | null = null;
  private viewModelWeaponId: WeaponId | null = null;
  private muzzleLight: THREE.PointLight;
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleFlashTimer = 0;

  // World Entities
  private bots: BotEntity[] = [];
  private remotePlayers = new Map<string, RemotePlayerEntity>();
  private smokes: ActiveSmoke[] = [];
  private fireZones: ActiveFireZone[] = [];
  private wallZones: ActiveWallZone[] = [];
  private projectiles: ActiveProjectile[] = [];
  private tracers: ActiveTracer[] = [];
  private orbitalStrikes: ActiveOrbitalStrike[] = [];
  private killfeed: KillfeedEntry[] = [];
  private nextKillId = 1;

  // Multiplayer (WebRTC P2P + Hibernating DO Signaling)
  private netClient: P2PRoomClient | null = null;
  private isNetHost = false;
  private netPeerId = '';
  private netPlayerName = 'YOU';
  private netAttackerTeam: Team = 'ally';
  private netFillBots = false;
  private netStateSendAccum = 0;
  private netSyncSendAccum = 0;
  private netEventSeq = 1;

  // Inputs
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private buyMenuOpen = false;
  private scoreBoardOpen = false;
  private titleOrbitAngle = 0;

  // Listeners cleanup references
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseUp: (e: MouseEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundContextMenu: (e: MouseEvent) => void;
  private boundPointerLockChange: () => void;
  private boundBlur: () => void;
  private boundResize: () => void;

  constructor(container: HTMLElement, onHudUpdate: (hud: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // 1. Software WebGL detection
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    // 3. Scene & Camera
    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0xd7e3ec);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0xd7e3ec, 0.0085);

    this.camera = new THREE.PerspectiveCamera(
      78,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.08,
      320
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // 4. Studio Environment Reflections (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 5. Three-Point Sun + Hemisphere + Rim Lighting
    const hemi = new THREE.HemisphereLight(0xaad2f5, 0x7c6550, 0.72);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.55);
    sun.position.set(28, 46, 22);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 140;
    const d = 44;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x9ac6ff, 0.42);
    rim.position.set(-28, 18, -32);
    this.scene.add(rim);

    // 6. Procedural Textures, Map & Spike
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.mapScene = buildTacticalMap(this.textures);
    this.scene.add(this.mapScene.group);

    this.spikeProp = createSpikeModel();
    this.spikeProp.group.visible = false;
    this.scene.add(this.spikeProp.group);

    // 7. First-person weapon holder attached to camera
    this.weaponHolder = new THREE.Group();
    this.camera.add(this.weaponHolder);

    this.muzzleLight = new THREE.PointLight(0xffb44c, 0, 5, 2);
    this.camera.add(this.muzzleLight);

    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.06, 0),
      new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0.9 })
    );
    this.muzzleFlashMesh.visible = false;
    this.camera.add(this.muzzleFlashMesh);

    this.syncViewModel();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 8. Bind Events
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundMouseDown = this.handleMouseDown.bind(this);
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();
    this.boundPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
      this.emitHud();
    };
    this.boundBlur = () => {
      this.keys.clear();
      this.mouseDownLeft = false;
      this.isMouseDragging = false;
    };
    this.boundResize = this.handleResize.bind(this);

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    this.renderer.domElement.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('mousemove', this.boundMouseMove);
    this.renderer.domElement.addEventListener('contextmenu', this.boundContextMenu);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    window.addEventListener('blur', this.boundBlur);
    window.addEventListener('resize', this.boundResize);

    // Start loop
    this.clock.start();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.frameId = requestAnimationFrame(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public startMatch(agentId: AgentId, mode: GameMode): void {
    this.clearRemotePlayers();
    this.playerTeam = 'ally';
    this.isNetHost = false;
    this.netPeerId = '';
    this.netPlayerName = 'YOU';
    this.netFillBots = false;

    this.agentId = agentId;
    this.mode = mode;
    this.screen = 'playing';
    this.roundNumber = 1;
    this.allyScore = 0;
    this.enemyScore = 0;
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerAssists = 0;
    this.totalHeadshots = 0;
    this.credits = mode === 'skirmish' ? 9900 : 800;
    this.primaryWeapon = mode === 'skirmish' ? 'vandal' : null;
    this.secondaryWeapon = 'classic';
    this.equippedSlot = this.primaryWeapon ? 'primary' : 'secondary';
    this.ultPoints = 0;
    this.killfeed = [];

    this.setupRound(true);
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public setNetClient(client: P2PRoomClient | null): void {
    this.netClient = client;
  }

  public startMultiplayerMatch(peers: LobbyPeer[], hostId: string, config: NetMatchConfig): void {
    if (!this.netClient) return;
    this.clearBots();
    this.clearRemotePlayers();

    this.netPeerId = this.netClient.getSelfId();
    this.isNetHost = hostId === this.netPeerId;
    this.netFillBots = Boolean(config.fillBots);
    this.netAttackerTeam = 'ally';
    this.netStateSendAccum = 0;
    this.netSyncSendAccum = 0;

    const selfPeer = peers.find((p) => p.peerId === this.netPeerId);
    this.agentId = selfPeer?.agentId || 'zephyr';
    this.playerTeam = selfPeer?.team === 'enemy' ? 'enemy' : 'ally';
    this.netPlayerName = selfPeer?.name || 'Agent';
    this.mode = 'multiplayer';
    this.screen = 'playing';
    this.roundNumber = 1;
    this.allyScore = 0;
    this.enemyScore = 0;
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerAssists = 0;
    this.totalHeadshots = 0;
    this.credits = 800;
    this.primaryWeapon = null;
    this.secondaryWeapon = 'classic';
    this.equippedSlot = 'secondary';
    this.ultPoints = 0;
    this.killfeed = [];
    this.buyMenuOpen = false;
    this.scoreBoardOpen = false;

    for (const peer of peers) {
      if (peer.peerId === this.netPeerId) continue;
      this.spawnRemotePlayer(peer);
    }

    this.setupRound(true);
    if (this.isNetHost) {
      this.broadcastRoundSync(true);
    }
    this.requestPointerLockSafe();
    this.emitHud();
  }

  private isMultiplayer(): boolean {
    return this.mode === 'multiplayer' && this.netClient !== null;
  }

  private nextEvId(): string {
    return `${this.netPeerId || 'local'}-${this.netEventSeq++}`;
  }

  private isLocalPlayerSpikeCarrier(): boolean {
    return this.isMultiplayer()
      ? this.spikeCarrierId === this.netPeerId
      : this.spikeCarrierId === 'player';
  }

  private createNameSprite(name: string, isTeammate: boolean): { sprite: THREE.Sprite; tex: THREE.CanvasTexture } {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(15, 25, 35, 0.82)';
      ctx.fillRect(16, 12, 224, 40);
      ctx.fillStyle = isTeammate ? '#38E4AE' : '#FF4655';
      ctx.fillRect(16, 12, 6, 40);
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ECE8E1';
      ctx.fillText(name.slice(0, 14), 130, 32);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.6, 0.4, 1);
    sprite.position.set(0, 2.25, 0);
    return { sprite, tex };
  }

  private spawnRemotePlayer(peer: LobbyPeer): void {
    const isTeammate = peer.team === this.playerTeam;
    const visualTeam: Team = isTeammate ? 'ally' : 'enemy';
    const accentHex = AGENTS[peer.agentId]?.accentHex;
    const rig = createAgentMesh(peer.peerId, visualTeam, accentHex);

    // Tag all meshes so raycasting identifies remote peer hits cleanly
    rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.remotePeerId = peer.peerId;
        if (!obj.userData.hitbox) obj.userData.hitbox = 'body';
      }
    });

    const { sprite, tex } = this.createNameSprite(peer.name, isTeammate);
    sprite.visible = isTeammate;
    rig.root.add(sprite);
    this.scene.add(rig.root);

    this.remotePlayers.set(peer.peerId, {
      peerId: peer.peerId,
      name: peer.name,
      team: peer.team,
      agentId: peer.agentId,
      rig,
      labelSprite: sprite,
      labelTex: tex,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      tx: 0,
      ty: 0,
      tz: 0,
      tyaw: 0,
      tpitch: 0,
      hp: 100,
      shield: 0,
      alive: true,
      weaponId: 'classic',
      crouch: false,
      walk: false,
      flashed: false,
      walkPhase: 0,
      lastSpotted: -99,
    });
  }

  private clearRemotePlayers(): void {
    for (const rp of this.remotePlayers.values()) {
      this.scene.remove(rp.rig.root);
      if (rp.labelSprite) {
        (rp.labelSprite.material as THREE.SpriteMaterial).dispose();
      }
      if (rp.labelTex) {
        rp.labelTex.dispose();
      }
    }
    this.remotePlayers.clear();
  }

  public handleNetState(pkt: PlayerStatePacket): void {
    const rp = this.remotePlayers.get(pkt.id);
    if (!rp) return;
    rp.tx = pkt.x;
    rp.ty = pkt.y;
    rp.tz = pkt.z;
    rp.tyaw = pkt.yaw;
    rp.tpitch = pkt.pitch;
    rp.hp = pkt.hp;
    rp.shield = pkt.shield;
    rp.alive = pkt.alive;
    rp.weaponId = pkt.weapon;
    rp.crouch = pkt.crouch;
    rp.walk = pkt.walk;
    rp.flashed = pkt.flashed;
    rp.rig.root.visible = pkt.alive;
    rp.rig.blindOrb.visible = pkt.flashed;
  }

  public handleNetEvent(pkt: NetEventPacket): void {
    if (!this.isMultiplayer()) return;

    if (pkt.t === 'shot') {
      const rp = this.remotePlayers.get(pkt.fromId);
      const dist = rp ? Math.hypot(rp.x - this.px, rp.z - this.pz) : 20;
      audio.playGunshot(pkt.weaponId, Math.max(0.08, 1 - dist / 48));
      this.spawnTracer(
        new THREE.Vector3(pkt.sx, pkt.sy, pkt.sz),
        new THREE.Vector3(pkt.ex, pkt.ey, pkt.ez),
        rp && rp.team === this.playerTeam ? 0x38e4ae : 0xff6b6b
      );
      if (rp && rp.team !== this.playerTeam) {
        rp.lastSpotted = performance.now() / 1000;
      }
      return;
    }

    if (pkt.t === 'hit') {
      if (pkt.targetId !== this.netPeerId) return;
      this.damagePlayer(
        pkt.dmg,
        pkt.ax,
        pkt.az,
        pkt.fromName,
        pkt.weaponName,
        pkt.headshot,
        pkt.fromTeam,
        pkt.fromId,
        pkt.wallbang
      );
      return;
    }

    if (pkt.t === 'kill') {
      const victimRp = this.remotePlayers.get(pkt.victimId);
      if (victimRp) {
        victimRp.alive = false;
        victimRp.hp = 0;
        victimRp.rig.root.visible = false;
      }
      if (this.spikeCarrierId === pkt.victimId && this.spikeState === 'carried') {
        this.spikeState = 'dropped';
        this.spikeCarrierId = null;
        if (victimRp) {
          this.spikePos.set(victimRp.x, 0, victimRp.z);
          this.spikeProp.group.position.copy(this.spikePos);
          this.spikeProp.group.visible = true;
        }
      }
      this.addKillfeed(
        pkt.killerName,
        pkt.killerTeam,
        pkt.victimName,
        pkt.victimTeam,
        pkt.weaponName,
        pkt.headshot,
        pkt.wallbang
      );

      if (pkt.killerId === this.netPeerId) {
        this.rewardLocalKill(pkt.headshot);
      }

      if (this.isNetHost) {
        this.checkRoundWinConditions();
      }
      this.emitHud();
      return;
    }

    if (pkt.t === 'ability') {
      if (pkt.kind === 'smoke') {
        this.spawnSmokeZone(pkt.x, pkt.y, pkt.z, pkt.radius, pkt.colorHex, pkt.ttl ?? 11, true);
        audio.playAbility('smoke');
      } else if (pkt.kind === 'fire') {
        this.spawnFirePool(pkt.x, pkt.z, pkt.radius, pkt.colorHex, 48, false, pkt.team, true);
        audio.playAbility('fire');
      } else if (pkt.kind === 'wall') {
        this.spawnFlameWall(pkt.x, pkt.z, pkt.dirX ?? 0, pkt.dirZ ?? -1, pkt.team, true);
        audio.playAbility('fire');
      } else if (pkt.kind === 'flash') {
        this.detonateFlash(pkt.x, pkt.y, pkt.z, true);
      } else if (pkt.kind === 'orbital') {
        this.spawnOrbitalStrike(pkt.x, pkt.z, pkt.team, true);
        audio.playAbility('ult');
      }
      return;
    }

    if (pkt.t === 'spike:plant') {
      this.spikeState = 'planted';
      this.spikeCarrierId = null;
      this.spikePos.set(pkt.x, 0, pkt.z);
      this.spikeProp.group.position.copy(this.spikePos);
      this.spikeProp.group.visible = true;
      this.phase = 'planted';
      this.phaseTimer = 35;
      audio.playSpikePlant();
      this.emitHud();
      return;
    }

    if (pkt.t === 'spike:defuse') {
      audio.playSpikeDefuse();
      if (this.isNetHost) {
        const defTeam: Team = this.netAttackerTeam === 'ally' ? 'enemy' : 'ally';
        this.finishRound(defTeam, 'SPIKE DEFUSED');
      }
      return;
    }

    if (pkt.t === 'spike:drop') {
      this.spikeState = 'dropped';
      this.spikeCarrierId = null;
      this.spikePos.set(pkt.x, 0, pkt.z);
      this.spikeProp.group.position.copy(this.spikePos);
      this.spikeProp.group.visible = true;
      this.emitHud();
      return;
    }

    if (pkt.t === 'spike:pickup') {
      this.spikeState = 'carried';
      this.spikeCarrierId = pkt.byId;
      this.spikeProp.group.visible = false;
      this.emitHud();
      return;
    }

    if (pkt.t === 'round:sync') {
      if (this.isNetHost) return;
      const prevPhase = this.phase;
      this.roundNumber = pkt.roundNumber;
      this.allyScore = pkt.allyScore;
      this.enemyScore = pkt.enemyScore;
      this.netAttackerTeam = pkt.attackerTeam;
      this.playerRole = this.netAttackerTeam === this.playerTeam ? 'attacker' : 'defender';

      if (pkt.resetPlayers) {
        this.setupRound(this.roundNumber === 1 && this.allyScore === 0 && this.enemyScore === 0);
        this.spikeCarrierId = pkt.spikeCarrierId;
        this.phase = pkt.phase;
        this.phaseTimer = pkt.phaseTimer;
        this.updateBarriersVisibility();
      } else {
        this.phase = pkt.phase;
        this.phaseTimer = pkt.phaseTimer;
        if (pkt.spikeCarrierId !== undefined) {
          this.spikeCarrierId = pkt.spikeCarrierId;
        }
        if (prevPhase !== pkt.phase) {
          this.updateBarriersVisibility();
          if (pkt.phase === 'combat') {
            this.buyMenuOpen = false;
          } else if (pkt.phase === 'roundEnd' && pkt.roundWinner) {
            this.roundWinner = pkt.roundWinner;
            this.roundEndReason = pkt.roundEndReason || '';
            const localWon = pkt.roundWinner === this.playerTeam;
            this.credits = Math.min(9000, this.credits + (localWon ? 3000 : 1900));
            audio.playRoundEnd(localWon);
          }
        }
      }

      const winTarget = 4;
      if (
        this.phase === 'roundEnd' &&
        (this.allyScore >= winTarget || this.enemyScore >= winTarget || this.roundNumber >= this.maxRounds) &&
        this.phaseTimer <= 0.1
      ) {
        this.endMatchScreen();
      }
      this.emitHud();
      return;
    }

    if (pkt.t === 'buy:skip') {
      if (this.isNetHost && this.phase === 'buy') {
        this.phaseTimer = Math.min(this.phaseTimer, 0.2);
        this.broadcastRoundSync(false);
      }
    }
  }

  public handleNetPeerDisconnected(peerId: string, newHostId: string | null): void {
    const rp = this.remotePlayers.get(peerId);
    if (rp) {
      this.scene.remove(rp.rig.root);
      rp.labelSprite && (rp.labelSprite.material as THREE.SpriteMaterial).dispose();
      rp.labelTex?.dispose();
      this.remotePlayers.delete(peerId);
    }
    if (newHostId) {
      this.isNetHost = newHostId === this.netPeerId;
    }
    if (this.isMultiplayer() && this.isNetHost && this.screen === 'playing') {
      this.checkRoundWinConditions();
    }
    this.emitHud();
  }

  private broadcastRoundSync(resetPlayers: boolean): void {
    if (!this.isMultiplayer() || !this.isNetHost || !this.netClient) return;
    this.netClient.sendEvent({
      t: 'round:sync',
      evId: this.nextEvId(),
      roundNumber: this.roundNumber,
      allyScore: this.allyScore,
      enemyScore: this.enemyScore,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      attackerTeam: this.netAttackerTeam,
      spikeCarrierId: this.spikeCarrierId,
      resetPlayers,
      roundWinner: this.roundWinner,
      roundEndReason: this.roundEndReason,
    });
  }

  private rewardLocalKill(headshot: boolean): void {
    this.playerKills++;
    this.roundKills++;
    if (headshot) this.totalHeadshots++;
    this.credits = Math.min(9000, this.credits + 200);
    this.ultPoints = Math.min(this.ultRequired, this.ultPoints + 1);
    this.hitmarkerType = 'kill';
    this.hitmarkerTimer = 0.26;
    this.hitstopTimer = 0.038;
    this.screenShake = Math.max(this.screenShake, 0.04);

    const labels = ['', 'KILL', 'DOUBLE KILL', 'TRIPLE KILL', 'QUADRA KILL', 'ACE!'];
    this.killBannerText = labels[Math.min(5, this.roundKills)] || `${this.roundKills} KILLS`;
    this.killBannerTimer = 2.2;
    audio.playKillConfirm(this.roundKills);

    if (this.agentId === 'zephyr') {
      if (this.equippedSlot === 'ult') {
        this.kunaiCount = 5;
      } else {
        this.tailwindKills++;
        if (this.tailwindKills >= 2 && this.abilityCharges.E < 1) {
          this.abilityCharges.E = 1;
          this.tailwindKills = 0;
        }
      }
    }
  }

  private endMatchScreen(): void {
    this.screen = 'matchEnd';
    this.exitPointerLockSafe();
    this.buyMenuOpen = false;
    const stats = loadCareerStats();
    stats.matchesPlayed++;
    const localWon =
      this.playerTeam === 'ally'
        ? this.allyScore > this.enemyScore
        : this.enemyScore > this.allyScore;
    if (localWon) stats.matchesWon++;
    stats.totalKills += this.playerKills;
    stats.totalHeadshots += this.totalHeadshots;
    stats.roundsWon += this.playerTeam === 'ally' ? this.allyScore : this.enemyScore;
    saveCareerStats(stats);
    this.emitHud();
  }

  public returnToTitle(): void {
    this.exitPointerLockSafe();
    this.screen = 'title';
    this.buyMenuOpen = false;
    this.clearRoundEffects();
    this.clearBots();
    this.clearRemotePlayers();
    this.isNetHost = false;
    this.mode = 'tactical';
    this.weaponHolder.visible = false;
    this.emitHud();
  }

  public togglePause(force?: boolean): void {
    if (this.screen !== 'playing' && this.screen !== 'paused') return;
    const nextPaused = force !== undefined ? force : this.screen === 'playing';
    if (nextPaused) {
      this.screen = 'paused';
      this.buyMenuOpen = false;
      this.keys.clear();
      this.mouseDownLeft = false;
      this.exitPointerLockSafe();
    } else {
      this.screen = 'playing';
      this.requestPointerLockSafe();
    }
    this.emitHud();
  }

  public toggleBuyMenu(force?: boolean): void {
    if (this.screen !== 'playing') return;
    if (this.mode !== 'skirmish' && this.phase !== 'buy') return;
    const next = force !== undefined ? force : !this.buyMenuOpen;
    this.buyMenuOpen = next;
    if (next) {
      this.keys.clear();
      this.mouseDownLeft = false;
      this.exitPointerLockSafe();
    } else {
      this.requestPointerLockSafe();
    }
    this.emitHud();
  }

  public setSensitivity(val: number): void {
    this.sensitivity = THREE.MathUtils.clamp(val, 0.0005, 0.006);
  }

  public skipBuyPhase(): void {
    if (this.screen !== 'playing' || this.phase !== 'buy') return;
    if (this.isMultiplayer() && !this.isNetHost) {
      this.netClient?.sendEvent({
        t: 'buy:skip',
        evId: this.nextEvId(),
        fromId: this.netPeerId,
      });
      this.buyMenuOpen = false;
      this.requestPointerLockSafe();
      return;
    }
    this.phaseTimer = 0.1;
    this.buyMenuOpen = false;
    this.requestPointerLockSafe();
  }

  public buyWeapon(weaponId: WeaponId): boolean {
    if (this.screen !== 'playing') return false;
    if (this.mode !== 'skirmish' && this.phase !== 'buy') return false;
    const spec = WEAPONS[weaponId];
    if (!spec || spec.category === 'melee') return false;
    if (this.credits < spec.cost) return false;

    this.credits -= spec.cost;
    if (spec.category === 'sidearm') {
      this.secondaryWeapon = weaponId;
      this.ammoState.secondary = { mag: spec.magSize, reserve: spec.reserveAmmo };
      this.equippedSlot = 'secondary';
    } else {
      this.primaryWeapon = weaponId;
      this.ammoState.primary = { mag: spec.magSize, reserve: spec.reserveAmmo };
      this.equippedSlot = 'primary';
    }
    this.reloading = false;
    this.syncViewModel();
    audio.playBuy();
    this.emitHud();
    return true;
  }

  public buyShield(kind: 'light' | 'heavy'): boolean {
    if (this.screen !== 'playing') return false;
    if (this.mode !== 'skirmish' && this.phase !== 'buy') return false;
    const cost = kind === 'light' ? 400 : 1000;
    const target = kind === 'light' ? 25 : 50;
    if (this.credits < cost || this.shield >= target) return false;
    this.credits -= cost;
    this.shield = target;
    this.maxShield = target;
    audio.playBuy();
    this.emitHud();
    return true;
  }

  public buyAbility(slot: 'C' | 'Q' | 'E'): boolean {
    if (this.screen !== 'playing') return false;
    if (this.mode !== 'skirmish' && this.phase !== 'buy') return false;
    const ab = AGENTS[this.agentId].abilities.find((a) => a.slot === slot);
    if (!ab || this.abilityCharges[slot] >= ab.maxCharges) return false;
    if (this.credits < ab.cost) return false;
    this.credits -= ab.cost;
    this.abilityCharges[slot]++;
    audio.playBuy();
    this.emitHud();
    return true;
  }

  public requestPointerLockSafe(): void {
    try {
      const el = this.renderer.domElement;
      if (el.requestPointerLock) {
        const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {
      // Fallback drag-look stays active if sandbox blocks pointer lock
    }
  }

  private exitPointerLockSafe(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
    } catch {
      // ignore
    }
  }

  private setupRound(isMatchStart: boolean): void {
    this.clearRoundEffects();
    this.clearBots();

    // Alternate Attack/Defend at halftime (Round 4+) in tactical & multiplayer modes
    if (this.mode === 'multiplayer') {
      this.netAttackerTeam = this.roundNumber <= 3 ? 'ally' : 'enemy';
      this.playerRole = this.netAttackerTeam === this.playerTeam ? 'attacker' : 'defender';
    } else if (this.mode === 'tactical') {
      this.playerRole = this.roundNumber <= 3 ? 'attacker' : 'defender';
    } else if (this.mode === 'clutch') {
      this.playerRole = 'attacker';
    } else {
      this.playerRole = 'attacker';
    }

    this.phase = this.mode === 'skirmish' ? 'combat' : 'buy';
    this.phaseTimer = this.mode === 'skirmish' ? 999 : 12;
    this.roundEndReason = '';
    this.roundWinner = null;

    // Reset Player
    this.hp = 100;
    if (isMatchStart) {
      this.shield = 0;
      this.maxShield = 0;
      this.abilityCharges = { C: 0, Q: 0, E: 1 };
    } else {
      // Refill free signature E ability
      this.abilityCharges.E = Math.max(1, this.abilityCharges.E);
    }
    this.abilityCooldowns = { C: 0, Q: 0, E: 0 };
    this.alive = true;
    this.isScoped = false;
    this.isAdsZoomed = false;
    this.isFlashed = 0;
    this.damageFlash = 0;
    this.reloading = false;
    this.recoilAccum = 0;
    this.recoilPitch = 0;
    this.roundKills = 0;
    this.phoenixUltActive = false;
    this.kunaiCount = 0;
    this.tailwindKills = 0;

    if (this.equippedSlot === 'ult') {
      this.equippedSlot = this.primaryWeapon ? 'primary' : 'secondary';
    }

    // Refill mag ammo on new round
    if (this.primaryWeapon) {
      const pSpec = WEAPONS[this.primaryWeapon];
      this.ammoState.primary = { mag: pSpec.magSize, reserve: pSpec.reserveAmmo };
    }
    const sSpec = WEAPONS[this.secondaryWeapon];
    this.ammoState.secondary = { mag: sSpec.magSize, reserve: sSpec.reserveAmmo };

    const playerSpawns = this.playerRole === 'attacker' ? ATTACKER_SPAWNS : DEFENDER_SPAWNS;
    const enemySpawns = this.playerRole === 'attacker' ? DEFENDER_SPAWNS : ATTACKER_SPAWNS;

    let spawnIdx = 0;
    if (this.isMultiplayer()) {
      const teamPeerIds = [
        this.netPeerId,
        ...Array.from(this.remotePlayers.values())
          .filter((rp) => rp.team === this.playerTeam)
          .map((rp) => rp.peerId),
      ].sort();
      spawnIdx = Math.max(0, teamPeerIds.indexOf(this.netPeerId));
    }

    const sp = playerSpawns[spawnIdx % playerSpawns.length];
    this.px = sp.x;
    this.pz = sp.z;
    this.py = 0;
    this.vy = 0;
    this.grounded = true;
    this.yaw = this.playerRole === 'attacker' ? 0 : Math.PI;
    this.pitch = 0;

    this.weaponHolder.visible = true;
    this.syncViewModel();

    // Spike Setup
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.defuseCheckpoint = false;
    this.spikeBeepTimer = 0;

    if (this.mode === 'skirmish') {
      this.spikeState = 'carried';
      this.spikeCarrierId = null;
      this.spikeProp.group.visible = false;
    } else if (this.isMultiplayer()) {
      // Deterministic Spike carrier = first sorted peer ID on attacking team
      const atkPeerIds: string[] = [];
      if (this.playerTeam === this.netAttackerTeam) atkPeerIds.push(this.netPeerId);
      for (const rp of this.remotePlayers.values()) {
        if (rp.team === this.netAttackerTeam) atkPeerIds.push(rp.peerId);
      }
      atkPeerIds.sort();
      this.spikeState = 'carried';
      this.spikeCarrierId = atkPeerIds[0] || null;
      this.spikeProp.group.visible = false;

      // Reset remote player visual states locally until next 20Hz state packet arrives
      for (const rp of this.remotePlayers.values()) {
        rp.alive = true;
        rp.hp = 100;
        rp.flashed = false;
        rp.rig.root.visible = true;
        rp.rig.blindOrb.visible = false;
        const rpRoleSpawns = rp.team === this.netAttackerTeam ? ATTACKER_SPAWNS : DEFENDER_SPAWNS;
        const rpTeamIds = [
          ...(this.playerTeam === rp.team ? [this.netPeerId] : []),
          ...Array.from(this.remotePlayers.values())
            .filter((o) => o.team === rp.team)
            .map((o) => o.peerId),
        ].sort();
        const rIdx = Math.max(0, rpTeamIds.indexOf(rp.peerId));
        const rsp = rpRoleSpawns[rIdx % rpRoleSpawns.length];
        rp.x = rp.tx = rsp.x;
        rp.y = rp.ty = 0;
        rp.z = rp.tz = rsp.z;
        rp.yaw = rp.tyaw = rp.team === this.netAttackerTeam ? 0 : Math.PI;
        rp.rig.root.position.set(rp.x, rp.y, rp.z);
        rp.rig.root.rotation.y = rp.yaw;
      }
    } else if (this.playerRole === 'attacker') {
      this.spikeState = 'carried';
      this.spikeCarrierId = 'player';
      this.spikeProp.group.visible = false;
    } else {
      // Enemy carries Spike
      this.spikeState = 'carried';
      this.spikeCarrierId = 'enemy-0';
      this.spikeProp.group.visible = false;
    }

    // Spawn Bots (single-player modes only; pure PvP in multiplayer keeps peers perfectly in sync)
    if (!this.isMultiplayer()) {
      const allyCount = this.mode === 'tactical' ? 3 : 0;
      const enemyCount = this.mode === 'tactical' ? 4 : this.mode === 'clutch' ? 3 : 4;

      for (let i = 0; i < allyCount; i++) {
        const bsp = playerSpawns[(i + 1) % playerSpawns.length];
        this.spawnBot(`ally-${i}`, BOT_NAMES_ALLY[i], 'ally', bsp.x, bsp.z);
      }

      for (let i = 0; i < enemyCount; i++) {
        const bsp = enemySpawns[i % enemySpawns.length];
        this.spawnBot(`enemy-${i}`, BOT_NAMES_ENEMY[i], 'enemy', bsp.x, bsp.z);
      }
    }

    this.updateBarriersVisibility();
  }

  private spawnBot(id: string, name: string, team: Team, x: number, z: number): void {
    const rig = createAgentMesh(id, team);
    rig.root.position.set(x, 0, z);
    const isAtk = (team === 'ally' && this.playerRole === 'attacker') || (team === 'enemy' && this.playerRole === 'defender');
    const yaw = isAtk ? 0 : Math.PI;
    rig.root.rotation.y = yaw;
    this.scene.add(rig.root);

    const weaponPool: WeaponId[] =
      this.roundNumber === 1
        ? ['classic', 'frenzy', 'ghost', 'bandit', 'sheriff']
        : ['vandal', 'phantom', 'warden', 'bulldog', 'guardian', 'spectre', 'ares'];
    const weaponId = weaponPool[Math.floor(Math.random() * weaponPool.length)];
    const startWp = isAtk ? 'atkSpawn' : 'defCenter';

    this.bots.push({
      id,
      name,
      team,
      rig,
      x,
      y: 0,
      z,
      yaw,
      hp: 100,
      shield: this.roundNumber > 1 ? 25 : 0,
      alive: true,
      weaponId,
      fireCooldown: 0.4 + Math.random() * 0.4,
      blindTimer: 0,
      currentWp: startWp,
      targetWp: startWp,
      repathTimer: 0.2,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1 + Math.random() * 1.5,
      spotTimer: 0,
      lastSpotted: -99,
      walkPhase: Math.random() * 6,
      defuseProgress: 0,
      plantProgress: 0,
      respawnTimer: 0,
    });
  }

  private clearBots(): void {
    for (const bot of this.bots) {
      this.scene.remove(bot.rig.root);
    }
    this.bots = [];
  }

  private clearRoundEffects(): void {
    for (const s of this.smokes) this.scene.remove(s.mesh);
    this.smokes = [];
    for (const f of this.fireZones) this.scene.remove(f.mesh);
    this.fireZones = [];
    for (const w of this.wallZones) this.scene.remove(w.mesh);
    this.wallZones = [];
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const t of this.tracers) this.scene.remove(t.line);
    this.tracers = [];
    for (const o of this.orbitalStrikes) {
      this.scene.remove(o.ringMesh);
      this.scene.remove(o.beamMesh);
    }
    this.orbitalStrikes = [];
    if (this.stimMesh) {
      this.scene.remove(this.stimMesh);
      this.stimMesh = null;
    }
    this.stimPos = null;
  }

  private updateBarriersVisibility(): void {
    const show = this.phase === 'buy' && this.mode !== 'skirmish';
    for (const b of this.mapScene.buyBarriers) {
      b.visible = show;
    }
  }

  private getCurrentWeaponId(): WeaponId {
    if (this.equippedSlot === 'ult' && this.agentId === 'zephyr' && this.kunaiCount > 0) {
      return 'kunai';
    }
    if (this.equippedSlot === 'primary' && this.primaryWeapon) {
      return this.primaryWeapon;
    }
    if (this.equippedSlot === 'secondary') {
      return this.secondaryWeapon;
    }
    return 'knife';
  }

  private syncViewModel(): void {
    const wId = this.getCurrentWeaponId();
    if (this.viewModelWeaponId === wId && this.currentViewModel) return;

    if (this.currentViewModel) {
      this.weaponHolder.remove(this.currentViewModel.group);
    }
    const accentHex = AGENTS[this.agentId].accentHex;
    const vm = createWeaponViewModel(wId, accentHex);
    vm.group.position.set(0.24, -0.22, -0.4);
    this.weaponHolder.add(vm.group);
    this.currentViewModel = vm;
    this.viewModelWeaponId = wId;
  }

  // ==================== INPUT HANDLERS ====================

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.buyMenuOpen) {
        this.toggleBuyMenu(false);
      } else if (this.screen === 'playing' || this.screen === 'paused') {
        this.togglePause();
      }
      return;
    }

    if (this.screen !== 'playing') return;

    if (e.code === 'KeyB') {
      this.toggleBuyMenu();
      return;
    }

    if (e.code === 'Tab') {
      e.preventDefault();
      this.scoreBoardOpen = true;
      this.emitHud();
      return;
    }

    if (this.buyMenuOpen) return;

    this.keys.add(e.code);

    if (!this.alive) return;

    // Weapon slots
    if (e.code === 'Digit1' && this.primaryWeapon) {
      this.switchSlot('primary');
    } else if (e.code === 'Digit2') {
      this.switchSlot('secondary');
    } else if (e.code === 'Digit3') {
      this.switchSlot('melee');
    } else if (e.code === 'KeyR') {
      this.startReload();
    } else if (e.code === 'Space' && this.grounded) {
      this.vy = 6.9;
      this.grounded = false;
    } else if (e.code === 'KeyC') {
      this.useAbility('C');
    } else if (e.code === 'KeyQ') {
      this.useAbility('Q');
    } else if (e.code === 'KeyE') {
      // E defuses or plants if near site/spike and key is held, otherwise triggers signature ability
      if (!this.isNearSpikeInteract()) {
        this.useAbility('E');
      }
    } else if (e.code === 'KeyX') {
      this.useUltimate();
    } else if (e.code === 'KeyF' && this.phase === 'buy') {
      this.skipBuyPhase();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (e.code === 'Tab') {
      this.scoreBoardOpen = false;
      this.emitHud();
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.screen !== 'playing' || this.buyMenuOpen) return;

    if (!this.pointerLocked) {
      this.requestPointerLockSafe();
    }

    if (e.button === 0) {
      this.mouseDownLeft = true;
      this.isMouseDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      if (this.alive) {
        this.tryFire(false);
      }
    } else if (e.button === 2) {
      if (!this.alive) return;
      const wSpec = WEAPONS[this.getCurrentWeaponId()];
      if (wSpec.hasScope) {
        this.isScoped = !this.isScoped;
      } else if (wSpec.adsZoomFov) {
        this.isAdsZoomed = !this.isAdsZoomed;
      } else if (wSpec.burstAlt || wSpec.altTightPellets) {
        this.tryFire(true);
      }
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 0) {
      this.mouseDownLeft = false;
      this.isMouseDragging = false;
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.screen !== 'playing' || this.buyMenuOpen || !this.alive) return;

    let dx = 0;
    let dy = 0;

    if (this.pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.isMouseDragging) {
      dx = e.clientX - this.lastDragX;
      dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    } else {
      return;
    }

    const sensMult = this.isScoped ? 0.42 : this.isAdsZoomed ? 0.68 : 1.0;
    this.yaw -= dx * this.sensitivity * sensMult;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * this.sensitivity * sensMult,
      -Math.PI / 2 + 0.08,
      Math.PI / 2 - 0.08
    );
  }

  private switchSlot(slot: 'primary' | 'secondary' | 'melee' | 'ult'): void {
    if (this.equippedSlot === slot) return;
    this.equippedSlot = slot;
    this.reloading = false;
    this.isScoped = false;
    this.isAdsZoomed = false;
    this.syncViewModel();
  }

  private startReload(): void {
    if (this.reloading) return;
    if (this.equippedSlot !== 'primary' && this.equippedSlot !== 'secondary') return;
    const wId = this.getCurrentWeaponId();
    const spec = WEAPONS[wId];
    const st = this.ammoState[this.equippedSlot];
    if (st.mag >= spec.magSize || st.reserve <= 0) return;

    this.reloading = true;
    const stimBonus = this.isPlayerInStim() ? 0.75 : 1.0;
    this.reloadTimer = spec.reloadTime * stimBonus;
    this.isScoped = false;
    this.isAdsZoomed = false;
    audio.playReload();
  }

  private isPlayerInStim(): boolean {
    if (!this.stimPos) return false;
    const dx = this.px - this.stimPos.x;
    const dz = this.pz - this.stimPos.z;
    return dx * dx + dz * dz <= 25;
  }

  // ==================== WEAPON FIRING ====================

  private tryFire(burstAlt: boolean): void {
    if (this.fireCooldown > 0 || this.reloading || !this.alive) return;
    const wId = this.getCurrentWeaponId();
    const spec = WEAPONS[wId];

    const isAdsBurst = Boolean(this.isAdsZoomed && spec.burstAlt);
    const burstCount = burstAlt || isAdsBurst ? spec.burstAlt || 1 : 1;

    // Check ammo
    let shotsFired = 1;
    if (wId === 'kunai') {
      if (this.kunaiCount <= 0) return;
      this.kunaiCount--;
      if (this.kunaiCount === 0) {
        setTimeout(() => {
          if (this.equippedSlot === 'ult') {
            this.switchSlot(this.primaryWeapon ? 'primary' : 'secondary');
          }
        }, 120);
      }
    } else if (spec.category !== 'melee') {
      const slot = this.equippedSlot as 'primary' | 'secondary';
      const st = this.ammoState[slot];
      if (st.mag <= 0) {
        this.startReload();
        return;
      }
      shotsFired = Math.min(burstCount, st.mag);
      st.mag -= shotsFired;
      if (st.mag === 0 && st.reserve > 0) {
        setTimeout(() => this.startReload(), 160);
      }
    }

    const stimRate = this.isPlayerInStim() ? 1.28 : 1.0;
    this.fireCooldown =
      burstCount > 1 ? 0.36 : 1 / (spec.fireRate * stimRate);
    this.weaponKick = 1.0;
    audio.playGunshot(wId, 1.0);

    // Muzzle flash
    if (wId !== 'knife' && wId !== 'kunai') {
      this.muzzleFlashTimer = 0.05;
      this.muzzleLight.intensity = 3.2;
      this.muzzleFlashMesh.visible = true;
      if (this.currentViewModel) {
        this.currentViewModel.muzzle.getWorldPosition(_v1);
        this.camera.worldToLocal(_v1);
        this.muzzleLight.position.copy(_v1);
        this.muzzleFlashMesh.position.copy(_v1);
      }
    }

    // Melee knife slash
    if (wId === 'knife') {
      this.performHitscanShot(spec.range, 0, spec.damageBody, spec.damageHead, spec.damageLeg, wId);
      return;
    }

    // Calculate spread (movement error + crouch bonus + ADS/scope accuracy)
    const speed = this.getPlayerHorizontalSpeed();
    const isCrouch = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    const crouchMult = isCrouch ? (spec.crouchRecoilBonus ?? 0.55) : 1.0;
    const scopeMult = this.isScoped ? 0.14 : this.isAdsZoomed ? 0.58 : 1.0;
    const airMult = this.grounded ? 1.0 : 2.8;
    const moveFactor = Math.min(1, speed / 5.4);
    const totalSpread =
      wId === 'kunai'
        ? 0
        : (spec.baseSpread * crouchMult * scopeMult +
            spec.moveSpread * moveFactor +
            this.recoilAccum * 0.52 * crouchMult) *
          airMult;

    const pelletsPerShot = spec.pellets || 1;
    const isTightAlt = Boolean(burstAlt && spec.altTightPellets);
    const totalRays = pelletsPerShot * shotsFired;

    for (let i = 0; i < totalRays; i++) {
      const spreadVal = isTightAlt
        ? totalSpread * 0.34
        : burstCount > 1
          ? totalSpread + 0.024
          : totalSpread;
      const rangeVal = isTightAlt ? spec.range * 1.45 : spec.range;
      this.performHitscanShot(rangeVal, spreadVal, spec.damageBody, spec.damageHead, spec.damageLeg, wId);
    }

    this.recoilAccum = Math.min(0.14, this.recoilAccum + spec.recoilPerShot * crouchMult);
    this.recoilPitch = Math.min(0.09, this.recoilPitch + spec.recoilPerShot * 1.15 * crouchMult);
  }

  private isPointInsideWall(x: number, y: number, z: number): boolean {
    for (const box of MAP_WALLS) {
      if (y < box.y || y > box.y + box.h) continue;
      if (x > box.x - box.w / 2 && x < box.x + box.w / 2 && z > box.z - box.d / 2 && z < box.z + box.d / 2) {
        return true;
      }
    }
    return false;
  }

  private performHitscanShot(
    range: number,
    spread: number,
    dmgBody: number,
    dmgHead: number,
    dmgLeg: number,
    weaponId: WeaponId
  ): void {
    const spec = WEAPONS[weaponId];
    const camPos = _v1.set(this.px, this.py + this.eyeHeight, this.pz);
    _euler.set(
      this.pitch + this.recoilPitch + (Math.random() - 0.5) * spread * 2,
      this.yaw + (Math.random() - 0.5) * spread * 2,
      0,
      'YXZ'
    );
    _dir.set(0, 0, -1).applyEuler(_euler).normalize();

    const enemyMeshes: THREE.Object3D[] = [];
    for (const b of this.bots) {
      if (b.alive && b.team !== this.playerTeam) {
        enemyMeshes.push(b.rig.root);
      }
    }
    for (const rp of this.remotePlayers.values()) {
      if (rp.alive && rp.team !== this.playerTeam) {
        enemyMeshes.push(rp.rig.root);
      }
    }

    const raycaster = new THREE.Raycaster(camPos, _dir, 0.05, range);
    const wallHits = raycaster.intersectObjects(this.mapScene.worldColliders, false);
    const firstWallDist = wallHits.length > 0 ? wallHits[0].distance : range;
    const targetHits = raycaster.intersectObjects(enemyMeshes, true);

    let endPoint = _v2.copy(camPos).addScaledVector(_dir, firstWallDist);
    let wallbangMult = 1.0;
    let isWallbang = false;

    const applyTargetHit = (hit: THREE.Intersection<THREE.Object3D>, dmgScale: number, wallbang: boolean) => {
      endPoint.copy(hit.point);
      const hitbox = (hit.object.userData.hitbox as 'head' | 'body' | 'limb') || 'body';
      let dmg = hitbox === 'head' ? dmgHead : hitbox === 'limb' ? dmgLeg : dmgBody;
      if (spec.falloffRange && hit.distance > spec.falloffRange) {
        dmg = Math.round(dmg * 0.88);
      }
      dmg = Math.round(dmg * dmgScale);

      const remotePeerId = hit.object.userData.remotePeerId as string | undefined;
      if (remotePeerId && this.netClient) {
        this.netClient.sendEvent(
          {
            t: 'hit',
            evId: this.nextEvId(),
            fromId: this.netPeerId,
            fromName: this.netPlayerName,
            fromTeam: this.playerTeam,
            targetId: remotePeerId,
            dmg,
            headshot: hitbox === 'head',
            wallbang,
            weaponName: spec.name,
            ax: this.px,
            az: this.pz,
          },
          remotePeerId
        );
        audio.playHitmarker(hitbox === 'head');
        this.hitmarkerType = hitbox === 'head' ? 'head' : 'body';
        this.hitmarkerTimer = 0.22;
        return;
      }

      const botId = hit.object.userData.botId as string | undefined;
      const bot = this.bots.find((b) => b.id === botId);
      if (bot && bot.alive) {
        this.damageBot(bot, dmg, hitbox === 'head', 'YOU', this.playerTeam, spec.name, true, wallbang);
      }
    };

    // Check direct hit before wall
    if (targetHits.length > 0 && targetHits[0].distance < firstWallDist) {
      applyTargetHit(targetHits[0], 1.0, false);
    } else if (wallHits.length > 0 && spec.penetration !== 'low') {
      // Wall Penetration (Wallbang) check for medium/high penetration weapons
      const maxPenDepth = spec.penetration === 'high' ? 3.2 : 1.5;
      let marched = 0.25;
      let exited = false;
      while (marched <= maxPenDepth) {
        const px = wallHits[0].point.x + _dir.x * marched;
        const py = wallHits[0].point.y + _dir.y * marched;
        const pz = wallHits[0].point.z + _dir.z * marched;
        if (!this.isPointInsideWall(px, py, pz) && py > 0.05) {
          exited = true;
          break;
        }
        marched += 0.2;
      }

      if (exited) {
        wallbangMult = Math.max(0.45, 1 - marched / (maxPenDepth * 1.45));
        isWallbang = true;
        const exitOrigin = new THREE.Vector3(
          wallHits[0].point.x + _dir.x * (marched + 0.05),
          wallHits[0].point.y + _dir.y * (marched + 0.05),
          wallHits[0].point.z + _dir.z * (marched + 0.05)
        );
        const remRange = Math.max(1, range - firstWallDist - marched);
        const penRay = new THREE.Raycaster(exitOrigin, _dir, 0.05, remRange);
        const nextWalls = penRay.intersectObjects(this.mapScene.worldColliders, false);
        const nextWallDist = nextWalls.length > 0 ? nextWalls[0].distance : remRange;
        const penHits = penRay.intersectObjects(enemyMeshes, true);

        endPoint.copy(exitOrigin).addScaledVector(_dir, nextWallDist);
        if (penHits.length > 0 && penHits[0].distance < nextWallDist) {
          applyTargetHit(penHits[0], wallbangMult, isWallbang);
        }
      }
    }

    // Spawn Tracer from viewmodel muzzle to hit point & replicate to P2P peers
    if (weaponId !== 'knife') {
      const startPt = _v3.copy(camPos);
      if (this.currentViewModel && !this.isScoped) {
        this.currentViewModel.muzzle.getWorldPosition(startPt);
      }
      this.spawnTracer(startPt, endPoint, weaponId === 'kunai' ? 0x38e4ae : 0xffdf88);

      if (this.isMultiplayer() && this.netClient) {
        this.netClient.sendEvent({
          t: 'shot',
          evId: this.nextEvId(),
          fromId: this.netPeerId,
          weaponId,
          sx: startPt.x,
          sy: startPt.y,
          sz: startPt.z,
          ex: endPoint.x,
          ey: endPoint.y,
          ez: endPoint.z,
        });
      }
    }
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3, colorHex: number): void {
    const geo = new THREE.BufferGeometry().setFromPoints([start.clone(), end.clone()]);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.75 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, ttl: 0.09, maxTtl: 0.09 });
  }

  private damageBot(
    bot: BotEntity,
    rawDmg: number,
    headshot: boolean,
    attackerName: string,
    attackerTeam: Team,
    weaponName: string,
    fromPlayer: boolean,
    wallbang = false
  ): void {
    if (!bot.alive) return;

    let hpDmg = rawDmg;
    if (bot.shield > 0) {
      const absorbed = Math.min(bot.shield, Math.round(rawDmg * 0.66));
      bot.shield -= absorbed;
      hpDmg = rawDmg - absorbed;
    }
    bot.hp -= hpDmg;

    if (fromPlayer) {
      audio.playHitmarker(headshot);
      this.hitmarkerType = bot.hp <= 0 ? 'kill' : headshot ? 'head' : 'body';
      this.hitmarkerTimer = 0.22;
    }

    if (bot.hp <= 0) {
      bot.hp = 0;
      bot.alive = false;
      bot.rig.root.visible = false;
      bot.respawnTimer = this.mode === 'skirmish' ? 2.5 : 0;

      // Drop Spike if bot carried it
      if (this.spikeCarrierId === bot.id && this.spikeState === 'carried') {
        this.spikeState = 'dropped';
        this.spikeCarrierId = null;
        this.spikePos.set(bot.x, 0, bot.z);
        this.spikeProp.group.position.copy(this.spikePos);
        this.spikeProp.group.visible = true;
      }

      this.addKillfeed(attackerName, attackerTeam, bot.name, bot.team, weaponName, headshot, wallbang);

      if (fromPlayer) {
        this.playerKills++;
        this.roundKills++;
        if (headshot) this.totalHeadshots++;
        this.credits = Math.min(9000, this.credits + 200);
        this.ultPoints = Math.min(this.ultRequired, this.ultPoints + 1);
        this.hitstopTimer = 0.038;
        this.screenShake = Math.max(this.screenShake, 0.04);

        const labels = ['', 'KILL', 'DOUBLE KILL', 'TRIPLE KILL', 'QUADRA KILL', 'ACE!'];
        this.killBannerText = labels[Math.min(5, this.roundKills)] || `${this.roundKills} KILLS`;
        this.killBannerTimer = 2.2;
        audio.playKillConfirm(this.roundKills);

        // Agent kill passives
        if (this.agentId === 'zephyr') {
          if (this.equippedSlot === 'ult') {
            this.kunaiCount = 5;
          } else {
            this.tailwindKills++;
            if (this.tailwindKills >= 2 && this.abilityCharges.E < 1) {
              this.abilityCharges.E = 1;
              this.tailwindKills = 0;
            }
          }
        }
      }

      this.checkRoundWinConditions();
    }
  }

  private damagePlayer(
    rawDmg: number,
    attackerX: number,
    attackerZ: number,
    attackerName: string,
    weaponName: string,
    headshot: boolean,
    attackerTeam: Team = 'enemy',
    attackerPeerId?: string,
    wallbang = false
  ): void {
    if (!this.alive || this.phase === 'roundEnd') return;

    let hpDmg = rawDmg;
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, Math.round(rawDmg * 0.66));
      this.shield -= absorbed;
      hpDmg = rawDmg - absorbed;
    }
    this.hp -= hpDmg;
    this.damageFlash = 0.65;
    this.screenShake = Math.max(this.screenShake, 0.07);

    // Compute relative direction angle for directional hit indicator
    const dx = attackerX - this.px;
    const dz = attackerZ - this.pz;
    const worldAngle = Math.atan2(dx, dz);
    this.damageDirectionAngle = worldAngle - this.yaw;
    this.damageDirTimer = 0.9;

    if (this.hp <= 0) {
      // Ember Run It Back Ultimate Save!
      if (this.phoenixUltActive) {
        this.recallPhoenixUlt();
        return;
      }

      this.hp = 0;
      this.alive = false;
      this.isScoped = false;
      this.isAdsZoomed = false;
      this.playerDeaths++;
      this.addKillfeed(
        attackerName,
        attackerTeam,
        this.isMultiplayer() ? this.netPlayerName : 'YOU',
        this.playerTeam,
        weaponName,
        headshot,
        wallbang
      );

      if (this.isLocalPlayerSpikeCarrier() && this.spikeState === 'carried') {
        this.spikeState = 'dropped';
        this.spikeCarrierId = null;
        this.spikePos.set(this.px, 0, this.pz);
        this.spikeProp.group.position.copy(this.spikePos);
        this.spikeProp.group.visible = true;
        if (this.isMultiplayer() && this.netClient) {
          this.netClient.sendEvent({
            t: 'spike:drop',
            evId: this.nextEvId(),
            x: this.px,
            z: this.pz,
          });
        }
      }

      if (this.isMultiplayer() && this.netClient) {
        this.netClient.sendEvent({
          t: 'kill',
          evId: this.nextEvId(),
          killerId: attackerPeerId || '',
          killerName: attackerName,
          killerTeam: attackerTeam,
          victimId: this.netPeerId,
          victimName: this.netPlayerName,
          victimTeam: this.playerTeam,
          weaponName,
          headshot,
          wallbang,
        });
        if (this.isNetHost) {
          this.checkRoundWinConditions();
        }
      } else if (this.mode === 'skirmish') {
        setTimeout(() => {
          if (this.mode === 'skirmish' && this.screen === 'playing') {
            this.hp = 100;
            this.alive = true;
            this.px = 0;
            this.pz = 30;
          }
        }, 1800);
      } else {
        this.checkRoundWinConditions();
      }
    }
  }

  private addKillfeed(
    killerName: string,
    killerTeam: Team,
    victimName: string,
    victimTeam: Team,
    weaponName: string,
    headshot: boolean,
    wallbang = false
  ): void {
    this.killfeed.unshift({
      id: this.nextKillId++,
      killerName,
      killerTeam,
      victimName,
      victimTeam,
      weaponName,
      headshot,
      wallbang,
      timestamp: performance.now(),
    });
    if (this.killfeed.length > 4) this.killfeed.pop();
  }

  // ==================== AGENT ABILITIES ====================

  private useAbility(slot: 'C' | 'Q' | 'E'): void {
    if (this.abilityCharges[slot] <= 0 || this.abilityCooldowns[slot] > 0) return;

    this.abilityCharges[slot]--;
    this.abilityCooldowns[slot] = 0.8;

    const fwdX = -Math.sin(this.yaw) * Math.cos(this.pitch);
    const fwdY = Math.sin(this.pitch);
    const fwdZ = -Math.cos(this.yaw) * Math.cos(this.pitch);

    if (this.agentId === 'zephyr') {
      if (slot === 'Q') {
        // Updraft
        this.vy = 10.4;
        this.grounded = false;
        audio.playAbility('dash');
      } else if (slot === 'E') {
        // Tailwind Dash in movement dir
        let mx = 0;
        let mz = 0;
        if (this.keys.has('KeyW')) mz -= 1;
        if (this.keys.has('KeyS')) mz += 1;
        if (this.keys.has('KeyA')) mx -= 1;
        if (this.keys.has('KeyD')) mx += 1;
        if (mx === 0 && mz === 0) mz = -1;
        const len = Math.hypot(mx, mz) || 1;
        mx /= len;
        mz /= len;
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        this.dashVx = (mx * cos + mz * sin) * 20;
        this.dashVz = (-mx * sin + mz * cos) * 20;
        this.dashTimer = 0.22;
        audio.playAbility('dash');
      } else if (slot === 'C') {
        // Cloudburst Smoke Orb
        this.spawnProjectile('smoke', fwdX * 22, fwdY * 22 + 3.2, fwdZ * 22, 0x38e4ae, 3.6);
        audio.playAbility('smoke');
      }
    } else if (this.agentId === 'ember') {
      if (slot === 'Q') {
        // Curveball Flash
        this.spawnProjectile('flash', fwdX * 24, fwdY * 24 + 2, fwdZ * 24, 0xffd166, 0.5);
        audio.playAbility('dash');
      } else if (slot === 'E') {
        // Hot Hands Molly
        this.spawnProjectile('molly', fwdX * 19, fwdY * 19 + 4.5, fwdZ * 19, 0xff7a38, 3.8);
        audio.playAbility('fire');
      } else if (slot === 'C') {
        // Blaze Firewall
        const wx = -Math.sin(this.yaw);
        const wz = -Math.cos(this.yaw);
        this.spawnFlameWall(this.px + wx * 6, this.pz + wz * 6, wx, wz);
        audio.playAbility('fire');
      }
    } else if (this.agentId === 'aegis') {
      if (slot === 'C') {
        // Stim Beacon
        if (this.stimMesh) this.scene.remove(this.stimMesh);
        this.stimPos = { x: this.px, z: this.pz, ttl: 10 };
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(4.6, 5.0, 32),
          new THREE.MeshBasicMaterial({ color: 0xf5b041, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(this.px, 0.04, this.pz);
        this.scene.add(ring);
        this.stimMesh = ring;
        audio.playAbility('dash');
      } else if (slot === 'Q') {
        // Incendiary
        this.spawnProjectile('molly', fwdX * 21, fwdY * 21 + 4, fwdZ * 21, 0xf5b041, 4.2);
        audio.playAbility('fire');
      } else if (slot === 'E') {
        // Sky Smoke
        this.spawnProjectile('smoke', fwdX * 24, fwdY * 24 + 3.5, fwdZ * 24, 0x7b8ea3, 4.3);
        audio.playAbility('smoke');
      }
    }
  }

  private useUltimate(): void {
    if (this.ultPoints < this.ultRequired) return;
    this.ultPoints = 0;
    audio.playAbility('ult');

    if (this.agentId === 'zephyr') {
      this.kunaiCount = 5;
      this.switchSlot('ult');
    } else if (this.agentId === 'ember') {
      this.phoenixUltActive = true;
      this.phoenixUltTimer = 10;
      this.phoenixAnchor = { x: this.px, y: this.py, z: this.pz, yaw: this.yaw };
    } else if (this.agentId === 'aegis') {
      // Orbital Strike at aimed ground intersection
      const camPos = _v1.set(this.px, this.py + this.eyeHeight, this.pz);
      _euler.set(this.pitch, this.yaw, 0, 'YXZ');
      _dir.set(0, 0, -1).applyEuler(_euler).normalize();
      const rc = new THREE.Raycaster(camPos, _dir, 0.5, 80);
      const hits = rc.intersectObjects(this.mapScene.worldColliders, false);
      const tx = hits.length > 0 ? hits[0].point.x : this.px + _dir.x * 16;
      const tz = hits.length > 0 ? hits[0].point.z : this.pz + _dir.z * 16;
      this.spawnOrbitalStrike(tx, tz);
    }
  }

  private recallPhoenixUlt(): void {
    this.phoenixUltActive = false;
    this.phoenixUltTimer = 0;
    this.px = this.phoenixAnchor.x;
    this.py = this.phoenixAnchor.y;
    this.pz = this.phoenixAnchor.z;
    this.yaw = this.phoenixAnchor.yaw;
    this.hp = 100;
    this.damageFlash = 0;
    audio.playAbility('ult');
  }

  private spawnProjectile(
    kind: 'smoke' | 'flash' | 'molly',
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    radius: number
  ): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 12),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    const sx = this.px;
    const sy = this.py + this.eyeHeight - 0.1;
    const sz = this.pz;
    mesh.position.set(sx, sy, sz);
    this.scene.add(mesh);

    this.projectiles.push({
      kind,
      x: sx,
      y: sy,
      z: sz,
      vx,
      vy,
      vz,
      ttl: kind === 'flash' ? 0.52 : 2.5,
      colorHex,
      radius,
      ownerTeam: this.playerTeam,
      mesh,
    });
  }

  private spawnSmokeZone(
    x: number,
    y: number,
    z: number,
    radius: number,
    colorHex: number,
    ttl: number,
    fromRemote = false
  ): void {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.95,
      metalness: 0.05,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), mat);
    mesh.position.set(x, Math.max(0.8, y + radius * 0.35), z);
    this.scene.add(mesh);
    this.smokes.push({
      x,
      y: mesh.position.y,
      z,
      radius,
      ttl,
      maxTtl: ttl,
      color: `#${colorHex.toString(16).padStart(6, '0')}`,
      mesh,
    });
    if (!fromRemote && this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'ability',
        evId: this.nextEvId(),
        fromId: this.netPeerId,
        team: this.playerTeam,
        kind: 'smoke',
        x,
        y,
        z,
        radius,
        colorHex,
        ttl,
      });
    }
  }

  private spawnFirePool(
    x: number,
    z: number,
    radius: number,
    colorHex: number,
    dps: number,
    healOwner: boolean,
    ownerTeam: Team = this.playerTeam,
    fromRemote = false
  ): void {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 1.05, 0.18, 24),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.68 })
    );
    mesh.position.set(x, 0.09, z);
    this.scene.add(mesh);
    this.fireZones.push({
      x,
      y: 0,
      z,
      radius,
      dps,
      healOwner,
      ownerTeam,
      ttl: 5.5,
      mesh,
    });
    if (!fromRemote && this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'ability',
        evId: this.nextEvId(),
        fromId: this.netPeerId,
        team: this.playerTeam,
        kind: 'fire',
        x,
        y: 0,
        z,
        radius,
        colorHex,
      });
    }
  }

  private spawnFlameWall(
    cx: number,
    cz: number,
    dirX: number,
    dirZ: number,
    ownerTeam: Team = this.playerTeam,
    fromRemote = false
  ): void {
    const len = 10;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 3.2, len),
      new THREE.MeshBasicMaterial({ color: 0xff6b2b, transparent: true, opacity: 0.72 })
    );
    mesh.position.set(cx, 1.6, cz);
    mesh.rotation.y = Math.atan2(dirX, dirZ);
    this.scene.add(mesh);
    this.wallZones.push({ x: cx, z: cz, nx: -dirZ, nz: dirX, length: len, ownerTeam, ttl: 7.0, mesh });
    if (!fromRemote && this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'ability',
        evId: this.nextEvId(),
        fromId: this.netPeerId,
        team: ownerTeam,
        kind: 'wall',
        x: cx,
        y: 0,
        z: cz,
        radius: len,
        colorHex: 0xff6b2b,
        dirX,
        dirZ,
      });
    }
  }

  private spawnOrbitalStrike(
    x: number,
    z: number,
    ownerTeam: Team = this.playerTeam,
    fromRemote = false
  ): void {
    const radius = 4.0;
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.25, radius, 32),
      new THREE.MeshBasicMaterial({ color: 0xf5b041, side: THREE.DoubleSide })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(x, 0.05, z);
    this.scene.add(ringMesh);

    const beamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.85, radius * 0.95, 36, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      })
    );
    beamMesh.position.set(x, 18, z);
    beamMesh.visible = false;
    this.scene.add(beamMesh);

    this.orbitalStrikes.push({
      x,
      z,
      radius,
      delay: 1.0,
      duration: 2.5,
      ownerTeam,
      ringMesh,
      beamMesh,
    });
    if (!fromRemote && this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'ability',
        evId: this.nextEvId(),
        fromId: this.netPeerId,
        team: ownerTeam,
        kind: 'orbital',
        x,
        y: 0,
        z,
        radius,
        colorHex: 0xf5b041,
      });
    }
  }

  private detonateFlash(fx: number, fy: number, fz: number, fromRemote = false): void {
    audio.playAbility('flash');
    if (!fromRemote && this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'ability',
        evId: this.nextEvId(),
        fromId: this.netPeerId,
        team: this.playerTeam,
        kind: 'flash',
        x: fx,
        y: fy,
        z: fz,
        radius: 20,
        colorHex: 0xffd166,
      });
    }
    // Blind bots looking toward flash
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const dx = fx - bot.x;
      const dz = fz - bot.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 22) continue;
      if (this.hasLineOfSight(bot.x, bot.y + 1.6, bot.z, fx, fy, fz)) {
        const lookX = Math.sin(bot.yaw);
        const lookZ = Math.cos(bot.yaw);
        const dot = (dx * lookX + dz * lookZ) / (dist || 1);
        if (dot > 0.25) {
          bot.blindTimer = 2.6;
        }
      }
    }

    // Flash player gently if looking directly at it
    const pdx = fx - this.px;
    const pdz = fz - this.pz;
    const pDist = Math.hypot(pdx, pdz);
    if (pDist < 20 && this.hasLineOfSight(this.px, this.py + this.eyeHeight, this.pz, fx, fy, fz)) {
      const lookX = -Math.sin(this.yaw);
      const lookZ = -Math.cos(this.yaw);
      const dot = (pdx * lookX + pdz * lookZ) / (pDist || 1);
      if (dot > 0.55) {
        this.isFlashed = 1.0;
      }
    }
  }

  // ==================== SPIKE & ROUND LOGIC ====================

  private isInsideSite(x: number, z: number): { inSite: boolean; label: string } {
    if (Math.hypot(x - SITE_A.x, z - SITE_A.z) <= SITE_A.radius) {
      return { inSite: true, label: 'A' };
    }
    if (Math.hypot(x - SITE_B.x, z - SITE_B.z) <= SITE_B.radius) {
      return { inSite: true, label: 'B' };
    }
    return { inSite: false, label: '' };
  }

  private isNearSpikeInteract(): boolean {
    if (!this.alive || this.mode === 'skirmish') return false;
    if (this.playerRole === 'attacker' && this.phase === 'combat' && this.isLocalPlayerSpikeCarrier()) {
      return this.isInsideSite(this.px, this.pz).inSite;
    }
    if (this.playerRole === 'defender' && this.phase === 'planted') {
      return Math.hypot(this.px - this.spikePos.x, this.pz - this.spikePos.z) <= 2.6;
    }
    return false;
  }

  private finishRound(winner: Team, reason: string): void {
    if (this.phase === 'roundEnd') return;
    this.phase = 'roundEnd';
    this.phaseTimer = 3.5;
    this.roundWinner = winner;
    this.roundEndReason = reason;

    if (winner === 'ally') {
      this.allyScore++;
    } else {
      this.enemyScore++;
    }

    const localWon = winner === this.playerTeam;
    this.credits = Math.min(9000, this.credits + (localWon ? 3000 : 1900));

    audio.playRoundEnd(localWon);
    if (this.isMultiplayer() && this.isNetHost) {
      this.broadcastRoundSync(false);
    }
    this.emitHud();
  }

  private checkRoundWinConditions(): void {
    if (this.mode === 'skirmish' || this.phase === 'roundEnd') return;
    if (this.isMultiplayer() && !this.isNetHost) return;

    if (this.isMultiplayer()) {
      let allyTeamAlive = this.playerTeam === 'ally' && this.alive ? 1 : 0;
      let enemyTeamAlive = this.playerTeam === 'enemy' && this.alive ? 1 : 0;
      for (const rp of this.remotePlayers.values()) {
        if (!rp.alive) continue;
        if (rp.team === 'ally') allyTeamAlive++;
        else enemyTeamAlive++;
      }

      const attackersAlive = this.netAttackerTeam === 'ally' ? allyTeamAlive : enemyTeamAlive;
      const defendersAlive = this.netAttackerTeam === 'ally' ? enemyTeamAlive : allyTeamAlive;

      if (defendersAlive === 0) {
        this.finishRound(this.netAttackerTeam, 'DEFENDERS ELIMINATED');
        return;
      }
      if (attackersAlive === 0 && this.phase !== 'planted') {
        const defTeam: Team = this.netAttackerTeam === 'ally' ? 'enemy' : 'ally';
        this.finishRound(defTeam, 'ATTACKERS ELIMINATED');
      }
      return;
    }

    const alliesAlive = (this.alive ? 1 : 0) + this.bots.filter((b) => b.team === 'ally' && b.alive).length;
    const enemiesAlive = this.bots.filter((b) => b.team === 'enemy' && b.alive).length;

    const attackersAlive = this.playerRole === 'attacker' ? alliesAlive : enemiesAlive;
    const defendersAlive = this.playerRole === 'defender' ? alliesAlive : enemiesAlive;

    if (defendersAlive === 0) {
      const winner: Team = this.playerRole === 'attacker' ? 'ally' : 'enemy';
      this.finishRound(winner, 'DEFENDERS ELIMINATED');
      return;
    }

    if (attackersAlive === 0 && this.phase !== 'planted') {
      const winner: Team = this.playerRole === 'defender' ? 'ally' : 'enemy';
      this.finishRound(winner, 'ATTACKERS ELIMINATED');
    }
  }

  private advanceAfterRoundEnd(): void {
    // Check match win (First to 4 in 7-round match, or 3 in clutch)
    const winTarget = this.mode === 'clutch' ? 3 : 4;
    if (this.allyScore >= winTarget || this.enemyScore >= winTarget || this.roundNumber >= this.maxRounds) {
      if (this.isMultiplayer() && this.isNetHost) {
        this.broadcastRoundSync(false);
      }
      this.endMatchScreen();
      return;
    }

    this.roundNumber++;
    this.setupRound(false);
    if (this.isMultiplayer() && this.isNetHost) {
      this.broadcastRoundSync(true);
    }
  }

  // ==================== MAIN TICK LOOP ====================

  private tick(): void {
    if (this.disposed) return;

    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);

    if (this.screen === 'title') {
      this.titleOrbitAngle += dt * 0.16;
      const r = 24;
      this.camera.position.set(
        Math.sin(this.titleOrbitAngle) * r,
        14 + Math.sin(this.titleOrbitAngle * 0.5) * 2,
        Math.cos(this.titleOrbitAngle) * r
      );
      this.camera.lookAt(0, 2, -6);
    } else if (this.screen === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.updatePlaying(dt);
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(() => this.scheduleNextFrame());
    } else {
      this.scheduleNextFrame();
    }
  }

  private updatePlaying(dt: number): void {
    // 1. Round & Phase Timer
    if (this.mode !== 'skirmish') {
      const canDriveRound = !this.isMultiplayer() || this.isNetHost;
      this.phaseTimer -= dt;
      if (this.phase === 'buy' && this.phaseTimer <= 0 && canDriveRound) {
        this.phase = 'combat';
        this.phaseTimer = 85;
        this.buyMenuOpen = false;
        this.updateBarriersVisibility();
        if (this.isMultiplayer()) this.broadcastRoundSync(false);
      } else if (this.phase === 'combat' && this.phaseTimer <= 0 && canDriveRound) {
        const defTeam: Team = this.isMultiplayer()
          ? this.netAttackerTeam === 'ally'
            ? 'enemy'
            : 'ally'
          : this.playerRole === 'defender'
            ? 'ally'
            : 'enemy';
        this.finishRound(defTeam, 'TIME EXPIRED');
      } else if (this.phase === 'planted') {
        // Spike Beeping & Animation
        const progress = 1 - Math.max(0, this.phaseTimer) / 35;
        const beepInterval = THREE.MathUtils.lerp(1.0, 0.16, progress * progress);
        this.spikeBeepTimer -= dt;
        if (this.spikeBeepTimer <= 0) {
          this.spikeBeepTimer = beepInterval;
          audio.playSpikeBeep(progress);
          this.spikeProp.beaconLight.intensity = 4.5;
        } else {
          this.spikeProp.beaconLight.intensity = Math.max(0, this.spikeProp.beaconLight.intensity - dt * 16);
        }
        this.spikeProp.ringOuter.rotation.z += dt * (2 + progress * 8);
        this.spikeProp.ringInner.rotation.z -= dt * (3 + progress * 10);
        this.spikeProp.core.rotation.y += dt * 3;

        if (this.phaseTimer <= 0 && canDriveRound) {
          audio.playSpikeExplode();
          this.screenShake = 0.25;
          const atkTeam: Team = this.isMultiplayer()
            ? this.netAttackerTeam
            : this.playerRole === 'attacker'
              ? 'ally'
              : 'enemy';
          this.finishRound(atkTeam, 'SPIKE DETONATED');
        }
      } else if (this.phase === 'roundEnd' && this.phaseTimer <= 0 && canDriveRound) {
        this.advanceAfterRoundEnd();
        return;
      }

      if (this.isMultiplayer() && this.isNetHost) {
        this.netSyncSendAccum += dt;
        if (this.netSyncSendAccum >= 1.0) {
          this.netSyncSendAccum = 0;
          this.broadcastRoundSync(false);
        }
      }
    }

    // 2. Player Timers & Cooldowns
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.recoilAccum = Math.max(0, this.recoilAccum - dt * 0.24);
    this.recoilPitch = THREE.MathUtils.lerp(this.recoilPitch, 0, 1 - Math.exp(-12 * dt));
    this.weaponKick = Math.max(0, this.weaponKick - dt * 8);
    this.isFlashed = Math.max(0, this.isFlashed - dt * 0.55);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
    this.damageDirTimer = Math.max(0, this.damageDirTimer - dt);
    if (this.damageDirTimer <= 0) this.damageDirectionAngle = null;
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    if (this.hitmarkerTimer <= 0) this.hitmarkerType = 'none';
    this.killBannerTimer = Math.max(0, this.killBannerTimer - dt);
    if (this.killBannerTimer <= 0) this.killBannerText = '';
    this.screenShake = Math.max(0, this.screenShake - dt * 0.3);

    for (const k of ['C', 'Q', 'E'] as const) {
      this.abilityCooldowns[k] = Math.max(0, this.abilityCooldowns[k] - dt);
    }

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleLight.intensity = 0;
        this.muzzleFlashMesh.visible = false;
      }
    }

    if (this.phoenixUltActive) {
      this.phoenixUltTimer -= dt;
      if (this.phoenixUltTimer <= 0) {
        this.recallPhoenixUlt();
      }
    }

    if (this.stimPos) {
      this.stimPos.ttl -= dt;
      if (this.stimPos.ttl <= 0) {
        this.stimPos = null;
        if (this.stimMesh) {
          this.scene.remove(this.stimMesh);
          this.stimMesh = null;
        }
      }
    }

    // 3. Reloading
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const slot = this.equippedSlot as 'primary' | 'secondary';
        const spec = WEAPONS[this.getCurrentWeaponId()];
        const st = this.ammoState[slot];
        const needed = spec.magSize - st.mag;
        const take = Math.min(needed, st.reserve);
        st.mag += take;
        st.reserve -= take;
      }
    }

    // 4. Player Movement & Arrow Look Fallback
    if (this.alive && !this.buyMenuOpen) {
      if (this.keys.has('ArrowLeft')) this.yaw += 2.2 * dt;
      if (this.keys.has('ArrowRight')) this.yaw -= 2.2 * dt;
      if (this.keys.has('ArrowUp')) this.pitch = Math.min(1.4, this.pitch + 1.5 * dt);
      if (this.keys.has('ArrowDown')) this.pitch = Math.max(-1.4, this.pitch - 1.5 * dt);

      this.updatePlayerMovement(dt);
      this.updatePlayerSpikeInteraction(dt);

      // Automatic fire when holding left click
      if (this.mouseDownLeft) {
        const wSpec = WEAPONS[this.getCurrentWeaponId()];
        if (wSpec.automatic) {
          this.tryFire(false);
        }
      }
    }

    // 5. Update Camera FOV & Position & Viewmodel
    const activeSpec = WEAPONS[this.getCurrentWeaponId()];
    const targetFov = this.isScoped
      ? activeSpec.scopeFov ?? 28
      : this.isAdsZoomed
        ? activeSpec.adsZoomFov ?? 62
        : this.dashTimer > 0
          ? 88
          : 78;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-16 * dt));
      this.camera.updateProjectionMatrix();
    }

    const shakeX = (Math.random() - 0.5) * this.screenShake;
    const shakeY = (Math.random() - 0.5) * this.screenShake;
    this.camera.position.set(this.px + shakeX, this.py + this.eyeHeight + shakeY, this.pz);
    this.camera.rotation.set(this.pitch + this.recoilPitch, this.yaw, 0, 'YXZ');

    if (this.currentViewModel) {
      this.weaponHolder.visible = this.alive && !this.isScoped;
      const bobX = Math.sin(this.walkBobPhase) * 0.008;
      const bobY = Math.abs(Math.cos(this.walkBobPhase)) * 0.008;
      const reloadTilt = this.reloading ? -0.45 : 0;
      const kickZ = this.weaponKick * 0.055;
      const kickRot = this.weaponKick * 0.12;
      this.currentViewModel.group.position.set(0.24 + bobX, -0.22 - bobY, -0.4 + kickZ);
      this.currentViewModel.group.rotation.set(kickRot + reloadTilt, 0, 0);
    }

    // 6. Update Ability Effects & Tracers
    this.updateEffects(dt);

    // 7. Update Bots AI & Remote P2P Players
    if (!this.isMultiplayer()) {
      this.updateBots(dt);
    } else {
      this.updateRemotePlayers(dt);
      this.netStateSendAccum += dt;
      if (this.netStateSendAccum >= 0.05 && this.netClient) {
        this.netStateSendAccum = 0;
        this.netClient.sendState({
          x: this.px,
          y: this.py,
          z: this.pz,
          yaw: this.yaw,
          pitch: this.pitch,
          hp: Math.ceil(this.hp),
          shield: Math.ceil(this.shield),
          alive: this.alive,
          weapon: this.getCurrentWeaponId(),
          crouch: this.keys.has('ControlLeft') || this.keys.has('ControlRight'),
          walk: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
          flashed: this.isFlashed > 0.25,
        });
      }
    }

    // 8. Throttled HUD Push (~25 Hz)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.04) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateRemotePlayers(dt: number): void {
    const smooth = 1 - Math.exp(-16 * dt);
    for (const rp of this.remotePlayers.values()) {
      if (!rp.alive) {
        rp.rig.root.visible = false;
        continue;
      }
      const prevX = rp.x;
      const prevZ = rp.z;
      rp.x = THREE.MathUtils.lerp(rp.x, rp.tx, smooth);
      rp.y = THREE.MathUtils.lerp(rp.y, rp.ty, smooth);
      rp.z = THREE.MathUtils.lerp(rp.z, rp.tz, smooth);

      // Shortest angular interpolation for yaw
      let dyaw = rp.tyaw - rp.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      rp.yaw += dyaw * smooth;
      rp.pitch = THREE.MathUtils.lerp(rp.pitch, rp.tpitch, smooth);

      rp.rig.root.position.set(rp.x, rp.y, rp.z);
      // AgentRig faces +Z locally; local player looks toward -Z when yaw=0
      rp.rig.root.rotation.y = rp.yaw + Math.PI;
      rp.rig.root.scale.y = rp.crouch ? 0.72 : 1.0;

      const moved = Math.hypot(rp.x - prevX, rp.z - prevZ) / Math.max(dt, 0.001);
      if (moved > 0.4) {
        rp.walkPhase += dt * Math.min(12, moved * 2.1);
        rp.rig.leftLeg.rotation.x = Math.sin(rp.walkPhase) * 0.45;
        rp.rig.rightLeg.rotation.x = -Math.sin(rp.walkPhase) * 0.45;
      } else {
        rp.rig.leftLeg.rotation.x *= 0.85;
        rp.rig.rightLeg.rotation.x *= 0.85;
      }
    }
  }

  private getPlayerHorizontalSpeed(): number {
    let moveCount = 0;
    if (this.keys.has('KeyW') || this.keys.has('KeyS')) moveCount++;
    if (this.keys.has('KeyA') || this.keys.has('KeyD')) moveCount++;
    if (moveCount === 0) return 0;
    const crouching = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    const walking = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const wMult = WEAPONS[this.getCurrentWeaponId()].moveSpeedMult;
    const base = crouching ? 2.6 : walking ? 3.2 : 5.4;
    return base * wMult;
  }

  private updatePlayerMovement(dt: number): void {
    const crouching = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    const targetEye = crouching ? 1.12 : 1.68;
    this.eyeHeight = THREE.MathUtils.lerp(this.eyeHeight, targetEye, 1 - Math.exp(-14 * dt));

    let vx = 0;
    let vz = 0;

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      vx = this.dashVx;
      vz = this.dashVz;
    } else {
      let mx = 0;
      let mz = 0;
      if (this.keys.has('KeyW')) mz -= 1;
      if (this.keys.has('KeyS')) mz += 1;
      if (this.keys.has('KeyA')) mx -= 1;
      if (this.keys.has('KeyD')) mx += 1;

      if (mx !== 0 || mz !== 0) {
        const len = Math.hypot(mx, mz);
        mx /= len;
        mz /= len;
        const speed = this.getPlayerHorizontalSpeed();
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        vx = (mx * cos + mz * sin) * speed;
        vz = (-mx * sin + mz * cos) * speed;

        if (this.grounded) {
          this.walkBobPhase += dt * speed * 1.9;
          const walking = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || crouching;
          if (!walking) {
            this.footstepTimer -= dt;
            if (this.footstepTimer <= 0) {
              this.footstepTimer = 0.36;
              audio.playFootstep();
            }
          }
        }
      }
    }

    // Move X & resolve collision
    const nextX = this.px + vx * dt;
    if (!this.collidesWorld(nextX, this.py, this.pz, 0.42)) {
      this.px = nextX;
    }

    // Move Z & resolve collision
    const nextZ = this.pz + vz * dt;
    if (!this.collidesWorld(this.px, this.py, nextZ, 0.42)) {
      this.pz = nextZ;
    }

    // Clamp to map bounds
    this.px = THREE.MathUtils.clamp(this.px, MAP_BOUNDS.minX + 0.6, MAP_BOUNDS.maxX - 0.6);
    this.pz = THREE.MathUtils.clamp(this.pz, MAP_BOUNDS.minZ + 0.6, MAP_BOUNDS.maxZ - 0.6);

    // Gravity & Floor/Platform support
    this.vy -= 19.5 * dt;
    this.py += this.vy * dt;

    const supportY = this.getSupportHeight(this.px, this.pz, this.py);
    if (this.py <= supportY) {
      this.py = supportY;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Auto pick up dropped Spike
    if (this.spikeState === 'dropped' && this.playerRole === 'attacker' && this.phase === 'combat') {
      if (Math.hypot(this.px - this.spikePos.x, this.pz - this.spikePos.z) < 1.5) {
        this.spikeState = 'carried';
        this.spikeCarrierId = this.isMultiplayer() ? this.netPeerId : 'player';
        this.spikeProp.group.visible = false;
        audio.playBuy();
        if (this.isMultiplayer() && this.netClient) {
          this.netClient.sendEvent({
            t: 'spike:pickup',
            evId: this.nextEvId(),
            byId: this.netPeerId,
          });
        }
      }
    }
  }

  private getSupportHeight(x: number, z: number, curY: number): number {
    let maxH = 0;

    // Site A Heaven Ramp (x in [-30.1, -26.9], z in [-11.3, -5.1])
    if (x >= -30.2 && x <= -26.8 && z >= -11.4 && z <= -5.0) {
      const t = THREE.MathUtils.clamp((-5.0 - z) / 6.0, 0, 1);
      const rampY = t * 2.2;
      if (curY >= rampY - 0.5) {
        maxH = Math.max(maxH, rampY);
      }
    }

    for (const box of MAP_WALLS) {
      if (!box.climbable) continue;
      const halfW = box.w / 2 + 0.32;
      const halfD = box.d / 2 + 0.32;
      const top = box.y + box.h;
      if (
        x >= box.x - halfW &&
        x <= box.x + halfW &&
        z >= box.z - halfD &&
        z <= box.z + halfD &&
        curY >= top - 0.45
      ) {
        maxH = Math.max(maxH, top);
      }
    }
    return maxH;
  }

  private collidesWorld(x: number, y: number, z: number, radius: number): boolean {
    // Buy Barriers block movement during Buy Phase
    if (this.phase === 'buy' && this.mode !== 'skirmish') {
      if (this.playerRole === 'attacker' && z < 19.6) return true;
      if (this.playerRole === 'defender' && z > -19.6) return true;
    }

    for (const box of MAP_WALLS) {
      const top = box.y + box.h;
      // Ignore boxes we are standing on top of
      if (y >= top - 0.35) continue;
      // Ignore boxes completely above player head
      if (box.y >= y + 1.85) continue;
      // Allow walking up Site A ramp smoothly
      if (box.kind === 'platform' && x >= -30.2 && x <= -26.8 && z >= -11.4 && z <= -5.0 && y > 0.3) {
        continue;
      }

      const halfW = box.w / 2 + radius;
      const halfD = box.d / 2 + radius;
      if (x > box.x - halfW && x < box.x + halfW && z > box.z - halfD && z < box.z + halfD) {
        return true;
      }
    }
    return false;
  }

  private updatePlayerSpikeInteraction(dt: number): void {
    if (this.mode === 'skirmish' || !this.alive) return;

    const holdingUse = this.keys.has('Digit4') || this.keys.has('KeyE');

    // Attacker Plant
    if (this.playerRole === 'attacker' && this.phase === 'combat' && this.isLocalPlayerSpikeCarrier()) {
      const site = this.isInsideSite(this.px, this.pz);
      if (site.inSite && holdingUse && this.grounded) {
        this.plantProgress += dt / 3.2;
        if (this.plantProgress >= 1) {
          this.plantProgress = 0;
          this.completeSpikePlant(this.px, this.pz);
        }
      } else {
        this.plantProgress = 0;
      }
    }

    // Defender Defuse
    if (this.playerRole === 'defender' && this.phase === 'planted') {
      const dist = Math.hypot(this.px - this.spikePos.x, this.pz - this.spikePos.z);
      if (dist <= 2.6 && holdingUse) {
        this.defuseProgress += dt / 4.5;
        if (this.defuseProgress >= 0.5) this.defuseCheckpoint = true;
        if (this.defuseProgress >= 1) {
          this.defuseProgress = 0;
          this.completeSpikeDefuse();
        }
      } else {
        this.defuseProgress = this.defuseCheckpoint ? 0.5 : 0;
      }
    }
  }

  private completeSpikePlant(x: number, z: number): void {
    this.spikeState = 'planted';
    this.spikeCarrierId = null;
    this.spikePos.set(x, 0, z);
    this.spikeProp.group.position.copy(this.spikePos);
    this.spikeProp.group.visible = true;
    this.phase = 'planted';
    this.phaseTimer = 35;
    this.credits = Math.min(9000, this.credits + 300);
    audio.playSpikePlant();
    if (this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'spike:plant',
        evId: this.nextEvId(),
        byId: this.netPeerId,
        x,
        z,
      });
    }
    this.emitHud();
  }

  private completeSpikeDefuse(): void {
    audio.playSpikeDefuse();
    if (this.isMultiplayer() && this.netClient) {
      this.netClient.sendEvent({
        t: 'spike:defuse',
        evId: this.nextEvId(),
        byId: this.netPeerId,
      });
      if (this.isNetHost) {
        const defTeam: Team = this.netAttackerTeam === 'ally' ? 'enemy' : 'ally';
        this.finishRound(defTeam, 'SPIKE DEFUSED');
      }
      return;
    }
    const defTeam: Team = this.playerRole === 'defender' ? 'ally' : 'enemy';
    this.finishRound(defTeam, 'SPIKE DEFUSED');
  }

  // ==================== EFFECTS & TRACERS UPDATE ====================

  private updateEffects(dt: number): void {
    // Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.ttl -= dt;
      if (tr.ttl <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = (tr.ttl / tr.maxTtl) * 0.75;
      }
    }

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.ttl -= dt;
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      const hitGround = p.y <= 0.15;
      const hitWall = this.collidesWorld(p.x, p.y, p.z, 0.16);

      if (p.kind === 'flash' && p.ttl <= 0) {
        this.detonateFlash(p.x, p.y, p.z);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      } else if ((p.kind === 'smoke' || p.kind === 'molly') && (hitGround || hitWall || p.ttl <= 0)) {
        if (p.kind === 'smoke') {
          this.spawnSmokeZone(p.x, Math.max(0, p.y), p.z, p.radius, p.colorHex, 11);
          audio.playAbility('smoke');
        } else {
          this.spawnFirePool(p.x, p.z, p.radius, p.colorHex, 48, this.agentId === 'ember');
          audio.playAbility('fire');
        }
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Smokes
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.ttl -= dt;
      if (s.ttl <= 0) {
        this.scene.remove(s.mesh);
        this.smokes.splice(i, 1);
      } else if (s.ttl < 1.2) {
        (s.mesh.material as THREE.MeshStandardMaterial).opacity = (s.ttl / 1.2) * 0.9;
      }
    }

    // Fire Pools
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const f = this.fireZones[i];
      f.ttl -= dt;
      if (f.ttl <= 0) {
        this.scene.remove(f.mesh);
        this.fireZones.splice(i, 1);
        continue;
      }
      // Heal owner Ember
      if (f.healOwner && this.alive && Math.hypot(this.px - f.x, this.pz - f.z) <= f.radius) {
        this.hp = Math.min(100, this.hp + 15 * dt);
      }
      // Enemy fire burns local player in multiplayer (victim-authoritative)
      if (this.isMultiplayer() && this.alive && f.ownerTeam !== this.playerTeam) {
        if (Math.hypot(this.px - f.x, this.pz - f.z) <= f.radius) {
          this.damagePlayer(f.dps * dt, f.x, f.z, 'Incendiary', 'Incendiary', false, f.ownerTeam);
        }
      }
      // Burn enemy bots
      for (const bot of this.bots) {
        if (!bot.alive || bot.team === f.ownerTeam) continue;
        if (Math.hypot(bot.x - f.x, bot.z - f.z) <= f.radius) {
          this.damageBot(bot, f.dps * dt, false, 'YOU', f.ownerTeam, 'Incendiary', true);
        }
      }
    }

    // Flame Walls
    for (let i = this.wallZones.length - 1; i >= 0; i--) {
      const w = this.wallZones[i];
      w.ttl -= dt;
      if (w.ttl <= 0) {
        this.scene.remove(w.mesh);
        this.wallZones.splice(i, 1);
        continue;
      }
      if (this.isMultiplayer() && this.alive && w.ownerTeam !== this.playerTeam) {
        const dx = this.px - w.x;
        const dz = this.pz - w.z;
        const perp = Math.abs(dx * w.nx + dz * w.nz);
        const along = Math.abs(dx * -w.nz + dz * w.nx);
        if (perp < 1.0 && along < w.length / 2) {
          this.damagePlayer(32 * dt, w.x, w.z, 'Blaze Wall', 'Blaze Wall', false, w.ownerTeam);
        }
      }
      for (const bot of this.bots) {
        if (!bot.alive || bot.team === w.ownerTeam) continue;
        const dx = bot.x - w.x;
        const dz = bot.z - w.z;
        const perp = Math.abs(dx * w.nx + dz * w.nz);
        const along = Math.abs(dx * -w.nz + dz * w.nx);
        if (perp < 1.0 && along < w.length / 2) {
          this.damageBot(bot, 32 * dt, false, 'YOU', w.ownerTeam, 'Blaze Wall', true);
        }
      }
    }

    // Orbital Strikes
    for (let i = this.orbitalStrikes.length - 1; i >= 0; i--) {
      const o = this.orbitalStrikes[i];
      if (o.delay > 0) {
        o.delay -= dt;
        o.ringMesh.scale.setScalar(1 + Math.sin(performance.now() * 0.02) * 0.06);
        if (o.delay <= 0) {
          o.beamMesh.visible = true;
          audio.playSpikeExplode();
        }
      } else {
        o.duration -= dt;
        o.beamMesh.rotation.y += dt * 4;
        if (this.isMultiplayer() && this.alive && o.ownerTeam !== this.playerTeam) {
          if (Math.hypot(this.px - o.x, this.pz - o.z) <= o.radius) {
            this.damagePlayer(190 * dt, o.x, o.z, 'Orbital Strike', 'Orbital Strike', false, o.ownerTeam);
          }
        }
        for (const bot of this.bots) {
          if (!bot.alive || bot.team === o.ownerTeam) continue;
          if (Math.hypot(bot.x - o.x, bot.z - o.z) <= o.radius) {
            this.damageBot(bot, 190 * dt, false, 'YOU', o.ownerTeam, 'Orbital Strike', true);
          }
        }
        if (o.duration <= 0) {
          this.scene.remove(o.ringMesh);
          this.scene.remove(o.beamMesh);
          this.orbitalStrikes.splice(i, 1);
        }
      }
    }
  }

  // ==================== TACTICAL BOT AI ====================

  private hasLineOfSight(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, checkSmokes = false): boolean {
    const origin = _v1.set(x1, y1, z1);
    const target = _v2.set(x2, y2, z2);
    const dist = origin.distanceTo(target);
    if (dist < 0.1) return true;
    _dir.copy(target).sub(origin).divideScalar(dist);

    if (checkSmokes) {
      for (const s of this.smokes) {
        // Point-to-segment distance from smoke center to ray
        const toSmokeX = s.x - x1;
        const toSmokeZ = s.z - z1;
        const proj = THREE.MathUtils.clamp(toSmokeX * _dir.x + toSmokeZ * _dir.z, 0, dist);
        const cx = x1 + _dir.x * proj - s.x;
        const cz = z1 + _dir.z * proj - s.z;
        if (cx * cx + cz * cz <= s.radius * s.radius * 0.85) {
          return false;
        }
      }
    }

    const rc = new THREE.Raycaster(origin, _dir, 0.2, dist - 0.2);
    const hits = rc.intersectObjects(this.mapScene.worldColliders, false);
    return hits.length === 0;
  }

  private updateBots(dt: number): void {
    const now = performance.now() / 1000;

    for (const bot of this.bots) {
      if (!bot.alive) {
        if (this.mode === 'skirmish') {
          bot.respawnTimer -= dt;
          if (bot.respawnTimer <= 0) {
            bot.alive = true;
            bot.hp = 100;
            bot.shield = 25;
            const sp = DEFENDER_SPAWNS[Math.floor(Math.random() * DEFENDER_SPAWNS.length)];
            bot.x = sp.x;
            bot.z = sp.z;
            bot.rig.root.position.set(bot.x, 0, bot.z);
            bot.rig.root.visible = true;
          }
        }
        continue;
      }

      if (bot.blindTimer > 0) {
        bot.blindTimer -= dt;
        bot.rig.blindOrb.visible = true;
        bot.rig.blindOrb.rotation.z += dt * 6;
      } else {
        bot.rig.blindOrb.visible = false;
      }

      if (this.phase === 'buy' && this.mode !== 'skirmish') {
        continue;
      }

      bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
      bot.repathTimer -= dt;
      bot.strafeTimer -= dt;
      if (bot.strafeTimer <= 0) {
        bot.strafeTimer = 0.8 + Math.random() * 1.4;
        bot.strafeDir = -bot.strafeDir;
      }

      // 1. Find nearest visible enemy target
      let targetX = 0;
      let targetY = 1.45;
      let targetZ = 0;
      let targetDist = Infinity;
      let targetKind: 'player' | 'bot' | null = null;
      let targetBot: BotEntity | null = null;

      if (bot.blindTimer <= 0) {
        // Check player
        if (bot.team !== this.playerTeam && this.alive) {
          const d = Math.hypot(this.px - bot.x, this.pz - bot.z);
          if (d < 48 && this.hasLineOfSight(bot.x, 1.55, bot.z, this.px, this.py + 1.45, this.pz, true)) {
            targetDist = d;
            targetX = this.px;
            targetY = this.py + 1.45;
            targetZ = this.pz;
            targetKind = 'player';
          }
        }

        // Check opposing bots
        for (const other of this.bots) {
          if (!other.alive || other.team === bot.team) continue;
          const d = Math.hypot(other.x - bot.x, other.z - bot.z);
          if (d < targetDist && d < 46 && this.hasLineOfSight(bot.x, 1.55, bot.z, other.x, 1.45, other.z, true)) {
            targetDist = d;
            targetX = other.x;
            targetY = 1.45;
            targetZ = other.z;
            targetKind = 'bot';
            targetBot = other;
          }
        }
      }

      // 2. Engage target if visible
      if (targetKind !== null) {
        bot.lastSpotted = now;
        const desiredYaw = Math.atan2(targetX - bot.x, targetZ - bot.z);
        bot.yaw = desiredYaw;
        bot.rig.root.rotation.y = bot.yaw;

        // Tactical strafe while shooting
        if (targetDist > 6) {
          const sx = Math.cos(bot.yaw) * bot.strafeDir * 2.1;
          const sz = -Math.sin(bot.yaw) * bot.strafeDir * 2.1;
          const nx = bot.x + sx * dt;
          const nz = bot.z + sz * dt;
          if (!this.collidesWorld(nx, 0, nz, 0.42)) {
            bot.x = nx;
            bot.z = nz;
          }
        }

        // Fire weapon burst
        if (bot.fireCooldown <= 0) {
          const wSpec = WEAPONS[bot.weaponId];
          bot.fireCooldown = Math.max(0.24, 1 / (wSpec.fireRate * 0.55));
          audio.playGunshot(bot.weaponId, Math.max(0.08, 1 - targetDist / 45));

          // Accuracy decreases with distance & movement
          const hitRoll = Math.random();
          const hitChance = Math.max(0.18, 0.52 - targetDist * 0.008);
          const muzzleOrigin = _v3.set(bot.x, 1.45, bot.z);

          if (hitRoll < hitChance) {
            const isHead = Math.random() < 0.14;
            const dmg = isHead ? Math.min(85, wSpec.damageHead * 0.55) : Math.min(35, wSpec.damageBody * 0.72);
            if (targetKind === 'player') {
              this.damagePlayer(dmg, bot.x, bot.z, bot.name, wSpec.name, isHead);
            } else if (targetBot) {
              this.damageBot(targetBot, dmg, isHead, bot.name, bot.team, wSpec.name, false);
            }
            this.spawnTracer(muzzleOrigin, _v2.set(targetX, targetY, targetZ), bot.team === 'ally' ? 0x38e4ae : 0xff6b6b);
          } else {
            this.spawnTracer(
              muzzleOrigin,
              _v2.set(targetX + (Math.random() - 0.5) * 2.2, targetY + (Math.random() - 0.5) * 1.4, targetZ + (Math.random() - 0.5) * 2.2),
              bot.team === 'ally' ? 0x38e4ae : 0xff6b6b
            );
          }
        }
      } else {
        // 3. Navigate Tactical Waypoints
        const isAtk = (bot.team === 'ally' && this.playerRole === 'attacker') || (bot.team === 'enemy' && this.playerRole === 'defender');

        // Special Spike Actions
        if (isAtk && this.spikeCarrierId === bot.id && this.phase === 'combat') {
          const site = this.isInsideSite(bot.x, bot.z);
          if (site.inSite) {
            bot.plantProgress += dt / 3.2;
            if (bot.plantProgress >= 1) {
              bot.plantProgress = 0;
              this.completeSpikePlant(bot.x, bot.z);
            }
            bot.rig.root.position.set(bot.x, 0, bot.z);
            continue;
          }
        }

        if (!isAtk && this.phase === 'planted') {
          const dSpike = Math.hypot(bot.x - this.spikePos.x, bot.z - this.spikePos.z);
          if (dSpike < 2.3) {
            bot.defuseProgress += dt / 4.8;
            if (bot.defuseProgress >= 1) {
              bot.defuseProgress = 0;
              this.completeSpikeDefuse();
            }
            bot.rig.root.position.set(bot.x, 0, bot.z);
            continue;
          }
        }

        const wp = BOT_WAYPOINTS[bot.targetWp] || BOT_WAYPOINTS.midCenter;
        const dx = wp.x - bot.x;
        const dz = wp.z - bot.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 1.8 || bot.repathTimer <= 0) {
          bot.currentWp = bot.targetWp;
          bot.targetWp = this.pickNextBotWaypoint(bot, isAtk);
          bot.repathTimer = 4.5;
        } else {
          const speed = 3.8;
          const vx = (dx / dist) * speed;
          const vz = (dz / dist) * speed;
          const nx = bot.x + vx * dt;
          const nz = bot.z + vz * dt;
          if (!this.collidesWorld(nx, 0, nz, 0.42)) {
            bot.x = nx;
            bot.z = nz;
          } else {
            bot.targetWp = this.pickNextBotWaypoint(bot, isAtk);
          }
          bot.yaw = Math.atan2(dx, dz);
          bot.rig.root.rotation.y = bot.yaw;
          bot.walkPhase += dt * 9;
        }
      }

      // Animate legs
      bot.rig.leftLeg.rotation.x = Math.sin(bot.walkPhase) * 0.45;
      bot.rig.rightLeg.rotation.x = -Math.sin(bot.walkPhase) * 0.45;
      bot.rig.root.position.set(bot.x, 0, bot.z);
    }
  }

  private pickNextBotWaypoint(bot: BotEntity, isAtk: boolean): string {
    const node = BOT_WAYPOINTS[bot.currentWp] || BOT_WAYPOINTS.midCenter;
    const neighbors = node.neighbors;

    let goalX = 0;
    let goalZ = 0;

    if (this.phase === 'planted') {
      goalX = this.spikePos.x;
      goalZ = this.spikePos.z;
    } else if (isAtk) {
      // Attackers push Site A or B
      const goA = bot.id.endsWith('0') || bot.id.endsWith('2');
      goalX = goA ? SITE_A.x : SITE_B.x;
      goalZ = goA ? SITE_A.z : SITE_B.z;
    } else {
      // Defenders guard Site A, Mid, or Site B
      const idx = parseInt(bot.id.split('-')[1] || '0', 10);
      if (idx % 3 === 0) {
        goalX = SITE_A.x;
        goalZ = SITE_A.z;
      } else if (idx % 3 === 1) {
        goalX = SITE_B.x;
        goalZ = SITE_B.z;
      } else {
        goalX = 0;
        goalZ = -4;
      }
    }

    // Bias toward neighbor closest to goal with slight randomness so bots flank naturally
    let best = neighbors[0];
    let bestScore = Infinity;
    for (const n of neighbors) {
      const w = BOT_WAYPOINTS[n];
      const d = Math.hypot(w.x - goalX, w.z - goalZ) + Math.random() * 7;
      if (d < bestScore) {
        bestScore = d;
        best = n;
      }
    }
    return best;
  }

  // ==================== HUD SNAPSHOT ====================

  private emitHud(): void {
    const wId = this.getCurrentWeaponId();
    const spec = WEAPONS[wId];
    const slot = this.equippedSlot;
    const ammoInMag =
      wId === 'kunai'
        ? this.kunaiCount
        : slot === 'primary' || slot === 'secondary'
          ? this.ammoState[slot].mag
          : 0;
    const ammoReserve =
      slot === 'primary' || slot === 'secondary' ? this.ammoState[slot].reserve : 0;

    const speed = this.getPlayerHorizontalSpeed();
    const spreadNorm =
      wId === 'knife' || wId === 'kunai'
        ? 0
        : Math.min(1, (speed / 5.4) * 0.65 + this.recoilAccum * 5 + (this.grounded ? 0 : 0.6));

    const agentsStatus: AgentAliveStatus[] = [
      {
        id: this.isMultiplayer() ? this.netPeerId : 'player',
        name: this.isMultiplayer() ? this.netPlayerName : 'YOU',
        team: this.playerTeam,
        alive: this.alive,
        hp: Math.ceil(this.hp),
        isPlayer: true,
      },
      ...this.bots.map((b) => ({
        id: b.id,
        name: b.name,
        team: b.team,
        alive: b.alive,
        hp: Math.ceil(b.hp),
      })),
      ...Array.from(this.remotePlayers.values()).map((rp) => ({
        id: rp.peerId,
        name: rp.name,
        team: rp.team,
        alive: rp.alive,
        hp: Math.ceil(rp.hp),
        isRemote: true,
      })),
    ];

    const now = performance.now() / 1000;
    const minimapEntities: MinimapEntity[] = [
      {
        x: this.px,
        z: this.pz,
        yaw: this.yaw,
        team: this.playerTeam,
        alive: this.alive,
        isPlayer: true,
      },
      ...this.bots.map((b) => ({
        x: b.x,
        z: b.z,
        yaw: b.yaw,
        team: b.team,
        alive: b.alive,
        spotted: b.team === this.playerTeam || now - b.lastSpotted < 2.2,
      })),
      ...Array.from(this.remotePlayers.values()).map((rp) => ({
        x: rp.x,
        z: rp.z,
        yaw: rp.yaw,
        team: rp.team,
        alive: rp.alive,
        spotted: rp.team === this.playerTeam || now - rp.lastSpotted < 2.5,
      })),
    ];

    const minimapSmokes: MinimapSmoke[] = this.smokes.map((s) => ({
      x: s.x,
      z: s.z,
      radius: s.radius,
      color: s.color,
    }));

    const canPlant =
      this.mode !== 'skirmish' &&
      this.playerRole === 'attacker' &&
      this.phase === 'combat' &&
      this.isLocalPlayerSpikeCarrier() &&
      this.isInsideSite(this.px, this.pz).inSite;

    const canDefuse =
      this.mode !== 'skirmish' &&
      this.playerRole === 'defender' &&
      this.phase === 'planted' &&
      Math.hypot(this.px - this.spikePos.x, this.pz - this.spikePos.z) <= 2.6;

    let netSummary: HudSnapshot['netSummary'];
    if (this.isMultiplayer() && this.netClient) {
      const ns = this.netClient.getSnapshot();
      const remotes = ns.peers.filter((p) => p.peerId !== ns.selfId);
      netSummary = {
        roomCode: ns.roomCode,
        isHost: ns.isHost,
        signalingOpen: ns.signalingOpen,
        p2pPeers: remotes.filter((p) => p.transport === 'p2p').length,
        relayPeers: remotes.filter((p) => p.transport === 'relay').length,
        doRequestsSent: ns.doRequestsSent,
      };
    }

    const snap: HudSnapshot = {
      screen: this.screen,
      mode: this.mode,
      agentId: this.agentId,
      playerTeam: this.playerTeam,
      playerRole: this.playerRole,
      roundNumber: this.roundNumber,
      maxRounds: this.maxRounds,
      allyScore: this.allyScore,
      enemyScore: this.enemyScore,
      phase: this.phase,
      phaseTimer: Math.max(0, this.phaseTimer),
      roundEndReason: this.roundEndReason,
      roundWinner: this.roundWinner,
      hp: Math.ceil(this.hp),
      shield: Math.ceil(this.shield),
      maxShield: this.maxShield,
      credits: this.credits,
      alive: this.alive,
      isCrouching: this.keys.has('ControlLeft') || this.keys.has('ControlRight'),
      isWalking: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      isScoped: this.isScoped,
      isAdsZoomed: this.isAdsZoomed,
      isFlashed: this.isFlashed,
      inStim: this.isPlayerInStim(),
      phoenixUltActive: this.phoenixUltActive,
      phoenixUltTimer: this.phoenixUltTimer,
      equippedSlot: this.equippedSlot,
      primaryWeapon: this.primaryWeapon,
      secondaryWeapon: this.secondaryWeapon,
      currentWeaponId: wId,
      ammoInMag,
      ammoReserve,
      reloading: this.reloading,
      reloadProgress: this.reloading ? 1 - this.reloadTimer / Math.max(0.1, spec.reloadTime) : 0,
      kunaiCount: this.kunaiCount,
      abilityCharges: { ...this.abilityCharges },
      abilityCooldowns: { ...this.abilityCooldowns },
      ultPoints: this.ultPoints,
      ultRequired: this.ultRequired,
      spikeState: this.spikeState,
      spikeCarrierIsPlayer: this.isLocalPlayerSpikeCarrier(),
      spikePos: this.spikeState === 'carried' ? null : { x: this.spikePos.x, z: this.spikePos.z },
      plantProgress: this.plantProgress,
      defuseProgress: this.defuseProgress,
      canPlant,
      canDefuse,
      crosshairSpread: spreadNorm,
      hitmarkerType: this.hitmarkerType,
      damageDirectionAngle: this.damageDirectionAngle,
      damageFlash: this.damageFlash,
      killBannerCount: this.roundKills,
      killBannerText: this.killBannerText,
      playerKills: this.playerKills,
      playerDeaths: this.playerDeaths,
      playerAssists: this.playerAssists,
      pointerLocked: this.pointerLocked,
      agentsStatus,
      killfeed: [...this.killfeed],
      minimapEntities,
      minimapSmokes,
      playerPos: { x: this.px, z: this.pz, yaw: this.yaw },
      buyMenuOpen: this.buyMenuOpen,
      scoreBoardOpen: this.scoreBoardOpen,
      netSummary,
    };

    this.onHudUpdate(snap);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.exitPointerLockSafe();

    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    this.renderer.domElement.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
    this.renderer.domElement.removeEventListener('contextmenu', this.boundContextMenu);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    window.removeEventListener('blur', this.boundBlur);
    window.removeEventListener('resize', this.boundResize);

    this.clearRoundEffects();
    this.clearBots();
    this.clearRemotePlayers();
    this.mapScene.dispose();
    this.textures.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

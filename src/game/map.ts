import * as THREE from 'three';
import { MAP_WALLS, SITE_A, SITE_B } from './data';
import { ProceduralTextureSet } from './textures';

export interface TacticalMapScene {
  group: THREE.Group;
  buyBarriers: THREE.Mesh[];
  worldColliders: THREE.Mesh[];
  dispose: () => void;
}

export function buildTacticalMap(textures: ProceduralTextureSet): TacticalMapScene {
  const group = new THREE.Group();
  const buyBarriers: THREE.Mesh[] = [];
  const worldColliders: THREE.Mesh[] = [];

  // Extended Outer Ground Desert/Courtyard Plane (extends far beyond arena for natural horizon)
  const outerGroundMat = new THREE.MeshStandardMaterial({
    color: 0xa6947a,
    roughness: 0.92,
    metalness: 0.04,
  });
  const outerGround = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), outerGroundMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.05;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // Arena Playable Floor
  const floorMat = new THREE.MeshStandardMaterial({
    map: textures.floorTex,
    roughness: 0.82,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(66, 78), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  group.add(floor);
  worldColliders.push(floor);

  // Site A & Site B Tactical Ground Decals (polygonOffset prevents z-fighting)
  const makeSiteDisc = (x: number, z: number, radius: number, tex: THREE.CanvasTexture) => {
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, 0.02, z);
    group.add(disc);
  };

  makeSiteDisc(SITE_A.x, SITE_A.z, SITE_A.radius, textures.siteRingTexA);
  makeSiteDisc(SITE_B.x, SITE_B.z, SITE_B.radius, textures.siteRingTexB);

  // Materials for walls, crates, Radianite boxes, platforms
  const wallMat = new THREE.MeshStandardMaterial({
    map: textures.wallTex,
    roughness: 0.86,
    metalness: 0.05,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.crateTex,
    roughness: 0.55,
    metalness: 0.42,
  });
  const radianiteMat = new THREE.MeshStandardMaterial({
    map: textures.radianiteTex,
    roughness: 0.35,
    metalness: 0.65,
    emissive: 0x0e3c30,
    emissiveIntensity: 0.4,
  });
  const trimCapMat = new THREE.MeshStandardMaterial({
    color: 0x3b444f,
    roughness: 0.5,
    metalness: 0.55,
  });

  // Build map architecture & cover
  for (const box of MAP_WALLS) {
    const mat =
      box.kind === 'radianite'
        ? radianiteMat
        : box.kind === 'crate'
          ? crateMat
          : box.kind === 'pillar'
            ? trimCapMat
            : wallMat;

    const geo = new THREE.BoxGeometry(box.w, box.h, box.d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(box.x, box.y + box.h / 2, box.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    worldColliders.push(mesh);

    // Architectural coping cap on walls for primary/secondary silhouette depth
    if (box.kind === 'wall' || box.kind === 'pillar') {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(box.w + 0.25, 0.28, box.d + 0.25),
        trimCapMat
      );
      cap.position.set(box.x, box.y + box.h + 0.14, box.z);
      cap.castShadow = true;
      cap.receiveShadow = true;
      group.add(cap);
    }
  }

  // Site A Heaven Ramp (connects Site A back floor to Heaven platform at x=-28.5, z=-15, h=2.2)
  const rampGeo = new THREE.BoxGeometry(3.2, 0.3, 6.2);
  const rampMesh = new THREE.Mesh(rampGeo, trimCapMat);
  rampMesh.position.set(-28.5, 1.05, -8.2);
  rampMesh.rotation.x = 0.36;
  rampMesh.castShadow = true;
  rampMesh.receiveShadow = true;
  group.add(rampMesh);
  worldColliders.push(rampMesh);

  // Floating Site Holographic Header Signifiers (A & B) high above sites
  const createSiteBeacon = (x: number, z: number, color: number) => {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.16, 4.5, 8),
      trimCapMat
    );
    post.position.set(x, 2.25, z);
    group.add(post);

    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.1,
        roughness: 0.2,
        metalness: 0.5,
      })
    );
    orb.position.set(x, 4.9, z);
    group.add(orb);
  };
  createSiteBeacon(-26, -18, 0xff4655);
  createSiteBeacon(26, -18, 0xff4655);

  // Buy-Phase Translucent Forcefield Barriers (active only during Buy Phase)
  const barrierMat = new THREE.MeshBasicMaterial({
    color: 0x38e4ae,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const barrierConfigs = [
    // Attacker front barriers (Z = 19)
    { x: -19, y: 2.6, z: 19, w: 16, h: 5.2, d: 0.15 },
    { x: 0, y: 2.6, z: 19, w: 18, h: 5.2, d: 0.15 },
    { x: 19, y: 2.6, z: 19, w: 16, h: 5.2, d: 0.15 },
    // Defender front barriers (Z = -19)
    { x: -19, y: 2.6, z: -19, w: 16, h: 5.2, d: 0.15 },
    { x: 0, y: 2.6, z: -19, w: 18, h: 5.2, d: 0.15 },
    { x: 19, y: 2.6, z: -19, w: 16, h: 5.2, d: 0.15 },
  ];

  for (const bc of barrierConfigs) {
    const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bc.w, bc.h, bc.d), barrierMat);
    bMesh.position.set(bc.x, bc.y, bc.z);
    group.add(bMesh);
    buyBarriers.push(bMesh);
  }

  // Outer Horizon Context: Distant Brutalist Towers & Sandstone Cliffs (prevents empty void)
  const vistaTowerMat = new THREE.MeshStandardMaterial({
    color: 0x5c6876,
    roughness: 0.85,
    metalness: 0.15,
  });
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0x8b735b,
    roughness: 0.92,
    metalness: 0.05,
  });

  const vistaPositions = [
    { x: -55, z: -55, w: 16, h: 28, d: 16, mat: vistaTowerMat },
    { x: 58, z: -52, w: 18, h: 34, d: 14, mat: vistaTowerMat },
    { x: -60, z: 48, w: 20, h: 22, d: 18, mat: cliffMat },
    { x: 55, z: 54, w: 22, h: 26, d: 16, mat: cliffMat },
    { x: 0, z: -72, w: 32, h: 24, d: 14, mat: vistaTowerMat },
    { x: -72, z: 0, w: 14, h: 18, d: 44, mat: cliffMat },
    { x: 72, z: 0, w: 14, h: 20, d: 44, mat: cliffMat },
  ];

  for (const vp of vistaPositions) {
    const vMesh = new THREE.Mesh(new THREE.BoxGeometry(vp.w, vp.h, vp.d), vp.mat);
    vMesh.position.set(vp.x, vp.h / 2 - 0.5, vp.z);
    group.add(vMesh);
  }

  return {
    group,
    buyBarriers,
    worldColliders,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}

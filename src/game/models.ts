import * as THREE from 'three';
import { Team, WeaponId } from './types';

export interface AgentRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  bodyMesh: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  muzzlePoint: THREE.Object3D;
  visorMat: THREE.MeshStandardMaterial;
  blindOrb: THREE.Mesh;
}

export function createAgentMesh(botId: string, team: Team, accentColorHex?: number): AgentRig {
  const root = new THREE.Group();

  const teamColor = team === 'ally' ? 0x38e4ae : 0xff4655;
  const armorColor = team === 'ally' ? 0x1e3545 : 0x2d1c24;
  const jacketColor = accentColorHex ?? (team === 'ally' ? 0x284e63 : 0x5c242e);

  const bootMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.75, metalness: 0.2 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x252b34, roughness: 0.85, metalness: 0.08 });
  const armorMat = new THREE.MeshStandardMaterial({ color: armorColor, roughness: 0.45, metalness: 0.55 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.65, metalness: 0.15 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: teamColor,
    emissive: teamColor,
    emissiveIntensity: 0.65,
    roughness: 0.3,
    metalness: 0.4,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd4a98c, roughness: 0.7, metalness: 0.05 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: teamColor,
    emissive: teamColor,
    emissiveIntensity: 1.1,
    roughness: 0.15,
    metalness: 0.8,
  });

  // Legs (pivoted at hip y = 0.88)
  const legGeo = new THREE.BoxGeometry(0.22, 0.84, 0.24);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.15, 0.46, 0);
  leftLeg.castShadow = true;
  leftLeg.userData = { botId, hitbox: 'limb' };
  root.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.15, 0.46, 0);
  rightLeg.castShadow = true;
  rightLeg.userData = { botId, hitbox: 'limb' };
  root.add(rightLeg);

  // Tactical boots
  const bootGeo = new THREE.BoxGeometry(0.24, 0.16, 0.32);
  const leftBoot = new THREE.Mesh(bootGeo, bootMat);
  leftBoot.position.set(0, -0.36, 0.03);
  leftLeg.add(leftBoot);

  const rightBoot = new THREE.Mesh(bootGeo, bootMat);
  rightBoot.position.set(0, -0.36, 0.03);
  rightLeg.add(rightBoot);

  // Armored Torso (y = 0.88 to 1.52)
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.64, 0.3), jacketMat);
  bodyMesh.position.set(0, 1.2, 0);
  bodyMesh.castShadow = true;
  bodyMesh.userData = { botId, hitbox: 'body' };
  root.add(bodyMesh);

  // Tactical Chest Rig Plate
  const vestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.34), armorMat);
  vestPlate.position.set(0, 0.04, 0);
  vestPlate.userData = { botId, hitbox: 'body' };
  bodyMesh.add(vestPlate);

  // Glowing Team Collar / Back Core Trim
  const chestStrip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.36), accentMat);
  chestStrip.position.set(0, 0.18, 0);
  bodyMesh.add(chestStrip);

  // Shoulder Pauldrons & Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.36, 1.42, 0);
  const lPauldron = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.24), accentMat);
  leftArm.add(lPauldron);
  const lSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 0.16), jacketMat);
  lSleeve.position.set(0, -0.24, 0.08);
  lSleeve.rotation.x = -0.5;
  lSleeve.userData = { botId, hitbox: 'limb' };
  leftArm.add(lSleeve);
  root.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.36, 1.42, 0);
  const rPauldron = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.24), accentMat);
  rightArm.add(rPauldron);
  const rSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.52, 0.16), jacketMat);
  rSleeve.position.set(0, -0.18, 0.24);
  rSleeve.rotation.x = -1.25;
  rSleeve.userData = { botId, hitbox: 'limb' };
  rightArm.add(rSleeve);

  // Bot Rifle Prop in Right Hand
  const gunGroup = new THREE.Group();
  gunGroup.position.set(-0.1, -0.24, 0.52);
  const gunReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.55), bootMat);
  gunGroup.add(gunReceiver);
  const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 8), armorMat);
  gunBarrel.rotation.x = Math.PI / 2;
  gunBarrel.position.set(0, 0.02, 0.38);
  gunGroup.add(gunBarrel);
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.02, 0.58);
  gunGroup.add(muzzlePoint);
  rightArm.add(gunGroup);

  root.add(rightArm);

  // Head + Tactical Visor (y = 1.68)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.68, 0);

  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.28), skinMat);
  headMesh.castShadow = true;
  headMesh.userData = { botId, hitbox: 'head' };
  headGroup.add(headMesh);

  // Tactical Helmet Cap
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.15, 0.32), armorMat);
  helmet.position.set(0, 0.1, -0.01);
  helmet.userData = { botId, hitbox: 'head' };
  headGroup.add(helmet);

  // Glowing Visor Strip (clearly indicates facing & headshot hitbox!)
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.06), visorMat);
  visor.position.set(0, 0.03, 0.14);
  visor.userData = { botId, hitbox: 'head' };
  headGroup.add(visor);

  // Blind status halo indicator above head when flashed
  const blindOrb = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.03, 8, 20),
    new THREE.MeshBasicMaterial({ color: 0xfff5aa })
  );
  blindOrb.rotation.x = Math.PI / 2;
  blindOrb.position.set(0, 0.26, 0);
  blindOrb.visible = false;
  headGroup.add(blindOrb);

  root.add(headGroup);

  return {
    root,
    headGroup,
    bodyMesh,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    muzzlePoint,
    visorMat,
    blindOrb,
  };
}

export interface WeaponViewModel {
  group: THREE.Group;
  muzzle: THREE.Object3D;
}

export function createWeaponViewModel(weaponId: WeaponId, accentHex = 0xff4655): WeaponViewModel {
  const group = new THREE.Group();
  const muzzle = new THREE.Object3D();

  const gunmetal = new THREE.MeshStandardMaterial({ color: 0x202730, roughness: 0.38, metalness: 0.78 });
  const darkPolymer = new THREE.MeshStandardMaterial({ color: 0x13171d, roughness: 0.68, metalness: 0.2 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0x9aa6b2, roughness: 0.22, metalness: 0.92 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b442a, roughness: 0.75, metalness: 0.08 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.5,
  });

  if (weaponId === 'knife') {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.14), darkPolymer);
    group.add(handle);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02), gunmetal);
    guard.position.set(0, 0.005, -0.075);
    group.add(guard);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.045, 0.24), chrome);
    blade.position.set(0, 0.01, -0.2);
    group.add(blade);
    const edgeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.01, 0.23), trimMat);
    edgeGlow.position.set(0, 0.032, -0.2);
    group.add(edgeGlow);
    muzzle.position.set(0, 0, -0.32);
    group.add(muzzle);
    return { group, muzzle };
  }

  if (weaponId === 'kunai') {
    const kunaiMat = new THREE.MeshStandardMaterial({
      color: 0x38e4ae,
      emissive: 0x1cb88a,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.85,
    });
    for (let i = 0; i < 3; i++) {
      const k = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.18, 4), kunaiMat);
      blade.rotation.x = -Math.PI / 2;
      k.add(blade);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.004, 6, 12), chrome);
      ring.position.set(0, 0, 0.11);
      k.add(ring);
      k.position.set((i - 1) * 0.07, -0.03 + Math.abs(i - 1) * -0.02, -0.05);
      k.rotation.z = (i - 1) * -0.2;
      group.add(k);
    }
    muzzle.position.set(0, 0, -0.25);
    group.add(muzzle);
    return { group, muzzle };
  }

  // Sidearms: classic, shorty, frenzy, ghost, bandit, sheriff
  if (
    weaponId === 'classic' ||
    weaponId === 'shorty' ||
    weaponId === 'frenzy' ||
    weaponId === 'ghost' ||
    weaponId === 'bandit' ||
    weaponId === 'sheriff'
  ) {
    const isSheriff = weaponId === 'sheriff';
    const isShorty = weaponId === 'shorty';
    const isSilenced = weaponId === 'ghost' || weaponId === 'bandit';
    const isFrenzy = weaponId === 'frenzy';

    if (isShorty) {
      // Twin-barrel sawed-off shotgun pistol
      const stockGrip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.09, 0.11), woodMat);
      stockGrip.position.set(0, -0.025, 0.03);
      stockGrip.rotation.x = 0.35;
      group.add(stockGrip);
      const breech = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.048, 0.1), gunmetal);
      breech.position.set(0, 0.025, -0.03);
      group.add(breech);
      for (const offsetX of [-0.014, 0.014]) {
        const br = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.22, 10), chrome);
        br.rotation.x = Math.PI / 2;
        br.position.set(offsetX, 0.032, -0.16);
        group.add(br);
      }
      muzzle.position.set(0, 0.032, -0.28);
      group.add(muzzle);
      return { group, muzzle };
    }

    const slideLen = isSheriff ? 0.28 : isSilenced ? 0.22 : isFrenzy ? 0.23 : 0.2;
    const slide = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.05, slideLen),
      isSheriff ? chrome : gunmetal
    );
    slide.position.set(0, 0.035, -0.05);
    group.add(slide);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.11, 0.055), darkPolymer);
    grip.position.set(0, -0.035, 0.02);
    grip.rotation.x = 0.25;
    group.add(grip);

    if (isFrenzy) {
      const extMag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.04), trimMat);
      extMag.position.set(0, -0.05, -0.08);
      group.add(extMag);
    }

    if (isSheriff) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.065, 8), gunmetal);
      cyl.rotation.x = Math.PI / 2;
      cyl.position.set(0, 0.02, -0.03);
      group.add(cyl);
    }

    if (isSilenced) {
      const supLen = weaponId === 'bandit' ? 0.14 : 0.17;
      const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, supLen, 10), darkPolymer);
      sup.rotation.x = Math.PI / 2;
      sup.position.set(0, 0.036, -0.05 - slideLen / 2 - supLen / 2);
      group.add(sup);
    }

    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.012, 0.015), trimMat);
    sight.position.set(0, 0.066, -0.05 - slideLen / 2 + 0.02);
    group.add(sight);

    muzzle.position.set(0, 0.035, isSilenced ? -0.34 : -0.2);
    group.add(muzzle);
    return { group, muzzle };
  }

  // Primary weapons: SMGs, Shotguns, Rifles, Snipers, Heavy LMGs
  const isSniper = weaponId === 'marshal' || weaponId === 'outlaw' || weaponId === 'operator';
  const isHeavy = weaponId === 'ares' || weaponId === 'odin';
  const isShotgun = weaponId === 'bucky' || weaponId === 'judge';
  const isSmg = weaponId === 'stinger' || weaponId === 'spectre';
  const isSilenced = weaponId === 'phantom' || weaponId === 'spectre';
  const isBullpup = weaponId === 'bulldog';
  const isOutlaw = weaponId === 'outlaw';

  const bodyLen = isSniper ? 0.52 : isHeavy ? 0.54 : isSmg ? 0.32 : 0.44;
  const receiverMat = isHeavy ? chrome : gunmetal;

  const receiver = new THREE.Mesh(
    new THREE.BoxGeometry(isHeavy ? 0.075 : 0.056, isHeavy ? 0.1 : 0.085, bodyLen),
    receiverMat
  );
  receiver.position.set(0, 0.01, -0.12);
  group.add(receiver);

  const stock = new THREE.Mesh(
    new THREE.BoxGeometry(0.045, 0.095, 0.2),
    weaponId === 'marshal' ? woodMat : darkPolymer
  );
  stock.position.set(0, -0.005, 0.16);
  group.add(stock);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.11, 0.05), darkPolymer);
  grip.position.set(0, -0.075, isBullpup ? -0.06 : 0.02);
  grip.rotation.x = 0.28;
  group.add(grip);

  // Magazine / Drum / Box Mag
  if (weaponId === 'judge') {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.08, 12), darkPolymer);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, -0.06, -0.14);
    group.add(drum);
  } else if (isHeavy) {
    const boxMag = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.12, weaponId === 'odin' ? 0.16 : 0.11),
      darkPolymer
    );
    boxMag.position.set(0, -0.085, -0.14);
    group.add(boxMag);
  } else if (!isShotgun) {
    const mag = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, weaponId === 'guardian' ? 0.1 : 0.14, 0.055),
      darkPolymer
    );
    mag.position.set(0, -0.09, isBullpup ? 0.06 : -0.12);
    mag.rotation.x = -0.18;
    group.add(mag);
  }

  // Barrel(s)
  const barrelLen = isSniper ? 0.52 : isShotgun ? 0.34 : isHeavy ? 0.42 : 0.28;
  if (isOutlaw) {
    for (const ox of [-0.015, 0.015]) {
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, barrelLen, 10), chrome);
      br.rotation.x = Math.PI / 2;
      br.position.set(ox, 0.025, -0.12 - bodyLen / 2 - barrelLen / 2 + 0.04);
      group.add(br);
    }
  } else {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, barrelLen, 10), chrome);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.025, -0.12 - bodyLen / 2 - barrelLen / 2 + 0.04);
    group.add(barrel);
  }

  if (weaponId === 'bucky') {
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.048, 0.16), woodMat);
    pump.position.set(0, -0.02, -0.35);
    group.add(pump);
  }

  if (isSilenced) {
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.2, 12), darkPolymer);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.025, -0.12 - bodyLen / 2 - barrelLen + 0.02);
    group.add(suppressor);
  }

  // Accent tactical rail strip
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, bodyLen * 0.72), trimMat);
  rail.position.set(0, isHeavy ? 0.068 : 0.058, -0.12);
  group.add(rail);

  if (isSniper) {
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.26, 12), darkPolymer);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.088, -0.1);
    group.add(scopeTube);
    const scopeLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.01, 12),
      new THREE.MeshBasicMaterial({ color: weaponId === 'outlaw' ? 0xf5b041 : 0xff4655 })
    );
    scopeLens.rotation.x = Math.PI / 2;
    scopeLens.position.set(0, 0.088, -0.23);
    group.add(scopeLens);
  } else {
    const holoFrame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.032, 0.05), darkPolymer);
    holoFrame.position.set(0, isHeavy ? 0.085 : 0.075, -0.06);
    group.add(holoFrame);
    const holoDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.004, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0x38e4ae })
    );
    holoDot.position.set(0, isHeavy ? 0.088 : 0.078, -0.06);
    group.add(holoDot);
  }

  muzzle.position.set(0, 0.025, -0.12 - bodyLen / 2 - barrelLen - (isSilenced ? 0.08 : 0));
  group.add(muzzle);

  return { group, muzzle };
}

export interface SpikeProp {
  group: THREE.Group;
  core: THREE.Mesh;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  beaconLight: THREE.PointLight;
}

export function createSpikeModel(): SpikeProp {
  const group = new THREE.Group();

  const shellMat = new THREE.MeshStandardMaterial({ color: 0x1d2530, roughness: 0.35, metalness: 0.8 });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x38e4ae,
    emissive: 0x38e4ae,
    emissiveIntensity: 1.4,
    roughness: 0.15,
    metalness: 0.3,
  });

  // Base tripod feet
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.12, 6), shellMat);
  base.position.y = 0.06;
  base.castShadow = true;
  group.add(base);

  // 3 Vertical Prongs
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const prong = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 0.12), shellMat);
    prong.position.set(Math.cos(angle) * 0.18, 0.34, Math.sin(angle) * 0.18);
    prong.rotation.y = -angle;
    prong.castShadow = true;
    group.add(prong);
  }

  // Central Radianite Core
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), coreMat);
  core.position.y = 0.36;
  group.add(core);

  // Animated rings when planted
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff4655, transparent: true, opacity: 0.85 });
  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.018, 8, 24), ringMat);
  ringOuter.rotation.x = Math.PI / 2;
  ringOuter.position.y = 0.48;
  group.add(ringOuter);

  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.014, 8, 20), ringMat);
  ringInner.rotation.x = Math.PI / 2;
  ringInner.position.y = 0.62;
  group.add(ringInner);

  const beaconLight = new THREE.PointLight(0xff4655, 0, 8, 2);
  beaconLight.position.y = 0.6;
  group.add(beaconLight);

  return { group, core, ringOuter, ringInner, beaconLight };
}

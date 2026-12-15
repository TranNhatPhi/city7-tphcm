import * as THREE from "three";

export type VehicleId = "motorbike" | "supercar" | "vinfast" | "police";

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  shortName: string;
  plate: string;
  badgeColor: string;
  maxSpeedMs: number;
  nitroMultiplier: number;
  accel: number;
  turnRate: number;
  collisionRadius: number;
  camBack: number;
  camUp: number;
  camLookAhead: number;
}

// All vehicle names, liveries & "NV-" plates are fictional simulation designs complying
// with Vietnam Intellectual Property Law & Official Insignia regulations (no real trademarks/official plates).
export const SAIGON_VEHICLE_SPECS: Record<VehicleId, VehicleSpec> = {
  motorbike: {
    id: "motorbike",
    name: "Xe Máy Sài Gòn 150",
    shortName: "Xe Máy",
    plate: "NV-59D 868.88",
    badgeColor: "#f43f5e",
    maxSpeedMs: 24.5, // ~88 km/h (urban limit 50-60 km/h per VN Road Traffic Law)
    nitroMultiplier: 1.35,
    accel: 17.5,
    turnRate: 2.55,
    collisionRadius: 0.9,
    camBack: 7.4,
    camUp: 3.35,
    camLookAhead: 10.5,
  },
  supercar: {
    id: "supercar",
    name: "Saigon Turismo R",
    shortName: "Siêu Xe",
    plate: "NV-51S 999.99",
    badgeColor: "#6366f1",
    maxSpeedMs: 56.0, // ~202 km/h (simulation sandbox; urban limit 60 km/h enforced by GPLX tracker)
    nitroMultiplier: 1.32,
    accel: 32.0,
    turnRate: 2.15,
    collisionRadius: 1.45,
    camBack: 8.8,
    camUp: 3.15,
    camLookAhead: 15.0,
  },
  vinfast: {
    id: "vinfast",
    name: "Saigon Lux GT",
    shortName: "Saigon GT",
    plate: "NV-51K 688.88",
    badgeColor: "#ef4444",
    maxSpeedMs: 46.5, // ~167 km/h
    nitroMultiplier: 1.28,
    accel: 24.5,
    turnRate: 2.05,
    collisionRadius: 1.45,
    camBack: 8.9,
    camUp: 3.35,
    camLookAhead: 14.0,
  },
  police: {
    id: "police",
    name: "Tuần Tra Mô Phỏng",
    shortName: "Tuần Tra",
    plate: "NV-51P 001.13",
    badgeColor: "#0ea5e9",
    maxSpeedMs: 50.5, // ~182 km/h
    nitroMultiplier: 1.3,
    accel: 27.5,
    turnRate: 2.2,
    collisionRadius: 1.45,
    camBack: 8.9,
    camUp: 3.45,
    camLookAhead: 14.5,
  },
};

export interface SaigonCarRig {
  root: THREE.Group;
  headlight: THREE.PointLight;
  setActiveCar: (vehicleId: VehicleId) => void;
  updateAnimation: (
    vehicleId: VehicleId,
    speedMs: number,
    steer: number,
    braking: boolean,
    nitroActive: boolean,
    nightFactor: number,
    rainIntensity: number,
    dt: number,
    timeSec: number
  ) => void;
}

interface WheelAssembly {
  steerGroup: THREE.Group;
  spinGroup: THREE.Group;
}

interface CarInstance {
  group: THREE.Group;
  frontWheels: WheelAssembly[];
  rearWheels: WheelAssembly[];
  flames: THREE.Mesh[];
  brakeLights: THREE.MeshBasicMaterial[];
  underglowLight?: THREE.PointLight;
  sirenRedMat?: THREE.MeshBasicMaterial;
  sirenBlueMat?: THREE.MeshBasicMaterial;
  sirenLight?: THREE.PointLight;
}

function makeSportWheel(radius: number, width: number, caliperColor: number): WheelAssembly {
  const steerGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  steerGroup.add(spinGroup);

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.2, metalness: 0.9 });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: caliperColor,
    roughness: 0.35,
    metalness: 0.4,
  });

  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 18),
    tireMat
  );
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  spinGroup.add(tire);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, width + 0.015, 14),
    rimMat
  );
  hub.rotation.z = Math.PI / 2;
  spinGroup.add(hub);

  // 5-spoke spinning alloy blades
  for (let s = 0; s < 5; s++) {
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.03, radius * 1.18, 0.055),
      rimMat
    );
    spoke.rotation.x = (s * Math.PI) / 5;
    spinGroup.add(spoke);
  }

  // Stationary brake caliper inside steerGroup (doesn't spin with rim!)
  const caliper = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.6, radius * 0.48, radius * 0.35),
    caliperMat
  );
  caliper.position.set(0, 0, -radius * 0.28);
  steerGroup.add(caliper);

  return { steerGroup, spinGroup };
}

function makeNitroFlame(): THREE.Mesh {
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.78, 8),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
    })
  );
  flame.rotation.x = -Math.PI / 2; // Point backwards along -Z
  flame.visible = false;
  return flame;
}

/**
 * 1. GTA 5 Grotti Turismo R-inspired Hypercar ("Saigon Turismo R")
 */
function buildSupercar(): CarInstance {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x2a3990, // Metallic Midnight Indigo-Cobalt (Turismo R signature!)
    roughness: 0.16,
    metalness: 0.78,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.42,
    metalness: 0.55,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x090f1d,
    roughness: 0.08,
    metalness: 0.92,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.15,
    metalness: 0.95,
  });
  const ledWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff });
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const neonMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  // Wide carbon undertray + front aero splitter + rear diffuser
  const undertray = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.14, 4.65), carbonMat);
  undertray.position.set(0, 0.24, 0);
  group.add(undertray);

  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.07, 0.52), carbonMat);
  frontSplitter.position.set(0, 0.2, 2.24);
  group.add(frontSplitter);

  // Low aerodynamic main wedge chassis
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.46, 4.2), bodyMat);
  mainBody.position.set(0, 0.52, -0.05);
  mainBody.castShadow = true;
  group.add(mainBody);

  // Sloping sculpted front nose / hood
  const frontNose = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.3, 1.35), bodyMat);
  frontNose.position.set(0, 0.45, 1.72);
  frontNose.rotation.x = 0.14;
  frontNose.castShadow = true;
  group.add(frontNose);

  // Sculpted front & rear fender haunches
  for (const side of [-1, 1]) {
    const frontFender = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.4), bodyMat);
    frontFender.position.set(side * 0.85, 0.58, 1.3);
    frontFender.castShadow = true;
    group.add(frontFender);

    const rearHaunch = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.42, 1.85), bodyMat);
    rearHaunch.position.set(side * 0.86, 0.65, -1.1);
    rearHaunch.castShadow = true;
    group.add(rearHaunch);

    // Carbon side air intake blades
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 1.1), carbonMat);
    intake.position.set(side * 1.01, 0.52, -0.35);
    group.add(intake);

    // Twin vertical Turismo R angel-eye LED headlights
    const ledTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.14), ledWhiteMat);
    ledTop.position.set(side * 0.78, 0.62, 2.16);
    const ledBot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.14), ledWhiteMat);
    ledBot.position.set(side * 0.84, 0.52, 2.24);
    group.add(ledTop, ledBot);

    // Side neon underglow strips
    const neonSide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 3.2), neonMat);
    neonSide.position.set(side * 0.98, 0.16, 0);
    group.add(neonSide);
  }

  // Teardrop smoked glass cockpit canopy + mid-engine louvers
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.4, 1.05), glassMat);
  windshield.position.set(0, 0.84, 0.55);
  windshield.rotation.x = 0.48;
  group.add(windshield);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.28, 1.25), glassMat);
  roof.position.set(0, 0.99, -0.15);
  roof.castShadow = true;
  group.add(roof);

  const engineBay = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.24, 1.38), carbonMat);
  engineBay.position.set(0, 0.84, -1.28);
  engineBay.rotation.x = -0.16;
  group.add(engineBay);

  // Glowing V12 red valve-cover accent visible through rear glass
  const v12Glow = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.06, 0.85),
    new THREE.MeshBasicMaterial({ color: 0xdc2626 })
  );
  v12Glow.position.set(0, 0.92, -1.18);
  v12Glow.rotation.x = -0.16;
  group.add(v12Glow);

  // Full-width LED Crimson Taillight Bar + Rear Diffuser Fins
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.1, 0.12), brakeMat);
  tailBar.position.set(0, 0.72, -2.14);
  group.add(tailBar);

  for (let f = -2; f <= 2; f++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.26), carbonMat);
    fin.position.set(f * 0.34, 0.3, -2.26);
    group.add(fin);
  }

  // High-mounted Carbon GT Rear Wing + Endplates
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.07, 0.36), carbonMat);
  wingBlade.position.set(0, 1.22, -2.02);
  wingBlade.rotation.x = 0.08;
  wingBlade.castShadow = true;
  group.add(wingBlade);

  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.2), carbonMat);
    pylon.position.set(side * 0.52, 0.98, -1.96);
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.42), bodyMat);
    endplate.position.set(side * 1.03, 1.22, -2.02);
    group.add(pylon, endplate);
  }

  // Quad chrome exhausts + twin Nitro flames
  const flames: THREE.Mesh[] = [];
  for (const ex of [-0.42, -0.26, 0.26, 0.42]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.24, 8), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, 0.35, -2.28);
    group.add(pipe);
  }
  for (const fx of [-0.34, 0.34]) {
    const flame = makeNitroFlame();
    flame.position.set(fx, 0.35, -2.72);
    group.add(flame);
    flames.push(flame);
  }

  // Neon underglow point light
  const underglowLight = new THREE.PointLight(0x38bdf8, 4.5, 11, 2);
  underglowLight.position.set(0, 0.28, 0);
  group.add(underglowLight);

  // 4 wide hypercar wheels (red Brembo calipers)
  const frontWheels: WheelAssembly[] = [];
  const rearWheels: WheelAssembly[] = [];
  for (const side of [-1, 1]) {
    const fw = makeSportWheel(0.36, 0.28, 0xef4444);
    fw.steerGroup.position.set(side * 0.98, 0.36, 1.44);
    group.add(fw.steerGroup);
    frontWheels.push(fw);

    const rw = makeSportWheel(0.38, 0.34, 0xef4444);
    rw.steerGroup.position.set(side * 1.0, 0.38, -1.36);
    group.add(rw.steerGroup);
    rearWheels.push(rw);
  }

  return {
    group,
    frontWheels,
    rearWheels,
    flames,
    brakeLights: [brakeMat],
    underglowLight,
  };
}

/**
 * 2. Vietnamese Executive Sport Sedan ("VinFast VF-Lux GT") with iconic front & rear V-wing LEDs!
 */
function buildVinFastSedan(): CarInstance {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xa81824, // Glossy metallic Crimson Red (iconic VinFast Lux / VF red!)
    roughness: 0.18,
    metalness: 0.72,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.45,
    metalness: 0.4,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0c1424,
    roughness: 0.08,
    metalness: 0.9,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.14,
    metalness: 0.95,
  });
  const frontVMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const rearVMat = new THREE.MeshBasicMaterial({ color: 0xff2a3c });

  // Lower rocker trim + front grille
  const rocker = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.16, 4.78), trimMat);
  rocker.position.set(0, 0.28, 0);
  group.add(rocker);

  // Main long executive fastback body
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.56, 4.76), bodyMat);
  lowerBody.position.set(0, 0.62, 0);
  lowerBody.castShadow = true;
  group.add(lowerBody);

  // Long sculpted hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 1.7), bodyMat);
  hood.position.set(0, 0.92, 1.48);
  hood.rotation.x = 0.04;
  group.add(hood);

  // Fastback cabin with tinted windows & chrome roof rails
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.52, 2.25), glassMat);
  cabin.position.set(0, 1.15, -0.22);
  cabin.castShadow = true;
  group.add(cabin);

  const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.09, 1.65), bodyMat);
  roofPanel.position.set(0, 1.41, -0.22);
  group.add(roofPanel);

  // Front black diamond grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.34, 0.08), trimMat);
  grille.position.set(0, 0.56, 2.38);
  group.add(grille);

  // ICONIC VINFAST GLOWING WHITE V-WING FRONT LIGHTBAR!
  const frontVLeft = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 0.07), frontVMat);
  frontVLeft.position.set(-0.44, 0.74, 2.41);
  frontVLeft.rotation.z = -0.22;
  const frontVRight = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 0.07), frontVMat);
  frontVRight.position.set(0.44, 0.74, 2.41);
  frontVRight.rotation.z = 0.22;
  const frontEmblem = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.08), chromeMat);
  frontEmblem.position.set(0, 0.64, 2.42);
  group.add(frontVLeft, frontVRight, frontEmblem);

  // ICONIC VINFAST GLOWING RED V-WING REAR TAILLIGHT BAR!
  const rearVLeft = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.07, 0.08), rearVMat);
  rearVLeft.position.set(-0.45, 0.78, -2.4);
  rearVLeft.rotation.z = 0.16;
  const rearVRight = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.07, 0.08), rearVMat);
  rearVRight.position.set(0.45, 0.78, -2.4);
  rearVRight.rotation.z = -0.16;
  const rearBadge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.08), chromeMat);
  rearBadge.position.set(0, 0.7, -2.41);
  group.add(rearVLeft, rearVRight, rearBadge);

  // Sport lip spoiler & dual chrome exhausts
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.08, 0.18), trimMat);
  lip.position.set(0, 0.94, -2.32);
  group.add(lip);

  const flames: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.14), bodyMat);
    mirror.position.set(side * 1.04, 0.98, 0.58);
    group.add(mirror);

    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.22, 8), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.62, 0.34, -2.42);
    group.add(pipe);

    const flame = makeNitroFlame();
    flame.position.set(side * 0.62, 0.34, -2.85);
    group.add(flame);
    flames.push(flame);
  }

  const frontWheels: WheelAssembly[] = [];
  const rearWheels: WheelAssembly[] = [];
  for (const side of [-1, 1]) {
    const fw = makeSportWheel(0.36, 0.26, 0xdc2626);
    fw.steerGroup.position.set(side * 0.94, 0.36, 1.48);
    group.add(fw.steerGroup);
    frontWheels.push(fw);

    const rw = makeSportWheel(0.36, 0.28, 0xdc2626);
    rw.steerGroup.position.set(side * 0.94, 0.36, -1.42);
    group.add(rw.steerGroup);
    rearWheels.push(rw);
  }

  return {
    group,
    frontWheels,
    rearWheels,
    flames,
    brakeLights: [rearVMat],
  };
}

/**
 * 3. Saigon Traffic Police Interceptor ("CSGT TP.HCM") with live flashing Red/Blue strobe lightbar!
 */
function buildPoliceInterceptor(): CarInstance {
  const group = new THREE.Group();

  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.24,
    metalness: 0.35,
  });
  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.26,
    metalness: 0.45,
  });
  const blackMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.55,
    metalness: 0.45,
  });
  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.35,
    metalness: 0.6,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    roughness: 0.1,
    metalness: 0.88,
  });
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const sirenRedMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
  const sirenBlueMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9 });

  // Patrol chassis
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.58, 4.72), whiteMat);
  body.position.set(0, 0.62, 0);
  body.castShadow = true;
  group.add(body);

  // Blue patrol stripes on doors + gold CSGT accent line
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 4.5), blueMat);
    stripe.position.set(side * 0.97, 0.58, 0);
    const goldLine = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 4.46), goldAccentMat);
    goldLine.position.set(side * 0.972, 0.72, 0);
    group.add(stripe, goldLine);
  }

  // Blue hood center stripe & trunk stripe
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 1.55), blueMat);
  hoodStripe.position.set(0, 0.92, 1.5);
  group.add(hoodStripe);

  // Cabin + white roof
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.54, 2.25), glassMat);
  cabin.position.set(0, 1.18, -0.15);
  cabin.castShadow = true;
  group.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.09, 1.72), whiteMat);
  roof.position.set(0, 1.46, -0.15);
  group.add(roof);

  // Heavy Matte-Black Police Push Bullbar
  const bullbarCenter = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.1, 0.12), blackMat);
  bullbarCenter.position.set(0, 0.62, 2.48);
  const bullbarLow = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.1, 0.12), blackMat);
  bullbarLow.position.set(0, 0.38, 2.48);
  group.add(bullbarCenter, bullbarLow);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.16), blackMat);
    post.position.set(side * 0.52, 0.52, 2.45);
    group.add(post);

    // Headlights & Taillights
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), headlightMat);
    hl.position.set(side * 0.68, 0.66, 2.38);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.08), brakeMat);
    tl.position.set(side * 0.64, 0.72, -2.38);
    group.add(hl, tl);
  }

  // Roof Siren Bar (Flashing Red Left / White Center / Flashing Blue Right!)
  const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.07, 0.24), blackMat);
  barBase.position.set(0, 1.54, 0.02);
  const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.22), sirenRedMat);
  redPod.position.set(-0.36, 1.63, 0.02);
  const whiteMid = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.13, 0.2),
    new THREE.MeshBasicMaterial({ color: 0xf8fafc })
  );
  whiteMid.position.set(0, 1.62, 0.02);
  const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.22), sirenBlueMat);
  bluePod.position.set(0.36, 1.63, 0.02);
  group.add(barBase, redPod, whiteMid, bluePod);

  // Live alternating Red/Blue police strobe PointLight illuminating the Saigon streets!
  const sirenLight = new THREE.PointLight(0xff1e42, 0, 26, 1.8);
  sirenLight.position.set(0, 2.0, 0.05);
  group.add(sirenLight);

  // Rear interceptor spoiler & Nitro exhausts
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.22), blackMat);
  spoiler.position.set(0, 1.02, -2.22);
  group.add(spoiler);

  const flames: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const flame = makeNitroFlame();
    flame.position.set(side * 0.56, 0.34, -2.82);
    group.add(flame);
    flames.push(flame);
  }

  const frontWheels: WheelAssembly[] = [];
  const rearWheels: WheelAssembly[] = [];
  for (const side of [-1, 1]) {
    const fw = makeSportWheel(0.36, 0.26, 0x2563eb);
    fw.steerGroup.position.set(side * 0.94, 0.36, 1.46);
    group.add(fw.steerGroup);
    frontWheels.push(fw);

    const rw = makeSportWheel(0.36, 0.26, 0x2563eb);
    rw.steerGroup.position.set(side * 0.94, 0.36, -1.4);
    group.add(rw.steerGroup);
    rearWheels.push(rw);
  }

  return {
    group,
    frontWheels,
    rearWheels,
    flames,
    brakeLights: [brakeMat],
    sirenRedMat,
    sirenBlueMat,
    sirenLight,
  };
}

/**
 * Creates the multi-car GTA 5 Saigon Garage rig (Turismo R Supercar, VinFast VF-Lux GT, CSGT Interceptor).
 * Zero allocations during runtime; switching vehicles is instant!
 */
export function createSaigonCarGarageRig(): SaigonCarRig {
  const root = new THREE.Group();

  const cars: Record<"supercar" | "vinfast" | "police", CarInstance> = {
    supercar: buildSupercar(),
    vinfast: buildVinFastSedan(),
    police: buildPoliceInterceptor(),
  };

  root.add(cars.supercar.group, cars.vinfast.group, cars.police.group);
  cars.supercar.group.visible = false;
  cars.vinfast.group.visible = false;
  cars.police.group.visible = false;

  const headlight = new THREE.PointLight(0xfffbeb, 0, 48, 1.5);
  headlight.position.set(0, 0.85, 3.2);
  root.add(headlight);

  const setActiveCar = (vehicleId: VehicleId) => {
    cars.supercar.group.visible = vehicleId === "supercar";
    cars.vinfast.group.visible = vehicleId === "vinfast";
    cars.police.group.visible = vehicleId === "police";
  };

  let wheelSpin = 0;

  const updateAnimation = (
    vehicleId: VehicleId,
    speedMs: number,
    steer: number,
    braking: boolean,
    nitroActive: boolean,
    nightFactor: number,
    rainIntensity: number,
    dt: number,
    timeSec: number
  ) => {
    if (vehicleId === "motorbike") return;
    const car = cars[vehicleId];
    setActiveCar(vehicleId);

    // Wheel spin & front wheel steering
    wheelSpin += (speedMs / 0.36) * dt;
    const steerAngle = steer * 0.42;
    for (const fw of car.frontWheels) {
      fw.steerGroup.rotation.y = steerAngle;
      fw.spinGroup.rotation.x = wheelSpin;
    }
    for (const rw of car.rearWheels) {
      rw.spinGroup.rotation.x = wheelSpin;
    }

    // Subtle realistic GTA 5 suspension pitch (squat under accel, dive under brake) & body roll
    const targetPitch = braking ? 0.045 : nitroActive ? -0.038 : 0;
    car.group.rotation.x += (targetPitch - car.group.rotation.x) * Math.min(1, dt * 8);

    // Brake light glow boost
    const brakeHex = braking ? 0xff4d6d : 0xdc2626;
    for (const bm of car.brakeLights) {
      bm.color.setHex(brakeHex);
    }

    // Animated blue/cyan Nitro exhaust flames!
    const showFlame = nitroActive && speedMs > 3.5;
    for (let i = 0; i < car.flames.length; i++) {
      const fl = car.flames[i];
      fl.visible = showFlame;
      if (showFlame) {
        const flicker = 0.75 + Math.sin(timeSec * 45 + i * 2.1) * 0.35;
        fl.scale.set(1, flicker, 1);
      }
    }

    // Supercar neon underglow scales with dusk/night/rain
    if (car.underglowLight) {
      car.underglowLight.intensity = 3.5 + nightFactor * 14 + rainIntensity * 6;
    }

    // CSGT Interceptor live alternating Red/Blue police strobe lightbar!
    if (car.sirenRedMat && car.sirenBlueMat && car.sirenLight) {
      const phase = Math.floor(timeSec * 8.5) % 2 === 0;
      car.sirenRedMat.color.setHex(phase ? 0xff1e42 : 0x4c0519);
      car.sirenBlueMat.color.setHex(phase ? 0x0c4a6e : 0x38bdf8);
      car.sirenLight.color.setHex(phase ? 0xff1e42 : 0x38bdf8);
      car.sirenLight.intensity = 10 + nightFactor * 26 + rainIntensity * 12;
    }

    // Forward road headlight illumination
    headlight.intensity = 14 + nightFactor * 34 + rainIntensity * 16;
  };

  return {
    root,
    headlight,
    setActiveCar,
    updateAnimation,
  };
}

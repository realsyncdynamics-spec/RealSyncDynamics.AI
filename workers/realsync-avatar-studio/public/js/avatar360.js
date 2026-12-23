import * as THREE from 'three';
import {
  createSkinTextures,
  createChestSkinTexture,
  createIrisTexture,
  createHairStrandBump,
  createPocketSquareTexture
} from './textures.js';
import { createWayfarerGlasses } from './wayfarer3d.js';

/**
 * Helper: Creates a sculpted stylized 3D hair lock with a diamond-crested ribbon cross-section
 * that tapers from root -> full mid-volume -> sharp stylized tip along a 3D Catmull-Rom spline.
 */
function createStylizedHairLock(points, maxWidth, maxThick, rollAngle, material, segments = 26) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.45);
  const frames = curve.computeFrenetFrames(segments, false);

  // 8-point diamond-oval cross section (crested top catches crisp studio rim/key highlights)
  const profile = [
    [-1.0, 0.0],
    [-0.65, 0.62],
    [0.0, 1.05], // top crest ridge
    [0.65, 0.62],
    [1.0, 0.0],
    [0.62, -0.52],
    [0.0, -0.75],
    [-0.62, -0.52]
  ];
  const ringCount = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  const cosR = Math.cos(rollAngle);
  const sinR = Math.sin(rollAngle);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    // Smooth stylized taper: 0.58 at root -> 1.08 at t=0.35 -> sharp 0.03 at tip
    const taper =
      t < 0.35
        ? 0.58 + 0.50 * Math.sin((t / 0.35) * Math.PI * 0.5)
        : 1.08 * Math.pow(1 - (t - 0.35) / 0.65, 1.35) + 0.025;

    const w = maxWidth * taper;
    const h = maxThick * taper;

    for (let j = 0; j < ringCount; j++) {
      const px = profile[j][0] * w;
      const py = profile[j][1] * h;
      const rx = px * cosR - py * sinR;
      const ry = px * sinR + py * cosR;

      positions.push(
        pt.x + B.x * rx + N.x * ry,
        pt.y + B.y * rx + N.y * ry,
        pt.z + B.z * rx + N.z * ry
      );
      uvs.push(j / ringCount, t * 2.0);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < ringCount; j++) {
      const a = i * ringCount + j;
      const b = i * ringCount + ((j + 1) % ringCount);
      const c = (i + 1) * ringCount + ((j + 1) % ringCount);
      const d = (i + 1) * ringCount + j;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const mesh = new THREE.Mesh(geom, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds the complete Full-360° Stylized 3D Founder Character Clone Rig
 */
export function createFounderAvatar360() {
  const root = new THREE.Group();
  root.name = 'FounderAvatar360';

  const config = {
    skinHex: '#e6b292',
    stubbleAmount: 0.64,
    hairHighlightHex: '#b88852',
    hairBaseHex: '#634329',
    glassesMode: 'dark', // 'dark' | 'tint' | 'off'
    showEarStuds: true,
    showChoker: true,
    showTattoo: true,
    outfitMode: 'ceo-blazer', // 'ceo-blazer' | 'cyber-jacket' | 'minimal-shirt'
    hairVolume: 1.0,
    faceSculpt: {
      preset: 'formal',
      eyeSize: -28,
      eyeFocus: 48,
      eyeSpacing: -4,
      formalCompose: 68,
      browFocus: 34,
      jawSculpt: 22
    }
  };

  // Shared PBR Materials
  const skinTex = createSkinTextures({
    skinHex: config.skinHex,
    stubbleAmount: config.stubbleAmount
  });

  const headSkinMat = new THREE.MeshPhysicalMaterial({
    map: skinTex.map,
    bumpMap: skinTex.bumpMap,
    bumpScale: 0.008,
    roughness: 0.48,
    metalness: 0.02,
    sheen: 0.38,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0xffbfa0),
    clearcoat: 0.08,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.75
  });

  const plainSkinMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(config.skinHex),
    roughness: 0.48,
    metalness: 0.02,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xffbfa0),
    envMapIntensity: 0.7
  });

  const chestSkinMat = new THREE.MeshPhysicalMaterial({
    map: createChestSkinTexture({ skinHex: config.skinHex, showTattoo: config.showTattoo }),
    roughness: 0.50,
    metalness: 0.02,
    sheen: 0.32,
    sheenColor: new THREE.Color(0xffbfa0),
    envMapIntensity: 0.7
  });

  // =========================================================================
  // 1. TORSO, OPEN WHITE SHIRT (BLACK BUTTONS), NECK, CHOKER & BLACK BLAZER
  // =========================================================================
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, -1.35, 0);
  root.add(torsoGroup);

  // Sculpted Neck & Upper Chest V-Area (rotateY(PI) moves cylinder seam to back & puts UV u=0.5 on front chest!)
  const chestNeckGeom = new THREE.CylinderGeometry(0.38, 0.62, 1.38, 48, 16);
  chestNeckGeom.rotateY(Math.PI);
  const cnPos = chestNeckGeom.attributes.position;
  for (let i = 0; i < cnPos.count; i++) {
    let x = cnPos.getX(i);
    let y = cnPos.getY(i);
    let z = cnPos.getZ(i);
    const t = (y + 0.69) / 1.38; // 0 bottom chest -> 1 top neck
    // Flatten chest front-to-back below neck, round cylinder at neck
    const zScale = 0.72 + 0.24 * t;
    const xScale = 1.18 - 0.22 * t;
    x *= xScale;
    z *= zScale;
    // Slight sternocleidomastoid / collarbone definition
    if (z > 0 && t < 0.55) {
      z += 0.04 * Math.cos(x * 3.5);
    }
    cnPos.setXYZ(i, x, y, z);
  }
  chestNeckGeom.computeVertexNormals();
  const chestNeckMesh = new THREE.Mesh(chestNeckGeom, chestSkinMat);
  chestNeckMesh.position.set(0, 0.25, -0.05);
  chestNeckMesh.castShadow = true;
  chestNeckMesh.receiveShadow = true;
  torsoGroup.add(chestNeckMesh);

  // Alternating Black & Silver Beaded Choker Necklace (sits visibly inside open white collar)
  const chokerGroup = new THREE.Group();
  chokerGroup.position.set(0, 0.50, -0.02);
  chokerGroup.rotation.x = 0.22;
  const blackBeadMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e1015,
    roughness: 0.18,
    metalness: 0.15,
    clearcoat: 0.9
  });
  const silverBeadMat = new THREE.MeshStandardMaterial({
    color: 0xe3ebf8,
    roughness: 0.16,
    metalness: 0.94
  });
  const beadCount = 32;
  for (let i = 0; i < beadCount; i++) {
    const ang = (i / beadCount) * Math.PI * 2;
    const rx = 0.495;
    const rz = 0.445;
    const isSilver = i % 4 === 0;
    const bGeom = isSilver
      ? new THREE.CylinderGeometry(0.030, 0.030, 0.034, 14)
      : new THREE.CapsuleGeometry(0.027, 0.032, 6, 12);
    bGeom.rotateZ(Math.PI * 0.5);
    const bead = new THREE.Mesh(bGeom, isSilver ? silverBeadMat : blackBeadMat);
    bead.position.set(
      Math.sin(ang) * rx,
      -Math.cos(ang) * 0.045, // drapes slightly lower in front
      Math.cos(ang) * rz
    );
    bead.rotation.y = ang;
    chokerGroup.add(bead);
  }
  torsoGroup.add(chokerGroup);

  // Crisp White Open-Collar Dress Shirt + Contrasting Black Buttons
  const shirtGroup = new THREE.Group();
  torsoGroup.add(shirtGroup);

  const whiteShirtMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fc,
    roughness: 0.52,
    metalness: 0.01,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xffffff)
  });

  const blackButtonMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0d12,
    roughness: 0.22,
    metalness: 0.12,
    clearcoat: 0.9
  });

  // Left & Right Shirt Front Panels forming an authentic open V-neck
  [-1, 1].forEach((side) => {
    const panelShape = new THREE.Shape();
    if (side === -1) {
      panelShape.moveTo(-0.85, 0.35);
      panelShape.lineTo(-0.43, 0.44);
      // Open V-placket curve sweeping down to center button at y = -0.36
      panelShape.bezierCurveTo(-0.36, 0.14, -0.18, -0.15, -0.01, -0.36);
      panelShape.lineTo(-0.01, -1.25);
      panelShape.lineTo(-0.92, -1.25);
      panelShape.closePath();
    } else {
      panelShape.moveTo(0.85, 0.35);
      panelShape.lineTo(0.43, 0.44);
      panelShape.bezierCurveTo(0.36, 0.14, 0.18, -0.15, -0.03, -0.36);
      panelShape.lineTo(-0.03, -1.25);
      panelShape.lineTo(0.92, -1.25);
      panelShape.closePath();
    }
    const pGeom = new THREE.ExtrudeGeometry(panelShape, {
      depth: 0.44,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3
    });
    // Curve chest panels around ribcage cylinder
    const pos = pGeom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const chestBulge = 0.07 * Math.cos(Math.min(1.4, Math.abs(x) * 1.4)) - 0.18 * x * x;
      pos.setZ(i, z - 0.08 + chestBulge - Math.max(0, y) * 0.08);
    }
    pGeom.computeVertexNormals();
    const panel = new THREE.Mesh(pGeom, whiteShirtMat);
    panel.castShadow = true;
    panel.receiveShadow = true;
    shirtGroup.add(panel);

    // Crisp Spread Collar Wing framing the open neck
    const collarShape = new THREE.Shape();
    collarShape.moveTo(0, 0);
    collarShape.lineTo(side * 0.16, -0.14);
    collarShape.lineTo(side * 0.24, -0.44);
    collarShape.lineTo(side * 0.04, -0.30);
    collarShape.lineTo(0, -0.06);
    collarShape.closePath();

    const cGeom = new THREE.ExtrudeGeometry(collarShape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 2
    });
    const collarWing = new THREE.Mesh(cGeom, whiteShirtMat);
    collarWing.position.set(side * 0.37, 0.56, 0.23);
    collarWing.rotation.set(-0.14, side * 0.38, -side * 0.08);
    collarWing.castShadow = true;
    shirtGroup.add(collarWing);
  });

  // Back collar band wrapping around neck
  const collarBandGeom = new THREE.CylinderGeometry(0.455, 0.485, 0.24, 32, 1, true, Math.PI * 0.26, Math.PI * 1.48);
  const collarBand = new THREE.Mesh(
    collarBandGeom,
    new THREE.MeshPhysicalMaterial({
      color: 0xf2f6fc,
      roughness: 0.52,
      side: THREE.DoubleSide
    })
  );
  collarBand.position.set(0, 0.45, -0.05);
  shirtGroup.add(collarBand);

  // Contrasting Black Dress-Shirt Buttons (signature detail from founder's photo!)
  const buttonCoords = [
    [-0.36, 0.32, 0.34, 0.35], // Top open collar button on viewer's left placket
    [-0.19, -0.04, 0.385, 0.2], // Second open placket black button
    [0.0, -0.42, 0.405, 0.0], // Fastened center black button
    [0.0, -0.78, 0.402, 0.0], // Lower center black button
    [0.0, -1.12, 0.395, 0.0]
  ];
  buttonCoords.forEach(([bx, by, bz, rotY]) => {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.018, 18), blackButtonMat);
    btn.rotation.x = Math.PI * 0.5;
    btn.rotation.z = rotY;
    btn.position.set(bx, by, bz);
    shirtGroup.add(btn);
  });

  // Tailored Matte-Black CEO Blazer + Notched Lapels + Dark Patterned Pocket Square
  const blazerGroup = new THREE.Group();
  torsoGroup.add(blazerGroup);

  const blazerMat = new THREE.MeshPhysicalMaterial({
    color: 0x11141c,
    roughness: 0.68,
    metalness: 0.04,
    sheen: 0.28,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0x27354f)
  });

  const lapelMat = new THREE.MeshPhysicalMaterial({
    color: 0x151923,
    roughness: 0.52,
    metalness: 0.06,
    clearcoat: 0.14,
    sheen: 0.32,
    sheenColor: new THREE.Color(0x33476b)
  });

  const cyberTrimMat = new THREE.MeshStandardMaterial({
    color: 0x00b8d4,
    emissive: 0x1e5aff,
    emissiveIntensity: 1.6,
    roughness: 0.2
  });
  const cyberTrims = [];

  // Structured Blazer Back & Shoulders Block
  const backShouldersGeom = new THREE.CylinderGeometry(0.56, 0.95, 1.72, 36, 12, false, Math.PI * 0.45, Math.PI * 1.1);
  backShouldersGeom.scale(1.62, 1.0, 0.68);
  const backShoulders = new THREE.Mesh(backShouldersGeom, blazerMat);
  backShoulders.position.set(0, -0.45, -0.06);
  backShoulders.castShadow = true;
  blazerGroup.add(backShoulders);

  // Left & Right Tailored Blazer Front Panels + Sculpted Shoulders + Notched Lapels
  [-1, 1].forEach((side) => {
    const jShape = new THREE.Shape();
    if (side === -1) {
      jShape.moveTo(-0.48, 0.44);
      jShape.bezierCurveTo(-0.88, 0.38, -1.36, 0.24, -1.56, -0.05);
      jShape.bezierCurveTo(-1.72, -0.35, -1.78, -0.85, -1.82, -1.32);
      jShape.lineTo(-0.34, -1.32);
      jShape.bezierCurveTo(-0.36, -0.75, -0.43, -0.15, -0.48, 0.44);
    } else {
      jShape.moveTo(0.48, 0.44);
      jShape.bezierCurveTo(0.88, 0.38, 1.36, 0.24, 1.56, -0.05);
      jShape.bezierCurveTo(1.72, -0.35, 1.78, -0.85, 1.82, -1.32);
      jShape.lineTo(0.34, -1.32);
      jShape.bezierCurveTo(0.36, -0.75, 0.43, -0.15, 0.48, 0.44);
    }

    const jGeom = new THREE.ExtrudeGeometry(jShape, {
      depth: 0.66,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 4
    });
    const jPos = jGeom.attributes.position;
    for (let i = 0; i < jPos.count; i++) {
      const x = jPos.getX(i);
      const y = jPos.getY(i);
      const z = jPos.getZ(i);
      const curveZ = -0.14 * x * x - Math.max(0, y) * 0.14;
      jPos.setZ(i, z - 0.24 + curveZ);
    }
    jGeom.computeVertexNormals();
    const jacketHalf = new THREE.Mesh(jGeom, blazerMat);
    jacketHalf.castShadow = true;
    jacketHalf.receiveShadow = true;
    blazerGroup.add(jacketHalf);

    // Notched Blazer Lapel
    const lShape = new THREE.Shape();
    lShape.moveTo(side * 0.46, 0.46);
    lShape.lineTo(side * 0.67, 0.34);
    // Classic tailored lapel notch cutout!
    lShape.lineTo(side * 0.59, 0.24);
    lShape.lineTo(side * 0.72, 0.18);
    lShape.lineTo(side * 0.35, -1.18);
    lShape.lineTo(side * 0.32, -1.18);
    lShape.bezierCurveTo(side * 0.36, -0.55, side * 0.42, -0.02, side * 0.46, 0.46);
    lShape.closePath();

    const lGeom = new THREE.ExtrudeGeometry(lShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2
    });
    const lPos = lGeom.attributes.position;
    for (let i = 0; i < lPos.count; i++) {
      const x = lPos.getX(i);
      const y = lPos.getY(i);
      const z = lPos.getZ(i);
      lPos.setZ(i, z + 0.42 - 0.14 * x * x - Math.max(0, y) * 0.12);
    }
    lGeom.computeVertexNormals();
    const lapel = new THREE.Mesh(lGeom, lapelMat);
    lapel.castShadow = true;
    blazerGroup.add(lapel);

    // Optional Cyber-LED edge trim (visible in 'cyber-jacket' outfit mode)
    const trimCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.62, 0.32, 0.41),
      new THREE.Vector3(side * 0.56, -0.18, 0.43),
      new THREE.Vector3(side * 0.42, -0.78, 0.44)
    ]);
    const trimMesh = new THREE.Mesh(new THREE.TubeGeometry(trimCurve, 16, 0.009, 8, false), cyberTrimMat);
    trimMesh.visible = false;
    cyberTrims.push(trimMesh);
    blazerGroup.add(trimMesh);
  });

  // Breast Welt Pocket + Folded Dark Navy Patterned Pocket Square (on his left chest -> +X)
  const pocketGroup = new THREE.Group();
  pocketGroup.position.set(0.84, -0.56, 0.33);
  pocketGroup.rotation.set(0.04, -0.24, -0.08);

  const welt = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.03), lapelMat);
  pocketGroup.add(welt);

  const psShape = new THREE.Shape();
  psShape.moveTo(-0.13, 0.01);
  psShape.lineTo(-0.04, 0.13);
  psShape.lineTo(0.03, 0.06);
  psShape.lineTo(0.10, 0.14);
  psShape.lineTo(0.14, 0.01);
  psShape.closePath();
  const psMat = new THREE.MeshPhysicalMaterial({
    map: createPocketSquareTexture(),
    roughness: 0.45,
    sheen: 0.5
  });
  const pocketSquare = new THREE.Mesh(
    new THREE.ExtrudeGeometry(psShape, { depth: 0.015, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005 }),
    psMat
  );
  pocketSquare.position.z = -0.005;
  pocketGroup.add(pocketSquare);
  blazerGroup.add(pocketGroup);

  // =========================================================================
  // 2. NECK & HEAD KINEMATIC RIG + SCULPTED CRANIOFACIAL MESH (52 BLENDSHAPES)
  // =========================================================================
  const neckJoint = new THREE.Group();
  neckJoint.position.set(0, -0.55, -0.05);
  root.add(neckJoint);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.88, 0.04); // Head center sits around world Y = +0.33
  neckJoint.add(headPivot);

  // Build Parametric Watertight Sculpted Head Mesh (NU x NV) with Recessed Orbital Sockets
  // AND Folded Oral Cavity Pocket for real 3D smile & speech opening!
  const NU = 128;
  const NV = 112;
  const vertCount = (NU + 1) * (NV + 1);
  const basePositions = new Float32Array(vertCount * 3);
  const livePositions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const morphMeta = new Array(vertCount);

  const gauss = (val, center, sigma) => {
    const d = (val - center) / sigma;
    return Math.exp(-d * d);
  };

  for (let j = 0; j <= NV; j++) {
    const v = j / NV;
    const vw = Math.pow(v, 0.86); // Aligns v=0.297 -> mouth y=-0.435, v=0.52 -> eyes y=+0.14
    const phi = (vw - 0.5) * Math.PI;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const theta = (u - 0.5) * Math.PI * 2; // 0 = +Z front center
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Base athletic masculine cranial proportions
      let rx = 0.74;
      let ry = 1.00;
      let rz = 0.82;

      let x = rx * cosPhi * sinT;
      let y = ry * sinPhi;
      let z = rz * cosPhi * cosT;

      const frontMask = Math.max(0, cosT);
      const absX = Math.abs(x);

      // 1. Cranium & Temple Sculpting: broader upper cranium, slight temple hollow, defined cheekbones
      if (y > 0.05) {
        const craniumFactor = gauss(y, 0.48, 0.42);
        x *= 1.0 + 0.04 * craniumFactor;
        // Subtle temple indentation
        const temple = gauss(absX, 0.62, 0.14) * gauss(y, 0.24, 0.16) * frontMask;
        x -= Math.sign(x) * 0.028 * temple;
      }

      // 2. Chiseled Masculine V-Taper Jawline & Strong Rounded-Square Chin
      if (y < 0.05) {
        const jawT = Math.min(1, (-y + 0.05) / 1.05);
        // Angular gonion width around y = -0.44, tapering crisply toward chin
        const gonion = gauss(y, -0.42, 0.22) * gauss(absX, 0.54, 0.18);
        x *= 1.0 - 0.22 * Math.pow(jawT, 1.45) + 0.055 * gonion;

        // Flatten under-chin / submental plane slightly & project chin forward
        if (cosT > -0.2) {
          const chinProj = gauss(x, 0, 0.24) * gauss(y, -0.82, 0.17) * frontMask;
          z += 0.115 * chinProj;
          // Mentolabial crease (groove between lower lip and chin)
          const chinCrease = gauss(x, 0, 0.22) * gauss(y, -0.60, 0.065) * frontMask;
          z -= 0.042 * chinCrease;
        }
        // Tuck back of lower skull neatly into neck
        if (cosT < 0) {
          z *= 1.0 - 0.24 * jawT * (-cosT);
        }
      }

      // 3. High Zygomatic Cheekbones & Brow Ridge (Superciliary Arch)
      if (frontMask > 0.05) {
        const cheek = gauss(absX, 0.44, 0.16) * gauss(y, -0.03, 0.15) * frontMask;
        z += 0.072 * cheek;
        x += Math.sign(x) * 0.025 * cheek;

        const browRidge =
          gauss(y, 0.285, 0.068) *
          (gauss(absX, 0.27, 0.19) + 0.35 * gauss(x, 0, 0.09)) *
          frontMask;
        z += 0.078 * browRidge;

        // Forehead flattened slightly like athletic masculine planes
        const foreheadPlane = gauss(y, 0.54, 0.22) * gauss(x, 0, 0.45) * frontMask;
        z += 0.035 * foreheadPlane;
      }

      // 4. Recessed Almond Orbital Eye Sockets (centered at x = ±0.285, y = +0.14)
      if (frontMask > 0.25) {
        const dxEye = (absX - 0.285) / 0.158;
        const dyEye = (y - 0.14) / 0.092;
        const r2Eye = dxEye * dxEye + dyEye * dyEye;
        if (r2Eye < 2.6) {
          const socketCarve = Math.exp(-r2Eye * 1.55);
          z -= 0.255 * socketCarve;
        }
      }

      // 5. Sculpted Masculine Nose (Bridge, Dorsum, Tip, Alar Nostril Wings & Philtrum)
      if (frontMask > 0.35) {
        // Bridge & Dorsum running from y = +0.21 down to tip at y = -0.135
        if (y > -0.24 && y < 0.28) {
          const ny = (y - -0.135) / 0.345; // 0 at tip, 1 at root
          const bridgeProfile = ny >= 0 && ny <= 1.05 ? Math.pow(1 - Math.min(1, ny) * 0.62, 0.85) : 0;
          const noseBridge = gauss(x, 0, 0.072 + (1 - Math.min(1, Math.max(0, ny))) * 0.022) * bridgeProfile;
          const tipBlob = gauss(x, 0, 0.082) * gauss(y, -0.135, 0.068);
          const alarWings = gauss(absX, 0.106, 0.045) * gauss(y, -0.158, 0.048);
          const nostrilTuck = gauss(absX, 0.056, 0.028) * gauss(y, -0.192, 0.024);

          z += 0.165 * noseBridge + 0.095 * tipBlob + 0.068 * alarWings - 0.012 * nostrilTuck;
          if (tipBlob > 0.05) {
            y -= 0.014 * tipBlob;
          }
        }
        // Subtle philtrum groove above upper lip
        const philtrum = gauss(x, 0, 0.032) * gauss(y, -0.29, 0.065);
        const philtrumRidges = gauss(absX, 0.045, 0.022) * gauss(y, -0.29, 0.065);
        z += -0.018 * philtrum + 0.016 * philtrumRidges;
      }

      // 6. Sculpted Upper & Lower Lips + Watertight Folded Oral Cavity Pocket (v_mouth = 0.297)
      let isUpperLip = 0;
      let isLowerLip = 0;
      let isOralPocket = 0;
      let mouthHoriz = 0;

      if (frontMask > 0.35 && absX < 0.33) {
        mouthHoriz = Math.max(0, 1 - Math.pow(absX / 0.255, 2.2));
        // Upper lip cushion (v around 0.320) with Cupid's bow dip at x=0
        const cupidsDip = 1.0 - 0.22 * gauss(x, 0, 0.038);
        const uLip = gauss(v, 0.318, 0.015) * mouthHoriz * cupidsDip;
        // Lower lip fuller cushion (v around 0.274)
        const lLip = gauss(v, 0.275, 0.017) * Math.max(0, 1 - Math.pow(absX / 0.235, 2.0));

        z += 0.066 * uLip + 0.064 * lLip;
        y += 0.010 * uLip - 0.010 * lLip;

        // Folded inner oral cavity slit right along v = 0.297
        const pocketV = gauss(v, 0.297, 0.0085);
        const pocketU = Math.max(0, 1 - Math.pow(absX / 0.238, 2.6));
        isOralPocket = pocketV * pocketU;
        if (isOralPocket > 0.001) {
          // Recessed deep behind teeth at z ~ +0.46 so parting lips reveals teeth cleanly!
          z -= 0.34 * isOralPocket;
        }

        // Smooth morph weights for upper vs lower lip separation!
        if (v >= 0.298) {
          isUpperLip = gauss(v, 0.318, 0.032) * Math.max(0, 1 - Math.pow(absX / 0.29, 2));
        } else {
          isLowerLip = gauss(v, 0.275, 0.042) * Math.max(0, 1 - Math.pow(absX / 0.29, 2));
        }
      }

      const idx = j * (NU + 1) + i;
      basePositions[idx * 3] = x;
      basePositions[idx * 3 + 1] = y;
      basePositions[idx * 3 + 2] = z;

      livePositions[idx * 3] = x;
      livePositions[idx * 3 + 1] = y;
      livePositions[idx * 3 + 2] = z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;

      // Precompute fast ARKit blendshape skinning weights for 60 FPS live vertex morphing
      const jawWeight =
        v < 0.296
          ? THREE.MathUtils.smoothstep(0.296 - v, 0.0, 0.055) *
            (0.35 + 0.65 * Math.max(0, cosT + 0.25))
          : 0;
      const cornerLeft = frontMask > 0.3 ? gauss(x, -0.235, 0.115) * gauss(y, -0.425, 0.115) : 0;
      const cornerRight = frontMask > 0.3 ? gauss(x, 0.235, 0.115) * gauss(y, -0.425, 0.115) : 0;
      const cheekLeft = frontMask > 0.25 ? gauss(x, -0.38, 0.17) * gauss(y, -0.10, 0.17) : 0;
      const cheekRight = frontMask > 0.25 ? gauss(x, 0.38, 0.17) * gauss(y, -0.10, 0.17) : 0;
      const browInner = frontMask > 0.35 ? gauss(x, 0, 0.18) * gauss(y, 0.31, 0.11) : 0;
      const browOuterL = frontMask > 0.3 ? gauss(x, -0.34, 0.16) * gauss(y, 0.31, 0.11) : 0;
      const browOuterR = frontMask > 0.3 ? gauss(x, 0.34, 0.16) * gauss(y, 0.31, 0.11) : 0;
      const eyeLWeight =
        frontMask > 0.25
          ? Math.exp(-(((x + 0.285) / 0.185) ** 2 + ((y - 0.14) / 0.115) ** 2) * 1.35)
          : 0;
      const eyeRWeight =
        frontMask > 0.25
          ? Math.exp(-(((x - 0.285) / 0.185) ** 2 + ((y - 0.14) / 0.115) ** 2) * 1.35)
          : 0;
      const jawTaperWeight =
        y > -0.68 && y < 0.06
          ? THREE.MathUtils.smoothstep(y, -0.68, -0.46) *
            (1.0 - THREE.MathUtils.smoothstep(y, -0.10, 0.06)) *
            THREE.MathUtils.smoothstep(Math.abs(x), 0.12, 0.36)
          : 0;

      morphMeta[idx] = {
        jawWeight,
        isUpperLip,
        isLowerLip,
        isOralPocket,
        cornerLeft,
        cornerRight,
        cheekLeft,
        cheekRight,
        browInner,
        browOuterL,
        browOuterR,
        eyeLWeight,
        eyeRWeight,
        jawTaperWeight
      };
    }
  }

  const headIndices = [];
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i;
      const b = a + 1;
      const c = (j + 1) * (NU + 1) + (i + 1);
      const d = (j + 1) * (NU + 1) + i;
      headIndices.push(a, b, d, b, c, d);
    }
  }

  const headGeom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(livePositions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  headGeom.setAttribute('position', posAttr);
  headGeom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  headGeom.setIndex(headIndices);
  headGeom.computeVertexNormals();

  const headMesh = new THREE.Mesh(headGeom, headSkinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // =========================================================================
  // 3. 3D WHITE TEETH ARCHES & TONGUE (INSIDE ORAL CAVITY FOR BROAD SMILE!)
  // =========================================================================
  const teethMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fbff,
    roughness: 0.16,
    metalness: 0.01,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12
  });

  const makeTeethArch = (radius, height, yPos) => {
    const tGeom = new THREE.CylinderGeometry(
      radius,
      radius * 0.97,
      height,
      28,
      1,
      false,
      -Math.PI * 0.33,
      Math.PI * 0.66
    );
    // Subtle vertical tooth grooves for realistic stylized smile
    const p = tGeom.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const ang = Math.atan2(x, z);
      const groove = 1.0 - 0.028 * Math.pow(Math.sin(ang * 14), 6);
      p.setX(i, x * groove);
      p.setZ(i, z * groove);
    }
    tGeom.computeVertexNormals();
    const mesh = new THREE.Mesh(tGeom, teethMat);
    mesh.position.set(0, yPos, 0.455);
    return mesh;
  };

  const upperTeeth = makeTeethArch(0.248, 0.088, -0.398);
  headPivot.add(upperTeeth);

  const lowerJawTeethGroup = new THREE.Group();
  const lowerTeeth = makeTeethArch(0.236, 0.078, -0.472);
  const tongueMat = new THREE.MeshPhysicalMaterial({ color: 0x9e3b42, roughness: 0.65 });
  const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), tongueMat);
  tongue.scale.set(1.05, 0.36, 1.25);
  tongue.position.set(0, -0.485, 0.54);
  lowerJawTeethGroup.add(lowerTeeth, tongue);
  headPivot.add(lowerJawTeethGroup);

  // =========================================================================
  // 4. EXPRESSIVE 3D HAZEL-BROWN EYES, BLINKING EYELIDS & SCULPTED EYEBROWS
  // =========================================================================
  const irisTex = createIrisTexture('#8c5722');
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.8
  });

  const lashMat = new THREE.MeshStandardMaterial({ color: 0x24160e, roughness: 0.65 });
  const eyes = [];

  [-1, 1].forEach((side) => {
    const eyeSocketGroup = new THREE.Group();
    eyeSocketGroup.position.set(side * 0.285, 0.14, 0.548);
    headPivot.add(eyeSocketGroup);

    // Eyeball sphere oriented so UV center (+Z) faces directly forward!
    const ballGeom = new THREE.SphereGeometry(0.146, 32, 24);
    ballGeom.rotateY(-Math.PI * 0.5);
    const eyeball = new THREE.Mesh(ballGeom, eyeMat);
    eyeSocketGroup.add(eyeball);

    // Upper Spherical Eyelid Shell
    const uLidGroup = new THREE.Group();
    const uLidGeom = new THREE.SphereGeometry(0.154, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.50);
    const uLidMesh = new THREE.Mesh(uLidGeom, plainSkinMat);
    // Subtle dark upper lash rim along lid edge
    const lashRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.153, 0.007, 8, 28, Math.PI * 0.86),
      lashMat
    );
    lashRim.rotation.x = Math.PI * 0.5;
    lashRim.rotation.z = Math.PI * 0.07;
    uLidGroup.add(uLidMesh, lashRim);
    uLidGroup.rotation.x = -0.52; // Open resting angle
    eyeSocketGroup.add(uLidGroup);

    // Lower Spherical Eyelid Shell (rises during blink & warm smile squint!)
    const lLidGroup = new THREE.Group();
    const lLidGeom = new THREE.SphereGeometry(0.153, 28, 14, 0, Math.PI * 2, Math.PI * 0.50, Math.PI * 0.45);
    const lLidMesh = new THREE.Mesh(lLidGeom, plainSkinMat);
    lLidGroup.add(lLidMesh);
    lLidGroup.rotation.x = 0.42;
    eyeSocketGroup.add(lLidGroup);

    eyes.push({ side, eyeSocketGroup, eyeball, uLidGroup, lLidGroup });
  });

  // Sculpted 3D Dark Chestnut Eyebrows (visible even above Wayfarer top rim!)
  const browMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b2415,
    roughness: 0.55,
    sheen: 0.25
  });
  const brows = [];
  [-1, 1].forEach((side) => {
    const browPivot = new THREE.Group();
    browPivot.position.set(side * 0.275, 0.278, 0.796);

    const pts = [
      new THREE.Vector3(-side * 0.165, -0.010, 0.014),
      new THREE.Vector3(-side * 0.045, 0.008, 0.026),
      new THREE.Vector3(side * 0.095, 0.016, 0.014),
      new THREE.Vector3(side * 0.218, -0.014, -0.028)
    ];
    const browMesh = createStylizedHairLock(pts, 0.044, 0.026, 0.12 * side, browMat, 20);
    browPivot.add(browMesh);
    headPivot.add(browPivot);
    brows.push({ side, browPivot, baseY: 0.278 });
  });

  // =========================================================================
  // 5. SCULPTED 3D EARS + MATTE-BLACK CIRCULAR STUD EARRINGS (BOTH LOBES!)
  // =========================================================================
  const earStuds = [];
  const earStudMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0c10,
    roughness: 0.28,
    metalness: 0.15,
    clearcoat: 0.65
  });

  [-1, 1].forEach((side) => {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.755, 0.04, 0.01);
    earGroup.rotation.set(0.05, side * 0.18, -side * 0.06);

    // Outer ear shell + helix rim + lobe
    const earBase = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 20), plainSkinMat);
    earBase.scale.set(0.36, 1.18, 0.72);
    earGroup.add(earBase);

    const helixCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.09, 0.07),
      new THREE.Vector3(side * 0.015, 0.17, 0.01),
      new THREE.Vector3(side * 0.02, 0.11, -0.085),
      new THREE.Vector3(side * 0.015, -0.06, -0.075),
      new THREE.Vector3(0, -0.155, -0.01),
      new THREE.Vector3(0, -0.14, 0.045)
    ]);
    const helix = new THREE.Mesh(new THREE.TubeGeometry(helixCurve, 22, 0.034, 10, false), plainSkinMat);
    earGroup.add(helix);

    // Signature Matte-Black Circular Stud Earring on Earlobe
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.024, 20), earStudMat);
    stud.rotation.z = Math.PI * 0.5;
    stud.rotation.y = -side * 0.35;
    stud.position.set(side * 0.036, -0.145, 0.024);
    earGroup.add(stud);
    earStuds.push(stud);

    headPivot.add(earGroup);
  });

  // =========================================================================
  // 6. SCULPTED CARAMEL-BROWN SWEPT QUIFF HAIRSTYLE + TAPERED FADE + PHYSICS
  // =========================================================================
  const hairRootGroup = new THREE.Group();
  headPivot.add(hairRootGroup);

  const hairStrandBump = createHairStrandBump();
  const makeHairMat = (hex, sheenHex, rough = 0.38) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: hairStrandBump,
      bumpScale: 0.012,
      roughness: rough,
      metalness: 0.06,
      sheen: 0.65,
      sheenRoughness: 0.32,
      sheenColor: new THREE.Color(sheenHex),
      clearcoat: 0.18,
      clearcoatRoughness: 0.38
    });

  const hairDarkMat = makeHairMat('#472e1b', '#8f6239', 0.42);
  const hairMidMat = makeHairMat(config.hairBaseHex, '#c99358', 0.38);
  const hairGoldMat = makeHairMat(config.hairHighlightHex, '#f5d29c', 0.34);

  // Sculpted Tapered Fade Skull Base Cap (prevents any scalp gaps from 360° angles)
  const capGeom = new THREE.SphereGeometry(0.758, 36, 28);
  const cPos = capGeom.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    let x = cPos.getX(i);
    let y = cPos.getY(i);
    let z = cPos.getZ(i);

    // Trim front face & lower jaw cleanly while hugging temples, crown & nape!
    if (z > 0.12 && y < 0.56) {
      // Pull behind face plane so face skin is 100% clean
      z = 0.12 - (0.56 - y) * 0.35;
    }
    if (y < -0.25 && z > -0.2) {
      y = -0.25;
    }
    // Slight crown volume & temple fade taper
    if (y > 0.45) {
      y *= 1.07;
      z *= 1.09;
    } else {
      x *= 0.985;
    }
    cPos.setXYZ(i, x, y, z * 1.08);
  }
  capGeom.computeVertexNormals();
  const hairCap = new THREE.Mesh(capGeom, hairDarkMat);
  hairCap.position.set(0, 0.03, -0.03);
  hairRootGroup.add(hairCap);

  // Side & Back Tapered Short Cropped Locks
  for (let k = 0; k < 22; k++) {
    const t = k / 21;
    const ang = Math.PI * (0.34 + t * 1.32); // wraps around left temple -> back -> right temple
    const sx = Math.sin(ang) * 0.72;
    const sz = Math.cos(ang) * 0.79;
    const pts = [
      new THREE.Vector3(sx * 0.95, 0.30 + (k % 3) * 0.08, sz * 0.95),
      new THREE.Vector3(sx * 1.04, 0.54 + (k % 2) * 0.07, sz * 1.03),
      new THREE.Vector3(sx * 0.92 + 0.06, 0.80, sz * 0.94)
    ];
    hairRootGroup.add(
      createStylizedHairLock(pts, 0.115, 0.055, ang * 0.4, k % 3 === 0 ? hairMidMat : hairDarkMat, 16)
    );
  }

  // Dynamic Physics Group for Voluminous Swept Caramel-Brown Front/Top Quiff!
  // Sweeps up from front hairline (y ~ +0.62, z ~ +0.66) and arches gracefully toward +X (viewer's right)!
  const quiffPhysicsGroup = new THREE.Group();
  quiffPhysicsGroup.position.set(0, 0.68, 0.25);
  hairRootGroup.add(quiffPhysicsGroup);

  const addQuiffLock = (rawPts, w, h, roll, matTier) => {
    const localPts = rawPts.map(
      (p) => new THREE.Vector3(p[0], p[1] - 0.68, p[2] - 0.25)
    );
    const mat = matTier === 2 ? hairGoldMat : matTier === 1 ? hairMidMat : hairDarkMat;
    quiffPhysicsGroup.add(createStylizedHairLock(localPts, w, h, roll, mat, 26));
  };

  // Layer A: Deep Under-Quiff Structural Volume Locks (12 locks across hairline & mid-scalp)
  for (let i = 0; i < 12; i++) {
    const f = i / 11; // 0 = viewer's left (-X), 1 = viewer's right (+X)
    const rootX = -0.52 + f * 1.00;
    const rootZ = 0.63 - Math.abs(rootX) * 0.34;
    const rootY = 0.62 - Math.abs(rootX) * 0.10;
    const sweepX = 0.22 + (1 - f) * 0.20;
    const peakY = 1.12 + Math.sin(f * Math.PI) * 0.16;

    addQuiffLock(
      [
        [rootX, rootY, rootZ],
        [rootX + sweepX * 0.35, rootY + 0.22, rootZ + 0.09],
        [rootX + sweepX * 0.85, peakY - 0.06, rootZ - 0.14],
        [rootX + sweepX * 1.15, peakY - 0.14, rootZ - 0.46]
      ],
      0.245,
      0.095,
      -0.25 + f * 0.35,
      i % 2 === 0 ? 0 : 1
    );
  }

  // Layer B: Hero Sculpted S-Curved Caramel-Highlighted Quiff Waves (18 overlapping sculpted waves!)
  for (let i = 0; i < 18; i++) {
    const f = i / 17;
    const row = i % 3;
    const rootX = -0.50 + f * 0.96;
    const rootZ = 0.64 - Math.abs(rootX) * 0.33 - row * 0.15;
    const rootY = 0.63 - Math.abs(rootX) * 0.08 + row * 0.07;

    // Characteristic swept S-curve arching up and sweeping toward +X (viewer's right)
    const sweepRight = 0.30 + (1 - f) * 0.22;
    const crestY = 1.10 + Math.sin((f * 0.85 + 0.1) * Math.PI) * 0.17 - row * 0.03;

    addQuiffLock(
      [
        [rootX, rootY, rootZ],
        [rootX - 0.02 + sweepRight * 0.24, rootY + 0.21, rootZ + 0.10],
        [rootX + sweepRight * 0.74, crestY, rootZ - 0.03],
        [rootX + sweepRight * 1.08, crestY - 0.05, rootZ - 0.30],
        [rootX + sweepRight * 1.22, crestY - 0.16, rootZ - 0.56]
      ],
      0.215 - row * 0.018,
      0.082,
      -0.30 + f * 0.38,
      i % 3 === 0 ? 2 : 1
    );
  }

  // Layer C: Crown-to-Back Sculpted Flow Locks (14 locks completing 360° silhouette)
  for (let i = 0; i < 14; i++) {
    const f = i / 13;
    const x0 = -0.48 + f * 0.96;
    addQuiffLock(
      [
        [x0 * 0.85, 0.94, 0.05],
        [x0 * 0.92 + 0.12, 1.11 - Math.abs(x0) * 0.12, -0.25],
        [x0 * 0.96 + 0.14, 0.99 - Math.abs(x0) * 0.12, -0.62],
        [x0 * 0.85 + 0.08, 0.72, -0.84]
      ],
      0.22,
      0.085,
      (f - 0.5) * 0.5,
      i % 2 === 0 ? 1 : 2
    );
  }

  // Layer D: 5 Dynamic Sculpted Crest Waves on Front Left-to-Right Quiff
  const accentSpecs = [
    [[-0.46, 0.63, 0.55], [-0.40, 0.88, 0.64], [-0.14, 1.15, 0.48], [0.12, 1.18, 0.20]],
    [[-0.30, 0.66, 0.62], [-0.20, 0.94, 0.71], [0.08, 1.22, 0.53], [0.36, 1.18, 0.24]],
    [[-0.10, 0.67, 0.65], [0.01, 0.97, 0.73], [0.28, 1.25, 0.53], [0.52, 1.15, 0.22]],
    [[0.12, 0.66, 0.63], [0.23, 0.94, 0.70], [0.47, 1.18, 0.48], [0.64, 1.06, 0.16]],
    [[0.34, 0.63, 0.55], [0.45, 0.86, 0.60], [0.62, 1.05, 0.38], [0.71, 0.92, 0.06]]
  ];
  accentSpecs.forEach((pts) => addQuiffLock(pts, 0.145, 0.064, -0.24, 2));

  // Optional Headwear (Cap / Craftsman Hardhat) for Section 6 Styling
  const headwearGroup = new THREE.Group();
  headPivot.add(headwearGroup);

  const capMat = new THREE.MeshPhysicalMaterial({ color: 0x1e3a8a, roughness: 0.55, sheen: 0.3 });
  const capDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.79, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.48),
    capMat
  );
  capDome.position.set(0, 0.36, -0.02);
  const capVisor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.78, 0.035, 24, 1, false, -Math.PI * 0.32, Math.PI * 0.64),
    capMat
  );
  capVisor.position.set(0, 0.42, 0.34);
  capVisor.rotation.x = 0.16;
  const capObj = new THREE.Group();
  capObj.add(capDome, capVisor);
  capObj.visible = false;
  headwearGroup.add(capObj);

  const hardhatMat = new THREE.MeshPhysicalMaterial({ color: 0xf59e0b, roughness: 0.25, clearcoat: 0.8 });
  const hardhatDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.82, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.50),
    hardhatMat
  );
  hardhatDome.position.set(0, 0.40, -0.02);
  const hardhatBrim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.88, 0.92, 0.03, 32),
    hardhatMat
  );
  hardhatBrim.position.set(0, 0.39, 0.04);
  const hardhatObj = new THREE.Group();
  hardhatObj.add(hardhatDome, hardhatBrim);
  hardhatObj.visible = false;
  headwearGroup.add(hardhatObj);

  // Signature 3D Black Wayfarer Sunglasses / Clear Eyeglasses
  const wayfarers = createWayfarerGlasses({ includeTemples: true });
  wayfarers.position.set(0, 0.135, 0.795);
  wayfarers.scale.set(1.16, 1.14, 1.14);
  wayfarers.userData.setMode(config.glassesMode);
  headPivot.add(wayfarers);

  // =========================================================================
  // 8. LIVE 60-FPS MOTION & 52-BLENDSHAPE RIG SOLVER
  // =========================================================================
  const hairSpring = {
    rx: 0,
    rz: 0,
    vx: 0,
    vz: 0,
    prevHeadPitch: 0,
    prevHeadRoll: 0,
    prevHeadYaw: 0
  };

  let normalFrameSkip = 0;

  function update(motion, dt = 0.016, elapsed = 0) {
    const bs = motion.blendshapes || {};
    const pose = motion.headPose || { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0, tz: 0 };
    const intensity = motion.expressionIntensity ?? 1.0;
    const hairBounce = motion.hairBounce ?? 1.0;
    const torsoFollow = motion.torsoFollow ?? 0.32;

    // 1. Breathing & Natural Upper-Body / Neck / Head Kinematic Chain
    const breath = Math.sin(elapsed * 1.9) * 0.012;
    torsoGroup.position.y = -1.35 + breath;
    torsoGroup.rotation.y = pose.yaw * torsoFollow * 0.55;
    torsoGroup.rotation.x = pose.pitch * torsoFollow * 0.30 + breath * 0.4;
    torsoGroup.rotation.z = pose.roll * torsoFollow * 0.25;

    neckJoint.position.y = -0.55 + breath;
    neckJoint.rotation.y = pose.yaw * 0.35;
    neckJoint.rotation.x = pose.pitch * 0.30;
    neckJoint.rotation.z = pose.roll * 0.30;

    headPivot.rotation.y = pose.yaw * 0.65;
    headPivot.rotation.x = pose.pitch * 0.70;
    headPivot.rotation.z = pose.roll * 0.70;
    headPivot.position.x = (pose.tx || 0) * 0.35;
    headPivot.position.y = 0.88 + (pose.ty || 0) * 0.25;

    // 2. Secondary Spring-Damper Physics on Swept Quiff Hair
    const safeDt = Math.min(0.04, Math.max(0.004, dt));
    const dPitch = (pose.pitch - hairSpring.prevHeadPitch) / safeDt;
    const dRoll = (pose.roll - hairSpring.prevHeadRoll) / safeDt;
    const dYaw = (pose.yaw - hairSpring.prevHeadYaw) / safeDt;
    hairSpring.prevHeadPitch = pose.pitch;
    hairSpring.prevHeadRoll = pose.roll;
    hairSpring.prevHeadYaw = pose.yaw;

    const stiffness = 140;
    const damping = 12;
    hairSpring.vx += (-dPitch * 0.045 * hairBounce - stiffness * hairSpring.rx - damping * hairSpring.vx) * safeDt;
    hairSpring.vz +=
      ((dRoll * 0.045 - dYaw * 0.03) * hairBounce - stiffness * hairSpring.rz - damping * hairSpring.vz) * safeDt;
    hairSpring.rx = THREE.MathUtils.clamp(hairSpring.rx + hairSpring.vx * safeDt, -0.16, 0.16);
    hairSpring.rz = THREE.MathUtils.clamp(hairSpring.rz + hairSpring.vz * safeDt, -0.16, 0.16);

    quiffPhysicsGroup.rotation.x = hairSpring.rx;
    quiffPhysicsGroup.rotation.z = hairSpring.rz;
    quiffPhysicsGroup.scale.set(1, config.hairVolume, 1);

    // 3. Eye Gaze, Blinking & Warm Smile Squint
    const blinkL = THREE.MathUtils.clamp(bs.eyeBlinkLeft || 0, 0, 1);
    const blinkR = THREE.MathUtils.clamp(bs.eyeBlinkRight || 0, 0, 1);
    const wideL = THREE.MathUtils.clamp((bs.eyeWideLeft || 0) * intensity, 0, 0.6);
    const wideR = THREE.MathUtils.clamp((bs.eyeWideRight || 0) * intensity, 0, 0.6);

    const fs = config.faceSculpt || {};
    const formalF = THREE.MathUtils.clamp((fs.formalCompose ?? 68) / 100, 0, 1);
    const eyeScale = THREE.MathUtils.clamp(1 + (fs.eyeSize ?? -28) * 0.0054, 0.68, 1.15);
    const eyeScaleDelta = 1 - eyeScale;
    const eyeShiftX = THREE.MathUtils.clamp((fs.eyeSpacing ?? -4) * 0.0014, -0.045, 0.045);
    const lidFocus = THREE.MathUtils.clamp((fs.eyeFocus ?? 48) / 100, 0, 1);
    const browFocusF = THREE.MathUtils.clamp((fs.browFocus ?? 34) / 100, -0.4, 0.8);
    const jawTaperF = THREE.MathUtils.clamp((fs.jawSculpt ?? 22) / 100, -0.35, 0.6);
    const speakingRelease3D = 1.0 - THREE.MathUtils.clamp((bs.jawOpen || 0) * 2.4, 0, 1);
    const smileDamp = 1.0 - formalF * 0.58 * speakingRelease3D;
    const wideDamp = 1.0 - formalF * 0.78;
    const browUpDamp = 1.0 - formalF * 0.55;

    const smileL = THREE.MathUtils.clamp((bs.mouthSmileLeft || 0) * intensity * smileDamp, 0, 1.15);
    const smileR = THREE.MathUtils.clamp((bs.mouthSmileRight || 0) * intensity * smileDamp, 0, 1.15);
    const squintL = THREE.MathUtils.clamp((bs.eyeSquintLeft || 0) * 0.6 + smileL * 0.35 + lidFocus * 0.28, 0, 0.85);
    const squintR = THREE.MathUtils.clamp((bs.eyeSquintRight || 0) * 0.6 + smileR * 0.35 + lidFocus * 0.28, 0, 0.85);

    // Gaze direction
    const gazeX =
      ((bs.eyeLookOutRight || 0) - (bs.eyeLookInRight || 0) + (bs.eyeLookInLeft || 0) - (bs.eyeLookOutLeft || 0)) *
        0.5 +
      (motion.gazeX || 0);
    const gazeY =
      ((bs.eyeLookUpLeft || 0) + (bs.eyeLookUpRight || 0) - (bs.eyeLookDownLeft || 0) - (bs.eyeLookDownRight || 0)) *
        0.5 +
      (motion.gazeY || 0);

    eyes.forEach((eye) => {
      const isViewerLeft = eye.side === -1; // character's right eye
      const bl = isViewerLeft ? blinkR : blinkL;
      const wd = (isViewerLeft ? wideR : wideL) * wideDamp;
      const sq = isViewerLeft ? squintR : squintL;

      eye.eyeSocketGroup.scale.set(eyeScale, eyeScale * 0.96, eyeScale);
      eye.eyeSocketGroup.position.x = eye.side * (0.285 + eyeShiftX);
      eye.eyeSocketGroup.position.z = 0.548 + eyeScaleDelta * 0.058;

      eye.eyeball.rotation.y = THREE.MathUtils.clamp(gazeX * 0.36, -0.34, 0.34);
      eye.eyeball.rotation.x = THREE.MathUtils.clamp(-gazeY * 0.28, -0.24, 0.24);

      // Upper lid closes from resting open angle (-0.52 + lidFocus * 0.15) down to +0.26 (closed)
      const openUpperAngle = -0.52 + lidFocus * 0.15 - wd * 0.18;
      eye.uLidGroup.rotation.x = THREE.MathUtils.lerp(openUpperAngle, 0.26, bl);
      // Lower lid rises subtly with lidFocus, blink or smile squint for sharp executive gaze
      const openLowerAngle = 0.42 - lidFocus * 0.08;
      eye.lLidGroup.rotation.x = THREE.MathUtils.lerp(openLowerAngle, 0.05, Math.max(bl * 0.65, sq * 0.48));
    });

    // 4. Sculpted 3D Eyebrow Articulation (with calm, lowered formal brow posture)
    const bInnerUp = THREE.MathUtils.clamp((bs.browInnerUp || 0) * intensity * browUpDamp, 0, 1.1);
    const bDownL = THREE.MathUtils.clamp((bs.browDownLeft || 0) * intensity, 0, 1.0);
    const bDownR = THREE.MathUtils.clamp((bs.browDownRight || 0) * intensity, 0, 1.0);
    const bOutUpL = THREE.MathUtils.clamp((bs.browOuterUpLeft || 0) * intensity * browUpDamp, 0, 1.1);
    const bOutUpR = THREE.MathUtils.clamp((bs.browOuterUpRight || 0) * intensity * browUpDamp, 0, 1.1);

    brows.forEach((b) => {
      const isViewerLeft = b.side === -1;
      const down = isViewerLeft ? bDownR : bDownL;
      const outUp = isViewerLeft ? bOutUpR : bOutUpL;

      b.browPivot.position.y =
        b.baseY - browFocusF * 0.026 + (bInnerUp * 0.032 + outUp * 0.028 - down * 0.030);
      b.browPivot.rotation.z =
        b.side * (outUp * 0.14 - bInnerUp * 0.12 - down * 0.10 - browFocusF * 0.05);
    });

    // 5. Real-Time Facial Vertex Morphing (Jaw, Broad Smile, Speech Pucker/Funnel, Cheeks, Brows)
    const jawOpen = THREE.MathUtils.clamp((bs.jawOpen || 0) * intensity, 0, 1.05);
    const pucker = THREE.MathUtils.clamp(
      Math.max(bs.mouthPucker || 0, (bs.mouthFunnel || 0) * 0.85) * intensity,
      0,
      1.0
    );
    const mouthShiftX = ((bs.mouthRight || 0) - (bs.mouthLeft || 0)) * 0.045 * intensity;
    const avgSmile = (smileL + smileR) * 0.5;

    const formalLipClose3D = formalF * speakingRelease3D;
    const sealFactor3D = THREE.MathUtils.clamp(formalLipClose3D * 1.35, 0, 1);

    // Lower jaw & teeth movement (hide/retract teeth behind outer lip plane when mouth is sealed at rest!)
    const showTeethNow = jawOpen > 0.035 || avgSmile > 0.24 || sealFactor3D < 0.45;
    upperTeeth.visible = showTeethNow;
    lowerJawTeethGroup.visible = showTeethNow;
    upperTeeth.position.z = 0.455 - sealFactor3D * 0.22;
    lowerJawTeethGroup.position.y = -jawOpen * 0.155 - avgSmile * 0.024;
    lowerJawTeethGroup.position.z = -jawOpen * 0.035 - sealFactor3D * 0.22;

    for (let idx = 0; idx < vertCount; idx++) {
      const m = morphMeta[idx];
      let x = basePositions[idx * 3];
      let y = basePositions[idx * 3 + 1];
      let z = basePositions[idx * 3 + 2];

      // Jaw & Lower Lip Opening
      if (m.jawWeight > 0.001) {
        y -= m.jawWeight * (jawOpen * 0.195 + avgSmile * 0.034);
        z -= m.jawWeight * jawOpen * 0.055;
        x += m.jawWeight * mouthShiftX;
      }

      // Seal oral pocket slit flush to lip plane at rest in formal mode; release automatically when speaking!
      if (m.isOralPocket > 0.001 && sealFactor3D > 0.001) {
        z += m.isOralPocket * sealFactor3D * 0.345;
      }

      // Upper & Lower Lip Articulation (with dignified closed lip seam at rest in formal mode!)
      if (m.isUpperLip > 0.001) {
        y += m.isUpperLip * (avgSmile * 0.046 + jawOpen * 0.016 + pucker * 0.014 - sealFactor3D * 0.044);
        z += m.isUpperLip * (pucker * 0.048 - avgSmile * 0.012 + sealFactor3D * 0.016);
        x += m.isUpperLip * mouthShiftX;
      }

      if (m.isLowerLip > 0.001) {
        y += m.isLowerLip * (sealFactor3D * 0.052);
        z += m.isLowerLip * (pucker * 0.048 - avgSmile * 0.010 + sealFactor3D * 0.018);
      }

      // Mouth Corners (Smile widens & lifts corners; Pucker narrows corners inward!)
      if (m.cornerLeft > 0.001) {
        x -= m.cornerLeft * (smileR * 0.068 - pucker * 0.062);
        y += m.cornerLeft * (smileR * 0.062 - pucker * 0.012);
        z -= m.cornerLeft * smileR * 0.026;
      }
      if (m.cornerRight > 0.001) {
        x += m.cornerRight * (smileL * 0.068 - pucker * 0.062);
        y += m.cornerRight * (smileL * 0.062 - pucker * 0.012);
        z -= m.cornerRight * smileL * 0.026;
      }

      // Cheek Apple Lift on Smile
      if (m.cheekLeft > 0.001) {
        y += m.cheekLeft * smileR * 0.032;
        z += m.cheekLeft * smileR * 0.022;
      }
      if (m.cheekRight > 0.001) {
        y += m.cheekRight * smileL * 0.032;
        z += m.cheekRight * smileL * 0.022;
      }

      // Brow Ridge Skin Follow
      if (m.browInner > 0.001) {
        y += m.browInner * (bInnerUp * 0.034 - (bDownL + bDownR) * 0.018 - browFocusF * 0.018);
      }
      if (m.browOuterL > 0.001) {
        y += m.browOuterL * (bOutUpR * 0.030 - bDownR * 0.024 - browFocusF * 0.016);
      }
      if (m.browOuterR > 0.001) {
        y += m.browOuterR * (bOutUpL * 0.030 - bDownL * 0.024 - browFocusF * 0.016);
      }

      // Watertight 3D Eye Socket Rim Contraction & Spacing Follow
      if (m.eyeLWeight > 0.001) {
        x += m.eyeLWeight * ((-0.285 - x) * eyeScaleDelta * 0.88 - eyeShiftX);
        y += m.eyeLWeight * ((0.14 - y) * eyeScaleDelta * 0.96);
        z += m.eyeLWeight * eyeScaleDelta * 0.175;
      }
      if (m.eyeRWeight > 0.001) {
        x += m.eyeRWeight * ((0.285 - x) * eyeScaleDelta * 0.88 + eyeShiftX);
        y += m.eyeRWeight * ((0.14 - y) * eyeScaleDelta * 0.96);
        z += m.eyeRWeight * eyeScaleDelta * 0.175;
      }

      // Formal Executive Cheekbone & Jawline Taper
      if (m.jawTaperWeight > 0.001 && Math.abs(jawTaperF) > 0.001) {
        x *= 1.0 - m.jawTaperWeight * jawTaperF * 0.14;
      }

      livePositions[idx * 3] = x;
      livePositions[idx * 3 + 1] = y;
      livePositions[idx * 3 + 2] = z;
    }

    posAttr.needsUpdate = true;
    normalFrameSkip = (normalFrameSkip + 1) % 2;
    if (normalFrameSkip === 0) {
      headGeom.computeVertexNormals();
    }
  }

  // =========================================================================
  // 9. CLONE BUILDER CUSTOMIZATION API (LIVE PREVIEW OF REALSYNCDYNAMICS.AI BUILDER)
  // =========================================================================
  function applyBuilderConfig(partial) {
    Object.assign(config, partial);

    if (partial.glassesMode !== undefined) {
      wayfarers.userData.setMode(config.glassesMode);
    }
    if (partial.showEarStuds !== undefined) {
      earStuds.forEach((s) => {
        s.visible = config.showEarStuds;
      });
    }
    if (partial.showChoker !== undefined) {
      chokerGroup.visible = config.showChoker;
    }
    if (partial.skinHex !== undefined || partial.stubbleAmount !== undefined) {
      const nextSkin = createSkinTextures({
        skinHex: config.skinHex,
        stubbleAmount: config.stubbleAmount
      });
      headSkinMat.map.dispose();
      headSkinMat.bumpMap.dispose();
      headSkinMat.map = nextSkin.map;
      headSkinMat.bumpMap = nextSkin.bumpMap;
      headSkinMat.needsUpdate = true;
      plainSkinMat.color.set(config.skinHex);
    }
    if (partial.skinHex !== undefined || partial.showTattoo !== undefined) {
      chestSkinMat.map.dispose();
      chestSkinMat.map = createChestSkinTexture({
        skinHex: config.skinHex,
        showTattoo: config.showTattoo
      });
      chestSkinMat.needsUpdate = true;
    }
    if (partial.hairHighlightHex !== undefined) {
      hairGoldMat.color.set(config.hairHighlightHex);
    }
    if (partial.hairBaseHex !== undefined) {
      hairMidMat.color.set(config.hairBaseHex);
    }
    if (partial.outfitMode !== undefined || partial.jacketHex !== undefined || partial.shirtHex !== undefined) {
      if (config.outfitMode === 'minimal-shirt' || config.outfitMode === 'casual' || config.outfitMode === 'sport') {
        blazerGroup.visible = false;
        whiteShirtMat.color.set(config.shirtHex || '#111726');
      } else if (config.outfitMode === 'cyber-jacket') {
        blazerGroup.visible = true;
        blazerMat.color.set(config.jacketHex || '#0b1326');
        lapelMat.color.set(config.jacketHex || '#102042');
        whiteShirtMat.color.set(config.shirtHex || '#0d1526');
        cyberTrims.forEach((t) => (t.visible = true));
      } else {
        blazerGroup.visible = true;
        blazerMat.color.set(config.jacketHex || '#11141c');
        lapelMat.color.set(config.jacketHex || '#151923');
        whiteShirtMat.color.set(config.shirtHex || '#f4f7fc');
        cyberTrims.forEach((t) => (t.visible = false));
      }
    }
    if (partial.headwear !== undefined) {
      capObj.visible = partial.headwear === 'cap';
      hardhatObj.visible = partial.headwear === 'hardhat';
      quiffPhysicsGroup.visible = partial.headwear === 'none';
    }
  }

  return {
    root,
    config,
    update,
    applyBuilderConfig
  };
}

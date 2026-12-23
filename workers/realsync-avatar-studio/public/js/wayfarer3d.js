import * as THREE from 'three';

/**
 * Builds curved 3D Designer Black Wayfarer Sunglasses (with Dark / Cyber-Tint / Off modes)
 * Reusable on both the 360° Sculpted Character Rig and the Cinema Neural-3D Depth Rig.
 */
export function createWayfarerGlasses({ includeTemples = true } = {}) {
  const group = new THREE.Group();
  group.name = 'WayfarerGlasses';

  const frameMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0d13,
    roughness: 0.18,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.6
  });

  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x060a14,
    roughness: 0.04,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.94,
    envMapIntensity: 2.6,
    depthWrite: true
  });

  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4f3,
    metalness: 0.95,
    roughness: 0.16
  });

  // Helper to create rounded trapezoidal lens path (side = -1 or +1)
  const makeLensPath = (side, inset = 0) => {
    const s = side;
    // Inner top, outer top, outer bottom, inner bottom
    const xInTop = s * (0.105 + inset);
    const xOutTop = s * (0.535 - inset);
    const xOutBot = s * (0.485 - inset);
    const xInBot = s * (0.135 + inset);

    const yTopIn = 0.125 - inset;
    const yTopOut = 0.145 - inset;
    const yBotOut = -0.150 + inset;
    const yBotIn = -0.140 + inset;

    const p = inset === 0 ? new THREE.Path() : new THREE.Shape();
    // Ensure consistent winding order by building symmetric coordinates and ordering CCW
    const pts =
      s > 0
        ? [
            [xInTop, yTopIn],
            [xOutTop, yTopOut],
            [xOutBot, yBotOut],
            [xInBot, yBotIn]
          ]
        : [
            [xOutTop, yTopOut],
            [xInTop, yTopIn],
            [xInBot, yBotIn],
            [xOutBot, yBotOut]
          ];

    p.moveTo(pts[0][0] * 0.65 + pts[1][0] * 0.35, pts[0][1]);
    for (let i = 0; i < 4; i++) {
      const curr = pts[(i + 1) % 4];
      const next = pts[(i + 2) % 4];
      const prev = pts[i];
      const p1x = curr[0] + (prev[0] - curr[0]) * 0.22;
      const p1y = curr[1] + (prev[1] - curr[1]) * 0.22;
      const p2x = curr[0] + (next[0] - curr[0]) * 0.22;
      const p2y = curr[1] + (next[1] - curr[1]) * 0.22;
      p.lineTo(p1x, p1y);
      p.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
    }
    p.closePath();
    return p;
  };

  // Outer bold Wayfarer silhouette
  const outer = new THREE.Shape();
  outer.moveTo(0, 0.145);
  // Right top brow bar + outer wing lug
  outer.bezierCurveTo(0.18, 0.165, 0.44, 0.195, 0.625, 0.182);
  outer.quadraticCurveTo(0.655, 0.18, 0.648, 0.115);
  outer.lineTo(0.605, 0.08);
  // Right outer cheek rim
  outer.bezierCurveTo(0.575, -0.04, 0.545, -0.185, 0.44, -0.195);
  // Right bottom rim
  outer.bezierCurveTo(0.30, -0.208, 0.16, -0.185, 0.105, -0.075);
  // Keyhole nose bridge cutout
  outer.quadraticCurveTo(0.068, 0.045, 0, 0.052);
  outer.quadraticCurveTo(-0.068, 0.045, -0.105, -0.075);
  // Left bottom rim
  outer.bezierCurveTo(-0.16, -0.185, -0.30, -0.208, -0.44, -0.195);
  // Left outer cheek rim
  outer.bezierCurveTo(-0.545, -0.185, -0.575, -0.04, -0.605, 0.08);
  outer.lineTo(-0.648, 0.115);
  outer.quadraticCurveTo(-0.655, 0.18, -0.625, 0.182);
  outer.bezierCurveTo(-0.44, 0.195, -0.18, 0.165, 0, 0.145);
  outer.closePath();

  outer.holes.push(makeLensPath(1, 0));
  outer.holes.push(makeLensPath(-1, 0));

  const applyWrapCurve = (geom, zOffset = 0) => {
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      // Pantoscopic tilt (bottom tilted slightly inward) + cylindrical face wrap
      const wrapZ = -0.19 * x * x + y * 0.07 + zOffset;
      pos.setZ(i, z + wrapZ);
    }
    geom.computeVertexNormals();
    return geom;
  };

  const frameGeom = applyWrapCurve(
    new THREE.ExtrudeGeometry(outer, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.013,
      bevelSize: 0.011,
      bevelSegments: 4,
      curveSegments: 24
    })
  );
  const frameMesh = new THREE.Mesh(frameGeom, frameMat);
  frameMesh.castShadow = true;
  group.add(frameMesh);

  // Curved Left & Right Lenses
  [-1, 1].forEach((side) => {
    const lShape = makeLensPath(side, -0.006);
    const lGeom = applyWrapCurve(
      new THREE.ExtrudeGeometry(lShape, {
        depth: 0.014,
        bevelEnabled: false,
        curveSegments: 24
      }),
      0.016
    );
    const lensMesh = new THREE.Mesh(lGeom, lensMat);
    group.add(lensMesh);

    // Classic silver Wayfarer oval rivet pin on front outer wing
    const pinGeom = new THREE.CapsuleGeometry(0.008, 0.026, 4, 8);
    pinGeom.rotateZ(Math.PI * 0.5);
    const pin = new THREE.Mesh(pinGeom, silverMat);
    const px = side * 0.585;
    const py = 0.132;
    pin.position.set(px, py, 0.056 - 0.19 * px * px + py * 0.07);
    pin.rotation.y = -side * 0.22;
    group.add(pin);
  });

  // Sculpted 3D Temple Arms extending over the ears
  if (includeTemples) {
    [-1, 1].forEach((side) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.615, 0.135, -0.055),
        new THREE.Vector3(side * 0.68, 0.125, -0.35),
        new THREE.Vector3(side * 0.725, 0.115, -0.72),
        new THREE.Vector3(side * 0.715, 0.065, -0.92),
        new THREE.Vector3(side * 0.695, -0.03, -1.01)
      ]);
      const armGeom = new THREE.TubeGeometry(curve, 24, 0.024, 8, false);
      // Flatten arm cross-section horizontally into acetate temple bar
      const pos = armGeom.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        // Compress X thickness around temple path slightly
        const centerLineX = side * 0.69;
        pos.setX(i, centerLineX + (x - centerLineX) * 0.48);
      }
      armGeom.computeVertexNormals();
      const arm = new THREE.Mesh(armGeom, frameMat);
      arm.castShadow = true;
      group.add(arm);
    });
  }

  /**
   * Switch eyewear mode: 'dark' | 'tint' | 'clear-glasses' | 'off'
   */
  group.userData.setMode = (mode) => {
    if (mode === 'off') {
      group.visible = false;
    } else if (mode === 'clear-glasses') {
      group.visible = true;
      frameMat.color.setHex(0x1f2937);
      lensMat.color.setHex(0xdbeafe);
      lensMat.opacity = 0.16;
      lensMat.depthWrite = false;
    } else if (mode === 'tint') {
      group.visible = true;
      frameMat.color.setHex(0x0b0d13);
      lensMat.color.setHex(0x091933);
      lensMat.opacity = 0.50;
      lensMat.depthWrite = false;
    } else {
      group.visible = true;
      frameMat.color.setHex(0x0b0d13);
      lensMat.color.setHex(0x060912);
      lensMat.opacity = 0.93;
      lensMat.depthWrite = true;
    }
  };

  return group;
}

/**
 * jeep3d.js — Real-Time 3D Jeep Wrangler Sahara Unlimited (JL) Diorama Layer
 * Integrates Three.js r160 directly into MapLibre GL JS WebGL context (CustomLayerInterface 3D).
 *
 * Authentic Jeep Wrangler Sahara (JL) signature details:
 *   1. Body-color Punk'n Metallic Orange painted trapezoidal fender flares (with thin black inner lip)
 *   2. Wide Sahara black moulded side steps running between front and rear fenders
 *   3. Body-color Punk'n Metallic Orange surrounds around all 7 front grille slots + Satin Platinum / Silver round LED headlight bezels & front bumper applique
 *   4. Black tow hooks & clean sculpted Sahara hood (no Rubicon vents or red hooks)
 *   5. Bi-color machine-faced diamond silver / anthracite 5-spoke Sahara alloy wheels + matching 5th spare
 */
(() => {
  'use strict';

  const DIORAMA_SCALE = 3.15;

  function createRadialGlowTexture(innerRgba, midRgba, outerRgba) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.42, midRgba);
    grad.addColorStop(1, outerRgba);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new window.THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Soft conical beam texture projected onto the asphalt ahead of the two round Wrangler LED headlights.
   */
  function createHeadlightBeamTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, 128, 256);
    const grad = ctx.createLinearGradient(64, 250, 64, 6);
    grad.addColorStop(0, 'rgba(255, 246, 222, 0.94)');
    grad.addColorStop(0.24, 'rgba(255, 234, 190, 0.58)');
    grad.addColorStop(0.64, 'rgba(255, 198, 124, 0.19)');
    grad.addColorStop(1, 'rgba(255, 165, 80, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(52, 252);
    ctx.lineTo(6, 4);
    ctx.lineTo(122, 4);
    ctx.lineTo(76, 252);
    ctx.closePath();
    ctx.fill();

    ctx.globalCompositeOperation = 'destination-in';
    const sideMask = ctx.createLinearGradient(0, 0, 128, 0);
    sideMask.addColorStop(0, 'rgba(0,0,0,0)');
    sideMask.addColorStop(0.18, 'rgba(0,0,0,0.85)');
    sideMask.addColorStop(0.5, 'rgba(0,0,0,1)');
    sideMask.addColorStop(0.82, 'rgba(0,0,0,0.85)');
    sideMask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sideMask;
    ctx.fillRect(0, 0, 128, 256);

    const tex = new window.THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Builds an authentic Jeep Wrangler Sahara 18" bi-color diamond-cut silver / anthracite alloy wheel.
   */
  function buildSaharaAlloyWheel(THREE, materials, radius = 0.42, width = 0.285) {
    const wheel = new THREE.Group();

    // All-Terrain Sahara road/trail tire carcass
    const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 28);
    tireGeo.rotateZ(Math.PI / 2);
    wheel.add(new THREE.Mesh(tireGeo, materials.tireRubber));

    // Clean sculpted tire sidewalls
    const shoulderGeo = new THREE.TorusGeometry(radius * 0.85, width * 0.14, 10, 28);
    shoulderGeo.rotateY(Math.PI / 2);
    const leftShoulder = new THREE.Mesh(shoulderGeo, materials.tireRubber);
    leftShoulder.position.x = -width * 0.36;
    const rightShoulder = new THREE.Mesh(shoulderGeo, materials.tireRubber);
    rightShoulder.position.x = width * 0.36;
    wheel.add(leftShoulder, rightShoulder);

    // Subtle All-Terrain tread blocks (16 refined road/trail blocks)
    const lugGeo = new THREE.BoxGeometry(width * 0.88, 0.024, 0.072);
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI * 2) / 16;
      const lug = new THREE.Mesh(lugGeo, materials.tireLug);
      lug.position.set(0, Math.cos(angle) * (radius + 0.006), Math.sin(angle) * (radius + 0.006));
      lug.rotation.x = -angle;
      wheel.add(lug);
    }

    // Dark anthracite painted inner alloy barrel / pocket
    const pocketGeo = new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, width * 0.96, 24);
    pocketGeo.rotateZ(Math.PI / 2);
    wheel.add(new THREE.Mesh(pocketGeo, materials.alloyPocket));

    // Machined diamond-cut bright silver outer lip ring on both faces
    const lipGeo = new THREE.TorusGeometry(radius * 0.62, 0.026, 8, 28);
    lipGeo.rotateY(Math.PI / 2);
    [-width * 0.47, width * 0.47].forEach((lx) => {
      const lip = new THREE.Mesh(lipGeo, materials.diamondSilver);
      lip.position.x = lx;
      wheel.add(lip);
    });

    // Twin-spoke Sahara diamond-cut silver spokes (5 twin pairs) visible on both sides
    const spokeGeo = new THREE.BoxGeometry(width * 1.01, radius * 0.56, 0.038);
    for (let s = 0; s < 5; s++) {
      const baseAngle = (s * Math.PI * 2) / 5;
      [-0.13, 0.13].forEach((offsetAngle) => {
        const a = baseAngle + offsetAngle;
        const spoke = new THREE.Mesh(spokeGeo, materials.diamondSilver);
        spoke.position.set(
          0,
          Math.cos(a) * (radius * 0.33),
          Math.sin(a) * (radius * 0.33)
        );
        spoke.rotation.x = -a;
        wheel.add(spoke);
      });
    }

    // Center machined silver cap + dark Jeep hub emblem
    const capGeo = new THREE.CylinderGeometry(radius * 0.21, radius * 0.21, width * 1.03, 18);
    capGeo.rotateZ(Math.PI / 2);
    wheel.add(new THREE.Mesh(capGeo, materials.satinPlatinum));

    const hubDotGeo = new THREE.CylinderGeometry(radius * 0.11, radius * 0.11, width * 1.05, 14);
    hubDotGeo.rotateZ(Math.PI / 2);
    wheel.add(new THREE.Mesh(hubDotGeo, materials.blackTrim));

    return wheel;
  }

  /**
   * Builds a beveled box via ExtrudeGeometry for crisp automotive chamfered panels.
   */
  function createBeveledPanel(THREE, w, h, d, bevel = 0.035) {
    const iw = Math.max(0.05, w - bevel * 2);
    const ih = Math.max(0.05, h - bevel * 2);
    const shape = new THREE.Shape();
    const hw = iw / 2;
    const hh = ih / 2;
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(hw, hh);
    shape.lineTo(-hw, hh);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.04, d - bevel * 2),
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: bevel,
      bevelThickness: bevel,
    });
    geo.center();
    return geo;
  }

  /**
   * Constructs the complete 3D Jeep Wrangler Sahara Unlimited (JL) hierarchy.
   */
  function buildJeepWranglerMesh(THREE) {
    const root = new THREE.Group(); // Sits on ground y = 0, yaw-aligned to street
    const sprungBody = new THREE.Group(); // Animates suspension bounce / pitch / roll

    const materials = {
      punknPaint: new THREE.MeshPhysicalMaterial({
        color: 0xff5500,
        emissive: 0x2d0a00,
        emissiveIntensity: 0.44,
        metalness: 0.34,
        roughness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.1,
      }),
      satinPlatinum: new THREE.MeshPhysicalMaterial({
        color: 0xdbe3ee,
        emissive: 0x1e2530,
        emissiveIntensity: 0.28,
        metalness: 0.78,
        roughness: 0.22,
        clearcoat: 0.65,
      }),
      diamondSilver: new THREE.MeshPhysicalMaterial({
        color: 0xe5ecf5,
        emissive: 0x1b222c,
        emissiveIntensity: 0.25,
        metalness: 0.85,
        roughness: 0.18,
        clearcoat: 0.8,
      }),
      alloyPocket: new THREE.MeshStandardMaterial({
        color: 0x222836,
        roughness: 0.42,
        metalness: 0.65,
      }),
      hardtopBlack: new THREE.MeshStandardMaterial({
        color: 0x161a23,
        roughness: 0.5,
        metalness: 0.18,
      }),
      blackTrim: new THREE.MeshStandardMaterial({
        color: 0x10131a,
        roughness: 0.66,
        metalness: 0.24,
      }),
      saharaBumper: new THREE.MeshStandardMaterial({
        color: 0x161b25,
        roughness: 0.54,
        metalness: 0.32,
      }),
      smokedGlass: new THREE.MeshPhysicalMaterial({
        color: 0x0b1526,
        emissive: 0x081120,
        emissiveIntensity: 0.35,
        metalness: 0.15,
        roughness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.88,
      }),
      tireRubber: new THREE.MeshStandardMaterial({
        color: 0x15181f,
        roughness: 0.86,
        metalness: 0.06,
      }),
      tireLug: new THREE.MeshStandardMaterial({
        color: 0x0e1015,
        roughness: 0.9,
        metalness: 0.04,
      }),
      headlightLens: new THREE.MeshBasicMaterial({
        color: 0xfff9eb,
      }),
      fogLightLens: new THREE.MeshBasicMaterial({
        color: 0xfff3d6,
      }),
      taillightRed: new THREE.MeshBasicMaterial({
        color: 0xff2a1a,
      }),
      hazardAmber: new THREE.MeshBasicMaterial({
        color: 0xff9e00,
      }),
      hazardDim: new THREE.MeshStandardMaterial({
        color: 0x6b3400,
        emissive: 0xff7b00,
        emissiveIntensity: 0.36,
        roughness: 0.28,
      }),
    };

    // -----------------------------------------------------------------------
    // 1. Ground Contact Shadow + Warm Under-Chassis Glow + Volumetric Headlights
    // -----------------------------------------------------------------------
    const underGlowTex = createRadialGlowTexture(
      'rgba(255, 92, 0, 0.38)',
      'rgba(10, 12, 16, 0.54)',
      'rgba(0, 0, 0, 0)'
    );
    const underPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 6.2),
      new THREE.MeshBasicMaterial({
        map: underGlowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    underPlane.rotation.x = -Math.PI / 2;
    underPlane.position.set(0, 0.02, 0.05);
    root.add(underPlane);

    const beamTex = createHeadlightBeamTexture();
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const headlightGroup = new THREE.Group();
    [-0.56, 0.56].forEach((xOff) => {
      const groundBeam = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 6.4), beamMat);
      groundBeam.rotation.x = -Math.PI / 2;
      groundBeam.position.set(xOff * 1.15, 0.035, -5.45);
      groundBeam.rotation.z = xOff < 0 ? 0.055 : -0.055;
      headlightGroup.add(groundBeam);

      const airBeam = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 4.9), beamMat);
      airBeam.rotation.x = -Math.PI / 2 + 0.17;
      airBeam.position.set(xOff * 1.05, 0.44, -4.62);
      headlightGroup.add(airBeam);
    });

    const tailGlowTex = createRadialGlowTexture(
      'rgba(255, 42, 24, 0.42)',
      'rgba(255, 42, 24, 0.14)',
      'rgba(0, 0, 0, 0)'
    );
    const tailPool = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 1.5),
      new THREE.MeshBasicMaterial({
        map: tailGlowTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    tailPool.rotation.x = -Math.PI / 2;
    tailPool.position.set(0, 0.03, 2.85);
    headlightGroup.add(tailPool);

    root.add(headlightGroup);

    // -----------------------------------------------------------------------
    // 2. Four 18" Bi-Color Sahara Alloy Wheels + Axles + Wide Sahara Side Steps
    // -----------------------------------------------------------------------
    const wheelPositions = [
      [-0.91, 0.42, -1.48], // Front Left
      [0.91, 0.42, -1.48],  // Front Right
      [-0.91, 0.42, 1.46],  // Rear Left
      [0.91, 0.42, 1.46],   // Rear Right
    ];
    wheelPositions.forEach(([wx, wy, wz]) => {
      const w = buildSaharaAlloyWheel(THREE, materials, 0.42, 0.285);
      w.position.set(wx, wy, wz);
      root.add(w);
    });

    const axleGeo = new THREE.CylinderGeometry(0.052, 0.052, 1.7, 10);
    axleGeo.rotateZ(Math.PI / 2);
    [-1.48, 1.46].forEach((az) => {
      const axle = new THREE.Mesh(axleGeo, materials.blackTrim);
      axle.position.set(0, 0.41, az);
      root.add(axle);
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 4.16), materials.blackTrim);
    chassis.position.set(0, 0.52, 0);
    sprungBody.add(chassis);

    // Signature Jeep Wrangler Sahara Wide Flat Black Side Steps (pedane laterali sottoporta)
    [-0.91, 0.91].forEach((sx) => {
      const stepPlatform = new THREE.Mesh(
        createBeveledPanel(THREE, 0.24, 0.065, 2.04, 0.018),
        materials.saharaBumper
      );
      stepPlatform.position.set(sx, 0.475, -0.01);
      sprungBody.add(stepPlatform);

      // Non-slip step tread pad + subtle outer satin trim edge
      const treadPad = new THREE.Mesh(
        new THREE.BoxGeometry(0.17, 0.018, 1.86),
        materials.blackTrim
      );
      treadPad.position.set(sx * 1.01, 0.512, -0.01);
      sprungBody.add(treadPad);
    });

    // -----------------------------------------------------------------------
    // 3. Punk'n Metallic Orange Sahara Body, Smooth Sculpted Hood & 7-Slot Platinum Grille
    // -----------------------------------------------------------------------
    const tubMesh = new THREE.Mesh(
      createBeveledPanel(THREE, 1.66, 0.64, 2.96, 0.045),
      materials.punknPaint
    );
    tubMesh.position.set(0, 0.92, 0.68);
    sprungBody.add(tubMesh);

    // Smooth sculpted Sahara hood (clean body-color dome, zero black Rubicon vents!)
    const hoodMesh = new THREE.Mesh(
      createBeveledPanel(THREE, 1.54, 0.54, 1.46, 0.05),
      materials.punknPaint
    );
    hoodMesh.position.set(0, 0.93, -1.48);
    sprungBody.add(hoodMesh);

    const saharaHoodCrown = new THREE.Mesh(
      createBeveledPanel(THREE, 0.92, 0.065, 1.14, 0.025),
      materials.punknPaint
    );
    saharaHoodCrown.position.set(0, 1.2, -1.42);
    sprungBody.add(saharaHoodCrown);

    // Subtle silver "SAHARA" fender badge plate behind front wheel arch
    [-0.838, 0.838].forEach((bx) => {
      const saharaBadge = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.042, 0.22),
        materials.satinPlatinum
      );
      saharaBadge.position.set(bx, 1.02, -0.78);
      sprungBody.add(saharaBadge);
    });

    // Iconic Vertical 7-Slot Front Grille Fascia in Punk'n Orange
    const grilleFascia = new THREE.Mesh(
      createBeveledPanel(THREE, 1.48, 0.54, 0.12, 0.025),
      materials.punknPaint
    );
    grilleFascia.position.set(0, 0.93, -2.18);
    sprungBody.add(grilleFascia);

    // Sculpted Punk'n Metallic Orange surrounds around each of the 7 vertical dark grille slots
    // (subtle shadow seam + raised orange bezel + recessed dark intake mesh so every orange surround reads crisply)
    const slotSeamMat = new THREE.MeshStandardMaterial({
      color: 0x6b2000,
      roughness: 0.65,
      metalness: 0.15,
    });
    const slotBevelMat = new THREE.MeshPhysicalMaterial({
      color: 0xff6208,
      emissive: 0x3d1200,
      emissiveIntensity: 0.34,
      metalness: 0.38,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const slotSeamGeo = new THREE.BoxGeometry(0.092, 0.382, 0.028);
    const slotSurroundGeo = new THREE.BoxGeometry(0.082, 0.368, 0.038);
    const slotInnerGeo = new THREE.BoxGeometry(0.05, 0.332, 0.05);
    for (let i = 0; i < 7; i++) {
      const sx = (i - 3) * 0.106;
      const seam = new THREE.Mesh(slotSeamGeo, slotSeamMat);
      seam.position.set(sx, 0.93, -2.224);
      const surround = new THREE.Mesh(slotSurroundGeo, slotBevelMat);
      surround.position.set(sx, 0.93, -2.231);
      const slot = new THREE.Mesh(slotInnerGeo, materials.blackTrim);
      slot.position.set(sx, 0.93, -2.24);
      sprungBody.add(seam, surround, slot);
    }

    // 2 Iconic Round Halo LED Headlights with Satin Platinum Sahara Bezels!
    const hlPlatinumRingGeo = new THREE.CylinderGeometry(0.168, 0.168, 0.056, 24);
    hlPlatinumRingGeo.rotateX(Math.PI / 2);
    const hlInnerDarkGeo = new THREE.CylinderGeometry(0.138, 0.138, 0.064, 24);
    hlInnerDarkGeo.rotateX(Math.PI / 2);
    const hlCoreGeo = new THREE.CylinderGeometry(0.122, 0.122, 0.072, 24);
    hlCoreGeo.rotateX(Math.PI / 2);

    [-0.54, 0.54].forEach((hx) => {
      const platRing = new THREE.Mesh(hlPlatinumRingGeo, materials.satinPlatinum);
      platRing.position.set(hx, 0.96, -2.222);
      const innerBezel = new THREE.Mesh(hlInnerDarkGeo, materials.blackTrim);
      innerBezel.position.set(hx, 0.96, -2.228);
      const lens = new THREE.Mesh(hlCoreGeo, materials.headlightLens);
      lens.position.set(hx, 0.96, -2.236);
      sprungBody.add(platRing, innerBezel, lens);
    });

    // Door handles & trail mirrors
    [-0.84, 0.84].forEach((dx) => {
      [-0.22, 0.72].forEach((dz) => {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.16), materials.blackTrim);
        handle.position.set(dx, 1.08, dz);
        sprungBody.add(handle);
      });
    });

    [-0.95, 0.95].forEach((mx) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.04), materials.blackTrim);
      arm.position.set(mx * 0.88, 1.28, -0.68);
      const mirrorHead = new THREE.Mesh(
        createBeveledPanel(THREE, 0.08, 0.19, 0.15, 0.015),
        materials.blackTrim
      );
      mirrorHead.position.set(mx, 1.33, -0.68);
      sprungBody.add(arm, mirrorHead);
    });

    // -----------------------------------------------------------------------
    // 4. Raked Punk'n Windshield Frame + Freedom Hardtop + Smoked Glass
    // -----------------------------------------------------------------------
    const windshieldGroup = new THREE.Group();
    windshieldGroup.position.set(0, 1.24, -0.72);
    windshieldGroup.rotation.x = 0.34;

    const wsFrame = new THREE.Mesh(
      createBeveledPanel(THREE, 1.58, 0.62, 0.09, 0.02),
      materials.punknPaint
    );
    wsFrame.position.set(0, 0.28, 0);
    const wsGlass = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.49, 0.098), materials.smokedGlass);
    wsGlass.position.set(0, 0.28, 0);
    windshieldGroup.add(wsFrame, wsGlass);
    sprungBody.add(windshieldGroup);

    // Matte-Black 3-Piece Freedom Hardtop Cabin (contrasts crisply with Punk'n Orange body & flares)
    const hardtop = new THREE.Mesh(
      createBeveledPanel(THREE, 1.62, 0.64, 2.74, 0.045),
      materials.hardtopBlack
    );
    hardtop.position.set(0, 1.54, 0.76);
    sprungBody.add(hardtop);

    [-0.44, -0.15, 0.15, 0.44].forEach((rx) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.022, 2.32), materials.blackTrim);
      rib.position.set(rx, 1.865, 0.78);
      sprungBody.add(rib);
    });

    [-0.818, 0.818].forEach((sx) => {
      const wFront = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.44, 0.76), materials.smokedGlass);
      wFront.position.set(sx, 1.53, -0.12);
      const wMid = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.44, 0.72), materials.smokedGlass);
      wMid.position.set(sx, 1.53, 0.76);
      const wRear = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.44, 0.68), materials.smokedGlass);
      wRear.position.set(sx, 1.53, 1.58);
      sprungBody.add(wFront, wMid, wRear);
    });

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.44, 0.03), materials.smokedGlass);
    rearGlass.position.set(0, 1.54, 2.13);
    sprungBody.add(rearGlass);

    // -----------------------------------------------------------------------
    // 5. SAHARA #1 SIGNATURE: Body-Color Punk'n Orange Painted Fender Flares!
    // -----------------------------------------------------------------------
    const hazardMeshes = [];
    const flareSpecs = [
      { x: -0.9, z: -1.48, len: 1.0, isFront: true },
      { x: 0.9, z: -1.48, len: 1.0, isFront: true },
      { x: -0.9, z: 1.46, len: 0.98, isFront: false },
      { x: 0.9, z: 1.46, len: 0.98, isFront: false },
    ];
    flareSpecs.forEach(({ x, z, len, isFront }) => {
      // Painted Punk'n Metallic Orange upper fender flare!
      const paintedFlare = new THREE.Mesh(
        createBeveledPanel(THREE, 0.26, 0.135, len, 0.026),
        materials.punknPaint
      );
      paintedFlare.position.set(x, 0.955, z);
      sprungBody.add(paintedFlare);

      // Thin black lower wheel-arch liner lip for crisp architectural separation over the tire
      const archLip = new THREE.Mesh(
        new THREE.BoxGeometry(0.245, 0.028, len * 0.96),
        materials.blackTrim
      );
      archLip.position.set(x, 0.878, z);
      sprungBody.add(archLip);

      // Sahara LED DRL / Amber Turn-Signal strip integrated on the leading edge of fender flare
      const blinker = new THREE.Mesh(
        new THREE.BoxGeometry(0.19, 0.048, 0.085),
        materials.hazardDim
      );
      blinker.position.set(x * 1.02, 0.935, isFront ? z - len * 0.48 : z + len * 0.48);
      sprungBody.add(blinker);
      hazardMeshes.push(blinker);
    });

    // -----------------------------------------------------------------------
    // 6. Sahara Bumper with Satin Silver Insert, Black Tow Hooks & 5th Sahara Spare
    // -----------------------------------------------------------------------
    const frontBumper = new THREE.Mesh(
      createBeveledPanel(THREE, 1.9, 0.23, 0.28, 0.03),
      materials.saharaBumper
    );
    frontBumper.position.set(0, 0.56, -2.33);
    sprungBody.add(frontBumper);

    // Sahara Signature Satin Platinum / Silver front bumper center valance + fog light bezels!
    const silverValance = new THREE.Mesh(
      createBeveledPanel(THREE, 1.04, 0.13, 0.06, 0.015),
      materials.satinPlatinum
    );
    silverValance.position.set(0, 0.55, -2.455);
    sprungBody.add(silverValance);

    const fogBezelGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.04, 16);
    fogBezelGeo.rotateX(Math.PI / 2);
    const fogLensGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.048, 16);
    fogLensGeo.rotateX(Math.PI / 2);
    [-0.72, 0.72].forEach((fx) => {
      const fBezel = new THREE.Mesh(fogBezelGeo, materials.satinPlatinum);
      fBezel.position.set(fx, 0.56, -2.458);
      const fLens = new THREE.Mesh(fogLensGeo, materials.fogLightLens);
      fLens.position.set(fx, 0.56, -2.462);
      sprungBody.add(fBezel, fLens);
    });

    // BLACK Tow Hooks (Sahara authentic — never red!)
    [-0.42, 0.42].forEach((hx) => {
      const hook = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.105, 0.14), materials.blackTrim);
      hook.position.set(hx, 0.635, -2.475);
      sprungBody.add(hook);
    });

    // Rear Sahara bumper + satin silver lower accent + black rear tow hook
    const rearBumper = new THREE.Mesh(
      createBeveledPanel(THREE, 1.88, 0.23, 0.26, 0.03),
      materials.saharaBumper
    );
    rearBumper.position.set(0, 0.56, 2.24);
    sprungBody.add(rearBumper);

    const rearSilverAccent = new THREE.Mesh(
      createBeveledPanel(THREE, 0.96, 0.075, 0.04, 0.01),
      materials.satinPlatinum
    );
    rearSilverAccent.position.set(0, 0.52, 2.365);
    sprungBody.add(rearSilverAccent);

    const rearHook = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.13), materials.blackTrim);
    rearHook.position.set(-0.52, 0.54, 2.38);
    sprungBody.add(rearHook);

    // Square Wrangler LED Taillights
    [-0.78, 0.78].forEach((tx) => {
      const tlHousing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.11), materials.blackTrim);
      tlHousing.position.set(tx, 1.04, 2.17);
      const tlLens = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.19, 0.12), materials.taillightRed);
      tlLens.position.set(tx, 1.04, 2.175);
      sprungBody.add(tlHousing, tlLens);
    });

    // 5th Matching Sahara Bi-Color Diamond-Cut Alloy Spare Wheel on the tailgate!
    const spareWheel = buildSaharaAlloyWheel(THREE, materials, 0.41, 0.275);
    spareWheel.rotation.y = Math.PI / 2; // Orient alloy wheel face outward toward +Z rear!
    spareWheel.position.set(0, 1.08, 2.32);
    sprungBody.add(spareWheel);

    root.add(sprungBody);

    // Prevent Three.js r160 frustum culler from discarding custom-projection MapLibre meshes
    root.traverse((obj) => {
      obj.frustumCulled = false;
    });
    beamMat.side = THREE.DoubleSide;

    return {
      root,
      sprungBody,
      headlightGroup,
      beamMat,
      hazardMeshes,
      materials,
    };
  }

  /**
   * Creates the MapLibre CustomLayerInterface ('jeep-3d-wrangler') + animation controller.
   */
  function createJeep3DController() {
    const THREE = window.THREE;
    if (!THREE || !window.maplibregl) return null;

    const state = {
      lng: 11.332742,
      lat: 44.493861,
      bearingDeg: 58, // Aligned along Via Sant'Isaia by default
      visible: true,
      isDaylight: false,
      bounceStartMs: 0,
      hazardEndMs: 0,
      map: null,
      camera: null,
      scene: null,
      renderer: null,
      jeep: null,
    };

    const customLayer = {
      id: 'jeep-3d-wrangler',
      type: 'custom',
      renderingMode: '3d',

      onAdd(map, gl) {
        state.map = map;
        state.camera = new THREE.Camera();
        state.scene = new THREE.Scene();

        state.jeep = buildJeepWranglerMesh(THREE);

        // Attach calibrated 3-point automotive studio lighting to the Jeep rig so the 7-slot orange grille,
        // satin silver headlight rings, and painted Sahara fenders gleam regardless of street orientation
        const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x3b2314, 2.8);
        hemiLight.position.set(0, 25, 0);
        state.scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xfff7ed, 4.6);
        keyLight.position.set(-7, 15, -11);
        keyLight.target = state.jeep.sprungBody;
        state.jeep.root.add(keyLight);

        const frontFillLight = new THREE.DirectionalLight(0xffedd5, 3.2);
        frontFillLight.position.set(5, 8, -14);
        frontFillLight.target = state.jeep.sprungBody;
        state.jeep.root.add(frontFillLight);

        const rimLight = new THREE.DirectionalLight(0xff8c42, 2.5);
        rimLight.position.set(9, 10, 12);
        rimLight.target = state.jeep.sprungBody;
        state.jeep.root.add(rimLight);

        state.scene.add(state.jeep.root);

        state.renderer = new THREE.WebGLRenderer({
          canvas: map.getCanvas(),
          context: gl,
          antialias: true,
        });
        state.renderer.autoClear = false;
        state.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        state.renderer.toneMappingExposure = 1.48;
      },

      render(gl, matrixOrOptions) {
        if (!state.visible || !state.renderer || !state.jeep) return;

        const rawMatrix =
          Array.isArray(matrixOrOptions) || ArrayBuffer.isView(matrixOrOptions)
            ? matrixOrOptions
            : matrixOrOptions &&
                matrixOrOptions.defaultProjectionData &&
                matrixOrOptions.defaultProjectionData.mainMatrix
              ? matrixOrOptions.defaultProjectionData.mainMatrix
              : null;
        if (!rawMatrix) return;

        const now = performance.now();
        let needsNextFrame = false;

        // 1. Suspension spring bounce + body pitch when parking or locking
        if (state.bounceStartMs > 0) {
          const dt = (now - state.bounceStartMs) / 1000;
          if (dt < 1.35) {
            const decay = Math.exp(-4.6 * dt);
            const bounceY = -0.13 * decay * Math.sin(dt * 19);
            const pitchX = 0.065 * decay * Math.sin(dt * 15);
            const rollZ = 0.04 * decay * Math.cos(dt * 17);
            state.jeep.sprungBody.position.y = bounceY;
            state.jeep.sprungBody.rotation.set(pitchX, 0, rollZ);
            needsNextFrame = true;
          } else {
            state.bounceStartMs = 0;
            state.jeep.sprungBody.position.y = 0;
            state.jeep.sprungBody.rotation.set(0, 0, 0);
          }
        }

        // 2. Four Amber Emergency Hazard Blinkers (double chirp flash)
        if (state.hazardEndMs > now) {
          const remain = state.hazardEndMs - now;
          const phaseOn = Math.floor(remain / 155) % 2 === 0;
          const activeMat = phaseOn
            ? state.jeep.materials.hazardAmber
            : state.jeep.materials.hazardDim;
          state.jeep.hazardMeshes.forEach((m) => {
            m.material = activeMat;
          });
          state.jeep.beamMat.opacity = phaseOn ? 1.0 : 0.72;
          needsNextFrame = true;
        } else if (state.hazardEndMs !== 0) {
          state.hazardEndMs = 0;
          state.jeep.hazardMeshes.forEach((m) => {
            m.material = state.jeep.materials.hazardDim;
          });
          state.jeep.beamMat.opacity = state.isDaylight ? 0.34 : 0.88;
        } else {
          state.jeep.beamMat.opacity = state.isDaylight ? 0.34 : 0.88;
        }

        // 3. Orient Jeep along the street azimuth (-bearingDeg maps -Z nose to compass azimuth!)
        state.jeep.root.rotation.y = -(state.bearingDeg * Math.PI) / 180;

        // 4. Real right-handed meter-space camera view matrix (so PBR normals & clearcoat Fresnel are exact)
        const mapBearing = state.map ? state.map.getBearing() : -148;
        const mapPitch = state.map ? Math.max(8, state.map.getPitch()) : 58;
        const bRad = (mapBearing * Math.PI) / 180;
        const pRad = (mapPitch * Math.PI) / 180;
        const camDist = 22;
        const horiz = camDist * Math.sin(pRad);
        state.camera.position.set(
          -Math.sin(bRad) * horiz,
          Math.cos(pRad) * camDist,
          Math.cos(bRad) * horiz
        );
        state.camera.up.set(0, 1, 0);
        state.camera.lookAt(0, 0.9, 0);
        state.camera.updateMatrixWorld(true);

        // 5. Exact MapLibre Mercator 3D projection matrix cancelling V_cam for gl_Position
        const mc = window.maplibregl.MercatorCoordinate.fromLngLat([state.lng, state.lat], 0);
        const s = mc.meterInMercatorCoordinateUnits() * DIORAMA_SCALE;

        const modelMatrix = new THREE.Matrix4()
          .makeTranslation(mc.x, mc.y, mc.z)
          .scale(new THREE.Vector3(s, -s, s))
          .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

        const projMatrix = new THREE.Matrix4().fromArray(rawMatrix);
        state.camera.projectionMatrix = projMatrix
          .multiply(modelMatrix)
          .multiply(state.camera.matrixWorld);
        state.camera.projectionMatrixInverse.copy(state.camera.projectionMatrix).invert();

        // Clear residual 2D road-layer sub-depths so the 80-mesh 3D Wrangler Sahara depth-sorts cleanly on the street
        state.renderer.resetState();
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        state.renderer.render(state.scene, state.camera);

        if (needsNextFrame && state.map) {
          state.map.triggerRepaint();
        }
      },
    };

    return {
      layer: customLayer,
      setPose({ lng, lat, bearingDeg }) {
        if (typeof lng === 'number' && Number.isFinite(lng)) state.lng = lng;
        if (typeof lat === 'number' && Number.isFinite(lat)) state.lat = lat;
        if (typeof bearingDeg === 'number' && Number.isFinite(bearingDeg)) {
          state.bearingDeg = ((bearingDeg % 360) + 360) % 360;
        }
        if (state.map) state.map.triggerRepaint();
      },
      setDaylight(isDaylight) {
        state.isDaylight = Boolean(isDaylight);
        if (state.map) state.map.triggerRepaint();
      },
      triggerLockAnimation() {
        const now = performance.now();
        state.bounceStartMs = now;
        state.hazardEndMs = now + 1550;
        if (state.map) state.map.triggerRepaint();
      },
      getState: () => ({
        lng: state.lng,
        lat: state.lat,
        bearingDeg: state.bearingDeg,
        dioramaScale: DIORAMA_SCALE,
        hasRenderer: Boolean(state.renderer),
        meshCount: state.jeep ? state.jeep.sprungBody.children.length : 0,
      }),
    };
  }

  window.JeepWrangler3D = {
    createJeep3DController,
  };
})();

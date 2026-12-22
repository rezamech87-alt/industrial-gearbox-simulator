import * as THREE from 'three';

/**
 * Procedural PBR material library for the gear unit.
 * All textures are generated on <canvas> at start-up (no external image assets, deterministic for video export).
 *
 * Colours: housing RAL 5015 sky blue (documented FLENDER standard colour, silk-matt — MD 20.1 2/5);
 * add-on parts such as fan cowls and guards RAL 1003 signal yellow (MD 20.1 2/5). sRGB approximations of RAL.
 */
export const RAL = { 5015: 0x2271b3, 1003: 0xf6a900, 7035: 0xcbd0cc, 9005: 0x0e0e10 };

export function canvasTexture(size, draw, { repeat = [1, 1], srgb = false, w = size, h = size } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function brushedRoughness(base = 0.35, amp = 0.18, seed = 3) {
  const r = rng(seed);
  return canvasTexture(512, (g, n) => {
    const v = Math.round(base * 255);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 2600; i++) {
      const y = r() * n, len = 40 + r() * 300, x = r() * n;
      const c = Math.max(0, Math.min(255, v + (r() - 0.5) * amp * 255));
      g.strokeStyle = `rgba(${c},${c},${c},0.55)`;
      g.lineWidth = 0.6 + r() * 1.2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (r() - 0.5) * 2); g.stroke();
    }
  }, { repeat: [2, 2] });
}

/** Cast-iron / grey-cast surface under paint: low-frequency waviness + orange peel. */
function castBump(seed = 7) {
  const r = rng(seed);
  return canvasTexture(512, (g, n) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 900; i++) {
      const x = r() * n, y = r() * n, rad = 6 + r() * 26, c = 112 + r() * 32;
      g.fillStyle = `rgba(${c},${c},${c},0.18)`;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 9000; i++) {
      const x = r() * n, y = r() * n, rad = 0.8 + r() * 2.2, c = 100 + r() * 56;
      g.fillStyle = `rgba(${c},${c},${c},0.4)`;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
  }, { repeat: [3, 3] });
}

/** Ground tooth flank: very fine grinding lines (roughness). */
function groundFlank(seed = 9) {
  const r = rng(seed);
  return canvasTexture(256, (g, n) => {
    g.fillStyle = '#5a5a5a';
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 700; i++) {
      const y = r() * n, c = 70 + r() * 50;
      g.strokeStyle = `rgba(${c},${c},${c},0.5)`;
      g.lineWidth = 0.5 + r();
      g.beginPath(); g.moveTo(0, y); g.lineTo(n, y + (r() - 0.5) * 3); g.stroke();
    }
  }, { repeat: [4, 4] });
}

/**
 * Painted housing material with engineering cutaway "caps":
 * when the housing is clipped, the wall cross-section is seen as back faces (outer shell) or as front
 * faces of the inner cavity shell. Those fragments are drawn as a hatched section colour.
 */
function sectionMaterial(base, { capWhenFront = false, cap = 0xb8462e } = {}) {
  const m = base;
  m.side = THREE.DoubleSide;
  m.userData.capColor = { value: new THREE.Color(cap) };
  m.userData.capEnabled = { value: 1 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.capColor = m.userData.capColor;
    sh.uniforms.capEnabled = m.userData.capEnabled;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 capColor;\nuniform float capEnabled;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        bool isCap = ${capWhenFront ? 'gl_FrontFacing' : '!gl_FrontFacing'};
        if (isCap && capEnabled > 0.5) {
          float hatch = step(mod(gl_FragCoord.x + gl_FragCoord.y, 9.0), 1.6);
          gl_FragColor = vec4(mix(capColor, capColor * 0.55, hatch), gl_FragColor.a);
        }`);
  };
  m.customProgramCacheKey = () => (capWhenFront ? 'capF' : 'capB');
  return m;
}

/** Rating plate texture (redrawn by the nameplate module from simulator data; no manufacturer logo). */
export function makePlateTexture() {
  return canvasTexture(1024, () => {}, { srgb: true, w: 1024, h: 640 });
}

export function createMaterials(renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const brushed = brushedRoughness();
  brushed.anisotropy = maxAniso;
  const cast = castBump();
  const flank = groundFlank();

  const paintParams = {
    color: RAL[5015], metalness: 0.0, roughness: 0.52, clearcoat: 0.18, clearcoatRoughness: 0.5, // silk-matt
    bumpMap: cast, bumpScale: 0.9,
  };

  const M = {
    housing: sectionMaterial(new THREE.MeshPhysicalMaterial(paintParams)),
    accHousing: sectionMaterial(new THREE.MeshPhysicalMaterial(paintParams)),
    housingInner: sectionMaterial(new THREE.MeshStandardMaterial({ color: 0xb4b1aa, metalness: 0.05, roughness: 0.7 }), { capWhenFront: true }), // oil-resistant interior coat (illustrative colour)
    paint: new THREE.MeshPhysicalMaterial(paintParams),
    paintDark: new THREE.MeshPhysicalMaterial({ ...paintParams, color: 0x1a5788 }),
    yellow: new THREE.MeshPhysicalMaterial({ color: RAL[1003], metalness: 0.05, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3, bumpMap: cast, bumpScale: 0.2 }),
    motorPaint: new THREE.MeshPhysicalMaterial({ color: 0x5f6b72, metalness: 0.2, roughness: 0.5, clearcoat: 0.3, bumpMap: cast, bumpScale: 0.3 }),
    gear: new THREE.MeshStandardMaterial({ color: 0xb4b8be, metalness: 1.0, roughness: 0.3, roughnessMap: flank }),
    gearCase: new THREE.MeshStandardMaterial({ color: 0x8d9196, metalness: 0.95, roughness: 0.42 }), // case-hardened, darker
    bevel: new THREE.MeshStandardMaterial({ color: 0xa8a59c, metalness: 1.0, roughness: 0.32, roughnessMap: flank }),
    steel: new THREE.MeshStandardMaterial({ color: 0xd6d9de, metalness: 1.0, roughness: 0.22, roughnessMap: brushed }),
    shaftSteel: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1.0, roughness: 0.18, roughnessMap: brushed }),
    blackSteel: new THREE.MeshStandardMaterial({ color: 0x25282d, metalness: 0.6, roughness: 0.45 }),
    bolt: new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.8, roughness: 0.38 }),
    boltH: new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.8, roughness: 0.38 }),
    zinc: new THREE.MeshStandardMaterial({ color: 0xaeb3b8, metalness: 0.9, roughness: 0.35 }),
    bearingRace: new THREE.MeshStandardMaterial({ color: 0xdde0e4, metalness: 1.0, roughness: 0.12 }),
    roller: new THREE.MeshStandardMaterial({ color: 0xe8eaee, metalness: 1.0, roughness: 0.08 }),
    cage: new THREE.MeshStandardMaterial({ color: 0xb8913f, metalness: 1.0, roughness: 0.35 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.0, roughness: 0.8 }),
    sealFKM: new THREE.MeshStandardMaterial({ color: 0x4a2a22, metalness: 0.0, roughness: 0.7 }),
    grease: new THREE.MeshStandardMaterial({ color: 0x6b7a2a, metalness: 0.0, roughness: 0.55 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1.0, roughness: 0.3 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xc0743f, metalness: 1.0, roughness: 0.3 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.05, transmission: 0.9, transparent: true, opacity: 0.35, thickness: 0.01 }),
    oil: new THREE.MeshPhysicalMaterial({ color: 0xb06a10, metalness: 0.0, roughness: 0.12, transparent: true, opacity: 0.8, clearcoat: 1, depthWrite: false, emissive: 0x3a1c00, emissiveIntensity: 0.6 }),
    oilFlow: new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.9 }),
    water: new THREE.MeshBasicMaterial({ color: 0x3fa9ff, transparent: true, opacity: 0.85 }),
    sprag: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 1.0, roughness: 0.25 }),
    elastomer: new THREE.MeshStandardMaterial({ color: 0x2b2f35, metalness: 0.0, roughness: 0.6 }),
    elastomerRed: new THREE.MeshStandardMaterial({ color: 0x9c2a22, metalness: 0.0, roughness: 0.6 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x3b4249, metalness: 0.5, roughness: 0.55, bumpMap: cast, bumpScale: 0.3 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x5d6064, metalness: 0.0, roughness: 0.95, bumpMap: cast, bumpScale: 1.2 }),
    belt: new THREE.MeshStandardMaterial({ color: 0x1d1f22, metalness: 0.0, roughness: 0.9 }),
    plate: new THREE.MeshStandardMaterial({ map: makePlateTexture(), metalness: 0.55, roughness: 0.35 }),
    sensor: new THREE.MeshStandardMaterial({ color: 0x262a30, metalness: 0.3, roughness: 0.4 }),
    led: new THREE.MeshBasicMaterial({ color: 0x38d39f }),
    lining: new THREE.MeshStandardMaterial({ color: 0x8a4a2a, metalness: 0.1, roughness: 0.85 }), // friction linings
    spring: new THREE.MeshStandardMaterial({ color: 0xd8a21a, metalness: 0.4, roughness: 0.4 }),
    ghost: new THREE.MeshBasicMaterial({ color: 0x3d9bff, transparent: true, opacity: 0.08, depthWrite: false }),
    // --- oil system: bath surface, gauge fill, colour codes of the service points (MD 20.1 2/9, BA 5010 §5.3)
    oilSurface: new THREE.MeshPhysicalMaterial({ color: 0xd08a1a, metalness: 0.0, roughness: 0.06, transparent: true, opacity: 0.78, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide, depthWrite: false, sheen: 0.3, sheenColor: new THREE.Color(0xffd9a0) }),
    oilFill: new THREE.MeshStandardMaterial({ color: 0xc8821a, metalness: 0.0, roughness: 0.18, transparent: true, opacity: 0.92 }),
    oilFilm: new THREE.MeshStandardMaterial({ color: 0xb87818, metalness: 0.0, roughness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }),
    foam: new THREE.MeshBasicMaterial({ color: 0xf4ead8, transparent: true, opacity: 0, depthWrite: false }),
    gaugeBack: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, metalness: 0.0, roughness: 0.6 }),
    codeRed: new THREE.MeshStandardMaterial({ color: 0xc8231e, metalness: 0.05, roughness: 0.45 }),
    codeYellow: new THREE.MeshStandardMaterial({ color: RAL[1003], metalness: 0.05, roughness: 0.45 }),
    codeWhite: new THREE.MeshStandardMaterial({ color: 0xf5f5f2, metalness: 0.05, roughness: 0.45 }),
    heaterGlow: new THREE.MeshStandardMaterial({ color: 0x9a5a34, metalness: 0.8, roughness: 0.35, emissive: 0xff4a10, emissiveIntensity: 0 }),
    desiccant: new THREE.MeshPhysicalMaterial({ color: 0xe8862a, metalness: 0, roughness: 0.5, transparent: true, opacity: 0.85 }),
  };
  // fittings screwed into the housing walls: own material instances so they are cut together with the housing
  M.fitZinc = M.zinc.clone();
  M.fitBlack = M.blackSteel.clone();
  M.fitSeal = M.rubber.clone();
  M.codeYellowT = M.codeYellow.clone(); // on top of the housing (not cut)
  M.pocket = new THREE.MeshStandardMaterial({ color: 0xa9a69f, metalness: 0.05, roughness: 0.65 }); // cast oil pockets
  // air guide cover: sheet steel, powder-coated RAL 1003 (MD 20.1 2/5); seen from both sides (open sheet metal)
  M.cowl = new THREE.MeshPhysicalMaterial({ color: RAL[1003], metalness: 0.05, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25, side: THREE.DoubleSide });
  M.cowlEdge = M.cowl.clone(); // rolled edges, brackets (not made transparent)
  M.grid = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.55, roughness: 0.5 }); // safety grid wire (illustrative finish)
  M.fanWheel = new THREE.MeshStandardMaterial({ color: 0x8e959c, metalness: 0.75, roughness: 0.4, side: THREE.DoubleSide }); // fan wheel (illustrative finish)
  M.flankTex = flank;
  return M;
}

/** Make a material transparent (for the transparent housing view) — returns a restore function. */
export function setOpacity(mat, opacity) {
  const on = opacity < 0.999;
  mat.transparent = on;
  mat.opacity = opacity;
  mat.depthWrite = !on;
  mat.needsUpdate = true;
}

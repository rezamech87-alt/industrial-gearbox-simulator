import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * Renderer, camera, studio lighting, floor and orbit controls.
 * The model is built in real metres; fitTo() rescales shadows, fog and camera limits to its bounding box,
 * so every catalogue size (≈0.5 m … 4 m long) is framed and lit consistently.
 */
export function createStage(canvas, { capture = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: capture, stencil: false });
  renderer.setPixelRatio(capture ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps paint colours (RAL 5015 / 1003) true, unlike a filmic curve
  renderer.toneMappingExposure = 0.86;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const bg = new THREE.Color(0xdfe4e8);
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 8, 30);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 120);
  camera.position.set(2.2, 1.4, 2.6);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x8d9296, 0.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff8ef, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xffffff, 0.7);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5);
  scene.add(fill);

  const floorTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(512, 512, 40, 512, 512, 512);
    grd.addColorStop(0, '#d3d8dc');
    grd.addColorStop(0.45, '#d9dee2');
    grd.addColorStop(1, '#dfe4e8');
    g.fillStyle = grd;
    g.fillRect(0, 0, 1024, 1024);
    g.strokeStyle = 'rgba(60,80,100,0.05)';
    for (let i = 0; i <= 1024; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 1024); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(1024, i); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  })();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: floorTex, color: 0xe4e6e8, roughness: 0.95, metalness: 0, envMapIntensity: 0.55 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  scene.add(floor);

  const head = new THREE.DirectionalLight(0xffffff, 1.05); // travels with the camera, no shadow
  scene.add(head, head.target);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.54;
  controls.screenSpacePanning = true;

  const frame = { radius: 1.5, center: new THREE.Vector3() };
  /** Rescale lights, shadow frustum, floor, fog and control limits to a bounding sphere. */
  function fitTo(box, floorY = 0) {
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const R = Math.max(0.4, sphere.radius);
    frame.radius = R;
    frame.center.copy(sphere.center);
    key.position.set(sphere.center.x + R * 1.6, sphere.center.y + R * 3.0, sphere.center.z + R * 2.0);
    key.target.position.copy(sphere.center);
    const sc = key.shadow.camera;
    sc.left = -R * 1.5; sc.right = R * 1.5; sc.top = R * 1.5; sc.bottom = -R * 1.5;
    sc.near = R * 0.5; sc.far = R * 7;
    sc.updateProjectionMatrix();
    rim.position.set(sphere.center.x - R * 2.5, sphere.center.y + R * 1.4, sphere.center.z - R * 2.2);
    fill.position.set(sphere.center.x - R * 1.8, sphere.center.y + R * 0.6, sphere.center.z + R * 2.6);
    floor.scale.setScalar(R * 10);
    floor.position.set(sphere.center.x, floorY - 0.0005, sphere.center.z);
    scene.fog.near = R * 4.5;
    scene.fog.far = R * 14;
    controls.minDistance = R * 0.12;
    controls.maxDistance = R * 7;
    camera.near = Math.max(0.005, R * 0.01);
    camera.far = R * 40;
    camera.updateProjectionMatrix();
  }

  // screen edges covered by the UI (px): the optical centre and the field of view follow the free area
  const inset = { right: 0, bottom: 0, left: 0, top: 0 };
  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    const kx = Math.min(1, (w * 0.7) / Math.max(1, inset.left + inset.right)), ky = Math.min(1, (h * 0.5) / Math.max(1, inset.top + inset.bottom));
    const l = inset.left * kx, r = inset.right * kx, t = inset.top * ky, b = inset.bottom * ky;
    const fw = w + Math.abs(r - l), fh = h + Math.abs(b - t);
    camera.aspect = fw / fh;
    if (fw > w || fh > h) camera.setViewOffset(fw, fh, Math.max(0, r - l), Math.max(0, b - t), w, h);
    else camera.clearViewOffset();
    camera.zoom = (h - t - b) / fh; // the free height spans the camera's vertical field of view
    camera.userData.freeAspect = (w - l - r) / (h - t - b);
    camera.updateProjectionMatrix();
  }
  /** Keep the camera light behind the viewer (called every frame). */
  function followLight() { head.position.copy(camera.position); head.target.position.copy(controls.target); }
  function setPanelInset(right, bottom = 0, left = 0, top = 0) { Object.assign(inset, { right, bottom, left, top }); resize(); }

  return { renderer, scene, camera, controls, followLight, resize, setPanelInset, fitTo, frame, lights: { key, rim, fill, hemi }, floor };
}

/** Capture mode: render at the page's device pixel ratio (the exporter sets viewport × DPR = output size). */
export function setCaptureSize(stage) {
  stage.renderer.setPixelRatio(window.devicePixelRatio || 1);
  stage.resize();
}

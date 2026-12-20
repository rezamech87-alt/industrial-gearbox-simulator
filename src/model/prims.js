import * as THREE from 'three';

/** Small geometry helpers shared by the model builders. */
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const Z = V3(0, 0, 1);

export function mk(geo, mat, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

/** Cylinder whose axis is the given unit vector (default Z), centred at `pos`. */
export function cyl(r1, r2, len, mat, { axis = Z, pos = V3(), seg = 48, open = false } = {}) {
  const g = new THREE.CylinderGeometry(r1, r2, len, seg, 1, open);
  const m = mk(g, mat);
  m.quaternion.setFromUnitVectors(V3(0, 1, 0), axis.clone().normalize());
  m.position.copy(pos);
  return m;
}

/** Closed tube (annulus extruded along Z) as a lathe — a closed solid so the cutaway caps work. */
export function tube(rIn, rOut, len, mat, { axis = Z, pos = V3(), seg = 64, phiStart = 0, phiLength = Math.PI * 2 } = {}) {
  const pts = [V3(rIn, -len / 2), V3(rOut, -len / 2), V3(rOut, len / 2), V3(rIn, len / 2), V3(rIn, -len / 2)].map((p) => new THREE.Vector2(p.x, p.y));
  const g = new THREE.LatheGeometry(pts, seg, phiStart, phiLength);
  const m = mk(g, mat);
  m.quaternion.setFromUnitVectors(V3(0, 1, 0), axis.clone().normalize());
  m.position.copy(pos);
  return m;
}

/** Collects bolt transforms and emits one InstancedMesh (hex head + washer look). */
export class BoltSet {
  constructor(mat, r) { this.mat = mat; this.r = r; this.items = []; }
  add(pos, normal) { this.items.push({ pos: pos.clone(), normal: normal.clone().normalize() }); }
  build() {
    const r = this.r;
    const head = new THREE.CylinderGeometry(r, r, r * 0.75, 6);
    head.translate(0, r * 0.375, 0);
    const im = new THREE.InstancedMesh(head, this.mat, Math.max(1, this.items.length));
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    this.items.forEach((it, i) => {
      q.setFromUnitVectors(V3(0, 1, 0), it.normal);
      m.compose(it.pos, q, V3(1, 1, 1));
      im.setMatrixAt(i, m);
    });
    im.count = this.items.length;
    im.castShadow = true;
    return im;
  }
}


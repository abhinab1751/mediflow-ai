// Puts many small shapes of the same material into one, because a phone can draw a few big
// shapes much faster than thousands of small ones.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

export class Batch {
  constructor() {
    this.parts = new Map(); // material name to shapes
    this.base = new THREE.Matrix4();
  }

  /** Everything added inside work() stands at this place, turned by angle. */
  at(x, y, z, angle, work) {
    const before = this.base.clone();
    this.base.multiply(new THREE.Matrix4().makeTranslation(x, y, z));
    this.base.multiply(new THREE.Matrix4().makeRotationY(angle));
    work();
    this.base.copy(before);
  }

  add(material, geometry, x = 0, y = 0, z = 0, turn = null) {
    const shape = geometry.index ? geometry.toNonIndexed() : geometry;
    if (turn) shape.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
    shape.translate(x, y, z);
    shape.applyMatrix4(this.base);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(shape);
  }

  box(material, w, h, d, x, y, z, turn) {
    this.add(material, new THREE.BoxGeometry(w, h, d), x, y, z, turn);
  }

  soft(material, w, h, d, x, y, z, radius = 0.04, turn = null) {
    const r = Math.min(radius, w / 2.01, h / 2.01, d / 2.01);
    this.add(material, new RoundedBoxGeometry(w, h, d, 3, r), x, y, z, turn);
  }

  tube(material, radius, height, x, y, z, turn, top = radius, sides = 14) {
    this.add(material, new THREE.CylinderGeometry(top, radius, height, sides), x, y, z, turn);
  }

  ball(material, radius, x, y, z, stretch = [1, 1, 1]) {
    this.add(material, new THREE.SphereGeometry(radius, 16, 12).scale(...stretch), x, y, z);
  }

  /** A rod between two points. */
  rod(material, radius, from, to) {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const line = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, line.length(), 10);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, line.normalize()));
    const middle = a.add(b).multiplyScalar(0.5);
    this.add(material, geometry, middle.x, middle.y, middle.z);
  }

  /** One mesh for every material. */
  meshes(materials) {
    return [...this.parts].map(([name, shapes]) => {
      const mesh = new THREE.Mesh(mergeGeometries(shapes), materials[name]);
      shapes.forEach((shape) => shape.dispose());
      mesh.name = name;
      return mesh;
    });
  }
}

// The beds: what stands around them, their curtains and their labels.
import * as THREE from 'three';
import { BED, BED_SPOTS, ROOMS } from '../../../lib/hospitalPlan.js';
import { Batch } from './batch.js';
import { colorsOf, matte } from './building.js';
import { bedLabel, monitor, numberPlates, spot } from './textures.js';

const TOP = 2.34;
const BOTTOM = 0.3;
const LIGHT = { free: '#35b27a', taken: '#8b96a5', cleaning: '#f2b632' };
const CURTAIN_SECONDS = 1.6;
const COLUMNS = 84;
const WAVES = 10; // folds in each half of a curtain
const GATHERED = 0.42; // metres of rail that an open half needs

const facing = (bed) => (bed.wall > 0 ? Math.PI : 0); // the foot points to the middle of the room

/** The rail around a bed, from one side of its head to the other. */
const RAIL = (() => {
  const h = BED.curtainHalf;
  const f = BED.curtainFoot;
  const r = 0.28;
  const points = [new THREE.Vector2(-h, 0.1), new THREE.Vector2(-h, f - r)];
  for (let a = 1; a <= 8; a += 1) {
    const t = (a / 8) * (Math.PI / 2);
    points.push(new THREE.Vector2(-h + r - Math.cos(t) * r, f - r + Math.sin(t) * r));
  }
  for (let a = 0; a <= 8; a += 1) {
    const t = (a / 8) * (Math.PI / 2);
    points.push(new THREE.Vector2(h - r + Math.sin(t) * r, f - r + Math.cos(t) * r));
  }
  points.push(new THREE.Vector2(h, 0.1));
  const lengths = [0];
  for (let n = 1; n < points.length; n += 1) lengths.push(lengths[n - 1] + points[n].distanceTo(points[n - 1]));
  return { points, lengths, total: lengths.at(-1) };
})();

/** The place on the rail after so many metres, and the direction that points away from the bed. */
function onRail(metres) {
  const { points, lengths } = RAIL;
  let n = 1;
  while (n < points.length - 1 && lengths[n] < metres) n += 1;
  const a = points[n - 1];
  const b = points[n];
  const part = (metres - lengths[n - 1]) / (lengths[n] - lengths[n - 1]);
  const dx = b.x - a.x;
  const dz = b.y - a.y;
  const size = Math.hypot(dx, dz);
  return [a.x + dx * part, a.y + dz * part, -dz / size, dx / size];
}

function curtainGeometry() {
  const geometry = new THREE.BufferGeometry();
  const columns = COLUMNS * 2;
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(columns * 2 * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(columns * 2 * 3), 3));
  const index = [];
  for (let half = 0; half < 2; half += 1) {
    for (let n = 0; n < COLUMNS - 1; n += 1) {
      const a = (half * COLUMNS + n) * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.3, 1.2), 2.4);
  return geometry;
}

/** closed: 0 is open, with the cloth beside the head. 1 is all the way around the bed. */
function drape(geometry, closed) {
  const { position } = geometry.attributes;
  const cloth = GATHERED + (RAIL.total / 2 - GATHERED) * closed;
  const depth = 0.085 - 0.045 * closed;
  for (let half = 0; half < 2; half += 1) {
    for (let n = 0; n < COLUMNS; n += 1) {
      const t = n / (COLUMNS - 1);
      const metres = half ? RAIL.total - t * cloth : t * cloth;
      const [x, z, outX, outZ] = onRail(metres);
      const fold = Math.sin(t * WAVES * Math.PI * 2) * depth;
      const at = (half * COLUMNS + n) * 2;
      position.setXYZ(at, x + outX * fold * 0.75, TOP, z + outZ * fold * 0.75);
      position.setXYZ(at + 1, x + outX * fold * 1.25, BOTTOM, z + outZ * fold * 1.25);
    }
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

/** One bed with its head at 0 and its foot at BED.length. */
function bedFrame(b) {
  const { width: w, length: l } = BED;
  b.soft('metal', w - 0.12, 0.07, l - 0.2, 0, 0.36, l / 2 + 0.03, 0.03);
  b.soft('white', w - 0.3, 0.12, 0.9, 0, 0.24, l / 2, 0.04);
  for (const x of [-0.36, 0.36]) {
    for (const z of [0.32, l - 0.22]) {
      b.tube('metal', 0.022, 0.24, x, 0.22, z);
      b.tube('dark', 0.06, 0.035, x, 0.06, z, [0, 0, Math.PI / 2], 0.06, 18);
    }
  }
  b.soft('wood', w, 0.62, 0.05, 0, 0.72, 0.1, 0.025);
  b.soft('wood', w, 0.42, 0.05, 0, 0.6, l + 0.02, 0.025);
  b.soft('metal', 0.34, 0.03, 0.02, 0, 0.72, l + 0.05, 0.01);
  b.soft('linen', w - 0.1, 0.19, l - 0.16, 0, 0.49, l / 2 + 0.06, 0.07);
  for (const x of [-w / 2 + 0.01, w / 2 - 0.01]) {
    for (const y of [0.66, 0.78]) b.rod('metal', 0.013, [x, y, 0.55], [x, y, 1.35]);
    for (const z of [0.55, 0.82, 1.08, 1.35]) b.rod('metal', 0.011, [x, 0.4, z], [x, 0.78, z]);
  }
  // On the wall: the panel with sockets, and a reading lamp.
  b.soft('white', 2, 0.24, 0.07, 0, 1.42, 0.0, 0.025);
  for (const x of [-0.62, -0.48, 0.48, 0.62]) b.box('dark', 0.07, 0.07, 0.01, x, 1.42, 0.038);
  b.rod('metal', 0.012, [0.3, 1.5, 0.03], [0.3, 1.72, 0.26]);
  b.tube('white', 0.075, 0.1, 0.3, 1.7, 0.3, [0.5, 0, 0], 0.035, 18);
  // The table beside the bed, with a jug and a glass.
  b.soft('wood', 0.42, 0.62, 0.42, -0.79, 0.33, 0.29, 0.03);
  b.soft('trim', 0.46, 0.03, 0.46, -0.79, 0.66, 0.29, 0.012);
  b.box('darkWood', 0.34, 0.012, 0.01, -0.79, 0.46, 0.505);
  b.tube('metal', 0.012, 0.09, -0.79, 0.54, 0.51, [0, 0, Math.PI / 2]);
  b.tube('glass', 0.05, 0.17, -0.86, 0.76, 0.24, null, 0.042, 18);
  b.tube('glass', 0.03, 0.09, -0.71, 0.72, 0.36, null, 0.034, 18);
}

/** What only some wards have beside the bed. */
const EXTRAS = {
  general: (b) => dripStand(b),
  children: (b) => {
    chair(b, 'sofa', 0.82, 1.55);
    b.ball('toy', 0.1, 0.24, 0.72, 0.68, [1, 1.1, 0.9]);
    b.ball('toy', 0.075, 0.24, 0.87, 0.67);
    for (const s of [-1, 1]) {
      b.ball('toy', 0.03, 0.24 + s * 0.06, 0.93, 0.66);
      b.ball('toy', 0.04, 0.24 + s * 0.1, 0.74, 0.74);
      b.ball('toy', 0.045, 0.24 + s * 0.06, 0.65, 0.78);
    }
  },
  surgery: (b) => {
    dripStand(b);
    screen(b);
  },
  maternity: (b) => {
    // The baby's cot: a clear tub on wheels.
    b.at(0.83, 0, 1.45, 0, () => {
      b.soft('wood', 0.44, 0.32, 0.72, 0, 0.52, 0, 0.03);
      b.soft('glass', 0.46, 0.26, 0.76, 0, 0.83, 0, 0.05);
      b.soft('linen', 0.38, 0.08, 0.66, 0, 0.75, 0, 0.035);
      for (const x of [-0.19, 0.19]) {
        for (const z of [-0.32, 0.32]) {
          b.tube('metal', 0.014, 0.34, x, 0.2, z);
          b.ball('dark', 0.035, x, 0.035, z);
        }
      }
    });
  },
  private: (b) => {
    b.at(1.62, 0, 1.1, -Math.PI / 2, () => {
      b.soft('sofaWarm', 1.6, 0.26, 0.74, 0, 0.32, 0, 0.09);
      b.soft('sofaWarm', 1.6, 0.52, 0.2, 0, 0.62, -0.3, 0.09);
      for (const s of [-1, 1]) {
        b.soft('sofaWarm', 0.18, 0.42, 0.74, s * 0.74, 0.44, 0, 0.08);
        b.soft('linen', 0.36, 0.34, 0.13, s * 0.42, 0.6, -0.12, 0.06, [-0.25, s * 0.2, 0]);
      }
    });
    b.tube('metal', 0.012, 1.5, 1.72, 0.75, 0.16);
    b.tube('metal', 0.13, 0.025, 1.72, 0.013, 0.16, null, 0.13, 24);
    b.tube('lamp', 0.17, 0.22, 1.72, 1.54, 0.16, null, 0.11, 28);
  },
  icu: (b) => {
    dripStand(b);
    screen(b);
    b.soft('white', 0.46, 0.95, 0.42, 0.84, 0.52, 0.92, 0.05);
    b.soft('dark', 0.36, 0.24, 0.02, 0.84, 0.84, 1.13, 0.01);
    for (const n of [0, 1, 2]) b.ball(n ? 'metal' : 'sofa', 0.026, 0.74 + n * 0.1, 0.62, 1.13);
  },
};

function dripStand(b) {
  const x = -0.74;
  const z = 0.92;
  b.tube('metal', 0.012, 1.85, x, 1, z);
  for (let n = 0; n < 5; n += 1) {
    const a = (n / 5) * Math.PI * 2;
    b.rod('metal', 0.012, [x, 0.1, z], [x + Math.cos(a) * 0.24, 0.05, z + Math.sin(a) * 0.24]);
  }
  b.rod('metal', 0.007, [x - 0.12, 1.92, z], [x + 0.12, 1.92, z]);
  b.soft('glass', 0.13, 0.24, 0.05, x - 0.1, 1.76, z, 0.03);
  b.soft('linen', 0.1, 0.13, 0.03, x - 0.1, 1.72, z, 0.02);
  b.rod('white', 0.004, [x - 0.1, 1.64, z], [x, 1.1, z]);
  b.soft('white', 0.1, 0.16, 0.09, x, 1.15, z + 0.03, 0.02);
}

function chair(b, cloth, x, z) {
  b.at(x, 0, z, -Math.PI / 2, () => {
    b.soft(cloth, 0.54, 0.12, 0.5, 0, 0.42, 0, 0.05);
    b.soft(cloth, 0.54, 0.46, 0.11, 0, 0.7, -0.23, 0.05, [-0.12, 0, 0]);
    for (const lx of [-0.22, 0.22]) {
      for (const lz of [-0.19, 0.19]) b.tube('wood', 0.017, 0.38, lx, 0.19, lz);
    }
  });
}

function screen(b) {
  b.rod('metal', 0.018, [0.74, 1.45, 0.02], [0.74, 1.66, 0.24]);
  b.soft('dark', 0.44, 0.3, 0.045, 0.74, 1.72, 0.27, 0.015, [0.08, -0.25, 0]);
}

const quad = (w, h, x, y, z, turn = [0, 0, 0]) => {
  const geometry = new THREE.PlaneGeometry(w, h);
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
  return geometry.translate(x, y, z);
};

function placed(bed, geometry) {
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationY(facing(bed)));
  return geometry.translate(bed.x, 0, bed.z);
}

/** Every bed. set(beds) changes what is free, and tick(seconds) moves the curtains. */
export function buildBeds(scene, materials) {
  const spots = Object.values(BED_SPOTS);
  const b = new Batch();
  ROOMS.forEach((room) =>
    room.beds.forEach((bed) =>
      b.at(bed.x, 0, bed.z, facing(bed), () => {
        bedFrame(b);
        (EXTRAS[room.ward.key] || EXTRAS.general)(b);
      }),
    ),
  );
  b.meshes(materials).forEach((mesh) => {
    mesh.castShadow = mesh.name !== 'glass';
    mesh.receiveShadow = mesh.name !== 'glass';
    scene.add(mesh);
  });

  const matrices = spots.map((bed) =>
    new THREE.Matrix4().makeTranslation(bed.x, 0, bed.z).multiply(new THREE.Matrix4().makeRotationY(facing(bed))),
  );
  const nothing = new THREE.Matrix4().makeScale(0, 0, 0);
  const many = (geometry, material, shadow = true) => {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    matrices.forEach((matrix, n) => mesh.setMatrixAt(n, matrix));
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const one = (work) => {
    const batch = new Batch();
    work(batch);
    return batch.meshes({ it: null })[0].geometry;
  };
  const wards = spots.map((bed) => ROOMS.find((room) => room.beds.includes(bed)).ward);

  // The blanket and the pillow are only on a bed that is made.
  const blanket = many(
    one((x) => {
      x.soft('it', 1.0, 0.13, 1.2, 0, 0.56, 1.47, 0.06);
      x.soft('it', 1.03, 0.28, 1.1, 0, 0.48, 1.44, 0.04);
    }),
    matte('#ffffff', { roughness: 0.95 }),
  );
  wards.forEach((ward, n) => blanket.setColorAt(n, new THREE.Color(colorsOf(ward).blanket)));
  const pillow = many(
    one((x) => {
      x.soft('it', 0.66, 0.15, 0.4, 0, 0.66, 0.38, 0.075, [0.12, 0, 0]);
      x.soft('it', 1.02, 0.145, 0.24, 0, 0.562, 0.82, 0.06);
    }),
    materials.linen,
  );
  // A yellow sign on the floor while a bed is being cleaned.
  const cleaning = many(
    one((x) => {
      for (const s of [-1, 1]) x.soft('it', 0.34, 0.66, 0.025, 0, 0.32, BED.length + 0.42 + s * 0.11, 0.012, [-s * 0.32, 0, 0]);
    }),
    matte('#f4c534', { roughness: 0.5 }),
  );
  many(new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(RAIL.points.map((p) => new THREE.Vector3(p.x, TOP + 0.03, p.y)), false, 'catmullrom', 0.05),
    60, 0.014, 6,
  ), materials.metal, false);
  const light = many(
    one((x) => x.soft('it', 1.96, 0.045, 0.05, 0, 1.565, 0.01, 0.02)),
    new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    false,
  );
  many(
    quad(2.1, 2.9, -0.05, 0.012, 1.1, [-Math.PI / 2, 0, 0]),
    new THREE.MeshBasicMaterial({ map: spot(), transparent: true, depthWrite: false, opacity: 0.62, color: '#3a2c1c' }),
    false,
  );
  // From above, a cloth covers a bed that is taken. Nobody can look inside.
  const cover = many(
    quad(BED.curtainHalf * 2 + 0.06, BED.curtainFoot, 0, TOP + 0.05, BED.curtainFoot / 2 + 0.03, [-Math.PI / 2, 0, 0]),
    matte('#ffffff'),
    false,
  );
  wards.forEach((ward, n) => cover.setColorAt(n, new THREE.Color(colorsOf(ward).cloth)));

  const plates = numberPlates(spots.map((bed) => bed.key));
  const plateMaterial = matte('#ffffff', { map: plates.texture, roughness: 0.6 });
  const screenMaterial = new THREE.MeshBasicMaterial({ map: monitor() });
  const screens = new THREE.Group();
  spots.forEach((bed, n) => {
    const plate = quad(0.3, 0.3, 0, 1.86, 0.05);
    const { u, v, size } = plates.cell(n);
    const uv = plate.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, u + uv.getX(i) * size, v + uv.getY(i) * size);
    scene.add(new THREE.Mesh(placed(bed, plate), plateMaterial));
    if (['surgery', 'icu'].includes(wards[n].key)) {
      screens.add(new THREE.Mesh(placed(bed, quad(0.39, 0.245, 0.734, 1.722, 0.2955, [0.08, -0.25, 0])), screenMaterial));
    }
  });
  scene.add(screens);

  const curtains = spots.map((bed, n) => {
    const geometry = curtainGeometry();
    drape(geometry, 0);
    const mesh = new THREE.Mesh(geometry, matte(colorsOf(wards[n]).cloth, { side: THREE.DoubleSide, roughness: 0.95 }));
    mesh.position.set(bed.x, 0, bed.z);
    mesh.rotation.y = facing(bed);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return { geometry, now: 0, goal: 0 };
  });

  const labels = spots.map((bed) => {
    const words = bedLabel();
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: words.texture, transparent: true, fog: false, toneMapped: false }));
    sprite.position.set(bed.x, 2.14, bed.z - bed.wall * (BED.curtainFoot + 0.13));
    scene.add(sprite);
    return { words, sprite };
  });

  let first = true;
  let above = true;
  let status = {};
  const showCovers = () => {
    spots.forEach((bed, n) => cover.setMatrixAt(n, above && status[bed.key] === 'taken' ? matrices[n] : nothing));
    cover.instanceMatrix.needsUpdate = true;
  };

  return {
    set(beds) {
      status = beds;
      spots.forEach((bed, n) => {
        const now = beds[bed.key];
        const made = now === 'cleaning' ? nothing : matrices[n];
        blanket.setMatrixAt(n, made);
        pillow.setMatrixAt(n, made);
        cleaning.setMatrixAt(n, now === 'cleaning' ? matrices[n] : nothing);
        light.setColorAt(n, new THREE.Color(LIGHT[now]));
        labels[n].words.set(bed.key, now);
        curtains[n].goal = now === 'taken' ? 1 : 0;
        if (first) {
          curtains[n].now = curtains[n].goal;
          drape(curtains[n].geometry, curtains[n].now);
        }
      });
      first = false;
      for (const mesh of [blanket, pillow, cleaning]) mesh.instanceMatrix.needsUpdate = true;
      light.instanceColor.needsUpdate = true;
      showCovers();
    },
    /** From above the labels are larger. */
    setAbove(value) {
      above = value;
      showCovers();
    },
    /** Labels far away would only cover each other. */
    showLabels(camera) {
      labels.forEach(({ sprite }) => {
        const far = sprite.position.distanceTo(camera.position);
        const size = above ? 1.6 : 0.78 * THREE.MathUtils.clamp(far / 3.2, 0.5, 1);
        sprite.scale.set(size, (size * 112) / 384, 1);
        sprite.material.opacity = above ? 1 : Math.min(THREE.MathUtils.clamp((11 - far) / 2.5, 0, 1), THREE.MathUtils.clamp((far - 0.7) / 0.5, 0, 1));
        sprite.visible = sprite.material.opacity > 0;
      });
    },
    /** True while a curtain moves. */
    tick(seconds, jump) {
      let moving = false;
      for (const curtain of curtains) {
        if (curtain.now !== curtain.goal) {
          const step = jump ? 1 : seconds / CURTAIN_SECONDS;
          curtain.now = THREE.MathUtils.clamp(curtain.now + Math.sign(curtain.goal - curtain.now) * step, 0, 1);
          drape(curtain.geometry, THREE.MathUtils.smoothstep(curtain.now, 0, 1));
          moving = true;
        }
      }
      return moving;
    },
  };
}

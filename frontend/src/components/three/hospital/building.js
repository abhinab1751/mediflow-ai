// The building itself: floors, walls, windows, signs, the lobby and the garden outside.
import * as THREE from 'three';
import {
  CORRIDOR, DOOR, END_Z, HEIGHT, LOBBY, ROOM, ROOMS, WALL, privateWalls,
} from '../../../lib/hospitalPlan.js';
import { Batch } from './batch.js';
import { boards, brandSign, edge, mural, picture, randomFrom, sky, spot, terrazzo, wardList, wardSign } from './textures.js';

// The wall, the curtains and the blankets of each ward. A new ward gets the last ones.
const COLORS = {
  general: { wall: '#a9cbea', cloth: '#bcd7f0', blanket: '#5f95cf' },
  children: { wall: '#f6cf94', cloth: '#fbe0b4', blanket: '#ee9a5d' },
  surgery: { wall: '#a3d2c6', cloth: '#bfe2d8', blanket: '#4f9f8d' },
  maternity: { wall: '#f0bfc6', cloth: '#f7d7da', blanket: '#d67f8d' },
  private: { wall: '#cbbd9f', cloth: '#e2d8c2', blanket: '#7f8f6f' },
  icu: { wall: '#bbbfe6', cloth: '#d2d5f1', blanket: '#7177bd' },
};
export const colorsOf = (ward) => COLORS[ward.key] || COLORS.general;

export const matte = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...more });

export function makeMaterials() {
  const materials = {
    wall: matte('#f7f2ea'),
    trim: matte('#ffffff', { roughness: 0.6 }),
    wood: matte('#d2ab7c', { roughness: 0.55 }),
    darkWood: matte('#8d6543', { roughness: 0.6 }),
    ceiling: matte('#fbf8f2', { emissive: '#fff6ea', emissiveIntensity: 0.13 }),
    metal: matte('#d5dae0', { roughness: 0.32, metalness: 0.75 }),
    dark: matte('#3c4654', { roughness: 0.6 }),
    white: matte('#ffffff', { roughness: 0.5 }),
    linen: matte('#ffffff', { roughness: 0.95 }),
    leaf: matte('#5b9a63'),
    leafDark: matte('#3f7b4d'),
    pot: matte('#e8ddcb'),
    soil: matte('#5c4636'),
    sofa: matte('#7fa6cf'),
    sofaWarm: matte('#e6b489'),
    toy: matte('#b9825a'),
    glass: new THREE.MeshStandardMaterial({
      color: '#d9ecf8', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.17, depthWrite: false,
    }),
    lamp: new THREE.MeshBasicMaterial({ color: '#fffaf0', toneMapped: false }),
    frost: matte('#f4f8fb', { transparent: true, opacity: 0.62, roughness: 0.4, depthWrite: false }),
    grass: matte('#9cc48a', { roughness: 1 }),
    path: matte('#e4dac8', { roughness: 1 }),
  };
  for (const { ward } of ROOMS) materials[`accent-${ward.key}`] = matte(colorsOf(ward).wall);
  return materials;
}

/** A wall along z with a window in it. */
function windowWall(b, x, z, width, open) {
  const { half, low, high } = open;
  const side = width / 2 - half;
  b.box('wall', WALL, low, width, x, low / 2, z);
  b.box('wall', WALL, HEIGHT - high, width, x, (HEIGHT + high) / 2, z);
  for (const s of [-1, 1]) {
    b.box('wall', WALL, high - low, side, x, (low + high) / 2, z + s * (half + side / 2));
    b.box('trim', WALL + 0.06, high - low, 0.07, x, (low + high) / 2, z + s * half);
  }
  b.box('glass', 0.03, high - low, half * 2, x, (low + high) / 2, z);
  b.box('trim', WALL + 0.06, 0.07, half * 2, x, high, z);
  b.box('trim', WALL + 0.22, 0.06, half * 2 + 0.2, x, low, z);
  for (const at of [-half / 3, half / 3]) b.box('trim', 0.06, high - low, 0.05, x, (low + high) / 2, z + at);
}

export function plant(b, x, z, size = 1) {
  const random = randomFrom(Math.round(Math.abs(x * 97 + z * 31)) + 3);
  b.at(x, 0, z, 0, () => {
    b.tube('pot', 0.17 * size, 0.4 * size, 0, 0.2 * size, 0, null, 0.24 * size, 20);
    b.tube('soil', 0.21 * size, 0.02, 0, 0.4 * size, 0, null, 0.21 * size, 20);
    for (let n = 0; n < 15; n += 1) {
      const angle = n * 2.4;
      const lean = 0.25 + random() * 0.55;
      const length = (0.55 + random() * 0.55) * size;
      const leaf = new THREE.SphereGeometry(1, 8, 6).scale(0.075 * size, length / 2, 0.02);
      leaf.translate(0, length / 2, 0);
      b.add(n % 3 ? 'leaf' : 'leafDark', leaf, Math.cos(angle) * 0.05, 0.4 * size, Math.sin(angle) * 0.05, [
        Math.sin(angle) * lean, -angle, -Math.cos(angle) * lean,
      ]);
    }
  });
}

function room(b, { ward, side, z, x, beds, ...rest }) {
  const accent = `accent-${ward.key}`;
  const half = ROOM.width / 2;
  const far = side * (CORRIDOR + ROOM.depth);
  windowWall(b, far, z, ROOM.width, { half: 2, low: 0.85, high: 2.45 });
  b.box('white', 0.3, 0.02, 4, far - side * 0.2, 0.9, z);

  // The colored lower wall behind the beds, with a rail on top.
  for (const s of [-1, 1]) {
    const inner = z + s * (half - WALL / 2);
    b.box(accent, ROOM.depth, 1.22, 0.02, x, 0.61, inner - s * 0.01);
    b.box('wood', ROOM.depth, 0.05, 0.05, x, 1.24, inner - s * 0.02);
    b.box('trim', ROOM.depth, 0.1, 0.03, x, 0.05, inner - s * 0.03);
  }

  // Towards the corridor: a low wall, glass above it, and an open door.
  const line = side * CORRIDOR;
  const part = half - DOOR;
  for (const s of [-1, 1]) {
    const middle = z + s * (DOOR + part / 2);
    b.box('wall', WALL, 0.85, part, line, 0.425, middle);
    b.box(accent, WALL + 0.02, 0.1, part, line, 0.72, middle);
    b.box('glass', 0.03, 1.45, part, line, 1.6, middle);
    b.box('wood', WALL + 0.05, 0.05, part, line, 0.87, middle);
    for (const at of [-part / 2, 0, part / 2]) b.box('wood', 0.07, 1.45, 0.05, line, 1.6, middle + at);
    b.box('wood', WALL + 0.06, 2.35, 0.09, line, 1.175, z + s * DOOR);
  }
  b.box('wall', WALL, HEIGHT - 2.35, ROOM.width, line, (HEIGHT + 2.35) / 2, z);
  b.box('wood', WALL + 0.06, 0.08, ROOM.width, line, 2.35, z);

  if (ward.key === 'private') {
    for (const wall of privateWalls({ beds, ...rest })) {
      b.box('wood', wall.hx * 2, 1.15, wall.hz * 2, wall.x, 0.575, wall.z);
      b.box('frost', 0.04, 1.15, wall.hz * 2 - 0.1, wall.x, 1.73, wall.z);
      for (const s of [-1, 1]) b.box('wood', wall.hx * 2, 1.2, 0.05, wall.x, 1.73, wall.z + s * (wall.hz - 0.025));
      b.box('trim', wall.hx * 2 + 0.03, 0.05, wall.hz * 2 + 0.03, wall.x, 2.32, wall.z);
    }
  }
  plant(b, far - side * 0.55, z + 0.0, 0.95);
}

function lobby(b) {
  const { half, depth } = LOBBY;
  for (const s of [-1, 1]) {
    windowWall(b, s * half, depth / 2, depth, s > 0 ? { half: 3, low: 0.85, high: 2.5 } : { half: 0.6, low: 0.85, high: 2.5 });
    // Beside the entrance, and between the lobby and the first rooms.
    b.box('wall', half - 1.9, 0.5, WALL, s * (1.9 + (half - 1.9) / 2), 0.25, depth);
    b.box('glass', half - 1.9, 2, 0.03, s * (1.9 + (half - 1.9) / 2), 1.5, depth);
    for (const at of [1.9, 3.9, 5.9, 7.95]) b.box('wood', 0.09, HEIGHT, 0.12, s * at, HEIGHT / 2, depth);
    b.box('glass', 1.2, 2.3, 0.03, s * 2.6, 1.15, depth - 0.14); // the open sliding doors
    const inner = CORRIDOR + ROOM.depth;
    b.box('wall', inner - CORRIDOR, HEIGHT, WALL, s * (CORRIDOR + inner) / 2, HEIGHT / 2, 0);
    b.box('wood', 0.12, HEIGHT, WALL + 0.08, s * CORRIDOR, HEIGHT / 2, 0);
    b.box('trim', half - CORRIDOR, 0.1, 0.03, s * (half + CORRIDOR) / 2, 0.05, 0.1);
    plant(b, s * 7.2, 8.2, 1.35);
    plant(b, s * 7.4, 0.8, 1.35);
  }
  b.box('wall', half * 2, HEIGHT - 2.5, WALL, 0, (HEIGHT + 2.5) / 2, depth);
  b.box('wood', half * 2, 0.1, WALL + 0.06, 0, 2.5, depth);

  // The reception desk, and a wall of wooden slats behind it.
  b.at(-4.9, 0, 1.75, -Math.PI / 2, () => {
    b.soft('white', 0.75, 1.02, 3.3, 0.4, 0.51, 0, 0.1);
    b.soft('wood', 0.95, 0.07, 3.5, 0.38, 1.06, 0, 0.03);
    b.soft('wood', 0.06, 0.6, 3, 0.79, 0.52, 0, 0.02);
    b.soft('dark', 0.04, 0.36, 0.58, 0.18, 1.36, -0.8, 0.02);
    b.tube('dark', 0.03, 0.16, 0.18, 1.15, -0.8);
    b.tube('metal', 0.055, 0.05, 0.6, 1.12, 0.75, null, 0.02);
    b.ball('metal', 0.05, 0.6, 1.14, 0.75, [1, 0.8, 1]);
    b.tube('pot', 0.06, 0.18, 0.5, 1.18, 1.35, null, 0.045);
    for (let n = 0; n < 6; n += 1) {
      b.rod('leaf', 0.006, [0.5, 1.25, 1.35], [0.5 + Math.cos(n) * 0.13, 1.55, 1.35 + Math.sin(n) * 0.13]);
      b.ball('sofaWarm', 0.045, 0.5 + Math.cos(n) * 0.13, 1.56, 1.35 + Math.sin(n) * 0.13);
    }
    b.soft('dark', 0.5, 0.09, 0.5, -0.5, 0.52, -0.5, 0.04);
    b.soft('dark', 0.08, 0.55, 0.46, -0.76, 0.85, -0.5, 0.04);
    b.tube('metal', 0.03, 0.5, -0.5, 0.25, -0.5);
    b.tube('metal', 0.24, 0.04, -0.5, 0.03, -0.5);
  });
  for (let x = -6.9; x <= -2.9; x += 0.14) b.box('wood', 0.075, HEIGHT, 0.06, x, HEIGHT / 2, 0.12);

  // The waiting chairs, a table and a round carpet.
  for (let n = 0; n < 6; n += 1) {
    b.at(6.75, 0, 2.5 + n * 0.82, 0, () => {
      const cloth = n % 2 ? 'sofa' : 'sofaWarm';
      b.soft(cloth, 0.62, 0.14, 0.68, 0, 0.45, 0, 0.06);
      b.soft(cloth, 0.13, 0.56, 0.68, 0.34, 0.74, 0, 0.06, [0, 0, -0.12]);
      for (const [lx, lz] of [[-0.24, -0.26], [-0.24, 0.26], [0.26, -0.26], [0.26, 0.26]]) {
        b.tube('wood', 0.018, 0.4, lx, 0.2, lz);
      }
    });
  }
  b.tube('pot', 1.5, 0.015, 4.6, 0.009, 4.6, null, 1.5, 64);
  b.tube('sofa', 1.28, 0.016, 4.6, 0.012, 4.6, null, 1.28, 64);
  b.tube('pot', 1.16, 0.017, 4.6, 0.014, 4.6, null, 1.16, 64);
  b.tube('wood', 0.42, 0.04, 4.6, 0.42, 4.6, null, 0.42, 40);
  b.tube('darkWood', 0.04, 0.4, 4.6, 0.2, 4.6);
  b.tube('darkWood', 0.22, 0.03, 4.6, 0.03, 4.6, null, 0.22, 30);
  b.box('sofaWarm', 0.24, 0.012, 0.32, 4.5, 0.447, 4.55, [0, 0.4, 0]);
}

/** The window onto the garden, at the end of the corridor. */
function corridorEnd(b) {
  b.at(0, 0, END_Z, Math.PI / 2, () => windowWall(b, 0, 0, CORRIDOR * 2, { half: 1.6, low: 0.5, high: 2.55 }));
  b.soft('wood', 1.9, 0.08, 0.46, 0, 0.45, END_Z + 0.5, 0.03);
  for (const x of [-0.75, 0.75]) b.box('darkWood', 0.07, 0.42, 0.4, x, 0.21, END_Z + 0.5);
  plant(b, -1.55, END_Z + 0.5, 1.1);
  plant(b, 1.55, END_Z + 0.5, 1.1);
}

function garden(b) {
  const random = randomFrom(42);
  b.tube('grass', 62, 0.1, 0, -0.07, -8, null, 62, 80);
  b.box('path', 3.6, 0.04, 26, 0, -0.02, 22);
  const depth = CORRIDOR + ROOM.depth;
  for (let n = 0; n < 74; n += 1) {
    const angle = random() * Math.PI * 2;
    const far = 21 + random() * 30;
    const x = Math.cos(angle) * far;
    const z = -8 + Math.sin(angle) * (far + 3);
    const inTheWay = (Math.abs(x) < 4 && z > 0) || (Math.abs(x) < depth + 3 && z > END_Z - 3 && z < 12);
    const size = 0.8 + random() * 0.8;
    if (!inTheWay) {
      b.tube('darkWood', 0.16 * size, 1.5 * size, x, 0.7 * size, z, null, 0.11 * size, 8);
      if (n % 3) {
        b.ball('leaf', 1.25 * size, x, 2.3 * size, z, [1, 1.1, 1]);
        b.ball('leafDark', 0.85 * size, x + 0.7 * size, 1.9 * size, z + 0.3, [1, 0.9, 1]);
      } else {
        for (const [y, r] of [[1.6, 1.15], [2.4, 0.9], [3.2, 0.6]]) {
          b.add('leafDark', new THREE.ConeGeometry(r * size, 1.25 * size, 12), x, y * size, z);
        }
      }
    }
  }
  for (const room of ROOMS) {
    for (let n = -3; n <= 3; n += 1) {
      b.ball(n % 2 ? 'leaf' : 'leafDark', 0.42, room.side * (depth + 1.1 + (n % 2) * 0.15), 0.22, room.z + n * 0.95, [1, 0.85, 1]);
    }
  }
}

/** Lines on the floor that lead from the lobby to the door of every ward. */
function floorLines(b) {
  ROOMS.forEach((room, n) => {
    const place = Math.floor(n / 2);
    const x = room.side * (0.34 + place * 0.2);
    const from = 2.6;
    const wide = 0.11;
    const accent = `accent-${room.ward.key}`;
    b.box(accent, wide, 0.004, from - room.z + wide / 2, x, 0.004, (from + room.z - wide / 2) / 2);
    const length = CORRIDOR + 0.35 - Math.abs(x);
    b.box(accent, length, 0.004, wide, x + (room.side * length) / 2, 0.004, room.z);
  });
}

function plane(texture, w, h, more = {}) {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8, ...more }),
  );
}

function floor(texture, metres, w, d, x, z) {
  const geometry = new THREE.PlaneGeometry(w, d);
  const uv = geometry.attributes.uv;
  for (let n = 0; n < uv.count; n += 1) uv.setXY(n, (uv.getX(n) * w) / metres, (uv.getY(n) * d) / metres);
  const mesh = new THREE.Mesh(geometry, texture);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0, z);
  mesh.receiveShadow = true;
  return mesh;
}

function lights(b, ceiling) {
  const panel = (w, d, x, z) => {
    b.box('lamp', w, 0.02, d, x, HEIGHT - 0.012, z);
    b.box('trim', w + 0.08, 0.03, d + 0.08, x, HEIGHT - 0.004, z);
  };
  for (const room of ROOMS) {
    for (const n of [-1, 0, 1]) panel(1.5, 0.36, room.x + n * 3.2, room.z);
  }
  for (let z = -1.6; z > END_Z + 1; z -= 3.8) panel(0.32, 2.2, 0, z);
  for (const [x, z] of [[-4.9, 3.1], [4.6, 4.6]]) {
    b.tube('metal', 0.008, 0.5, x, HEIGHT - 0.25, z);
    b.tube('trim', 0.42, 0.13, x, HEIGHT - 0.55, z, null, 0.36, 36);
    b.tube('lamp', 0.38, 0.02, x, HEIGHT - 0.62, z, null, 0.38, 36);
  }
  const depth = CORRIDOR + ROOM.depth;
  b.box('ceiling', depth * 2 + WALL, 0.12, -END_Z + WALL, 0, HEIGHT + 0.06, END_Z / 2);
  b.box('ceiling', LOBBY.half * 2 + WALL, 0.12, LOBBY.depth + 0.8, 0, HEIGHT + 0.06, LOBBY.depth / 2 + 0.4);
  return ceiling;
}

/** Everything that stays the same. update({ beds, freeText, isDark }) changes the signs and the sky. */
export function buildBuilding(scene, materials) {
  const b = new Batch();
  ROOMS.forEach((one) => room(b, one));
  // The walls between the rooms, and the last one.
  for (let z = -ROOM.width; z >= END_Z - 0.01; z -= ROOM.width) {
    for (const s of [-1, 1]) b.box('wall', ROOM.depth, HEIGHT, WALL, s * (CORRIDOR + ROOM.depth / 2), HEIGHT / 2, z);
  }
  lobby(b);
  corridorEnd(b);
  floorLines(b);
  const solid = b.meshes(materials);
  solid.forEach((mesh) => {
    const clear = mesh.name === 'glass' || mesh.name === 'frost';
    mesh.castShadow = !clear;
    mesh.receiveShadow = !clear;
    scene.add(mesh);
  });

  const outside = new Batch();
  garden(outside);
  outside.meshes(materials).forEach((mesh) => {
    mesh.castShadow = mesh.name !== 'grass' && mesh.name !== 'path';
    mesh.receiveShadow = true;
    scene.add(mesh);
  });

  const wood = matte('#ffffff', { map: boards(), roughness: 0.5 });
  const stone = matte('#ffffff', { map: terrazzo(), roughness: 0.42 });
  scene.add(floor(stone, 2, LOBBY.half * 2, LOBBY.depth, 0, LOBBY.depth / 2));
  scene.add(floor(stone, 2, CORRIDOR * 2, -END_Z, 0, END_Z / 2));
  ROOMS.forEach((one) => scene.add(floor(wood, 2, ROOM.depth, ROOM.width, one.x, one.z)));

  const roof = new Batch();
  const ceiling = new THREE.Group();
  lights(roof);
  roof.meshes(materials).forEach((mesh) => {
    mesh.castShadow = mesh.name === 'ceiling';
    ceiling.add(mesh);
  });
  scene.add(ceiling);

  // Signs and pictures.
  const brand = plane(brandSign(), 2.1, 0.525, { transparent: true, emissive: '#ffffff', emissiveIntensity: 0.12 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.85, 0.06), materials.darkWood);
  board.position.set(-4.9, 2, 0.19);
  brand.position.set(-4.9, 2, 0.23);
  scene.add(board, brand);
  // Beside the corridor: every ward, with its free beds.
  const list = wardList(ROOMS.map((one) => colorsOf(one.ward).blanket));
  const paper = (map) => new THREE.MeshBasicMaterial({ map, toneMapped: false, transparent: true });
  const listBoard = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 1.8), paper(list.texture));
  listBoard.position.set(4.75, 1.62, 0.15);
  const listFrame = new THREE.Mesh(new THREE.BoxGeometry(2.82, 1.92, 0.05), materials.wood);
  listFrame.position.set(4.75, 1.62, 0.11);
  scene.add(listBoard, listFrame);

  const names = new THREE.Group();
  scene.add(names);
  const signs = ROOMS.map((one, n) => {
    const sign = wardSign(colorsOf(one.ward).blanket);
    const material = paper(sign.texture);
    const hanging = new THREE.Group();
    for (const turn of [0, Math.PI]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.4), material);
      face.rotation.y = turn;
      face.position.z = turn ? -0.012 : 0.012;
      hanging.add(face);
    }
    hanging.position.set(one.side * 1.2, 2.42, one.z + DOOR + 0.35);
    ceiling.add(hanging);

    if (one.ward.key === 'children') {
      for (const s of [-1, 1]) {
        const art = plane(mural(), ROOM.depth, 1.55);
        art.position.set(one.x, 2.04, one.z + s * (ROOM.width / 2 - WALL / 2 - 0.008));
        art.rotation.y = s > 0 ? Math.PI : 0;
        art.receiveShadow = true;
        scene.add(art);
      }
    } else {
      const art = plane(picture(colorsOf(one.ward).blanket, n * 77 + 5), 1.05, 0.78);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.86, 1.13), materials.wood);
      for (const [mesh, off] of [[frame, 0.1], [art, 0.12]]) {
        mesh.position.set(one.side * (CORRIDOR + ROOM.depth - off), 1.65, one.z - 2.95);
        scene.add(mesh);
      }
      art.rotation.y = (-one.side * Math.PI) / 2;
    }
    // The same words over the room, for the view from above.
    const over = new THREE.Sprite(new THREE.SpriteMaterial({ map: sign.texture, fog: false, toneMapped: false, depthTest: false }));
    over.position.set(one.x, 2.2, one.z);
    over.scale.set(5.2, 1.46, 1);
    over.renderOrder = 2;
    names.add(over);
    return { sign, material, ward: one.ward };
  });

  // A soft shadow along the foot of the walls and under the furniture of the lobby.
  const shade = new THREE.MeshBasicMaterial({ map: spot(), transparent: true, depthWrite: false, opacity: 0.5, color: '#3a2c1c' });
  const spots = [[-4.9, 2.1, 4.4, 1.7], [6.75, 4.55, 1.3, 5.6], [4.6, 4.6, 1.2, 1.2], [0, END_Z + 0.5, 2.6, 0.9]];
  ROOMS.forEach((one) => spots.push([one.side * (CORRIDOR + ROOM.depth - 0.55), one.z, 0.9, 0.9]));
  spots.forEach(([x, z, w, d]) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), shade);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.02, z);
    scene.add(mesh);
  });

  // Corners are a little darker, on the floor and under the ceiling.
  const corner = new THREE.MeshBasicMaterial({ map: edge(), transparent: true, depthWrite: false, opacity: 0.34, color: '#4a3826' });
  const strip = (group, x, y, z, length, wide, turn) => {
    const geometry = new THREE.PlaneGeometry(length, wide).translate(0, wide / 2, 0);
    // Flat on the floor, or hanging under the ceiling, with the dark side at the wall.
    geometry.rotateX(y < 1 ? -Math.PI / 2 : Math.PI / 2).rotateY(turn).translate(x, y, z);
    group.add(new THREE.Mesh(geometry, corner));
  };
  const corners = (x, z, w, d) => {
    for (const [group, y] of [[scene, 0.014], [ceiling, HEIGHT - 0.03]]) {
      const flip = y < 1 ? 0 : Math.PI;
      strip(group, x, y, z + d / 2, w, 0.75, flip);
      strip(group, x, y, z - d / 2, w, 0.75, Math.PI + flip);
      strip(group, x + w / 2, y, z, d, 0.75, Math.PI / 2 + flip);
      strip(group, x - w / 2, y, z, d, 0.75, -Math.PI / 2 + flip);
    }
  };
  ROOMS.forEach((one) => corners(one.x, one.z, ROOM.depth - WALL, ROOM.width - WALL));
  corners(0, LOBBY.depth / 2, LOBBY.half * 2 - WALL, LOBBY.depth - WALL);

  const skies = { day: sky(false), night: null };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(110, 32, 24),
    new THREE.MeshBasicMaterial({ side: THREE.BackSide, map: skies.day, fog: false, depthWrite: false, toneMapped: false }),
  );
  dome.position.z = -8;
  scene.add(dome);

  return {
    ceiling,
    names,
    /** What hides a bed behind it when someone points at it. */
    walls: solid.filter((mesh) => ['wall', 'wood'].includes(mesh.name)),
    setSigns(textOf) {
      signs.forEach(({ sign, ward }) => sign.set(ward.name, textOf(ward)));
      list.set(...ROOMS.flatMap(({ ward }) => [ward.name, textOf(ward)]));
    },
    setDark(isDark) {
      for (const { color } of [listBoard.material, ...signs.map((one) => one.material)]) color.set(isDark ? '#c9b8a2' : '#ffffff');
      if (isDark) skies.night ||= sky(true);
      dome.material.map = isDark ? skies.night : skies.day;
      dome.material.needsUpdate = true;
    },
  };
}

// The floor plan of the walk-through, in metres. x is left and right, z is forward (minus) and
// back (plus). Every ward of catalog/wards.json gets one room, left and right of a corridor.
import { WARDS } from './beds.js';

export const CORRIDOR = 2; // half of its width
export const ROOM = { width: 7.6, depth: 10.4 };
export const WALL = 0.16;
export const HEIGHT = 2.9;
export const DOOR = 1.25; // half of its width
export const LOBBY = { depth: 9, half: 8 };
export const BED = { width: 1, length: 2.1, curtainHalf: 1.12, curtainFoot: 2.42 };
const BODY = 0.3; // how close you can come to a wall

const ROWS = Math.ceil(WARDS.length / 2);
export const END_Z = -ROWS * ROOM.width;
export const START = { x: 0, z: LOBBY.depth - 0.7 };

export const ROOMS = WARDS.map((ward, n) => {
  const side = n % 2 ? 1 : -1;
  const z = -(Math.floor(n / 2) + 0.5) * ROOM.width;
  const perWall = Math.ceil(ward.beds.length / 2);
  const step = (ROOM.depth - 0.7) / perWall;
  return {
    ward,
    side,
    z,
    x: side * (CORRIDOR + ROOM.depth / 2),
    step,
    beds: ward.beds.map((key, i) => {
      const wall = i % 2 ? 1 : -1; // the first bed is on the far wall, the second on the near one
      return {
        key,
        wall,
        x: side * (CORRIDOR + 0.3 + (Math.floor(i / 2) + 0.5) * step),
        z: z + wall * (ROOM.width / 2 - WALL / 2 - 0.06), // where the head meets the wall
        roomZ: z,
      };
    }),
  };
});
export const BED_SPOTS = Object.fromEntries(ROOMS.flatMap((room) => room.beds.map((bed) => [bed.key, bed])));
export const roomOfBed = (key) => ROOMS.find((room) => room.ward.beds.includes(key));

/** The solid things that never move: { x, z, hx, hz }, where hx and hz are half the size. */
export const SOLID = [
  { x: -4.9, z: 1.75, hx: 1.75, hz: 1.15 }, // the reception desk
  { x: 6.6, z: 4.6, hx: 0.75, hz: 2.6 }, // the waiting chairs
  { x: -7.2, z: 8.2, hx: 0.5, hz: 0.5 },
  { x: 7.2, z: 8.2, hx: 0.5, hz: 0.5 },
  { x: -7.4, z: 0.8, hx: 0.5, hz: 0.5 },
  { x: 7.4, z: 0.8, hx: 0.5, hz: 0.5 },
  ...ROOMS.filter((room) => room.ward.key === 'private').flatMap((room) => privateWalls(room)),
];

/** The walls between two beds of the private rooms. */
export function privateWalls(room) {
  const walls = [];
  for (const bed of room.beds) {
    const next = room.beds.find((other) => other.wall === bed.wall && Math.abs(other.x) > Math.abs(bed.x));
    if (next) walls.push({ x: (bed.x + next.x) / 2, z: bed.z - bed.wall * 1.35, hx: 0.06, hz: 1.35 });
  }
  return walls;
}

/** What stands around a bed. A closed curtain cannot be walked through. */
function bedBlock(bed, status) {
  const length = status === 'taken' ? BED.curtainFoot : BED.length + 0.1;
  return {
    x: bed.x,
    z: bed.z - (bed.wall * length) / 2,
    hx: status === 'taken' ? BED.curtainHalf : BED.width / 2 + 0.05,
    hz: length / 2,
  };
}
export const bedBlocks = (beds) =>
  Object.values(BED_SPOTS).map((bed) => bedBlock(bed, beds[bed.key]));

const FLOORS = [
  { x: 0, z: LOBBY.depth / 2, hx: LOBBY.half, hz: LOBBY.depth / 2 },
  // From the lobby to the end, so that nobody gets stuck between the two.
  { x: 0, z: (END_Z + 1) / 2, hx: CORRIDOR, hz: (1 - END_Z) / 2 },
  ...ROOMS.flatMap((room) => [
    { x: room.x, z: room.z, hx: ROOM.depth / 2, hz: ROOM.width / 2 },
    { x: room.side * CORRIDOR, z: room.z, hx: 1, hz: DOOR },
  ]),
];

export function canStand(x, z, blocks) {
  const onFloor = FLOORS.some((f) => Math.abs(x - f.x) <= f.hx - BODY && Math.abs(z - f.z) <= f.hz - BODY);
  return onFloor && ![...SOLID, ...blocks].some((b) => Math.abs(x - b.x) < b.hx + BODY && Math.abs(z - b.z) < b.hz + BODY);
}

/** The room of a point, or null in the lobby and the corridor. */
export function roomAt(x, z) {
  if (Math.abs(x) <= CORRIDOR || z > 0) return null;
  return ROOMS.find((room) => room.side === Math.sign(x) && Math.abs(z - room.z) <= ROOM.width / 2) || null;
}

/** Where to stand to look at a bed: in the middle of the room, a step back from its foot. */
export function viewOfBed(key) {
  const bed = BED_SPOTS[key];
  const { side } = roomOfBed(key);
  // Seen from its corner, on the side of the door. For the first beds the wall is there.
  const towards = Math.abs(bed.x) - CORRIDOR < 2.2 ? side : -side;
  return {
    at: { x: bed.x + towards * 0.75, z: bed.roomZ - bed.wall * 0.85 },
    look: { x: bed.x, y: 0.95, z: bed.z - bed.wall * 1.1 },
  };
}

/** Just inside the door, with a view of the whole room. */
export const viewOfRoom = (room) => ({
  at: { x: room.side * (CORRIDOR + 0.35), z: room.z },
  look: { x: room.side * (CORRIDOR + ROOM.depth), y: 1.35, z: room.z },
});

/** The points to walk past: along the middle of the room, out of the door and down the corridor. */
export function route(from, to) {
  const start = roomAt(from.x, from.z);
  const end = roomAt(to.x, to.z);
  const inside = (room) => ({ x: room.side * (CORRIDOR + 0.9), z: room.z });
  const outside = (room) => ({ x: room.side * 0.7, z: room.z });
  // The desk and the chairs are never between this point and the corridor.
  const entrance = (point) => ({ x: 0, z: Math.min(point.z, 3.5) });
  const points = [];
  if (start) points.push({ x: from.x, z: start.z });
  if (start !== end) {
    if (start) points.push(inside(start), outside(start));
    else if (from.z > 0) points.push(entrance(from));
    if (end) points.push(outside(end), inside(end));
    else if (to.z > 0) points.push(entrance(to));
  } else if (!start && from.z > 0 !== to.z > 0) {
    points.push(entrance(from.z > 0 ? from : to));
  }
  if (end) points.push({ x: to.x, z: end.z });
  points.push({ x: to.x, z: to.z });
  return points;
}

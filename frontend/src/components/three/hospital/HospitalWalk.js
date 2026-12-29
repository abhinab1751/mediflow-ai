// The walk-through itself: the camera, walking, touching beds, light and drawing.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BED, BED_SPOTS, END_Z, HEIGHT, ROOMS, START, bedBlocks, canStand, roomAt, route, viewOfBed, viewOfRoom,
} from '../../../lib/hospitalPlan.js';
import { freeBeds, freeText } from '../../../lib/beds.js';
import { buildBeds } from './beds.js';
import { buildBuilding, makeMaterials } from './building.js';
import { loadFonts } from './textures.js';

const EYES = 1.6;
const SPEED = 2.5; // metres a second
const TOUR_SPEED = 2;
const TURN = 1.9; // radians a second, with the arrow keys
const LOOK_AHEAD = 0.8;
const FLY_SECONDS = 4;
const REST_SECONDS = 2.6; // at every stop of the tour
const TAP = 7; // pixels a finger may move and still be a tap
const MIDDLE = new THREE.Vector3(0, -2.5, -6); // of the view from above
const KEYS = {
  ArrowUp: 'forward', KeyW: 'forward', ArrowDown: 'back', KeyS: 'back',
  ArrowLeft: 'left', ArrowRight: 'right', KeyA: 'stepLeft', KeyD: 'stepRight',
};
const { clamp, lerp } = THREE.MathUtils;
const ease = (t) => t * t * (3 - 2 * t);
/** The short way from one angle to another. */
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * Draws the hospital in container. on: { place, room, mode, pick, tour, failed }, called when something
 * changes. beds: { G1: 'free' }. calm: this person asked for less motion, so nothing glides.
 */
export async function createHospital(container, { beds, isDark, calm, on }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const canvas = renderer.domElement;
  await loadFonts();

  const touch = window.matchMedia('(pointer: coarse)').matches;
  let ratio = Math.min(window.devicePixelRatio || 1, touch ? 1.75 : 2);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping;
  canvas.style.display = 'block';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.08, 240);
  camera.rotation.order = 'YXZ';
  const maker = new THREE.PMREMGenerator(renderer);
  scene.environment = maker.fromScene(new RoomEnvironment(), 0.04).texture;
  maker.dispose();

  const soft = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.position.set(32, 19, 11);
  sun.target.position.set(0, 0, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(touch ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 22, bottom: -22, near: 4, far: 80 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  const near = new THREE.PointLight('#ffdcb0', 0, 11, 1.4); // at night, a warm light goes with you
  scene.add(soft, sun, sun.target, near);

  const materials = makeMaterials();
  const building = buildBuilding(scene, materials);
  const bedsView = buildBeds(scene, materials);

  // A ring on the floor around the bed that was chosen.
  const ring = new THREE.Mesh(
    new THREE.PlaneGeometry(BED.curtainHalf * 2 + 0.5, BED.curtainFoot + 0.42),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { color: { value: new THREE.Color('#3b8bff') } },
      vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 v; uniform vec3 color;
        void main() {
          vec2 size = vec2(2.74, 2.84);
          vec2 d = abs(v - 0.5) * size - (size * 0.5 - 0.45);
          float edge = 0.45 - length(max(d, 0.0)) - min(max(d.x, d.y), 0.0);
          float line = smoothstep(0.03, 0.05, edge) * (1.0 - smoothstep(0.075, 0.095, edge));
          float glow = smoothstep(0.0, 0.06, edge) * (1.0 - smoothstep(0.05, 0.55, edge)) * 0.32;
          gl_FragColor = vec4(color, max(line * 0.95, glow));
        }`,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);

  let status = beds;
  let blocks = bedBlocks(beds);
  let mode = 'above'; // above, fly or walk
  let visible = true;
  let stale = true; // something changed, so draw once more
  let closed = false;
  const orbit = { angle: 0.62, tilt: 0.86, far: 38, goal: 0.62, still: 0 };
  const me = { x: START.x, z: START.z, yaw: 0, pitch: 0 };
  const speed = { forward: 0, side: 0 };
  const held = new Set();
  let stick = { x: 0, y: 0 };
  let trip = null; // where the legs go by themselves
  let flight = null;
  let tour = null;

  function light(dark) {
    renderer.toneMappingExposure = dark ? 0.95 : 1;
    soft.color.set(dark ? '#ffd9ae' : '#eef5ff');
    soft.groundColor.set(dark ? '#8a6a50' : '#efe3d2');
    soft.intensity = dark ? 0.62 : 1.5;
    sun.color.set(dark ? '#8fa9e6' : '#ffe9c9');
    sun.intensity = dark ? 0.55 : 3.1;
    near.intensity = dark ? 9 : 0;
    scene.environmentIntensity = dark ? 0.16 : 0.42;
    materials.lamp.color.set(dark ? '#ffe3b5' : '#fffaf0');
    scene.fog = new THREE.Fog(dark ? '#1a2745' : '#cfe4f6', 45, 120);
    building.setDark(dark);
    stale = true;
  }

  function resize() {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // On a phone held upright, a wider view shows both sides of a room.
    camera.fov = camera.aspect < 0.8 ? 76 : camera.aspect < 1.2 ? 68 : 60;
    orbit.far = camera.aspect < 0.8 ? 58 : camera.aspect < 1.3 ? 46 : 37;
    camera.updateProjectionMatrix();
    stale = true;
  }

  function abovePlace() {
    const { angle, tilt, far } = orbit;
    return new THREE.Vector3(
      Math.sin(angle) * Math.cos(tilt) * far,
      Math.sin(tilt) * far,
      -7 + Math.cos(angle) * Math.cos(tilt) * far,
    );
  }

  function setMode(next) {
    if (mode === next) return;
    mode = next;
    bedsView.setAbove(next === 'above');
    building.names.visible = next === 'above';
    canvas.style.touchAction = next === 'above' ? 'pan-y' : 'none';
    on.mode(next);
    stale = true;
  }

  let lastRoom;
  function tellPlace() {
    if (mode === 'above') return;
    const found = roomAt(me.x, me.z);
    on.place(me);
    if (found !== lastRoom) {
      lastRoom = found;
      on.room(found ? found.ward : null, me.z > 0);
    }
  }

  function stopTrip() {
    trip = null;
    if (tour) {
      tour = null;
      on.tour(null);
    }
  }

  function setRing(key) {
    const bed = BED_SPOTS[key];
    ring.visible = Boolean(bed);
    if (bed) ring.position.set(bed.x, 0.03, bed.z - bed.wall * (BED.curtainFoot / 2 + 0.05));
    stale = true;
  }

  /** Walks to at, and then looks at look. */
  function go({ at, look }, pace = SPEED, done = null) {
    if (calm) {
      Object.assign(me, at);
      if (look) face(look, 1);
      done?.();
      stale = true;
      return;
    }
    const points = [{ x: me.x, z: me.z }, ...route(me, at)];
    const line = [];
    let length = 0;
    points.forEach((point, n) => {
      const before = points[n - 1];
      const part = before ? Math.hypot(point.x - before.x, point.z - before.z) : 0;
      if (n && part < 0.02) return;
      length += part;
      line.push({ ...point, length });
    });
    trip = { line, length, gone: 0, look, pace, done, speed: 0 };
  }

  const pointOn = (line, metres) => {
    const n = Math.max(1, line.findIndex((point) => point.length >= metres));
    const a = line[n - 1];
    const b = line[n] || a;
    const t = b.length > a.length ? clamp((metres - a.length) / (b.length - a.length), 0, 1) : 1;
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) };
  };

  function face(look, part) {
    const dx = look.x - me.x;
    const dz = look.z - me.z;
    me.yaw += turnTo(me.yaw, Math.atan2(-dx, -dz)) * part;
    me.pitch += (Math.atan2((look.y ?? EYES) - EYES, Math.hypot(dx, dz)) - me.pitch) * part;
  }

  function followTrip(seconds) {
    const { line, length, look } = trip;
    const left = length - trip.gone;
    trip.speed = Math.min(trip.speed + seconds * 3, trip.pace, 0.35 + left * 1.7);
    trip.gone = Math.min(length, trip.gone + trip.speed * seconds);
    // Aiming a little ahead rounds the corners.
    const a = pointOn(line, Math.max(0, trip.gone - LOOK_AHEAD / 2));
    const b = pointOn(line, Math.min(length, trip.gone + LOOK_AHEAD / 2));
    const end = clamp(left / (LOOK_AHEAD / 2), 0, 1);
    const start = clamp(trip.gone / (LOOK_AHEAD / 2), 0, 1);
    const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const exact = pointOn(line, trip.gone);
    me.x = lerp(exact.x, middle.x, Math.min(end, start));
    me.z = lerp(exact.z, middle.z, Math.min(end, start));
    const ahead = pointOn(line, Math.min(length, trip.gone + 1.5));
    const slow = 1 - Math.exp(-seconds * 4.2);
    if (left > 1.3 || !look) {
      if (Math.hypot(ahead.x - me.x, ahead.z - me.z) > 0.25) face({ ...ahead, y: EYES - 0.12 }, slow);
    } else {
      face(look, slow);
    }
    if (left < 0.01) {
      trip.after = (trip.after || 0) + seconds;
      if (trip.after > (look ? 0.9 : 0)) {
        const { done } = trip;
        trip = null;
        done?.();
      }
    }
  }

  function walkBySelf(seconds) {
    const forward = (held.has('forward') ? 1 : 0) - (held.has('back') ? 1 : 0) - stick.y;
    const side = (held.has('stepRight') ? 1 : 0) - (held.has('stepLeft') ? 1 : 0) + stick.x * 0.55;
    const turn = (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0) - stick.x * 0.55;
    if (forward || side || turn) stopTrip();
    const quick = 1 - Math.exp(-seconds * 9);
    speed.forward += (clamp(forward, -1, 1) * SPEED - speed.forward) * quick;
    speed.side += (clamp(side, -1, 1) * SPEED * 0.8 - speed.side) * quick;
    me.yaw += turn * TURN * seconds;
    if (Math.abs(speed.forward) + Math.abs(speed.side) < 0.01) return Boolean(turn);
    const dx = (-Math.sin(me.yaw) * speed.forward + Math.cos(me.yaw) * speed.side) * seconds;
    const dz = (-Math.cos(me.yaw) * speed.forward - Math.sin(me.yaw) * speed.side) * seconds;
    // Along a wall you slide on, instead of standing still.
    if (canStand(me.x + dx, me.z, blocks)) me.x += dx;
    if (canStand(me.x, me.z + dz, blocks)) me.z += dz;
    return true;
  }

  function fly(seconds) {
    flight.time = Math.min(FLY_SECONDS, flight.time + seconds);
    const t = ease(flight.time / FLY_SECONDS);
    camera.position.copy(flight.path.getPoint(t));
    const target = flight.from.clone().lerp(flight.to, ease(clamp(t * 1.25, 0, 1)));
    camera.lookAt(target);
    if (flight.time >= FLY_SECONDS) {
      const { then } = flight;
      flight = null;
      setMode('walk');
      then?.();
    }
  }

  let last = performance.now();
  let slowFrames = 0;
  let frame = 0;
  function draw(now) {
    frame = requestAnimationFrame(draw);
    const gap = (now - last) / 1000;
    const seconds = Math.min(gap, 0.05);
    last = now;
    if (!visible || document.hidden) return;

    let moving = stale;
    stale = false;
    if (bedsView.tick(seconds, calm)) {
      moving = true;
      renderer.shadowMap.needsUpdate = true;
    }
    if (mode === 'above') {
      orbit.still += seconds;
      // A very slow turn, until somebody turns it by hand.
      if (!calm && orbit.still > 0 && !drag) {
        orbit.goal += seconds * 0.045;
        moving = true;
      }
      if (Math.abs(orbit.goal - orbit.angle) > 0.0005) moving = true;
      orbit.angle += (orbit.goal - orbit.angle) * (1 - Math.exp(-seconds * 8));
      if (moving) {
        camera.position.copy(abovePlace());
        camera.lookAt(MIDDLE);
      }
    } else if (mode === 'fly') {
      fly(seconds);
      moving = true;
    } else {
      if (trip) {
        followTrip(seconds);
        moving = true;
      }
      if (walkBySelf(seconds)) moving = true;
      if (tour?.rest > 0) {
        tour.rest -= seconds;
        if (tour.rest <= 0) nextStop();
      }
      if (moving) {
        me.pitch = clamp(me.pitch, -1.1, 0.9);
        camera.position.set(me.x, EYES, me.z);
        camera.rotation.set(me.pitch, me.yaw, 0);
      }
    }
    if (!moving) return;

    near.position.set(camera.position.x, 2.3, camera.position.z);
    const inside = camera.position.y < HEIGHT;
    if (building.ceiling.visible !== inside) {
      building.ceiling.visible = inside;
      renderer.shadowMap.needsUpdate = true;
    }
    bedsView.showLabels(camera);
    renderer.render(scene, camera);
    tellPlace();

    // A slow device gets a less sharp picture instead of a slow one.
    slowFrames = gap > 0.034 && gap < 0.5 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames > 24 && ratio > 0.8) {
      ratio = Math.max(0.8, ratio * 0.8);
      slowFrames = 0;
      renderer.setPixelRatio(ratio);
      resize();
    }
  }

  // Pointing at things
  const ray = new THREE.Raycaster();
  const boxes = Object.entries(BED_SPOTS).map(([key, bed]) => {
    const foot = bed.z - bed.wall * BED.curtainFoot;
    return {
      key,
      box: new THREE.Box3(
        new THREE.Vector3(bed.x - BED.curtainHalf, 0, Math.min(bed.z, foot)),
        new THREE.Vector3(bed.x + BED.curtainHalf, HEIGHT - 0.1, Math.max(bed.z, foot)),
      ),
    };
  });
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  function pick(event) {
    const area = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((event.clientX - area.left) / area.width) * 2 - 1, 1 - ((event.clientY - area.top) / area.height) * 2),
      camera,
    );
    const from = ray.ray.origin;
    const at = new THREE.Vector3();
    const wall = mode === 'walk' ? ray.intersectObjects(building.walls, false)[0]?.distance ?? Infinity : Infinity;
    const found = boxes
      .map(({ key, box }) => ({ key, far: ray.ray.intersectBox(box, at) ? at.distanceTo(from) : Infinity }))
      .filter(({ far }) => far < wall + 0.3)
      .sort((a, b) => a.far - b.far)[0];
    if (found) {
      on.pick(found.key);
      return;
    }
    if (mode !== 'walk' || !ray.ray.intersectPlane(ground, at) || at.distanceTo(from) > wall) return;
    if (canStand(at.x, at.z, blocks)) {
      stopTrip();
      go({ at: { x: at.x, z: at.z } });
    }
  }

  let drag = null;
  const onDown = (event) => {
    if (event.button > 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
    canvas.setPointerCapture(event.pointerId);
  };
  const onMove = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    Object.assign(drag, { x: event.clientX, y: event.clientY });
    if (drag.moved < TAP) return;
    if (mode === 'above') {
      orbit.goal -= dx * 0.006;
      orbit.still = -6;
      if (event.pointerType === 'mouse') orbit.tilt = clamp(orbit.tilt + dy * 0.004, 0.5, 1.35);
    } else if (mode === 'walk') {
      stopTrip();
      const turn = event.pointerType === 'mouse' ? 0.0042 : 0.0058;
      me.yaw += dx * turn;
      me.pitch += dy * turn * 0.8;
    }
    stale = true;
  };
  const onUp = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (event.type === 'pointerup' && drag.moved < TAP && mode !== 'fly') pick(event);
    drag = null;
  };
  const onKey = (event) => {
    const key = KEYS[event.code];
    if (!key || mode !== 'walk' || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.type === 'keydown') held.add(key);
    else held.delete(key);
  };
  const letGo = () => held.clear();
  const onLost = (event) => {
    event.preventDefault();
    on.failed();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('webglcontextlost', onLost);
  container.addEventListener('keydown', onKey);
  container.addEventListener('keyup', onKey);
  container.addEventListener('focusout', letGo);
  const sizes = new ResizeObserver(resize);
  sizes.observe(container);
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    stale = true;
  });
  seen.observe(container);

  // The tour: into every ward that has beds, past a free one, and to the window at the end.
  function nextStop() {
    const n = tour.next;
    tour.next += 1;
    const room = ROOMS[n];
    const rest = () => {
      if (tour) tour.rest = REST_SECONDS;
    };
    if (!room) {
      const last = { at: { x: 0, z: END_Z + 1.9 }, look: { x: 0, y: 1.5, z: END_Z - 6 } };
      if (n === ROOMS.length) go(last, TOUR_SPEED, rest);
      else stopTrip();
      return;
    }
    const [free] = freeBeds(room.ward, status);
    on.tour({ ward: room.ward, step: n + 1, steps: ROOMS.length });
    go(free ? viewOfBed(free) : viewOfRoom(room), TOUR_SPEED, rest);
  }

  function setBeds(next) {
    status = next;
    blocks = bedBlocks(next);
    bedsView.set(next);
    building.setSigns((ward) => freeText(ward, next));
    renderer.shadowMap.needsUpdate = true;
    stale = true;
    // The curtain closed around you: step back into the middle of the room.
    const here = roomAt(me.x, me.z);
    if (mode === 'walk' && !trip && here && !canStand(me.x, me.z, blocks)) go({ at: { x: me.x, z: here.z } });
  }

  function enter(then) {
    if (mode === 'fly') {
      if (then) flight.then = then;
      return;
    }
    if (mode === 'walk') {
      then?.();
      return;
    }
    Object.assign(me, START, { yaw: 0, pitch: 0 });
    lastRoom = undefined;
    if (calm) {
      setMode('walk');
      then?.();
      return;
    }
    const from = abovePlace();
    flight = {
      time: 0,
      path: new THREE.CatmullRomCurve3([
        from,
        new THREE.Vector3(from.x * 0.45, 11, 24),
        new THREE.Vector3(0, 2.3, 17.5),
        new THREE.Vector3(START.x, EYES, START.z),
      ]),
      from: MIDDLE,
      to: new THREE.Vector3(0, EYES, -12),
    };
    flight.then = then;
    setMode('fly');
  }

  setBeds(beds);
  bedsView.setAbove(true);
  canvas.style.touchAction = 'pan-y';
  building.ceiling.visible = false;
  light(isDark);
  resize();
  frame = requestAnimationFrame(draw);

  return {
    setBeds,
    setDark: light,
    setRing,
    enter,
    setStick(next) {
      stick = next;
    },
    walkToBed(key) {
      enter(() => {
        stopTrip();
        go(viewOfBed(key));
      });
    },
    walkToWard(wardKey) {
      const room = ROOMS.find((one) => one.ward.key === wardKey);
      enter(() => {
        stopTrip();
        go(viewOfRoom(room));
      });
    },
    startTour() {
      enter(() => {
        stopTrip();
        tour = { next: 0, rest: 0 };
        nextStop();
      });
    },
    stopTour: stopTrip,
    above() {
      stopTrip();
      flight = null;
      Object.assign(orbit, { angle: 0.62, goal: 0.62 });
      setMode('above');
    },
    dispose() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(frame);
      sizes.disconnect();
      seen.disconnect();
      container.removeEventListener('keydown', onKey);
      container.removeEventListener('keyup', onKey);
      container.removeEventListener('focusout', letGo);
      scene.traverse((thing) => {
        thing.geometry?.dispose();
        for (const material of [thing.material].flat().filter(Boolean)) {
          material.map?.dispose();
          material.dispose();
        }
      });
      scene.environment.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

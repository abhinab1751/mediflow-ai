// The video room in demo mode, for two tabs of the same browser. The call itself is real. Only the
// notes with which the two tabs find each other go through localStorage and not through a server.
// Each side writes only its own part, so the tabs never overwrite each other.
const KEY = 'mediflow_demo_video_v1';
const HERE_MS = 30000;
const OTHER = { doctor: 'patient', patient: 'doctor' };

const keyOf = (id, side) => `${KEY}:${id}:${side}`;
const read = (id, side) => {
  try {
    return JSON.parse(localStorage.getItem(keyOf(id, side))) || {};
  } catch {
    return {};
  }
};
const write = (id, side, part) => localStorage.setItem(keyOf(id, side), JSON.stringify(part));
const isHere = (part) => Boolean(part.entry) && Date.now() - part.seen < HERE_MS;

export const demoVideo = {
  inRoom: (id) => isHere(read(id, 'patient')),

  join(id, side) {
    const entry = crypto.randomUUID();
    write(id, side, { entry, seen: Date.now(), read: 0, out: [], last: read(id, side).last || 0 });
    return { entry, ice_servers: [] };
  },

  /** isOpen: false when the visit was finished or cancelled. */
  sync(id, side, { entry, after, signals }, isOpen) {
    const mine = read(id, side);
    const other = read(id, OTHER[side]);
    if (mine.entry !== entry) {
      return { state: mine.entry ? 'replaced' : 'ended', other: null, signals: [] };
    }
    if (!isOpen || other.ended === entry) {
      write(id, side, { last: mine.last });
      return { state: 'ended', other: null, signals: [] };
    }
    const out = mine.out.filter((note) => note.to === other.entry && note.id > other.read);
    let { last } = mine;
    for (const note of signals.filter((s) => s.to === other.entry)) {
      last += 1;
      out.push({ ...note, id: last });
    }
    write(id, side, { ...mine, seen: Date.now(), read: after, out, last });
    return {
      state: 'open',
      other: isHere(other) ? other.entry : null,
      signals: (other.out || []).filter((note) => note.to === entry && note.id > after),
    };
  },

  leave(id, side, { entry, end }) {
    const mine = read(id, side);
    if (mine.entry === entry) {
      const ended = end && side === 'doctor' ? read(id, 'patient').entry : undefined;
      write(id, side, { last: mine.last, ended });
    }
    return { left: true };
  },
};

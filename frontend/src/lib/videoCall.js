// One video call between two browsers (WebRTC). Picture and sound go straight from one browser to
// the other. api.syncVideo only passes the short notes with which they find each other.
//
// The doctor's page always starts: it sends an offer to every new page of the patient, and the
// patient's page answers. Each try has its own id (call), so that late notes of an old try do no harm.
import { api } from './api.js';

const WAITING_MS = 1000;
const CONNECTED_MS = 4000;
const SOON_MS = 50; // a new note goes out almost at once, together with those that follow it
const TRY_MS = 20000; // not connected after this time: try again
const MOST_NOTES = 100; // as in backend/app/api/video.py

/**
 * side: doctor or patient. media: { audio, video }, each a track or null.
 * onChange gets { state, picture, other, trouble }. state is joining, waiting, connecting, connected,
 * reconnecting, or at the end ended, replaced or left. other: is the other's mic and camera on?
 */
export function startCall({ id, side, media, onChange }) {
  const tracks = { ...media };
  let view = { state: 'joining', picture: null, other: { mic: true, camera: true }, trouble: false };
  let entry = null;
  let servers = [];
  let after = 0;
  let outbox = [];
  let peer = null; // the connection to one page of the other person
  let failures = 0;
  let timer = null;
  let closed = false;

  const show = (next) => {
    view = { ...view, ...next };
    onChange(view);
  };
  const again = (ms) => {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(tick, ms);
  };
  let busy = false;
  const send = (to, kind, data) => {
    outbox.push({ to: to.page, call: to.call, kind, data });
    if (!busy) again(SOON_MS);
  };

  const tellState = () => {
    if (peer?.channel.readyState !== 'open') return;
    peer.channel.send(JSON.stringify({ mic: Boolean(tracks.audio?.enabled), camera: Boolean(tracks.video) }));
  };

  function drop() {
    peer?.pc.close();
    peer = null;
  }

  function open(page, call) {
    drop();
    const pc = new RTCPeerConnection({ iceServers: servers });
    const mine = { page, call, pc, senders: {}, held: [], since: Date.now() };
    const picture = new MediaStream();
    const current = () => peer === mine && !closed;
    peer = mine;
    mine.channel = pc.createDataChannel('state', { negotiated: true, id: 0 });
    mine.channel.onopen = tellState;
    mine.channel.onmessage = ({ data }) => current() && show({ other: JSON.parse(data) });
    mine.channel.onclose = () => {
      if (!current()) return; // the other page was closed, or it starts a new try
      drop();
      show({ state: 'waiting', picture: null });
    };
    pc.ontrack = ({ track }) => {
      picture.addTrack(track);
      if (current()) show({ picture });
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || !current()) return;
      // The offer or answer must go first. The other page could not use this without it.
      if (mine.held) mine.held.push(candidate);
      else send(mine, 'candidate', JSON.stringify(candidate));
    };
    pc.onconnectionstatechange = () => {
      if (!current()) return;
      if (pc.connectionState === 'connected') {
        failures = 0;
        show({ state: 'connected', trouble: false });
      } else if (pc.connectionState === 'disconnected') {
        show({ state: 'reconnecting' });
      } else if (pc.connectionState === 'failed') {
        retry();
      }
    };
    return mine;
  }

  async function describe(mine, kind) {
    await mine.pc.setLocalDescription();
    send(mine, kind, mine.pc.localDescription.sdp);
    mine.held.forEach((candidate) => send(mine, 'candidate', JSON.stringify(candidate)));
    mine.held = null;
  }

  async function offer(page) {
    const mine = open(page, crypto.randomUUID());
    for (const kind of ['audio', 'video']) {
      // Also without a camera or microphone, so that one can be switched on later.
      const { sender } = mine.pc.addTransceiver(kind, { direction: 'sendrecv' });
      mine.senders[kind] = sender;
      await sender.replaceTrack(tracks[kind]);
    }
    await describe(mine, 'offer');
  }

  async function answer(page, call, sdp) {
    const mine = open(page, call);
    await mine.pc.setRemoteDescription({ type: 'offer', sdp });
    for (const transceiver of mine.pc.getTransceivers()) {
      const { kind } = transceiver.receiver.track;
      transceiver.direction = 'sendrecv';
      mine.senders[kind] = transceiver.sender;
      await transceiver.sender.replaceTrack(tracks[kind]);
    }
    await describe(mine, 'answer');
  }

  /** Only the doctor's page can start a new try. The patient's page asks for one. */
  function retry() {
    failures += 1;
    show({ state: 'reconnecting', trouble: failures > 1 });
    if (side === 'patient') {
      peer.since = Date.now();
      send(peer, 'again', '');
      return;
    }
    offer(peer.page).catch(() => {}); // the next try comes after TRY_MS
  }

  async function read({ call, kind, data }, page) {
    if (kind === 'offer') {
      if (side === 'patient' && page && call !== peer?.call) {
        if (view.state !== 'reconnecting') show({ state: 'connecting' });
        await answer(page, call, data);
      }
      return;
    }
    if (call !== peer?.call) return;
    const { pc } = peer;
    if (kind === 'answer' && pc.signalingState === 'have-local-offer') {
      await pc.setRemoteDescription({ type: 'answer', sdp: data });
    } else if (kind === 'candidate') {
      await pc.addIceCandidate(JSON.parse(data));
    } else if (kind === 'again' && side === 'doctor') {
      await offer(peer.page);
    }
  }

  function finish(state) {
    closed = true;
    clearTimeout(timer);
    drop();
    show({ state, picture: null, trouble: false });
  }

  async function follow(reply) {
    const connected = peer?.pc.connectionState === 'connected';
    if (reply.other && reply.other !== peer?.page && side === 'doctor') {
      show({ state: 'connecting' });
      await offer(reply.other);
    } else if (!reply.other && !connected && view.state !== 'waiting') {
      drop();
      show({ state: 'waiting', picture: null });
    }
    for (const note of reply.signals) {
      after = Math.max(after, note.id);
      try {
        await read(note, reply.other);
      } catch {
        // A note that this browser cannot use. If the call does not connect, it is tried again.
      }
      if (closed) return;
    }
    if (peer && peer.pc.connectionState !== 'connected' && Date.now() - peer.since > TRY_MS) retry();
  }

  async function tick() {
    const notes = outbox.slice(0, MOST_NOTES);
    outbox = outbox.slice(MOST_NOTES);
    busy = true;
    try {
      const reply = await api.syncVideo(id, side, { entry, after, signals: notes });
      if (closed) return;
      if (reply.state !== 'open') {
        finish(reply.state);
        return;
      }
      await follow(reply);
    } catch (err) {
      if (closed) return;
      if ([401, 403, 404].includes(err.status)) {
        finish('ended');
        return;
      }
      outbox = [...notes, ...outbox]; // no internet for a moment, or the server is starting again
    } finally {
      busy = false;
    }
    if (outbox.length) again(SOON_MS * 4);
    else again(peer?.pc.connectionState === 'connected' ? CONNECTED_MS : WAITING_MS);
  }

  const leave = (end = false) => {
    if (closed) return;
    finish(end ? 'ended' : 'left');
    if (entry) api.leaveVideo(id, side, { entry, end }).catch(() => {}); // the server notices it later
  };

  return {
    /** Enters the room. Fails with a message when it is not open. */
    async join() {
      const room = await api.joinVideo(id, side);
      entry = room.entry;
      servers = room.ice_servers;
      if (closed) {
        // The page was closed while it was joining.
        api.leaveVideo(id, side, { entry, end: false }).catch(() => {});
        return room;
      }
      show({ state: 'waiting' });
      tick();
      return room;
    },
    /** Another track for audio or video, or null to stop sending it. */
    setTrack(kind, track) {
      tracks[kind] = track;
      peer?.senders[kind]?.replaceTrack(track).catch(() => {});
      tellState();
    },
    tellState,
    leave,
  };
}

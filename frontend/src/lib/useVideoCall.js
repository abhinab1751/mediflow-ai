import { useCallback, useEffect, useRef, useState } from 'react';
import { startCall } from './videoCall.js';

const PROBLEMS = { NotAllowedError: 'blocked', SecurityError: 'blocked', NotReadableError: 'busy', AbortError: 'busy' };
const IN_CALL = ['joining', 'waiting', 'connecting', 'connected', 'reconnecting'];

/** The tracks that this browser can give. One of them is enough. */
async function openDevices() {
  if (!navigator.mediaDevices) return { problem: 'insecure' };
  const get = async (wanted) => (await navigator.mediaDevices.getUserMedia(wanted)).getTracks();
  try {
    return byKind(await get({ audio: true, video: true }));
  } catch (err) {
    if (err.name === 'NotAllowedError') return { problem: 'blocked' }; // asking twice does not help
    const results = await Promise.allSettled([get({ audio: true }), get({ video: true })]);
    const tracks = results.flatMap((r) => r.value || []);
    return { ...byKind(tracks), problem: tracks.length ? null : PROBLEMS[err.name] || 'none' };
  }
}
const byKind = (tracks) => Object.fromEntries(tracks.map((track) => [track.kind, track]));

/**
 * Camera, microphone and the call of one page. state is lobby until the person joins. The other
 * states are in videoCall.js.
 */
export function useVideoCall(id, side) {
  const [call, setCall] = useState({ state: 'lobby', picture: null, other: { mic: true, camera: true } });
  const [devices, setDevices] = useState({ audio: null, video: null, mic: false, problem: null, loading: true });
  const now = useRef({ audio: null, video: null });
  const running = useRef(null);
  const open = useRef(true); // is this page still there?

  const use = useCallback((kind, track) => {
    now.current[kind] = track;
    if (track) {
      track.onended = () => now.current[kind] === track && use(kind, null); // unplugged
    }
    running.current?.setTrack(kind, track);
    setDevices((d) => ({ ...d, [kind]: track, ...(kind === 'audio' && { mic: Boolean(track?.enabled) }) }));
  }, []);

  const start = useCallback(async () => {
    setDevices((d) => ({ ...d, loading: true, problem: null }));
    const { audio = null, video = null, problem = null } = await openDevices();
    if (!open.current) {
      [audio, video].forEach((track) => track?.stop());
      return;
    }
    Object.values(now.current).forEach((track) => track?.stop());
    use('audio', audio);
    use('video', video);
    setDevices((d) => ({ ...d, problem, loading: false }));
  }, [use]);

  const stopDevices = useCallback(() => {
    for (const kind of ['audio', 'video']) {
      now.current[kind]?.stop();
      use(kind, null);
    }
  }, [use]);

  useEffect(() => {
    open.current = true;
    start();
    const leave = () => running.current?.leave();
    window.addEventListener('pagehide', leave); // the tab is closed
    return () => {
      open.current = false;
      window.removeEventListener('pagehide', leave);
      leave();
      Object.values(now.current).forEach((track) => track?.stop());
    };
  }, [start]);

  const join = async () => {
    const next = startCall({
      id,
      side,
      media: now.current,
      onChange: (view) => {
        if (!open.current) return;
        setCall(view);
        if (!IN_CALL.includes(view.state)) stopDevices(); // the camera light goes off
      },
    });
    running.current = next;
    try {
      setCall((c) => ({ ...c, state: 'joining' }));
      return await next.join();
    } catch (err) {
      running.current = null;
      setCall((c) => ({ ...c, state: 'lobby' }));
      throw err;
    }
  };

  const toggleMic = () => {
    const { audio } = now.current;
    if (!audio) return;
    audio.enabled = !audio.enabled;
    running.current?.tellState();
    setDevices((d) => ({ ...d, mic: audio.enabled }));
  };

  /** Off really closes the camera. On opens it again. */
  const toggleCamera = async () => {
    const { video } = now.current;
    if (video) {
      video.stop();
      use('video', null);
      return;
    }
    try {
      const [track] = (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks();
      if (open.current) use('video', track);
      else track.stop();
      setDevices((d) => ({ ...d, problem: null }));
    } catch (err) {
      setDevices((d) => ({ ...d, problem: PROBLEMS[err.name] || 'none' }));
    }
  };

  const reopen = () => {
    running.current = null;
    setCall({ state: 'lobby', picture: null, other: { mic: true, camera: true } });
    start();
  };

  return {
    ...call,
    inCall: IN_CALL.includes(call.state),
    devices,
    start,
    join,
    toggleMic,
    toggleCamera,
    leave: (end) => running.current?.leave(end),
    reopen,
  };
}

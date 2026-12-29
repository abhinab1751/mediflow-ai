import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Footprints, Map as MapIcon, Maximize2, Minimize2, Play, Square, X } from 'lucide-react';
import { STATUS, WARDS, freeText, wardOf } from '../lib/beds.js';
import { useTheme } from '../context/ThemeContext.jsx';
import { RollButton } from './RollButton.jsx';
import { WalkStick } from './WalkStick.jsx';
import { WardMap } from './WardMap.jsx';
import { createHospital } from './three/hospital/HospitalWalk.js';

const GLASS = 'border border-line bg-(--bg-glass) shadow-float backdrop-blur-md';
const ROUND = `inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold text-ink transition hover:bg-hover ${GLASS}`;
const ICON = `grid h-11 w-11 cursor-pointer place-items-center rounded-full text-ink transition hover:bg-hover ${GLASS}`;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasTouch = () => window.matchMedia('(pointer: coarse)').matches;

function BedCard({ bed, status, onClose, next, onNext }) {
  const ward = wardOf(bed);
  const { label, className } = STATUS[status];
  return (
    <div className={`w-full rounded-[22px] p-4 sm:w-80 ${GLASS}`}>
      <div className="flex items-center gap-3">
        <span className="font-serif text-[28px] leading-none text-ink">{bed}</span>
        <span className={`rounded-full border px-2.5 py-0.5 text-[13px] font-semibold ${className}`}>{label}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 ml-auto grid h-9 w-9 cursor-pointer place-items-center rounded-full hover:bg-hover">
          <X className="h-4.5 w-4.5" />
        </button>
      </div>
      <p className="mt-2 text-[14.5px] leading-snug text-ink">{ward.name}. {ward.about}</p>
      <p className="mt-1.5 text-[13.5px] leading-snug text-ink-secondary">
        {status === 'free' && 'Reception or your doctor can give you a free bed. You cannot book one here.'}
        {status === 'taken' && 'Someone is staying here. Nobody can see who.'}
        {status === 'cleaning' && 'It is free again when it is clean.'}
      </p>
      {next && (
        <button type="button" onClick={onNext} className="mt-2.5 cursor-pointer text-[14px] font-semibold text-ink underline underline-offset-[3px] hover:no-underline">
          Go to the next free bed, {next}
        </button>
      )}
    </div>
  );
}

/**
 * The hospital in 3D. beds: { G1: 'free' }. walk: a ref that gets toBed(bed), for buttons outside.
 * onFailed: this browser cannot draw it.
 */
export function BedWalk({ beds, walk, onFailed }) {
  const { isDark } = useTheme();
  const box = useRef(null);
  const stage = useRef(null);
  const arrow = useRef(null);
  const hospital = useRef(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState('above');
  const [place, setPlace] = useState({ ward: null, lobby: true });
  const [chosen, setChosen] = useState(null);
  const [tour, setTour] = useState(null);
  const [map, setMap] = useState(() => !hasTouch());
  const [full, setFull] = useState(false);
  const [touch] = useState(hasTouch);
  const now = useRef({ beds, isDark, onFailed });
  now.current = { beds, isDark, onFailed };

  const toBed = (bed) => {
    setChosen(bed);
    hospital.current?.setRing(bed);
    hospital.current?.walkToBed(bed);
    stage.current?.focus({ preventScroll: true });
  };
  const toWard = (key) => {
    setChosen(null);
    hospital.current.setRing(null);
    hospital.current.walkToWard(key);
    stage.current.focus({ preventScroll: true });
  };
  const toBedNow = useRef(toBed);
  toBedNow.current = toBed;

  useEffect(() => {
    let gone = false;
    const fail = () => !gone && now.current.onFailed();
    createHospital(stage.current, {
      beds: now.current.beds,
      isDark: now.current.isDark,
      calm: calm(),
      on: {
        mode: setMode,
        room: (ward, lobby) => setPlace({ ward, lobby }),
        place: ({ x, z, yaw }) => {
          arrow.current?.setAttribute('visibility', 'visible');
          arrow.current?.setAttribute('transform', `translate(${x} ${z}) rotate(${(-yaw * 180) / Math.PI})`);
        },
        pick: (bed) => toBedNow.current(bed),
        tour: setTour,
        failed: fail,
      },
    }).then((made) => {
      if (gone) {
        made.dispose();
        return;
      }
      hospital.current = made;
      made.setBeds(now.current.beds);
      made.setDark(now.current.isDark);
      setReady(true);
    }, fail);
    return () => {
      gone = true;
      hospital.current?.dispose();
      hospital.current = null;
    };
  }, []);

  useEffect(() => hospital.current?.setBeds(beds), [beds]);
  useEffect(() => hospital.current?.setDark(isDark), [isDark]);
  useImperativeHandle(walk, () => ({
    toBed: (bed) => {
      box.current.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
      toBedNow.current(bed);
    },
  }));

  // The large view covers the page, so the page behind it must not scroll.
  useEffect(() => {
    if (!full) return undefined;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener('keydown', onKey);
    };
  }, [full]);

  const walking = mode === 'walk';
  const { ward } = place;
  // The next free bed after the chosen one, or after the ward where you stand.
  const all = WARDS.flatMap((one) => one.beds);
  const from = chosen ? all.indexOf(chosen) + 1 : ward ? all.indexOf(ward.beds[0]) : 0;
  const next = [...all.slice(from), ...all.slice(0, from)].find((bed) => beds[bed] === 'free' && bed !== chosen);
  const enter = () => {
    hospital.current.enter();
    stage.current.focus({ preventScroll: true });
  };
  const leave = () => {
    setChosen(null);
    hospital.current.setRing(null);
    hospital.current.above();
    arrow.current?.setAttribute('visibility', 'hidden');
  };
  const startTour = () => {
    setChosen(null);
    hospital.current.setRing(null);
    hospital.current.startTour();
    stage.current.focus({ preventScroll: true });
  };

  return (
    <div
      ref={box}
      className={
        full
          ? 'fixed inset-x-0 bottom-0 top-(--bar-h) z-[55] overflow-hidden bg-hover'
          : 'relative scroll-mt-32 h-[max(480px,min(74dvh,760px))] overflow-hidden rounded-3xl border border-line bg-hover'
      }
    >
      <div
        ref={stage}
        role="application"
        tabIndex={0}
        aria-label="Walk-through of the hospital. Use the arrow keys to walk and turn. The list of beds below shows the same."
        className={`absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-action ${
          mode === 'above' ? 'cursor-grab' : 'cursor-crosshair'
        }`}
      />
      {!ready && (
        <p role="status" className="absolute inset-0 grid place-items-center text-[15px] font-medium text-ink-secondary">
          Opening the hospital…
        </p>
      )}

      {ready && (
        <>
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3 sm:inset-x-4 sm:top-4">
            <div className={`pointer-events-auto max-w-[62%] rounded-[18px] px-4 py-2.5 ${GLASS}`} aria-live="polite">
              <p className="font-serif text-[20px] leading-tight text-ink sm:text-[23px]">
                {!walking ? 'The whole floor' : ward ? ward.name : place.lobby ? 'Entrance' : 'Corridor'}
              </p>
              <p className="text-[13.5px] font-medium text-ink-secondary">
                {ward && walking ? freeText(ward, beds) : `${all.filter((bed) => beds[bed] === 'free').length} of ${all.length} beds free`}
                {tour && ` · Tour, ward ${tour.step} of ${tour.steps}`}
              </p>
            </div>
            <div className="pointer-events-auto flex flex-col items-end gap-2">
              <div className="flex gap-2">
                <button type="button" aria-pressed={map} aria-label={map ? 'Hide the map' : 'Show the map'} onClick={() => setMap(!map)} className={ICON}>
                  <MapIcon className="h-4.5 w-4.5" />
                </button>
                <button type="button" aria-label={full ? 'Make it smaller' : 'Fill the screen'} onClick={() => setFull(!full)} className={ICON}>
                  {full ? <Minimize2 className="h-4.5 w-4.5" /> : <Maximize2 className="h-4.5 w-4.5" />}
                </button>
              </div>
              <div className={`w-40 rounded-[18px] p-2.5 sm:w-52 ${GLASS} ${map ? '' : 'hidden'}`}>
                <WardMap beds={beds} me={arrow} onWard={toWard} />
              </div>
            </div>
          </div>

          {mode === 'above' && (
            <div className="pointer-events-none absolute inset-x-4 bottom-5 flex flex-col items-center gap-3 sm:bottom-7">
              <div className="pointer-events-auto flex flex-wrap justify-center gap-2.5">
                <RollButton
                  type="button"
                  onClick={enter}
                  className="inline-flex h-13 cursor-pointer items-center justify-center gap-2.5 rounded-full bg-action px-7 text-[16.5px] font-semibold text-action-ink shadow-float transition hover:bg-action-hover"
                >
                  <Footprints className="h-5 w-5" />
                  Walk in
                </RollButton>
                <button type="button" onClick={startTour} className={`${ROUND} h-13 px-6 text-[15.5px]`}>
                  <Play className="h-4 w-4" />
                  Take the tour
                </button>
              </div>
              <p className={`rounded-full px-4 py-1.5 text-center text-[13.5px] font-medium text-ink ${GLASS}`}>
                A closed curtain means that the bed is taken
              </p>
            </div>
          )}

          {walking && (
            <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col gap-2.5 sm:inset-x-4 sm:bottom-4">
              <div className="flex items-end justify-between gap-3">
                <div className="pointer-events-auto">
                  {touch && !chosen && <WalkStick onMove={(to) => hospital.current?.setStick(to)} />}
                </div>
                {chosen && (
                  <div className="pointer-events-auto w-full sm:w-auto" aria-live="polite">
                    <BedCard
                      bed={chosen}
                      status={beds[chosen]}
                      next={next}
                      onNext={() => toBed(next)}
                      onClose={() => {
                        setChosen(null);
                        hospital.current.setRing(null);
                      }}
                    />
                  </div>
                )}
              </div>
              <div className="pointer-events-auto flex flex-wrap items-center gap-2">
                <button type="button" onClick={leave} className={ROUND}>See from above</button>
                {tour ? (
                  <button type="button" onClick={() => hospital.current.stopTour()} className={ROUND}>
                    <Square className="h-3.5 w-3.5" />
                    Stop the tour
                  </button>
                ) : (
                  <button type="button" onClick={startTour} className={ROUND}>
                    <Play className="h-3.5 w-3.5" />
                    Tour
                  </button>
                )}
                {next && !chosen && (
                  <button type="button" onClick={() => toBed(next)} className={ROUND}>Next free bed</button>
                )}
                {!touch && (
                  <span className={`ml-auto hidden rounded-full px-4 py-2 text-[13px] font-medium text-ink-secondary lg:inline ${GLASS}`}>
                    Arrow keys to walk, drag to look around, click a bed or the floor
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

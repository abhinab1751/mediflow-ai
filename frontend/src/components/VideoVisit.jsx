import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { timeLabel } from '../lib/appointments.js';
import { htmlLang, say } from '../lib/patientText.js';
import { useVideoCall } from '../lib/useVideoCall.js';
import { initials } from '../lib/utils.js';
import { RollButton } from './RollButton.jsx';

const CARD = 'rounded-3xl border border-line bg-elevated p-5 md:p-6';
const SHAPE =
  'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-[14.5px] font-semibold transition disabled:cursor-default disabled:opacity-50';
const BUTTON = `${SHAPE} border border-line bg-elevated text-ink hover:bg-hover`;
const MAIN_BUTTON = `${SHAPE} bg-action text-action-ink hover:bg-action-hover`;
const END_BUTTON = `${SHAPE} roll-stop text-white`;

/** Shows one track or the whole picture of the other person. */
function Picture({ stream, className, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline className={className} {...props} />;
}

function OwnPicture({ track, className }) {
  const [stream, setStream] = useState(null);
  useEffect(() => setStream(track ? new MediaStream([track]) : null), [track]);
  // Like a mirror, because people expect that from their own picture.
  return <Picture stream={stream} muted aria-hidden="true" className={`-scale-x-100 object-cover ${className}`} />;
}

/** On or off is said in words too, not only by the icon. small: only the icon is shown. */
function Switch({ on, disabled, onClick, icons: [On, Off], label, small }) {
  const Icon = on ? On : Off;
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`${on ? BUTTON : `${SHAPE} border border-warn-line bg-warn-soft text-warn`} ${small ? 'w-11 px-0' : ''}`}
    >
      <Icon className="h-4.5 w-4.5 shrink-0" />
      {!small && label}
    </button>
  );
}

/**
 * The video room of one appointment. visit: { id, name, time }, where name is the other person.
 * mini: a small window in the corner, while the call goes on and the person looks at another page.
 * children: what stands under the picture on the large page.
 */
export function VideoVisit({ visit, side, lang = 'en', mini, onExpand, onClose, onJoined, onFinished, children }) {
  const { showToast } = useToast();
  const t = (key, values) => say(lang, key, { name: visit.name, ...values });
  const call = useVideoCall(visit.id, side);
  const { devices, state, inCall, other } = call;
  const [problem, setProblem] = useState('');
  const endText = { ended: 'video_ended', replaced: 'video_replaced', left: 'video_left' }[state];

  // Outside a call there is nothing to keep open in the corner.
  useEffect(() => {
    if (!mini || inCall) return;
    if (endText) showToast(t(endText));
    onClose();
  }, [mini, inCall]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (endText) onFinished?.();
  }, [endText]); // eslint-disable-line react-hooks/exhaustive-deps

  const join = async () => {
    setProblem('');
    try {
      const room = await call.join();
      window.scrollTo(0, 0); // a phone was scrolled down to the button
      onJoined?.(room);
    } catch (err) {
      setProblem(err.message || 'The video visit could not be opened.');
    }
  };

  const switches = (
    <>
      <Switch
        on={devices.mic}
        disabled={!devices.audio}
        onClick={call.toggleMic}
        icons={[Mic, MicOff]}
        label={t(devices.mic ? 'video_mic_on' : 'video_mic_off')}
        small={mini}
      />
      <Switch
        on={Boolean(devices.video)}
        disabled={devices.loading}
        onClick={call.toggleCamera}
        icons={[Video, VideoOff]}
        label={t(devices.video ? 'video_cam_on' : 'video_cam_off')}
        small={mini}
      />
    </>
  );
  const deviceProblem = devices.problem && (
    <div role="alert" className="rounded-[20px] border border-warn-line bg-warn-soft px-5 py-3.5 text-[15px] text-warn">
      <p className="font-medium">{t(`video_${devices.problem}`)}</p>
      <p className="mt-0.5">{t('video_without')}</p>
      {!inCall && (
        <RollButton type="button" className={`${BUTTON} mt-3`} onClick={call.start}>
          {t('video_try')}
        </RollButton>
      )}
    </div>
  );

  if (endText) {
    return (
      <section lang={htmlLang(lang)} className={`${CARD} ${mini ? 'hidden' : ''}`}>
        <h2 className="font-serif text-[28px] leading-tight tracking-[-0.02em]">{t(endText)}</h2>
        {state === 'ended' && (
          <p className="mt-2 text-[16px] text-ink-secondary">
            {side === 'patient'
              ? t('video_ended_note')
              : "When you are done with this patient, press Finish the visit under Today's patients, or Done under Appointments."}
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-2.5">
          <RollButton type="button" className={MAIN_BUTTON} onClick={onClose}>{t('video_close')}</RollButton>
          <RollButton type="button" className={BUTTON} onClick={call.reopen}>{t('video_again')}</RollButton>
        </div>
      </section>
    );
  }

  if (!inCall) {
    return (
      <section
        lang={htmlLang(lang)}
        className={`${CARD} grid items-center gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] ${mini ? 'hidden' : ''}`}
      >
        <div className="relative grid aspect-video place-items-center overflow-hidden rounded-[20px] bg-[#14171c] text-[15px] text-white">
          {devices.video ? (
            <OwnPicture track={devices.video} className="absolute inset-0 h-full w-full" />
          ) : (
            t(devices.loading ? 'video_loading' : 'video_camera_off')
          )}
        </div>
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="font-serif text-[28px] leading-tight tracking-[-0.02em]">{visit.name}</h2>
            <p className="mt-1 text-[16px] text-ink-secondary">{timeLabel(visit.time)}. {t('video_check')}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">{switches}</div>
          {deviceProblem}
          {problem && (
            <p role="alert" lang="en" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] text-danger">
              {problem}
            </p>
          )}
          <RollButton type="button" className={`${MAIN_BUTTON} self-start`} disabled={devices.loading} onClick={join}>
            {t('video_join')}
          </RollButton>
          <p className="text-[14px] leading-relaxed text-ink-muted">
            {t('video_private')} {side === 'patient' && t('video_emergency')}
          </p>
        </div>
      </section>
    );
  }

  const status = {
    joining: 'video_connecting',
    connecting: 'video_connecting',
    waiting: 'video_waiting',
    reconnecting: 'video_reconnecting',
    connected: other.mic ? null : 'video_other_mic',
  }[state];
  const seen = ['connected', 'reconnecting'].includes(state) && call.picture && other.camera;

  return (
    <section
      lang={htmlLang(lang)}
      aria-label={t('video_visit')}
      className={
        mini
          ? 'fixed bottom-4 right-4 z-40 w-[min(300px,calc(100vw-2rem))] rounded-3xl border border-line-strong bg-elevated p-2.5 shadow-float print:hidden'
          : 'flex flex-col gap-4 print:hidden'
      }
    >
      <div className={`relative overflow-hidden bg-[#14171c] text-white ${mini ? 'aspect-video rounded-2xl' : 'h-[min(62dvh,640px)] min-h-[300px] rounded-[28px]'}`}>
        {/* Always there, because the sound comes from it too. */}
        <Picture
          stream={call.picture}
          aria-label={visit.name}
          className={`absolute inset-0 h-full w-full object-contain ${seen ? '' : 'opacity-0'}`}
        />
        {!seen && (
          <div className="absolute inset-0 grid place-items-center p-4 text-center">
            <div>
              <span aria-hidden="true" className={`mx-auto grid place-items-center rounded-full bg-white/12 font-serif ${mini ? 'h-12 w-12 text-[20px]' : 'h-24 w-24 text-[40px]'}`}>
                {initials(visit.name)}
              </span>
              {state === 'connected' && !mini && <p className="mt-4 text-[16px]">{t('video_other_camera')}</p>}
            </div>
          </div>
        )}
        <div
          role="status"
          className={`absolute left-3 top-3 max-w-[calc(100%-1.5rem)] rounded-2xl bg-black/65 empty:hidden ${mini ? 'px-3 py-1 text-[12.5px]' : 'px-4 py-2 text-[15px]'}`}
        >
          {call.trouble ? t('video_trouble') : status && t(status)}
        </div>
        {!mini && (
          <div className="absolute bottom-3 right-3 grid aspect-video w-[clamp(110px,22%,210px)] place-items-center overflow-hidden rounded-2xl border border-white/25 bg-[#272c35] p-1 text-center text-[12.5px]">
            {devices.video ? (
              <OwnPicture track={devices.video} className="absolute inset-0 h-full w-full" />
            ) : (
              t('video_camera_off')
            )}
          </div>
        )}
      </div>

      {mini ? (
        <div className="mt-2.5 flex items-center gap-2">
          {switches}
          <RollButton type="button" className={`${MAIN_BUTTON} min-w-0 flex-1 px-3`} onClick={onExpand}>
            {t('video_back')}
          </RollButton>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap justify-center gap-2.5">
            {switches}
            <RollButton type="button" className={side === 'doctor' ? BUTTON : END_BUTTON} onClick={() => call.leave()}>
              {side === 'patient' && <PhoneOff className="h-4.5 w-4.5" />}
              {t('video_leave')}
            </RollButton>
            {side === 'doctor' && (
              <RollButton type="button" className={END_BUTTON} onClick={() => call.leave(true)}>
                <PhoneOff className="h-4.5 w-4.5" />
                End the call for both
              </RollButton>
            )}
          </div>
          {deviceProblem}
          {children}
          <p className="text-center text-[14px] text-ink-muted">
            {t('video_private')} {side === 'patient' && t('video_emergency')}
          </p>
        </>
      )}
    </section>
  );
}

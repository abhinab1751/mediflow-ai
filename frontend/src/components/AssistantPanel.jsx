import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayText, htmlLang, say } from '../lib/patientText.js';
import { languageOf } from '../lib/replyWords.js';
import { checkSafetyLocal } from '../lib/safety.js';
import { AssistantReply } from './AssistantReply.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000; // a doctor may answer while this page is open
const MAX_LENGTH = 500;
const EARLIER = 3;
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const CARD = 'overflow-hidden rounded-2xl border border-line bg-elevated';
const HEADING = 'text-[15px] font-semibold tracking-[-0.02em] text-ink';

const aboutOf = (reply) => (reply?.visits ? 'visit' : reply?.tests ? 'test' : null);

/** Health messages that went to the doctors, and what a doctor answered. */
function SentToDoctors({ rows, failed, lang }) {
  const t = (key, values) => say(lang, key, values);
  if (failed && !rows) return <p className="text-[13px] text-danger">{t('ask_mine_failed')}</p>;
  if (!rows?.length) return null;
  return (
    <section lang={htmlLang(lang)} className={CARD}>
      <h2 className={`border-b border-line px-6 py-4 ${HEADING}`}>{t('ask_mine')}</h2>
      {rows.map((row) => (
        <article key={row.id} className="flex flex-col gap-1.5 border-b border-line px-6 py-4 text-[13.5px] text-ink last:border-b-0">
          <p className="whitespace-pre-wrap break-words">“{row.text}”</p>
          <p className="text-[12.5px] text-ink-secondary">
            {row.read_day
              ? t('ask_read', { doctor: row.doctor, day: dayText(lang, row.read_day) })
              : t('ask_unread', { day: dayText(lang, row.day) })}
          </p>
          {row.answer && (
            <p className="whitespace-pre-wrap break-words">
              <span className="font-medium">{t('ask_answer')}</span> {row.answer}
            </p>
          )}
        </article>
      ))}
    </section>
  );
}

/** The patient writes in their own words. The chat stays only on this page and is not saved. */
export function AssistantPanel({ active, lang, consentGranted, onOpen, onSendForm, onChanged }) {
  const t = (key, values) => say(lang, key, values);
  const [chat, setChat] = useState([]); // { id, text, lang, state: waiting | done | failed, reply }
  const [text, setText] = useState('');
  const [mine, setMine] = useState({ rows: null, failed: false });
  const last = useRef(null);
  const waiting = chat.some((entry) => entry.state === 'waiting');

  const loadMine = useCallback(async () => {
    try {
      setMine({ rows: await api.myConcerns(), failed: false });
    } catch {
      setMine((m) => ({ ...m, failed: true }));
    }
  }, []);
  useEffect(() => {
    if (!active) return undefined;
    loadMine();
    const timer = setInterval(loadMine, REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, loadMine]);
  useEffect(() => {
    last.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [chat]);

  /** entry: one that is sent again, with a topic when the patient pressed a button. */
  const send = async (message, topic = null, entry = null) => {
    const id = entry?.id || crypto.randomUUID();
    const update = (changes) =>
      setChat((rows) => rows.map((row) => (row.id === id ? { ...row, ...changes } : row)));
    // The same fixed rules as on the server, so this advice shows at once and without a connection.
    const safety = checkSafetyLocal({ main_concern: message });
    const atOnce = safety.escalate ? { urgent: true, message: safety.message, sent: false } : null;
    const before = entry ? chat.slice(0, chat.indexOf(entry)) : chat;
    const next = { id, text: message, lang: languageOf(message, lang), topic, state: 'waiting', reply: atOnce };
    if (entry) update(next);
    else setChat((rows) => [...rows, next]);
    try {
      const reply = await api.askAssistant({
        text: message,
        earlier: before.slice(-EARLIER).map((row) => row.text),
        about: aboutOf(before.at(-1)?.reply),
        topic,
      });
      update({ state: 'done', reply });
      if (reply.sent) loadMine();
    } catch {
      update({ state: 'failed' });
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (waiting || !text.trim()) return;
    send(text.trim());
    setText('');
  };

  return (
    <div className={active ? 'flex flex-col gap-5' : 'hidden'}>
      <section lang={htmlLang(lang)} className={CARD}>
        <div className="flex flex-col gap-1.5 border-b border-line px-6 py-4 text-[13px] leading-relaxed text-ink-secondary">
          <h2 className={HEADING}>{t('ask_title')}</h2>
          <p>{t('ask_intro')}</p>
          <p className="font-medium text-danger">{t('ask_emergency')}</p>
        </div>
        {!consentGranted && (
          <p className="border-b border-line bg-warn-soft px-6 py-3 text-[13px] text-warn">{t('ask_consent')}</p>
        )}
        {!api.isLive() && (
          <p className="border-b border-line bg-warn-soft px-6 py-3 text-[13px] text-warn">
            Demo mode has no AI. It understands only common words about appointments, tests and health.
          </p>
        )}

        {chat.length > 0 && (
          <div role="log" aria-live="polite" className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto px-6 py-5 text-[13.5px] leading-relaxed">
            {chat.map((entry) => (
              <div key={entry.id} lang={htmlLang(entry.lang)} className="flex flex-col gap-2.5">
                <p className="max-w-[85%] self-end whitespace-pre-wrap break-words rounded-2xl bg-action px-4 py-2.5 text-action-ink">
                  {entry.text}
                </p>
                <div className="w-full max-w-[92%]">
                  {entry.reply && (
                    <AssistantReply
                      text={entry.text}
                      reply={entry.reply}
                      lang={entry.lang}
                      onOpen={onOpen}
                      onSendForm={onSendForm}
                      onTopic={(topic) => !waiting && send(entry.text, topic, entry)}
                      onChanged={onChanged}
                    />
                  )}
                  {entry.state === 'waiting' && !entry.reply && (
                    <p className="text-ink-secondary">{say(entry.lang, 'ask_waiting')}</p>
                  )}
                  {entry.state === 'failed' && (
                    <div role="alert" className="mt-2 flex flex-col items-start gap-2.5 text-danger">
                      <p className="font-medium">{say(entry.lang, 'ask_failed')}</p>
                      <RollButton type="button" className={BUTTON} disabled={waiting} onClick={() => send(entry.text, entry.topic, entry)}>
                        {say(entry.lang, 'ask_again')}
                      </RollButton>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <span ref={last} />
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-3 border-t border-line px-6 py-4 first:border-t-0">
          {chat.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {['visit', 'test'].map((topic) => (
                <RollButton key={topic} type="button" className={BUTTON} onClick={() => send(t(`ask_${topic}`), topic)}>
                  {t(`ask_${topic}`)}
                </RollButton>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2.5">
            <textarea
              aria-label={t('ask_placeholder')}
              rows={2}
              maxLength={MAX_LENGTH}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
              }}
              placeholder={t('ask_placeholder')}
              className="min-w-0 flex-1 resize-none rounded-lg border border-line bg-surface px-3 py-2.5 text-[13.5px] leading-relaxed text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
            />
            <RollButton
              type="submit"
              disabled={waiting || !text.trim()}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {t('ask_send')}
            </RollButton>
          </div>
          <p className="text-[12px] text-ink-muted">{t('ask_ai_note')}</p>
        </form>
      </section>
      <SentToDoctors rows={mine.rows} failed={mine.failed} lang={lang} />
    </div>
  );
}

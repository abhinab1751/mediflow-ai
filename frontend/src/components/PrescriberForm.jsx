import React, { useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { DOCTOR_LANGUAGES, languageList } from '../lib/departments.js';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const FIELDS = [
  ['full_name', 'Full name', 'e.g. Dr A Sen', 2, 80],
  ['qualification', 'Qualification', 'e.g. MBBS, MD', 2, 80],
  ['registration_number', 'Medical registration number', 'Made-up in this test version', 2, 40],
  ['council', 'Registered with', 'e.g. West Bengal Medical Council', 2, 80],
  ['speciality', 'Speciality (patients see this)', 'e.g. General physician', 0, 60],
  ['clinic_name', 'Clinic name', 'e.g. Demo Clinic', 2, 100],
  ['clinic_address', 'Clinic address', 'e.g. 1 Test Road, Kolkata', 5, 200],
];

const PHOTO_SIZE = 160;

/** Cuts the middle square out of a photo and makes it small. */
async function smallPhoto(file) {
  const picture = await createImageBitmap(file);
  const side = Math.min(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_SIZE;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff'; // behind a see-through picture
  pen.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  pen.drawImage(
    picture,
    (picture.width - side) / 2, (picture.height - side) / 2, side, side,
    0, 0, PHOTO_SIZE, PHOTO_SIZE,
  );
  return canvas.toDataURL('image/jpeg', 0.8);
}

function PhotoField({ photo, onChange }) {
  const { showToast } = useToast();
  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so that the same file can be chosen again
    if (!file) return;
    try {
      onChange(await smallPhoto(file));
    } catch {
      showToast('This file is not a picture that can be used.', 'danger');
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-4">
      {photo ? (
        <img src={photo} alt="You" className="h-16 w-16 rounded-full border border-line object-cover" />
      ) : (
        <div className="flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-line-strong text-[11.5px] text-ink-muted">
          No photo
        </div>
      )}
      <label className={`${BUTTON} inline-flex items-center`}>
        {photo ? 'Change photo' : 'Add a photo'}
        <input type="file" accept="image/*" className="sr-only" onChange={choose} />
      </label>
      {photo && (
        <RollButton type="button" className={BUTTON} onClick={() => onChange('')}>
          Remove
        </RollButton>
      )}
    </div>
  );
}

function SignaturePad({ onChange }) {
  const canvas = useRef(null);
  const drawing = useRef(false);

  const point = (e) => {
    const box = canvas.current.getBoundingClientRect();
    return [
      ((e.clientX - box.left) * canvas.current.width) / box.width,
      ((e.clientY - box.top) * canvas.current.height) / box.height,
    ];
  };
  const begin = (e) => {
    canvas.current.setPointerCapture(e.pointerId);
    const pen = canvas.current.getContext('2d');
    pen.lineWidth = 3;
    pen.lineCap = pen.lineJoin = 'round';
    pen.strokeStyle = '#111';
    pen.beginPath();
    pen.moveTo(...point(e));
    drawing.current = true;
  };
  const draw = (e) => {
    if (!drawing.current) return;
    const pen = canvas.current.getContext('2d');
    pen.lineTo(...point(e));
    pen.stroke();
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(canvas.current.toDataURL('image/png'));
  };
  const clear = () => {
    canvas.current.getContext('2d').clearRect(0, 0, canvas.current.width, canvas.current.height);
    onChange('');
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      <canvas
        ref={canvas}
        width={480}
        height={144}
        aria-label="Draw your signature"
        onPointerDown={begin}
        onPointerMove={draw}
        onPointerUp={end}
        onPointerCancel={end}
        className="w-full max-w-[400px] touch-none rounded-lg border border-line-strong bg-white"
      />
      <RollButton type="button" className={BUTTON} onClick={clear}>
        Clear
      </RollButton>
    </div>
  );
}

/** The details that must be on every prescription, and the doctor's signature. */
export function PrescriberForm({ details, onSaved, onClose }) {
  const { showToast } = useToast();
  const [form, setForm] = useState(
    details
      ? { ...details, languages: languageList(details.languages).join(', ') }
      : Object.fromEntries([...FIELDS.map(([field]) => field), 'languages', 'signature', 'photo'].map((field) => [field, ''])),
  );
  const spoken = languageList(form.languages);
  const toggleLanguage = (name) =>
    setForm({
      ...form,
      languages: DOCTOR_LANGUAGES.filter((x) => (x === name) !== spoken.includes(x)).join(', '),
    });
  const [redraw, setRedraw] = useState(!details);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (saving || !form.signature) return;
    setSaving(true);
    try {
      await api.savePrescriber(form);
      showToast('Your details are saved.');
      onSaved();
    } catch (err) {
      showToast(err.message || 'Could not save your details.', 'danger');
      setSaving(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Your details</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          Your photo, speciality and languages help patients choose a doctor. The rest is printed on
          every prescription and test order. Use made-up details in this test version.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-5 p-6">
        <PhotoField photo={form.photo} onChange={(photo) => setForm((f) => ({ ...f, photo }))} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {FIELDS.map(([field, label, placeholder, minLength, maxLength]) => (
            <div key={field} className="flex flex-col gap-1.5">
              <label htmlFor={field} className="text-[12.5px] font-medium text-ink">
                {label}
              </label>
              <input
                id={field}
                required={minLength > 0}
                minLength={minLength}
                maxLength={maxLength}
                placeholder={placeholder}
                value={form[field]}
                onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                className={FIELD}
              />
            </div>
          ))}
        </div>
        <fieldset>
          <legend className="text-[12.5px] font-medium text-ink">Languages you speak (patients see this)</legend>
          <div className="mt-2 flex flex-wrap gap-5">
            {DOCTOR_LANGUAGES.map((name) => (
              <label key={name} className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                <input
                  type="checkbox"
                  checked={spoken.includes(name)}
                  onChange={() => toggleLanguage(name)}
                  className="h-4 w-4"
                />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2">
          <span className="text-[12.5px] font-medium text-ink">
            Signature (draw with a mouse, pen or finger)
          </span>
          {redraw ? (
            <SignaturePad onChange={(signature) => setForm((f) => ({ ...f, signature }))} />
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <img src={form.signature} alt="Your signature" className="h-24 rounded-lg border border-line bg-white" />
              <RollButton
                type="button"
                className={BUTTON}
                onClick={() => {
                  setRedraw(true);
                  setForm({ ...form, signature: '' });
                }}
              >
                Draw again
              </RollButton>
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <RollButton
            type="submit"
            disabled={saving || !form.signature}
            className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
          >
            Save details
          </RollButton>
          {details && onClose && (
            <RollButton type="button" className={BUTTON} onClick={onClose}>
              Close
            </RollButton>
          )}
        </div>
      </form>
    </section>
  );
}

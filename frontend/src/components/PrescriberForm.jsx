import React, { useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';

const FIELD =
  'h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const FIELDS = [
  ['full_name', 'Full name', 'e.g. Dr A Sen', 2, 80],
  ['qualification', 'Qualification', 'e.g. MBBS, MD', 2, 80],
  ['registration_number', 'Medical registration number', 'Made-up in this test version', 2, 40],
  ['council', 'Registered with', 'e.g. West Bengal Medical Council', 2, 80],
  ['clinic_name', 'Clinic name', 'e.g. Demo Clinic', 2, 100],
  ['clinic_address', 'Clinic address', 'e.g. 1 Test Road, Kolkata', 5, 200],
];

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
      <button type="button" className={BUTTON} onClick={clear}>
        Clear
      </button>
    </div>
  );
}

/** The details that must be on every prescription, and the doctor's signature. */
export function PrescriberForm({ details, onSaved, onClose }) {
  const { showToast } = useToast();
  const [form, setForm] = useState(
    details || Object.fromEntries([...FIELDS.map(([field]) => [field, '']), ['signature', '']]),
  );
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
          Printed on every prescription and test order you send. Use made-up details in this test version.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-5 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {FIELDS.map(([field, label, placeholder, minLength, maxLength]) => (
            <div key={field} className="flex flex-col gap-1.5">
              <label htmlFor={field} className="text-[12.5px] font-medium text-ink">
                {label}
              </label>
              <input
                id={field}
                required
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
        <div className="flex flex-col gap-2">
          <span className="text-[12.5px] font-medium text-ink">
            Signature (draw with a mouse, pen or finger)
          </span>
          {redraw ? (
            <SignaturePad onChange={(signature) => setForm((f) => ({ ...f, signature }))} />
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <img src={form.signature} alt="Your signature" className="h-24 rounded-lg border border-line bg-white" />
              <button
                type="button"
                className={BUTTON}
                onClick={() => {
                  setRedraw(true);
                  setForm({ ...form, signature: '' });
                }}
              >
                Draw again
              </button>
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving || !form.signature}
            className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
          >
            Save details
          </button>
          {details && (
            <button type="button" className={BUTTON} onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

export const FREQUENCY = {
  morning: { label: 'Morning', perDay: 1 },
  night: { label: 'Night', perDay: 1 },
  twice: { label: 'Morning and night', perDay: 2 },
  three: { label: 'Morning, afternoon and night', perDay: 3 },
  four: { label: '4 times a day', perDay: 4 },
  weekly: { label: 'Once a WEEK, not every day' },
  once: { label: 'One time only' },
  needed: { label: 'Only when needed' },
};
export const FOOD = { any: 'With or without food', before: 'Before food', after: 'After food' };
export const FORMS = ['tablet', 'capsule', 'syrup', 'drops', 'cream', 'inhaler', 'injection', 'other'];
export const SEX = { female: 'Female', male: 'Male', other: 'Other' };

export const EMPTY_MEDICINE = {
  name: '',
  brand: '',
  form: 'tablet',
  strength: '',
  dose: '1 tablet',
  frequency: 'twice',
  food: 'after',
  days: 5,
  quantity: '',
  note: '',
};

/** The total to buy, for tablets and capsules with a plain dose such as "1 tablet". */
export function suggestedQuantity(medicine) {
  const each = Number(/^\s*(\d+(?:\.\d+)?)(?![\d/])/.exec(medicine.dose)?.[1]);
  const perDay = FREQUENCY[medicine.frequency]?.perDay; // a draft can leave this open
  const days = Number(medicine.days);
  if (!['tablet', 'capsule'].includes(medicine.form) || !each || !perDay || !days) return '';
  const total = Math.ceil(each * perDay * days);
  return `${total} ${medicine.form}${total === 1 ? '' : 's'}`;
}

export function howLong(medicine) {
  if (medicine.frequency === 'once') return '';
  return `for ${medicine.days} day${Number(medicine.days) === 1 ? '' : 's'}`;
}

export const EMPTY_PRESCRIPTION = {
  patient_name: '',
  patient_address: '',
  sex: '',
  no_allergies: false,
  allergies: '',
  diagnosis: '',
  medicines: [],
  advice: '',
  follow_up_days: '',
};

/** Everything that is still missing. The server checks again. */
export function missingDetails(form) {
  const missing = [];
  const need = (ok, message) => ok || missing.push(message);
  need(form.patient_name.trim().length >= 2, "Write the patient's name.");
  need(form.patient_address.trim().length >= 3, "Write the patient's address.");
  need(form.sex, "Choose the patient's sex.");
  need(
    form.no_allergies || form.allergies.trim(),
    'Ask about allergies: write them, or tick that there are none.',
  );
  for (const [index, m] of form.medicines.entries()) {
    const which = m.name.trim() || `medicine ${index + 1}`;
    need(m.name.trim().length >= 2, `Write the name of medicine ${index + 1}.`);
    need(m.strength.trim(), `Write the strength of ${which}.`);
    need(m.form, `Choose the form of ${which}, such as tablet.`);
    need(m.dose.trim(), `Write how much ${which} to take each time.`);
    need(m.frequency, `Choose when to take ${which}.`);
    need(m.food, `Choose before or after food for ${which}.`);
    need(Number(m.days) >= 1 && Number(m.days) <= 90, `Give 1 to 90 days for ${which}.`);
    need(m.quantity.trim(), `Write the total quantity of ${which}.`);
    need(
      m.frequency !== 'needed' || m.note.trim(),
      `Write the most ${which} for one day in its note.`,
    );
  }
  need(form.medicines.length, 'Add at least one medicine.');
  return missing;
}

/** Not needed to sign, but easy to forget. */
export function worthAdding(form, { age_years, pregnancy_status }) {
  const points = [];
  if (!form.diagnosis.trim()) points.push('A diagnosis.');
  if (!form.follow_up_days) points.push('When the patient should come back.');
  if (!pregnancy_status && form.sex !== 'male' && age_years >= 12 && age_years <= 55) {
    points.push('The patient did not answer the pregnancy question. Ask before you prescribe.');
  }
  return points;
}

export function toPayload(form) {
  return {
    ...form,
    allergies: form.no_allergies ? '' : form.allergies,
    medicines: form.medicines.map((m) => ({ ...m, days: Number(m.days) })),
    follow_up_days: form.follow_up_days ? Number(form.follow_up_days) : null,
  };
}

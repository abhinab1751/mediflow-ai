import { EMPTY_MEDICINE, suggestedQuantity } from './prescription.js';

export const MAX_NOTES = 2000;
export const EMPTY_NOTES = { text: '', draft: null, done: [] }; // done: the pages already sent

// Made up, to try the page quickly. Demo mode has no AI and only knows these notes.
export const EXAMPLE_NOTES =
  'Allergic rhinitis. Tab Cetirizine 10 mg, 1 tab HS x 5 days, after food. Steam twice a day, no cold drinks. ' +
  'CBC within 3 days. Review after 1 week.';

const EXAMPLE_DRAFT = {
  prescription: {
    diagnosis: 'Allergic rhinitis',
    allergies: '',
    medicines: [
      {
        name: 'Cetirizine',
        brand: '',
        form: 'tablet',
        strength: '10 mg',
        dose: '1 tablet',
        frequency: 'night',
        food: 'after',
        days: 5,
        quantity: '',
        note: '',
      },
    ],
    advice: 'Breathe in steam two times a day. Do not have cold drinks.',
    follow_up_days: 7,
  },
  tests: { names: ['CBC'], within_days: 3 },
  notices: [],
  not_used: [],
};

export function demoDraft(notes) {
  if (notes.trim() !== EXAMPLE_NOTES) {
    throw new Error('Demo mode has no AI. It only knows the example notes.');
  }
  return EXAMPLE_DRAFT;
}

/** Puts a draft into the prescription form. Name, address and sex stay as they are. */
export function fillPrescription(form, { prescription }) {
  const { diagnosis, allergies, medicines, advice, follow_up_days } = prescription;
  return {
    ...form,
    diagnosis,
    advice,
    follow_up_days: follow_up_days ?? '',
    ...(allergies ? { allergies, no_allergies: false } : {}),
    medicines: medicines.length
      ? medicines.map((m) => ({ ...m, quantity: suggestedQuantity(m) }))
      : [{ ...EMPTY_MEDICINE }],
  };
}

/** Puts a draft into the test order form. The doctor still chooses the lab. */
export const fillTests = (form, { tests }) => ({
  ...form,
  tests: tests.names.map((name) => ({ name, prep: null })),
  lab_id: null,
  within_days: tests.within_days,
});

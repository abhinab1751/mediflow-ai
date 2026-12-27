export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const LANGUAGES = [
  'English', 'Hindi', 'Bengali', 'Marathi', 'Telugu', 'Tamil', 'Gujarati', 'Urdu', 'Kannada',
  'Odia', 'Malayalam', 'Punjabi', 'Assamese',
];

export const EMPTY_PROFILE = {
  full_name: '',
  date_of_birth: '',
  sex: '',
  phone: '',
  address: '',
  language: '',
  blood_group: '',
  allergies: '',
  no_allergies: false,
  medicines: '',
  conditions: '',
  emergency_name: '',
  emergency_relation: '',
  emergency_phone: '',
};

/** Only the fields that the patient fills in. The server refuses the others, such as the age. */
export const profileForm = (profile) =>
  Object.fromEntries(
    Object.entries(EMPTY_PROFILE).map(([field, empty]) => [field, profile?.[field] ?? empty]),
  );

const pad = (n) => String(n).padStart(2, '0');
export function todayText() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function ageOn(day, born) {
  return Number(day.slice(0, 4)) - Number(born.slice(0, 4)) - (day.slice(5) < born.slice(5) ? 1 : 0);
}

export function allergyText(profile) {
  if (profile.allergies) return profile.allergies;
  return profile.no_allergies ? 'None known' : 'Not answered';
}

/** The medicines of a profile, written with commas or on separate lines. */
export const listed = (text) => text.split(/[,;\n]/).map((part) => part.trim()).filter(Boolean);

/** The form can be about someone else than the owner of the account, such as a child. */
export function ageProblem({ age_years, profile }) {
  if (!profile || Math.abs(profile.age_years - age_years) <= 1) return '';
  return (
    `The form says ${age_years} years, but the profile says ${profile.age_years}. ` +
    'The form may be about someone else, so nothing was filled in from the profile. ' +
    'Ask who the patient is.'
  );
}

/** Name, sex and address: from the profile first, then from the last page. */
export function patientDetails(data) {
  const { profile, last } = data;
  if (ageProblem(data)) return null;
  if (!profile && !last) return null;
  return {
    name: profile?.full_name || last?.name || '',
    sex: profile?.sex || last?.sex || '',
    address: profile?.address || last?.address || '',
  };
}

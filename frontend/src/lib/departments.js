// The keys are the same as in backend/app/schemas/departments.py. Each has an icon in
// components/ClinicIcon.jsx.
export const DEPARTMENTS = [
  { key: 'general', name: 'General medicine', about: 'Fever, cough, tiredness, or not sure where to go' },
  { key: 'cardiology', name: 'Cardiology', about: 'Heart, blood pressure and chest problems' },
  { key: 'oncology', name: 'Oncology', about: 'Cancer care and follow-up' },
  { key: 'orthopedics', name: 'Orthopedics', about: 'Bones, joints, back and sports injuries' },
  { key: 'pediatrics', name: 'Pediatrics', about: 'Babies, children and vaccines' },
  { key: 'gynaecology', name: 'Gynaecology', about: 'Pregnancy, periods and women’s health' },
  { key: 'dermatology', name: 'Dermatology', about: 'Skin, hair and nails' },
  { key: 'ent', name: 'ENT', about: 'Ear, nose and throat' },
  { key: 'neurology', name: 'Neurology', about: 'Headaches, fits, nerves and memory' },
];

export const findDepartment = (key) => DEPARTMENTS.find((d) => d.key === key);

export const DOCTOR_LANGUAGES = ['English', 'Hindi', 'Hinglish'];

/** "Hindi, English" as a list, in a fixed order and without any other language. */
export const languageList = (text) => {
  const spoken = (text || '').split(',').map((part) => part.trim().toLowerCase());
  return DOCTOR_LANGUAGES.filter((name) => spoken.includes(name.toLowerCase()));
};

/** The first day with a free time, or undefined. */
export const nextDay = (doctor) => doctor.days.find((d) => d.times.length > 0);

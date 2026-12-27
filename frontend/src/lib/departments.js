import {
  Baby, Bone, Brain, Ear, Hand, HeartPulse, Ribbon, Stethoscope, Flower,
} from 'lucide-react';

// The keys are the same as in backend/app/schemas/departments.py.
export const DEPARTMENTS = [
  { key: 'general', name: 'General medicine', about: 'Fever, cough, tiredness, or not sure where to go', icon: Stethoscope },
  { key: 'cardiology', name: 'Cardiology', about: 'Heart, blood pressure and chest problems', icon: HeartPulse },
  { key: 'oncology', name: 'Oncology', about: 'Cancer care and follow-up', icon: Ribbon },
  { key: 'orthopedics', name: 'Orthopedics', about: 'Bones, joints, back and sports injuries', icon: Bone },
  { key: 'pediatrics', name: 'Pediatrics', about: 'Babies, children and vaccines', icon: Baby },
  { key: 'gynaecology', name: 'Gynaecology', about: 'Pregnancy, periods and women’s health', icon: Flower },
  { key: 'dermatology', name: 'Dermatology', about: 'Skin, hair and nails', icon: Hand },
  { key: 'ent', name: 'ENT', about: 'Ear, nose and throat', icon: Ear },
  { key: 'neurology', name: 'Neurology', about: 'Headaches, fits, nerves and memory', icon: Brain },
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

// The made-up patient profile of demo mode, kept in this browser. It follows the same rules as
// backend/app/services/profile_service.py.
import { ageOn, todayText } from './profile.js';

const KEY = 'mediflow_demo_profile_v1';

export const demoProfile = {
  get() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      return saved && { ...saved, age_years: ageOn(todayText(), saved.date_of_birth) };
    } catch {
      return null;
    }
  },

  save(data, granted) {
    if (!granted) {
      throw new Error('Consent is required. You can give it under Privacy & consent.');
    }
    localStorage.setItem(KEY, JSON.stringify(data));
    return this.get();
  },

  saveLanguage(language, granted) {
    return this.save({ ...this.get(), language }, granted);
  },
};

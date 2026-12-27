// The choice of a patient who has no saved profile yet, kept in this browser.
import { languageCode } from './patientText.js';

const KEY = 'mediflow_language';

export const readingLanguage = {
  get() {
    try {
      return languageCode(localStorage.getItem(KEY)) || 'en';
    } catch {
      return 'en';
    }
  },
  set(name) {
    try {
      localStorage.setItem(KEY, name);
    } catch {
      // It then lasts until the page is closed.
    }
  },
};

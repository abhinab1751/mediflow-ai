import { CONFIG } from './config.js';
import { expireSession, getStoredSession, refreshSession } from './auth.js';
import { demoAdmin } from './demoAdmin.js';
import { demoAssistant } from './demoAssistant.js';
import { demoBeds } from './demoBeds.js';
import { demoCheckups } from './demoCheckups.js';
import { demoAppointments } from './demoAppointments.js';
import { demoFollowUps } from './demoFollowUps.js';
import { demoPrescriptions } from './demoPrescriptions.js';
import { demoProfile } from './demoProfile.js';
import { demoReception } from './demoReception.js';
import { demoDraft } from './doctorNotes.js';
import { demoStays } from './demoStays.js';
import { demoStore } from './demoStore.js';
import { demoStuck } from './demoStuck.js';
import { demoRecord, demoSummary } from './demoSummary.js';
import { demoTests } from './demoTests.js';
import { demoVideo } from './demoVideo.js';

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function errorFrom(res, fallback) {
  let msg = `${fallback} (${res.status})`;
  try {
    const { detail, message } = await res.json();
    if (Array.isArray(detail)) {
      // FastAPI validation errors are a list of { loc, msg }.
      msg = detail.map((d) => `${(d.loc || []).at(-1) ?? 'Input'}: ${d.msg}`).join('; ') || msg;
    } else {
      msg = detail || message || msg;
    }
  } catch {
    // ignore
  }
  return httpError(res.status, msg);
}

async function getValidSession() {
  let session = getStoredSession();
  if (!session) expireSession();
  if (
    session &&
    session.mode === 'live' &&
    session.expiresAt &&
    Date.now() >= session.expiresAt
  ) {
    session = await refreshSession();
  }
  if (!session) throw httpError(401, 'Your session could not be renewed. Please sign in again.');
  return session;
}

async function request(path, options = {}, retried = false) {
  const session = await getValidSession();
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(session && session.token ? { Authorization: `Bearer ${session.token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${CONFIG.apiBaseUrl}${path}`, { ...options, headers });
  if (res.status === 401 && !retried && session && session.mode === 'live' && session.refreshToken) {
    const refreshed = await refreshSession();
    if (refreshed && refreshed.token) {
      return request(path, options, true);
    }
  }
  if (!res.ok) throw await errorFrom(res, 'Request failed');
  if (res.status === 204) return null;
  return res.json();
}

// Only an explicit demo session may use demo data. An ended live session must never fall back
// to it, because made-up records would look like real ones.
function isLive() {
  return getStoredSession()?.mode !== 'demo';
}

// The people who are in a bed when the demo starts are not on reception's list.
const demoShown = (id) => demoReception.isShown(id, demoStore.getConsent().granted);
const demoBoard = () =>
  demoBeds
    .board(demoShown)
    .map((row) => row.stay ? { ...row, stay: { ...row.stay, papers: demoStays.isSigned(row.stay.admission_id) } } : row);

const demoRoom = (id) =>
  demoAppointments.videoRoom(id, demoStore.getConsent().granted, demoStore.allIntakes());

export const api = {
  isLive,

  async getConsent() {
    if (!isLive()) return demoStore.getConsent();
    return request('/consent');
  },

  async setConsent(granted) {
    if (!isLive()) return demoStore.setConsent(granted);
    const res = await request('/consent', {
      method: 'POST',
      body: JSON.stringify({ granted: Boolean(granted) }),
    });
    demoStore.setConsent(res.granted);
    return res;
  },

  async checkIntake(intake) {
    if (!isLive()) {
      const s = getStoredSession();
      return demoStore.submitIntake(intake, s ? s.username : 'patient_demo');
    }
    return request('/intake/check', {
      method: 'POST',
      body: JSON.stringify(intake),
    });
  },

  // The patient's own newest facts. This never uses the AI.
  async mySummary() {
    if (!isLive()) return demoSummary();
    return request('/summary');
  },

  async listIntakes() {
    if (!isLive()) return demoStore.listIntakes();
    return request('/intakes');
  },

  async getIntake(intakeId) {
    if (!isLive()) return demoStore.getIntake(intakeId);
    return request(`/intakes/${encodeURIComponent(intakeId)}`);
  },

  async getWorkflow(intakeId) {
    if (!isLive()) return demoStore.getWorkflow(intakeId);
    return request(`/intakes/${encodeURIComponent(intakeId)}/workflow`);
  },

  async listDrafts(intakeId) {
    if (!isLive()) return demoStore.listDrafts(intakeId);
    return request(`/intakes/${encodeURIComponent(intakeId)}/drafts`);
  },

  async reviewQueue() {
    if (!isLive()) return demoStore.getReviewQueue();
    return request('/review/queue');
  },

  async reviewHistory() {
    if (!isLive()) return demoStore.getReviewHistory();
    return request('/review/history');
  },

  async reviewEscalated() {
    if (!isLive()) return demoStore.getEscalatedIntakes();
    return request('/review/escalated');
  },

  async todaysPatients() {
    if (!isLive()) {
      const patients = demoStore.listToday(getStoredSession()?.username);
      return demoAppointments.joinToday(patients, demoStore.allIntakes());
    }
    return request('/review/today');
  },

  async patientBrief(intakeId) {
    if (!isLive()) {
      const brief = demoStore.getBrief(intakeId);
      const profile = brief.desk ? null : demoProfile.get();
      return { ...brief, profile, record: demoRecord(intakeId), ai_summary: null };
    }
    return request(`/review/today/${encodeURIComponent(intakeId)}/brief`);
  },

  // step is call, done or waiting
  async movePatient(intakeId, step) {
    if (!isLive()) {
      return demoStore.movePatient(intakeId, step, getStoredSession()?.username);
    }
    return request(`/review/today/${encodeURIComponent(intakeId)}/${step}`, { method: 'POST' });
  },

  // For the open pages. Works without a session.
  async publicDoctors() {
    if (!isLive()) return demoAppointments.doctors();
    const res = await fetch(`${CONFIG.apiBaseUrl}/public/doctors`);
    if (!res.ok) throw await errorFrom(res, 'Could not load the doctors');
    return res.json();
  },

  // Free times for check-ups. Works without a session.
  async checkupDays() {
    if (!isLive()) return demoCheckups.days();
    const res = await fetch(`${CONFIG.apiBaseUrl}/public/checkups/days`);
    if (!res.ok) throw await errorFrom(res, 'Could not load the free times');
    return res.json();
  },

  // The price of each package now, such as { basic: 999 }. Works without a session.
  async checkupPrices() {
    if (!isLive()) return demoCheckups.prices();
    const res = await fetch(`${CONFIG.apiBaseUrl}/public/checkups/prices`);
    if (!res.ok) throw await errorFrom(res, 'Could not load the prices');
    return res.json();
  },

  async adminDoctors() {
    if (!isLive()) return demoAdmin.doctors();
    return request('/admin/doctors');
  },

  // The result is added, invited, or confirm: ask the admin, then send it again with confirmed.
  async addDoctor(data) {
    if (!isLive()) return demoAdmin.add(data);
    return request('/admin/doctors', { method: 'POST', body: JSON.stringify(data) });
  },

  async inviteDoctor(id) {
    if (!isLive()) return { email_sent: true };
    return request(`/admin/doctors/${encodeURIComponent(id)}/invite`, { method: 'POST' });
  },

  async removeDoctor(id) {
    if (!isLive()) return demoAdmin.remove(id);
    return request(`/admin/doctors/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async adminReception() {
    if (!isLive()) return demoAdmin.reception();
    return request('/admin/reception');
  },

  // Answers like addDoctor.
  async addReceptionist(data) {
    if (!isLive()) return demoAdmin.addReceptionist(data);
    return request('/admin/reception', { method: 'POST', body: JSON.stringify(data) });
  },

  async inviteReceptionist(id) {
    if (!isLive()) return { email_sent: true };
    return request(`/admin/reception/${encodeURIComponent(id)}/invite`, { method: 'POST' });
  },

  async removeReceptionist(id) {
    if (!isLive()) return demoAdmin.removeReceptionist(id);
    return request(`/admin/reception/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // Also the doctors whom patients cannot book online.
  async receptionDoctors() {
    if (!isLive()) return demoAppointments.doctors(false);
    return request('/reception/doctors');
  },

  // By a part of the name or the phone number.
  async findPatients(text) {
    if (!isLive()) return demoReception.find(text, demoStore.getConsent().granted, demoStore.allIntakes());
    return request(`/reception/patients?q=${encodeURIComponent(text)}`);
  },

  async addDeskPatient(patient) {
    if (!isLive()) {
      const person = demoReception.add(patient);
      demoStore.hideDeskPatient(person.id, false);
      return person;
    }
    return request('/reception/patients', { method: 'POST', body: JSON.stringify(patient) });
  },

  // A patient without an account no longer agrees that the clinic keeps the name and phone.
  async withdrawDeskPatient(id) {
    if (!isLive()) {
      demoStore.hideDeskPatient(id, true);
      return demoReception.withdraw(id);
    }
    return request(`/reception/patients/${encodeURIComponent(id)}/withdraw`, { method: 'POST' });
  },

  // Without a day the clinic's own today is used.
  async receptionDay(day) {
    if (!isLive()) {
      const data = demoReception.day(day, demoStore.getConsent().granted, demoStore.allIntakes());
      const tests = demoTests.late(demoStore.listReports(), (deskId) => demoStore.isShown(deskId));
      const back = demoFollowUps.toCall((deskId) => demoStore.isShown(deskId), demoStore.allIntakes());
      const missed = [...data.missed, ...demoReception.withNames([...tests, ...back])];
      return { ...data, missed: missed.sort((a, b) => a.day.localeCompare(b.day)) };
    }
    return request(`/reception/day${day ? `?day=${encodeURIComponent(day)}` : ''}`);
  },

  async bookForPatient(booking) {
    if (!isLive()) {
      return demoReception.book(booking, demoStore.getConsent().granted, demoStore.allIntakes());
    }
    return request('/reception/appointments', { method: 'POST', body: JSON.stringify(booking) });
  },

  async cancelForPatient(id) {
    if (!isLive()) return demoAppointments.cancel(id, demoStore.allIntakes());
    return request(`/reception/appointments/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  },

  // Reception has called a patient without an account about a cancelled appointment.
  async markTold(id) {
    if (!isLive()) return demoAppointments.told(id);
    return request(`/reception/appointments/${encodeURIComponent(id)}/told`, { method: 'POST' });
  },

  // Reception has called the patient. kind is visit, test or follow_up.
  async markCalled(kind, id) {
    if (!isLive()) {
      if (demoStuck.isExample(id)) return demoStuck.finish(id);
      return { visit: demoAppointments.told, test: demoTests.called, follow_up: demoFollowUps.called }[kind](id);
    }
    return request(`/reception/missed/${kind}/${encodeURIComponent(id)}/called`, { method: 'POST' });
  },

  // Everything that waits too long, for doctors and reception.
  async stuck() {
    if (!isLive()) {
      const intakes = demoStore.allIntakes();
      const offered = demoFollowUps.offered(demoStore.getConsent().granted, intakes);
      const isBooked = (deskId) => demoAppointments.ofDeskPatient(deskId, intakes).some((row) => row.can_cancel);
      const name = demoProfile.get()?.full_name || 'patient_demo';
      const noPapers = demoStays.withoutPapers(demoShown);
      return demoStuck.board(getStoredSession().role, await this.receptionDay(), offered, name, isBooked, noPapers);
    }
    return request('/stuck');
  },

  // Every bed as free, taken or cleaning, such as { G1: 'free' }. It never says who is in a bed.
  // Works without a session.
  async publicBeds() {
    if (!isLive()) return demoBeds.publicBeds();
    const res = await fetch(`${CONFIG.apiBaseUrl}/public/beds`);
    if (!res.ok) throw await errorFrom(res, 'Could not load the beds');
    return res.json();
  },

  // For reception: every bed, and who is in it. The changes below answer with the new list.
  async bedBoard() {
    if (!isLive()) return demoBoard();
    return request('/reception/beds');
  },

  async admitToBed(bed, patient, doctor) {
    if (!isLive()) {
      demoBeds.admit(bed, patient, doctor.name);
      return demoBoard();
    }
    return request('/reception/beds/admit', {
      method: 'POST',
      body: JSON.stringify({ bed, patient_id: patient.id, doctor_id: doctor.doctor_id }),
    });
  },

  async moveToBed(admissionId, bed) {
    if (!isLive()) {
      demoBeds.move(admissionId, bed);
      return demoBoard();
    }
    return request(`/reception/admissions/${encodeURIComponent(admissionId)}/move`, {
      method: 'POST',
      body: JSON.stringify({ bed }),
    });
  },

  async leaveHospital(admissionId) {
    if (!isLive()) {
      demoStays.left(demoBeds.discharge(admissionId));
      return demoBoard();
    }
    return request(`/reception/admissions/${encodeURIComponent(admissionId)}/discharge`, { method: 'POST' });
  },

  // The bed has been cleaned.
  async bedReady(bed) {
    if (!isLive()) {
      demoBeds.ready(bed);
      return demoBoard();
    }
    return request(`/reception/beds/${encodeURIComponent(bed)}/ready`, { method: 'POST' });
  },

  // For doctors: who is in a hospital bed or went home in the last 30 days. Every step on one stay
  // answers with the whole page of that stay.
  async stays() {
    if (!isLive()) return demoStays.list(demoShown);
    return request('/review/stays');
  },

  async openStay(id) {
    if (!isLive()) return demoStays.open(id, demoShown);
    return request(`/review/stays/${encodeURIComponent(id)}`);
  },

  async addStayNote(id, noteId, text) {
    if (!isLive()) return demoStays.addNote(id, noteId, text, demoShown);
    return request(`/review/stays/${encodeURIComponent(id)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note_id: noteId, text }),
    });
  },

  async removeStayNote(id, noteId) {
    if (!isLive()) return demoStays.removeNote(id, noteId, demoShown);
    return request(`/review/stays/${encodeURIComponent(id)}/notes/${encodeURIComponent(noteId)}/remove`, { method: 'POST' });
  },

  // Asks the AI for what happened in the hospital. Nobody but doctors sees the draft.
  async draftDischarge(id) {
    if (!isLive()) return demoStays.draft(id, demoShown);
    return request(`/review/stays/${encodeURIComponent(id)}/draft`, { method: 'POST' });
  },

  // Signs the discharge papers and shows them to the patient.
  async signDischarge(id, paper) {
    if (!isLive()) return demoStays.sign(id, paper, demoShown);
    return request(`/review/stays/${encodeURIComponent(id)}/papers`, { method: 'POST', body: JSON.stringify(paper) });
  },

  async cancelDischarge(id, paperId, reason) {
    if (!isLive()) return demoStays.cancel(id, paperId, reason, demoShown);
    return request(`/review/stays/${encodeURIComponent(id)}/papers/${encodeURIComponent(paperId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  // The patient's own signed discharge papers.
  async myDischargePapers() {
    if (!isLive()) return demoStays.mine();
    return request('/discharge-papers');
  },

  // What the assistant answers: facts only, no sentences. message holds text, earlier, about, topic.
  async askAssistant(message) {
    if (!isLive()) {
      return demoAssistant.answer(
        message,
        demoStore.getConsent().granted,
        demoStore.allIntakes(),
        demoStore.listReports(),
      );
    }
    return request('/assistant/messages', { method: 'POST', body: JSON.stringify(message) });
  },

  // The patient's own health messages, with what a doctor answered.
  async myConcerns() {
    if (!isLive()) return demoAssistant.mine();
    return request('/assistant/concerns');
  },

  async listConcerns() {
    if (!isLive()) {
      return demoAssistant.list(demoStore.getConsent().granted, demoStore.listIntakes(), 'patient_demo');
    }
    return request('/review/concerns');
  },

  // An empty answer only marks the message as read.
  async readConcern(id, answer) {
    if (!isLive()) return demoAssistant.read(id, answer, getStoredSession()?.username);
    return request(`/review/concerns/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      body: JSON.stringify({ answer }),
    });
  },

  async adminPrices() {
    if (!isLive()) return demoCheckups.priceList();
    return request('/admin/prices');
  },

  async setPrice(key, price) {
    if (!isLive()) return demoCheckups.setPrice(key, price, getStoredSession()?.username);
    return request(`/admin/prices/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ price }),
    });
  },

  async myCheckups() {
    if (!isLive()) return demoCheckups.mine();
    return request('/checkups');
  },

  async bookCheckup(data) {
    if (!isLive()) {
      const { name, username } = getStoredSession();
      return demoCheckups.book(data, name || username, demoStore.getConsent().granted);
    }
    return request('/checkups', { method: 'POST', body: JSON.stringify(data) });
  },

  async cancelCheckup(id) {
    if (!isLive()) return demoCheckups.cancel(id);
    return request(`/checkups/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  },

  // The answer is { paid: true }, or what the payment window needs.
  async startPayment(id) {
    if (!isLive()) return demoCheckups.pay(id);
    return request(`/checkups/${encodeURIComponent(id)}/pay`, { method: 'POST' });
  },

  async finishPayment(id, done) {
    return request(`/checkups/${encodeURIComponent(id)}/pay/done`, {
      method: 'POST',
      body: JSON.stringify(done),
    });
  },

  async checkPayment(id) {
    return request(`/checkups/${encodeURIComponent(id)}/pay/check`, { method: 'POST' });
  },

  async clinicCheckups() {
    if (!isLive()) return demoCheckups.clinicList(demoStore.getConsent().granted);
    return request('/review/checkups');
  },

  async markCheckup(id, step, reason = '') {
    if (!isLive()) return demoCheckups.mark(id, step, reason);
    return request(`/review/checkups/${encodeURIComponent(id)}/${step}`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async listDoctors() {
    if (!isLive()) return demoAppointments.doctors();
    return request('/doctors');
  },

  async myAppointments() {
    if (!isLive()) return demoAppointments.mine(demoStore.allIntakes());
    return request('/appointments');
  },

  async bookAppointment(booking) {
    if (!isLive()) {
      return demoAppointments.book(
        booking,
        getStoredSession()?.username || 'patient_demo',
        demoStore.getConsent().granted,
        demoStore.allIntakes(),
      );
    }
    return request('/appointments', { method: 'POST', body: JSON.stringify(booking) });
  },

  // Visits that a doctor asked for, each with a few free times. Booking one uses bookAppointment.
  async myFollowUps() {
    if (!isLive()) return demoFollowUps.mine(demoStore.getConsent().granted, demoStore.allIntakes());
    return request('/follow-ups');
  },

  async cancelAppointment(id) {
    if (!isLive()) return demoAppointments.cancel(id, demoStore.allIntakes());
    return request(`/appointments/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  },

  // Another time with the same doctor. The old time stays when this fails.
  async moveAppointment(id, startsAt) {
    if (!isLive()) return demoAppointments.move(id, startsAt, demoStore.getConsent().granted, demoStore.allIntakes());
    return request(`/appointments/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: JSON.stringify({ starts_at: startsAt }),
    });
  },

  // Without a day the clinic's own today is used.
  async schedule(day) {
    if (!isLive()) {
      return demoAppointments.schedule(
        day,
        demoStore.getConsent().granted,
        demoStore.allIntakes(),
      );
    }
    return request(`/review/schedule${day ? `?day=${encodeURIComponent(day)}` : ''}`);
  },

  async saveHours(hours) {
    if (!isLive()) return demoAppointments.saveHours(hours);
    return request('/review/schedule/hours', { method: 'PUT', body: JSON.stringify(hours) });
  },

  async setDayOff(day, off) {
    if (!isLive()) return demoAppointments.setDayOff(day, off);
    return request(`/review/schedule/days-off/${encodeURIComponent(day)}`, {
      method: 'PUT',
      body: JSON.stringify({ off }),
    });
  },

  // step is accept, reject, done, no_show, cancel or booked (undo). The patient sees the reason.
  async markAppointment(id, step, reason) {
    if (!isLive()) return demoAppointments.mark(id, step, demoStore.allIntakes(), reason);
    return request(`/review/schedule/${encodeURIComponent(id)}/${step}`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || null }),
    });
  },

  // The video room of an appointment. side is doctor or patient, and only demo mode needs it.
  async joinVideo(id, side) {
    if (!isLive()) {
      const room = demoRoom(id);
      if (side === 'doctor' && room.intake_id) {
        await api.movePatient(room.intake_id, 'call').catch(() => {}); // another doctor called first
      }
      return { ...room, ...demoVideo.join(id, side) };
    }
    return request(`/video/${encodeURIComponent(id)}/join`, { method: 'POST' });
  },

  async syncVideo(id, side, data) {
    if (!isLive()) {
      let isOpen = true;
      try {
        demoRoom(id);
      } catch {
        isOpen = false;
      }
      return demoVideo.sync(id, side, data, isOpen);
    }
    return request(`/video/${encodeURIComponent(id)}/sync`, { method: 'POST', body: JSON.stringify(data) });
  },

  async leaveVideo(id, side, data) {
    if (!isLive()) return demoVideo.leave(id, side, data);
    return request(`/video/${encodeURIComponent(id)}/leave`, {
      method: 'POST',
      keepalive: true, // also when the tab is being closed
      body: JSON.stringify(data),
    });
  },

  // A patient without an account: what a doctor wrote last time, and the start of today's visit.
  async lastDeskVisit(appointmentId) {
    if (!isLive()) {
      return demoStore.lastDeskVisit(demoAppointments.deskBooking(appointmentId, demoStore.allIntakes()));
    }
    return request(`/review/desk-visits/${encodeURIComponent(appointmentId)}`);
  },

  async startDeskVisit(appointmentId, form) {
    if (!isLive()) {
      return demoStore.startDeskVisit(
        demoAppointments.deskBooking(appointmentId, demoStore.allIntakes()),
        form,
        getStoredSession()?.username,
      );
    }
    return request(`/review/desk-visits/${encodeURIComponent(appointmentId)}`, {
      method: 'POST',
      body: JSON.stringify(form),
    });
  },

  // Which buttons the sign-in page can show. Works without a session.
  async loginOptions() {
    const res = await fetch(`${CONFIG.apiBaseUrl}/login/options`);
    return res.ok ? res.json() : { google: false };
  },

  // The patient's own profile, or null until it is saved once.
  async myProfile() {
    if (!isLive()) return demoProfile.get();
    return request('/profile');
  },

  async saveProfile(profile) {
    if (!isLive()) return demoProfile.save(profile, demoStore.getConsent().granted);
    return request('/profile', { method: 'PUT', body: JSON.stringify(profile) });
  },

  // Only the language, so that nothing else in the profile can be overwritten.
  async saveLanguage(language) {
    if (!isLive()) return demoProfile.saveLanguage(language, demoStore.getConsent().granted);
    return request('/profile/language', { method: 'PUT', body: JSON.stringify({ language }) });
  },

  async reminderSettings() {
    if (!isLive()) return demoProfile.reminders();
    return request('/reminder-settings');
  },

  async saveReminderSettings(settings) {
    if (!isLive()) return demoProfile.saveReminders(settings);
    return request('/reminder-settings', { method: 'PUT', body: JSON.stringify(settings) });
  },

  // The doctor's own profile, or null until it is saved once.
  async myDetails() {
    if (!isLive()) return demoPrescriptions.details();
    return request('/review/prescriber');
  },

  async myPrescriptions() {
    if (!isLive()) return demoPrescriptions.mine();
    return request('/prescriptions');
  },

  async startPrescription(intakeId) {
    if (!isLive()) return demoPrescriptions.start(demoStore.getBrief(intakeId));
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/prescription`);
  },

  async savePrescriber(details) {
    if (!isLive()) return demoPrescriptions.savePrescriber(details);
    return request('/review/prescriber', { method: 'PUT', body: JSON.stringify(details) });
  },

  async checkPrescription(intakeId, data) {
    if (!isLive()) return demoPrescriptions.check(demoStore.getBrief(intakeId), data);
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/prescription/check`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async signPrescription(intakeId, data) {
    if (!isLive()) return demoPrescriptions.sign(demoStore.getBrief(intakeId), data);
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/prescription/sign`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async cancelPrescription(id, reason) {
    if (!isLive()) return demoPrescriptions.cancel(id, reason);
    return request(`/review/prescriptions/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async writeSummary(intakeId) {
    if (!isLive()) throw new Error('Demo mode has no AI, so it cannot write a summary.');
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/summary`, { method: 'POST' });
  },

  // Shows the doctor's checked text to the patient.
  async approveSummary(intakeId, summaryId, text) {
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/summary/approve`, {
      method: 'POST',
      body: JSON.stringify({ summary_id: summaryId, text }),
    });
  },

  async takeBackSummary(intakeId, messageId) {
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/summary/take-back`, {
      method: 'POST',
      body: JSON.stringify({ message_id: messageId }),
    });
  },

  async draftFromNotes(intakeId, notes) {
    if (!isLive()) return demoDraft(notes);
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/notes/draft`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
  },

  async listLabs() {
    if (!isLive()) return demoTests.labs();
    return request('/review/labs');
  },

  async saveLab(id, lab) {
    if (!isLive()) return demoTests.saveLab(id, lab);
    return request(`/review/labs/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(lab),
    });
  },

  async myTestOrders() {
    if (!isLive()) return demoTests.mine(demoStore.listReports());
    return request('/test-orders');
  },

  // The patient asks for one more reminder on this day.
  async remindMeAboutTest(id, day) {
    if (!isLive()) return demoTests.remindMe(id, day, demoStore.listReports());
    return request(`/test-orders/${encodeURIComponent(id)}/remind-me`, {
      method: 'POST',
      body: JSON.stringify({ day }),
    });
  },

  async doctorTestOrders() {
    if (!isLive()) {
      return demoTests.doctorOrders(
        demoStore.listReports(),
        (deskId) => demoStore.isShown(deskId),
        'patient_demo',
      );
    }
    return request('/review/test-orders');
  },

  async startTestOrder(intakeId) {
    if (!isLive()) {
      return demoTests.start(
        demoPrescriptions.start(demoStore.getBrief(intakeId)),
        demoStore.listReports(),
      );
    }
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/tests`);
  },

  async sendTestOrder(intakeId, data) {
    if (!isLive()) {
      return demoTests.order(demoPrescriptions.start(demoStore.getBrief(intakeId)), intakeId, data);
    }
    return request(`/review/intakes/${encodeURIComponent(intakeId)}/tests`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // step is complete, reopen or cancel. The patient reads the reason.
  async stepTestOrder(id, step, reason) {
    if (!isLive()) return demoTests.step(id, step, reason, demoStore.listReports());
    return request(`/review/test-orders/${encodeURIComponent(id)}/${step}`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || '' }),
    });
  },

  async remindAboutTests(id, text) {
    if (!isLive()) return demoTests.remind(id, text, demoStore.listReports());
    return request(`/review/test-orders/${encodeURIComponent(id)}/remind`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  async getHandover(intakeId) {
    if (!isLive()) return demoStore.getHandover(intakeId);
    return request(`/intakes/${encodeURIComponent(intakeId)}/handover`);
  },

  async addHandoverFacts(intakeId, facts) {
    if (!isLive()) return demoStore.addHandoverFacts(intakeId, facts);
    return request(`/intakes/${encodeURIComponent(intakeId)}/handover`, {
      method: 'PATCH',
      body: JSON.stringify(facts),
    });
  },

  async listHandovers() {
    if (!isLive()) return demoStore.listHandovers();
    return request('/review/handovers');
  },

  async markHandover(handoverId, step) {
    if (!isLive()) return demoStore.markHandover(handoverId, step);
    return request(`/review/handovers/${encodeURIComponent(handoverId)}/${step}`, {
      method: 'POST',
    });
  },

  async reviewedCount() {
    if (!isLive()) return demoStore.getAllReviewedCount();
    const history = await request('/review/history');
    return Array.isArray(history) ? history.length : 0;
  },

  async reviewDetail(draftId) {
    if (!isLive()) return demoStore.getReviewDetail(draftId);
    return request(`/review/drafts/${encodeURIComponent(draftId)}`);
  },

  async approveDraft(draftId, comment, editedContent, patientNote) {
    if (!isLive()) {
      const s = getStoredSession();
      return demoStore.decideDraft(
        draftId,
        'approve',
        comment,
        editedContent,
        s ? s.username : 'clinician_demo',
        patientNote,
      );
    }
    const payload = {};
    if (comment && comment.trim()) payload.comment = comment.trim();
    if (editedContent) payload.edited_content = editedContent;
    if (patientNote && patientNote.trim()) payload.patient_note = patientNote.trim();
    return request(`/review/drafts/${encodeURIComponent(draftId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async rejectDraft(draftId, comment, patientNote) {
    if (!isLive()) {
      const s = getStoredSession();
      return demoStore.decideDraft(
        draftId,
        'reject',
        comment,
        null,
        s ? s.username : 'clinician_demo',
        patientNote,
      );
    }
    const payload = { comment: comment.trim() };
    if (patientNote && patientNote.trim()) payload.patient_note = patientNote.trim();
    return request(`/review/drafts/${encodeURIComponent(draftId)}/reject`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async searchKnowledge(query, limit = 5) {
    if (!isLive()) return demoStore.searchKnowledge(query, limit);
    return request(
      `/knowledge/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(limit)}`,
    );
  },

  async approvedSources() {
    if (!isLive()) return demoStore.getSources();
    return request('/knowledge/sources');
  },

  async analyzeReport(payload) {
    if (!isLive()) {
      const s = getStoredSession();
      if (payload.order_id) demoTests.checkOpen(payload.order_id);
      return demoStore.analyzeReport(payload, s ? s.username : 'patient_demo');
    }
    return request('/reports/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async extractReportFile(file) {
    const ext = (file.name || '').toLowerCase().split('.').pop();
    const isText = ['txt', 'md', 'csv', 'json'].includes(ext);
    if (!isLive()) {
      if (isText) {
        return {
          filename: file.name,
          kind: 'text',
          extracted_text: (await file.text()).slice(0, 12000),
          notice: null,
        };
      }
      return {
        filename: file.name,
        kind: ext === 'pdf' ? 'pdf' : 'image',
        extracted_text: '',
        notice:
          'File attached in demo mode. Sign in with a real account for automatic PDF text extraction, or paste key lines below.',
      };
    }

    const session = await getValidSession();
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${CONFIG.apiBaseUrl}/reports/extract`, {
      method: 'POST',
      headers: {
        ...(session && session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: formData,
    });
    if (!res.ok) throw await errorFrom(res, 'Upload failed');
    return res.json();
  },

  async confirmReport(reportId, patientNote) {
    if (!isLive()) return demoStore.confirmReport(reportId, patientNote);
    return request(`/reports/${encodeURIComponent(reportId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ patient_note: patientNote || null }),
    });
  },

  async listPatientReports() {
    if (!isLive()) return demoStore.listReports();
    return request('/reports');
  },

  async listClinicReports() {
    if (!isLive()) return demoStore.listClinicReports();
    return request('/review/reports');
  },

  async decideReport(reportId, status, comment) {
    if (!isLive()) {
      const s = getStoredSession();
      return demoStore.decideReport(reportId, status, comment, s ? s.username : 'clinician_demo');
    }
    return request(`/review/reports/${encodeURIComponent(reportId)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ status, comment: comment || null }),
    });
  },

  async uploadReportFile(reportId, file) {
    if (!isLive() || !file) return null;
    const session = await getValidSession();
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${CONFIG.apiBaseUrl}/reports/${encodeURIComponent(reportId)}/file`, {
      method: 'POST',
      headers: {
        ...(session && session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: formData,
    });
    if (!res.ok) throw await errorFrom(res, 'Could not attach original file');
    return res.json();
  },

  async fetchReportFileBlob(reportId) {
    if (!isLive()) return null;
    const session = await getValidSession();
    const res = await fetch(`${CONFIG.apiBaseUrl}/reports/${encodeURIComponent(reportId)}/file`, {
      headers: {
        ...(session && session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(`Could not load original file (${res.status})`);
    }
    const blob = await res.blob();
    return {
      url: URL.createObjectURL(blob),
      contentType: res.headers.get('Content-Type') || blob.type || 'application/octet-stream',
    };
  },
};

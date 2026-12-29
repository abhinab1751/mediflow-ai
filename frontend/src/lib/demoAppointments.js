// Made-up doctors and bookings for demo mode, kept in this browser. It follows the same rules
// as backend/app/services/appointment_service.py.
import { addDays } from './appointments.js';
import { demoPrescriptions } from './demoPrescriptions.js';
import { demoVideo } from './demoVideo.js';
import { checkSafetyLocal } from './safety.js';

const KEY = 'mediflow_demo_appointments_v1';
const BOOKING_DAYS = 14;
const MAX_UPCOMING = 3;
const VIDEO_OPENS_MS = 15 * 60000;
const VIDEO_CLOSES_MS = 2 * 3600000;
const ME = 'doc-1'; // the demo clinician is always this doctor

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const timeOf = (at) => {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const at = (day, time) => new Date(`${day}T${time}:00`).getTime();

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function initialState() {
  const hours = {
    weekdays: [0, 1, 2, 3, 4, 5],
    start_time: '09:30',
    end_time: '17:00',
    break_start: '13:00',
    break_end: '14:00',
    slot_minutes: 15,
    accepting: true,
    auto_confirm: false,
    video: false,
  };
  const doctor = (n, name, speciality, department, qualification, languages, own = {}) => ({
    id: `doc-${n}`,
    display_name: `Dr Demo ${name}`,
    speciality,
    department,
    qualification,
    languages,
    photo: '',
    days_off: [],
    ...hours,
    ...own,
  });
  return {
    doctors: [
      doctor(1, 'Sen', 'General physician', 'general', 'MBBS, MD', 'English, Hindi, Hinglish', { video: true }),
      doctor(2, 'Rao', 'Obstetrics and gynaecology', 'gynaecology', 'MBBS, MS', 'English, Hindi', {
        weekdays: [0, 2, 4],
        slot_minutes: 20,
      }),
      doctor(3, 'Mehta', 'Cardiologist', 'cardiology', 'MBBS, MD, DM', 'English, Hindi, Hinglish', {
        weekdays: [0, 1, 2, 3, 4],
      }),
      doctor(4, 'Kapoor', 'Cardiologist', 'cardiology', 'MBBS, MD, DNB', 'English, Hindi', {
        weekdays: [1, 3, 5],
        slot_minutes: 30,
      }),
      doctor(5, 'Nair', 'Oncologist', 'oncology', 'MBBS, MD, DM', 'English, Hindi', { weekdays: [1, 4] }),
      doctor(6, 'Khan', 'Orthopedic surgeon', 'orthopedics', 'MBBS, MS', 'Hindi, Hinglish'),
      doctor(7, 'Verma', 'Pediatrician', 'pediatrics', 'MBBS, MD', 'English, Hindi, Hinglish', { video: true }),
      doctor(8, 'Iyer', 'Dermatologist', 'dermatology', 'MBBS, MD', 'English', { weekdays: [2, 5], video: true }),
      doctor(9, 'Gill', 'ENT surgeon', 'ent', 'MBBS, MS', 'English, Hindi', { weekdays: [0, 3] }),
      doctor(10, 'Joshi', 'Neurologist', 'neurology', 'MBBS, MD, DM', 'English, Hinglish', {
        weekdays: [0, 2, 4],
      }),
    ],
    bookings: [],
  };
}

function load() {
  const fresh = initialState();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) {
      // Adds the doctors and details that are newer than what this browser saved.
      const doctors = fresh.doctors.map((d) => ({ ...d, ...saved.doctors.find((x) => x.id === d.id) }));
      return { ...saved, doctors };
    }
  } catch {
    // ignore
  }
  return fresh;
}

function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function freeTimes(state, doctor, day, online = true) {
  const weekday = (new Date(at(day, '12:00')).getDay() + 6) % 7;
  if ((online && !doctor.accepting) || !doctor.weekdays.includes(weekday) || doctor.days_off.includes(day)) return [];
  const parts = doctor.break_start
    ? [[doctor.start_time, doctor.break_start], [doctor.break_end, doctor.end_time]]
    : [[doctor.start_time, doctor.end_time]];
  const step = doctor.slot_minutes * 60000;
  const taken = state.bookings
    .filter((b) => b.doctor_id === doctor.id && b.status !== 'cancelled')
    .map((b) => [Date.parse(b.starts_at), Date.parse(b.starts_at) + b.minutes * 60000]);
  const times = [];
  for (const [from, to] of parts) {
    for (let t = at(day, from); t + step <= at(day, to); t += step) {
      if (t > Date.now() && !taken.some(([a, b]) => t < b && a < t + step)) times.push(t);
    }
  }
  return times.map((t) => ({ starts_at: new Date(t).toISOString(), time: timeOf(t) }));
}

/** The first form sent on the day of the appointment, after booking it. */
function formFor(booking, intakes) {
  return intakes
    .filter(
      (i) =>
        (i.desk_id || null) === (booking.desk_id || null) &&
        dayOf(i.submitted_at) === dayOf(booking.starts_at) && i.submitted_at >= booking.created_at,
    )
    .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))[0];
}

function progress(booking, intakes) {
  if (booking.status === 'requested' && Date.parse(booking.starts_at) <= Date.now()) {
    return { status: 'expired' };
  }
  if (!['booked', 'no_show'].includes(booking.status)) return { status: booking.status };
  const form = formFor(booking, intakes);
  if (form) {
    const status = form.visit?.status || 'waiting';
    return {
      status: status === 'waiting' ? 'form_sent' : status,
      intake_id: form.id,
      token: form.visit?.token ?? null,
    };
  }
  const past = booking.status === 'booked' && dayOf(booking.starts_at) < dayOf(Date.now());
  return { status: past ? 'past' : booking.status };
}

/** Can the video room be entered now? The status comes from progress(). */
function videoOpen(booking, status) {
  const start = Date.parse(booking.starts_at);
  return Boolean(
    booking.video &&
      ['booked', 'form_sent', 'with_doctor'].includes(status) &&
      Date.now() >= start - VIDEO_OPENS_MS &&
      Date.now() < start + booking.minutes * 60000 + VIDEO_CLOSES_MS,
  );
}

function patientView(state, booking, intakes) {
  const doctor = state.doctors.find((d) => d.id === booking.doctor_id);
  const { status, token = null } = progress(booking, intakes);
  const day = dayOf(booking.starts_at);
  return {
    id: booking.id,
    doctor: doctor.display_name,
    speciality: doctor.speciality,
    starts_at: booking.starts_at,
    day,
    time: timeOf(booking.starts_at),
    reason: booking.reason,
    video: Boolean(booking.video),
    can_join: videoOpen(booking, status),
    status,
    token,
    cancelled_by: booking.cancelled_by || null,
    clinic_reason: booking.clinic_reason || null,
    can_cancel: ['requested', 'booked'].includes(status) && Date.parse(booking.starts_at) > Date.now(),
    can_send_form: ['booked', 'no_show'].includes(status) && day === dayOf(Date.now()),
  };
}

/** The demo clinician can change these under "Your profile". */
function profileOf(doctor) {
  const { qualification, languages, photo } =
    (doctor.id === ME && demoPrescriptions.details()) || doctor;
  return { qualification, languages, photo: photo || '' };
}

/** Can the patient be shown? desk_id: a patient whom reception added, who has their own consent. */
const isShown = (booking, consent) => (booking.desk_id ? !booking.hidden : consent);

const byTime = (a, b) => a.starts_at.localeCompare(b.starts_at);
const toCall = (b) =>
  b.desk_id &&
  !b.hidden &&
  !b.told &&
  b.status === 'cancelled' &&
  b.cancelled_by === 'clinic' &&
  Date.parse(b.starts_at) > Date.now();

const comingUp = (state, id) =>
  state.bookings.filter(
    (b) =>
      b.doctor_id === id &&
      ['requested', 'booked'].includes(b.status) &&
      Date.parse(b.starts_at) > Date.now(),
  );

/** From today on. An earlier visit of today still counts, also after its form was sent. */
const upcomingOf = (state, deskId) =>
  state.bookings.filter(
    (b) =>
      (b.desk_id || null) === deskId &&
      ((b.status === 'booked' && dayOf(b.starts_at) >= dayOf(Date.now())) ||
        (b.status === 'requested' && Date.parse(b.starts_at) > Date.now())),
  );

export const demoAppointments = {
  /** For the admin page. */
  adminList() {
    const state = load();
    return state.doctors
      .filter((d) => !d.left)
      .map((d) => ({
        id: d.id,
        name: d.display_name,
        email: `${d.display_name.split(' ').at(-1).toLowerCase()}@example.test`,
        status: d.accepting ? 'taking' : 'not_taking',
        speciality: d.speciality,
        department: d.department,
        coming_up: comingUp(state, d.id).length,
      }));
  },

  removeDoctor(id) {
    if (id === ME) throw fail(409, 'The Demo clinician button uses this doctor. Try another one.');
    const state = load();
    const rows = comingUp(state, id);
    rows.forEach((b) =>
      Object.assign(b, {
        cancelled_by: b.status === 'requested' ? 'rejected' : 'clinic',
        status: 'cancelled',
        clinic_reason: 'This doctor has left the clinic. Please book another doctor.',
      }),
    );
    Object.assign(state.doctors.find((d) => d.id === id), { left: true, accepting: false });
    save(state);
    return { cancelled: rows.length };
  },

  /** Reception (online is false) also gets the doctors whom patients cannot book online. */
  doctors(online = true) {
    const state = load();
    const today = dayOf(Date.now());
    return state.doctors
      .filter((d) => (online ? d.accepting : !d.left))
      .map((d) => ({
        doctor_id: d.id,
        name: d.display_name,
        speciality: d.speciality,
        department: d.department,
        ...profileOf(d),
        weekdays: d.weekdays,
        start_time: d.start_time,
        end_time: d.end_time,
        break_start: d.break_start,
        break_end: d.break_end,
        minutes: d.slot_minutes,
        video: d.video,
        days: Array.from({ length: BOOKING_DAYS }, (_, n) => addDays(today, n)).map((day) => ({
          day,
          times: freeTimes(state, d, day, online),
        })),
      }));
  },

  mine(intakes) {
    const state = load();
    return state.bookings
      .filter((b) => !b.desk_id)
      .sort(byTime)
      .map((b) => patientView(state, b, intakes));
  },

  /** desk: how reception books, as { id, via, phone }. The id is empty for the demo patient. */
  book({ doctor_id, starts_at, reason, video = false }, patient, consent, intakes, desk = null) {
    const safety = checkSafetyLocal({ main_concern: reason });
    if (safety.escalate) return { booked: false, ...safety };
    if (!consent) throw fail(403, 'Consent is required. You can give it under Privacy & consent.');
    const state = load();
    const day = dayOf(starts_at);
    const deskId = desk?.id || null;
    const upcoming = upcomingOf(state, deskId);
    if (upcoming.some((b) => dayOf(b.starts_at) === day)) {
      throw fail(409, `${desk ? 'This patient already has' : 'You already have'} an appointment on this day. Cancel it first to change the time.`);
    }
    if (upcoming.length >= MAX_UPCOMING) {
      throw fail(409, `${desk ? 'A patient' : 'You'} can have ${MAX_UPCOMING} upcoming appointments at a time.`);
    }
    const doctor = state.doctors.find((d) => d.id === doctor_id);
    if (!doctor || !freeTimes(state, doctor, day, !desk).some((t) => t.starts_at === starts_at)) {
      throw fail(409, 'This time has just been taken. Please choose another one.');
    }
    if (video && !doctor.video) {
      throw fail(409, 'This doctor does not offer video visits. Please choose a visit at the clinic.');
    }
    if (video && deskId) throw fail(409, 'This patient has no account, so a video visit is not possible.');
    const booking = {
      id: `apt-${Date.now()}`,
      doctor_id,
      patient,
      starts_at,
      minutes: doctor.slot_minutes,
      reason,
      video,
      status: desk || doctor.auto_confirm ? 'booked' : 'requested',
      created_at: new Date().toISOString(),
      ...(desk && { desk_id: deskId, booked_via: desk.via, phone: desk.phone }),
    };
    state.bookings.push(booking);
    save(state);
    return { booked: true, appointment: patientView(state, booking, intakes) };
  },

  cancel(id, intakes) {
    const state = load();
    const booking = state.bookings.find((b) => b.id === id);
    if (!booking) throw fail(404, 'Not found.');
    if (!patientView(state, booking, intakes).can_cancel) {
      throw fail(409, 'This appointment can no longer be cancelled here. Please call the clinic.');
    }
    booking.status = 'cancelled';
    booking.cancelled_by = 'patient';
    save(state);
    return patientView(state, booking, intakes);
  },

  /** Coming appointments, each with the days on which it could be instead. */
  timesToMove(intakes) {
    const state = load();
    const today = dayOf(Date.now());
    const rows = this.mine(intakes).filter((row) => row.can_cancel);
    // Counted like in book(), also the visits that cannot be moved any more.
    const booked = upcomingOf(state, null);
    return rows.map((row) => {
      const doctor = state.doctors.find(
        (d) => d.id === state.bookings.find((b) => b.id === row.id).doctor_id,
      );
      const { id, day, time, status } = row;
      return {
        id, doctor: row.doctor, day, time, status,
        needs_answer: !doctor.auto_confirm,
        days: Array.from({ length: BOOKING_DAYS }, (_, n) => addDays(today, n))
          .filter((d) => !booked.some((other) => other.id !== id && dayOf(other.starts_at) === d))
          .map((d) => ({ day: d, times: freeTimes(state, doctor, d).map((t) => ({ ...t, day: d })) })),
      };
    });
  },

  /** The old time is only given up when the new one can be booked. */
  move(id, starts_at, consent, intakes) {
    const before = load();
    const old = before.bookings.find((b) => b.id === id && !b.desk_id);
    if (!old) throw fail(404, 'Not found.');
    if (!patientView(before, old, intakes).can_cancel) {
      throw fail(409, 'This appointment can no longer be changed here. Please call the clinic.');
    }
    this.cancel(id, intakes);
    try {
      const { doctor_id, patient, reason, video } = old;
      const reply = this.book({ doctor_id, starts_at, reason, video }, patient, consent, intakes);
      return reply.appointment;
    } catch (err) {
      save(before);
      throw err;
    }
  },

  /** For reception: the coming appointments of one patient without an account. */
  ofDeskPatient(deskId, intakes) {
    const state = load();
    return state.bookings
      .filter((b) => b.desk_id === deskId)
      .sort(byTime)
      .map((b) => patientView(state, b, intakes));
  },

  /** For reception: every doctor's appointments on one day, and the patients to call. */
  clinicDay(day, consent, myPhone, intakes) {
    const state = load();
    const today = dayOf(Date.now());
    const shownDay = day || today;
    const nameOf = (b) => state.doctors.find((d) => d.id === b.doctor_id).display_name;
    return {
      day: shownDay,
      today,
      missed: this.missed(consent, myPhone, intakes),
      appointments: state.bookings
        .filter((b) => b.status !== 'cancelled' && dayOf(b.starts_at) === shownDay)
        .sort(byTime)
        .map((b) => {
          const shown = isShown(b, consent);
          const { status } = progress(b, intakes);
          return {
            id: b.id,
            time: timeOf(b.starts_at),
            doctor: nameOf(b),
            patient: shown ? b.patient : null,
            phone: shown ? (b.desk_id ? b.phone : myPhone) : null,
            status,
            video: Boolean(b.video),
            booked_via: b.booked_via || null,
            can_cancel:
              ['requested', 'booked'].includes(status) && Date.parse(b.starts_at) > Date.now(),
          };
        }),
      to_call: state.bookings
        .filter(toCall)
        .sort(byTime)
        .map((b) => ({
          id: b.id,
          day: dayOf(b.starts_at),
          time: timeOf(b.starts_at),
          doctor: nameOf(b),
          patient: b.patient,
          phone: b.phone,
          clinic_reason: b.clinic_reason || null,
        })),
    };
  },

  /** For reception: the doctor pressed "Did not come", and the patient has not booked again. */
  missed(consent, myPhone, intakes) {
    const state = load();
    const from = Date.now() - 7 * 86400000;
    return state.bookings
      .filter((b) => isShown(b, consent) && !b.told && Date.parse(b.starts_at) >= from)
      .filter((b) => progress(b, intakes).status === 'no_show')
      .filter((b) => !state.bookings.some((other) =>
        (other.desk_id || null) === (b.desk_id || null) &&
        ['requested', 'booked'].includes(other.status) && Date.parse(other.starts_at) > Date.now()))
      .sort(byTime)
      .map((b) => ({
        kind: 'visit',
        id: b.id,
        day: dayOf(b.starts_at),
        time: timeOf(b.starts_at),
        doctor: state.doctors.find((d) => d.id === b.doctor_id).display_name,
        patient: b.patient,
        phone: b.desk_id ? b.phone : myPhone,
      }));
  },

  told(id) {
    const state = load();
    const booking = state.bookings.find((b) => b.id === id);
    if (booking) booking.told = true;
    save(state);
    return { id };
  },

  /** The patient took the consent back: coming bookings end, and earlier ones hide the name. */
  hideDeskPatient(deskId) {
    const state = load();
    const rows = state.bookings.filter((b) => b.desk_id === deskId);
    const coming = rows.filter((b) => b.status === 'booked' && Date.parse(b.starts_at) > Date.now());
    coming.forEach((b) => Object.assign(b, { status: 'cancelled', cancelled_by: 'patient' }));
    rows.forEach((b) => Object.assign(b, { hidden: true }));
    save(state);
    return { cancelled: coming.length };
  },

  showDeskPatient(deskId) {
    const state = load();
    state.bookings.filter((b) => b.desk_id === deskId).forEach((b) => Object.assign(b, { hidden: false }));
    save(state);
  },

  /** Every booking on any day that still needs an answer. */
  requests(consent) {
    return [...load().bookings]
      .filter(
        (b) =>
          b.doctor_id === ME && b.status === 'requested' && Date.parse(b.starts_at) > Date.now(),
      )
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map((b) => ({
        id: b.id,
        day: dayOf(b.starts_at),
        time: timeOf(b.starts_at),
        minutes: b.minutes,
        patient: isShown(b, consent) ? b.patient : null,
        reason: isShown(b, consent) ? b.reason : null,
        video: Boolean(b.video),
      }));
  },

  /** Booked patients on the other days, grouped by day. */
  comingUp(shownDay, consent, intakes) {
    const days = {};
    const today = dayOf(Date.now());
    [...load().bookings]
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .filter((b) => b.doctor_id === ME && progress(b, intakes).status === 'booked')
      .forEach((b) => {
        const day = dayOf(b.starts_at);
        if (day < today || day === shownDay) return;
        (days[day] ||= []).push({ time: timeOf(b.starts_at), patient: isShown(b, consent) ? b.patient : null });
      });
    return Object.entries(days).map(([day, booked]) => ({
      day,
      count: booked.length,
      first: booked.slice(0, 3),
    }));
  },

  schedule(day, consent, intakes) {
    const state = load();
    const today = dayOf(Date.now());
    const shownDay = day || today;
    const { id, days_off, qualification, languages, photo, ...hours } = state.doctors.find(
      (d) => d.id === ME,
    );
    return {
      day: shownDay,
      today,
      hours,
      day_off: days_off.includes(shownDay),
      coming_up: this.comingUp(shownDay, consent, intakes),
      requests: this.requests(consent),
      free: freeTimes(state, { ...hours, id, days_off }, shownDay).length,
      appointments: state.bookings
        .filter(
          (b) => b.doctor_id === ME && b.status !== 'cancelled' && dayOf(b.starts_at) === shownDay,
        )
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        .map((b) => {
          const { status, intake_id = null, token = null } = progress(b, intakes);
          return {
            id: b.id,
            time: timeOf(b.starts_at),
            minutes: b.minutes,
            started: Date.parse(b.starts_at) <= Date.now(),
            patient: isShown(b, consent) ? b.patient : null,
            reason: isShown(b, consent) ? b.reason : null,
            status,
            video: Boolean(b.video),
            can_join: isShown(b, consent) && videoOpen(b, status),
            in_room: isShown(b, consent) && demoVideo.inRoom(b.id),
            booked_via: b.booked_via || null,
            has_account: !b.desk_id,
            can_start: Boolean(
              b.desk_id && !b.hidden && shownDay === today && ['booked', 'no_show'].includes(status),
            ),
            intake_id: isShown(b, consent) ? intake_id : null,
            token: isShown(b, consent) ? token : null,
          };
        }),
    };
  },

  /** The booking of a patient without an account, if the visit can start now. */
  deskBooking(id, intakes) {
    const booking = load().bookings.find((b) => b.id === id && b.doctor_id === ME);
    if (!booking) throw fail(404, 'Not found.');
    if (!booking.desk_id) {
      throw fail(409, 'This patient has an account. Please ask them to send the health form.');
    }
    if (booking.hidden) {
      throw fail(409, 'The patient has withdrawn consent, so this visit cannot be started.');
    }
    if (!['booked', 'no_show'].includes(booking.status)) {
      throw fail(409, 'This appointment is closed. Press Undo first, or ask reception to book again.');
    }
    if (dayOf(booking.starts_at) !== dayOf(Date.now())) {
      throw fail(409, 'You can start this visit only on the day of the appointment.');
    }
    const { desk_id, patient, phone } = booking;
    return { desk_id, patient, phone, intake_id: formFor(booking, intakes)?.id || null };
  },

  /** What the video page shows. The room is closed for everybody else and at any other time. */
  videoRoom(id, consent, intakes) {
    const state = load();
    const booking = state.bookings.find((b) => b.id === id);
    if (!booking?.video) throw fail(404, 'Not found.');
    const { status, intake_id = null } = progress(booking, intakes);
    if (!consent || !videoOpen(booking, status)) {
      throw fail(409, 'The video room of this appointment is not open. It opens 15 minutes before the appointment and closes when the visit is done.');
    }
    return {
      doctor: state.doctors.find((d) => d.id === booking.doctor_id).display_name,
      patient: booking.patient,
      time: timeOf(booking.starts_at),
      reason: booking.reason,
      intake_id,
    };
  },

  saveHours(hours) {
    const state = load();
    Object.assign(state.doctors.find((d) => d.id === ME), hours);
    save(state);
    return hours;
  },

  setDayOff(day, off) {
    const state = load();
    const doctor = state.doctors.find((d) => d.id === ME);
    doctor.days_off = doctor.days_off.filter((d) => d !== day);
    if (off) doctor.days_off.push(day);
    save(state);
    return { day, day_off: off };
  },

  mark(id, step, intakes, reason) {
    const state = load();
    const booking = state.bookings.find((b) => b.id === id && b.doctor_id === ME);
    if (!booking) throw fail(404, 'Not found.');
    if (booking.status === 'cancelled') throw fail(409, 'This appointment was cancelled.');
    if (booking.status === 'requested') {
      if (!['accept', 'reject'].includes(step)) {
        throw fail(409, 'Accept or reject this booking first.');
      }
      if (step === 'accept' && Date.parse(booking.starts_at) <= Date.now()) {
        throw fail(409, 'The time of this request has passed.');
      }
      booking.status = step === 'accept' ? 'booked' : 'cancelled';
      if (step === 'reject') {
        booking.cancelled_by = 'rejected';
        booking.clinic_reason = reason || null;
      }
      save(state);
      return { id, status: booking.status };
    }
    if (progress(booking, intakes).intake_id) {
      throw fail(409, "This patient is already under Today's patients. Please use that page.");
    }
    if (step === 'no_show' && Date.parse(booking.starts_at) > Date.now()) {
      throw fail(409, 'This appointment has not started yet.');
    }
    booking.status = step === 'cancel' ? 'cancelled' : step;
    if (step === 'cancel') {
      booking.cancelled_by = 'clinic';
      booking.clinic_reason = reason || null;
    }
    save(state);
    return { id, status: booking.status };
  },

  /** Adds the booked time to the rows of Today's patients. */
  joinToday(rows, intakes) {
    const state = load();
    const booked = {};
    for (const b of state.bookings) {
      if (!['booked', 'no_show'].includes(b.status)) continue;
      const form = formFor(b, intakes);
      if (form) booked[form.id] = b;
    }
    const group = (p) => ({ done: 3, with_doctor: 1, waiting: p.urgent ? 0 : 2 })[p.status];
    return rows
      .map((row) => {
        const b = booked[row.intake_id];
        if (!b) return { ...row, waiting_since: row.submitted_at, appointment: null };
        const later = b.starts_at > row.submitted_at && !row.urgent;
        return {
          ...row,
          waiting_since: later ? b.starts_at : row.submitted_at,
          appointment: {
            starts_at: b.starts_at,
            time: timeOf(b.starts_at),
            doctor: state.doctors.find((d) => d.id === b.doctor_id).display_name,
            id: b.id,
            video: Boolean(b.video),
            in_room: demoVideo.inRoom(b.id),
            can_join: b.doctor_id === ME && videoOpen(b, row.status === 'waiting' ? 'form_sent' : row.status),
          },
        };
      })
      .sort((a, b) => group(a) - group(b) || a.waiting_since.localeCompare(b.waiting_since));
  },
};

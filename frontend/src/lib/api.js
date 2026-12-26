import { CONFIG } from './config.js';
import { expireSession, getStoredSession, refreshSession } from './auth.js';
import { demoStore } from './demoStore.js';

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
    if (!isLive()) return demoStore.listToday();
    return request('/review/today');
  },

  async patientBrief(intakeId) {
    if (!isLive()) return demoStore.getBrief(intakeId);
    return request(`/review/today/${encodeURIComponent(intakeId)}/brief`);
  },

  // step is call, done or waiting
  async movePatient(intakeId, step) {
    if (!isLive()) {
      return demoStore.movePatient(intakeId, step, getStoredSession()?.username);
    }
    return request(`/review/today/${encodeURIComponent(intakeId)}/${step}`, { method: 'POST' });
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

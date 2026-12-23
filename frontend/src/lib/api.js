import { CONFIG } from './config.js';
import { getStoredSession, refreshSession } from './auth.js';
import { demoStore } from './demoStore.js';

async function getValidSession() {
  let session = getStoredSession();
  if (
    session &&
    session.mode === 'live' &&
    session.expiresAt &&
    Date.now() >= session.expiresAt
  ) {
    session = await refreshSession();
  }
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
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.detail || data.message || msg;
    } catch {
      // ignore
    }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

function isLive() {
  const session = getStoredSession();
  return Boolean(session && session.mode === 'live' && session.token);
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

  async reviewedCount() {
    if (!isLive()) return demoStore.getAllReviewedCount();
    const history = await request('/review/history');
    return Array.isArray(history) ? history.length : 0;
  },

  async reviewDetail(draftId) {
    if (!isLive()) return demoStore.getReviewDetail(draftId);
    return request(`/review/drafts/${encodeURIComponent(draftId)}`);
  },

  async approveDraft(draftId, comment, editedContent) {
    if (!isLive()) {
      const s = getStoredSession();
      return demoStore.decideDraft(
        draftId,
        'approve',
        comment,
        editedContent,
        s ? s.username : 'clinician_demo',
      );
    }
    const payload = {};
    if (comment && comment.trim()) payload.comment = comment.trim();
    if (editedContent) payload.edited_content = editedContent;
    return request(`/review/drafts/${encodeURIComponent(draftId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async rejectDraft(draftId, comment) {
    if (!isLive()) {
      const s = getStoredSession();
      return demoStore.decideDraft(
        draftId,
        'reject',
        comment,
        null,
        s ? s.username : 'clinician_demo',
      );
    }
    return request(`/review/drafts/${encodeURIComponent(draftId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ comment: comment.trim() }),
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
          'File attached in demo mode. Switch to Live API for automatic PDF text extraction, or paste key lines below.',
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
    if (!res.ok) {
      let msg = `Upload failed (${res.status})`;
      try {
        const data = await res.json();
        msg = data.detail || data.message || msg;
      } catch {
        // ignore
      }
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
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
    if (!res.ok) {
      throw new Error(`Could not attach original file (${res.status})`);
    }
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

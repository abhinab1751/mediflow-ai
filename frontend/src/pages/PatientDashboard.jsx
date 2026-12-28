import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ClipboardList,
  FileText,
  FlaskConical,
  HeartPulse,
  Home,
  Info,
  Lock,
  MessageCircle,
  MessageSquare,
  Pill,
  Plus,
  ShieldCheck,
  Upload,
  UserRound,
} from 'lucide-react';
import { AssistantPanel } from '../components/AssistantPanel.jsx';
import { AppointmentsPanel } from '../components/AppointmentsPanel.jsx';
import { DashboardShell } from '../components/DashboardShell.jsx';
import { KnowledgePanel } from '../components/KnowledgePanel.jsx';
import { MyCheckups } from '../components/MyCheckups.jsx';
import { MyPrescriptions } from '../components/MyPrescriptions.jsx';
import { PatientProfile } from '../components/PatientProfile.jsx';
import { ReminderSettings } from '../components/ReminderSettings.jsx';
import { PatientSummary } from '../components/PatientSummary.jsx';
import { MyTests } from '../components/MyTests.jsx';
import { TestReminders } from '../components/TestReminders.jsx';
import { TodayReminders } from '../components/TodayReminders.jsx';
import { ReportSummaryCard } from '../components/ReportSummaryCard.jsx';
import { VisitLine } from '../components/VisitLine.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { LanguagePicker } from '../components/LanguagePicker.jsx';
import { HandoverStatus } from '../components/HandoverStatus.jsx';
import {
  PREGNANCY_OPTIONS,
  PREGNANCY_SIGNS,
  WARNING_LABEL,
  WARNING_SIGNS,
} from '../lib/safety.js';
import { languageCode, languageName } from '../lib/patientText.js';
import { pickedCheckup, pickedTime } from '../lib/pickedTime.js';
import { readingLanguage } from '../lib/readingLanguage.js';
import { isToDo, testNames } from '../lib/tests.js';
import { formatDate } from '../lib/utils.js';
import { RollButton } from '../components/RollButton.jsx';

export function PatientDashboard() {
  const { showToast } = useToast();
  const { session, rename } = useAuth();
  const [tab, setTab] = useState(() =>
    pickedTime.get() ? 'appointments' : pickedCheckup.get() ? 'checkups' : 'overview',
  );
  const [profile, setProfile] = useState(undefined); // undefined: loading, null: never saved
  const [lang, setLang] = useState(readingLanguage.get);
  const [intakes, setIntakes] = useState([]);
  const [consent, setConsent] = useState({ granted: true, notice_version: '2026-12-01' });

  // Detail state
  const [selected, setSelected] = useState(null);
  const [arrivedId, setArrivedId] = useState(null); // the urgent intake the hospital marked arrived
  const [workflow, setWorkflow] = useState(null);
  const [checking, setChecking] = useState(false);
  const [drafts, setDrafts] = useState([]);

  // New intake state
  const [age, setAge] = useState('');
  const [duration, setDuration] = useState('');
  const [concern, setConcern] = useState('');
  const [warningSigns, setWarningSigns] = useState([]);
  const [pregnancy, setPregnancy] = useState('');
  const visibleSigns = [
    ...WARNING_SIGNS,
    ...PREGNANCY_SIGNS.filter((s) => s.stages.includes(pregnancy)),
  ];
  const [safetyResult, setSafetyResult] = useState(null);

  // Appointments that are still to come, for the number in the menu
  const [testOrders, setTestOrders] = useState([]);
  const [bookedCount, setBookedCount] = useState(0);
  const countBooked = useCallback((rows) => {
    setBookedCount(rows.filter((r) => ['requested', 'booked', 'form_sent'].includes(r.status)).length);
  }, []);

  const [checkupCount, setCheckupCount] = useState(0);
  const countCheckups = useCallback((rows) => {
    setCheckupCount(rows.filter((r) => r.can_cancel).length);
  }, []);

  // Knowledge state
  const [kbResults, setKbResults] = useState(null);
  const [sourcesData, setSourcesData] = useState(null);

  // Reports state
  const [reports, setReports] = useState([]);
  const [docType, setDocType] = useState('lab_report');
  const [reportTitle, setReportTitle] = useState('');
  const [reportDate, setReportDate] = useState('');
  const [reportFilename, setReportFilename] = useState('');
  const [reportFile, setReportFile] = useState(null);
  const [reportFileNotice, setReportFileNotice] = useState('');
  const [reportImageUrl, setReportImageUrl] = useState('');
  const [reportText, setReportText] = useState('');
  const [reportPreview, setReportPreview] = useState(null);
  const [resultFor, setResultFor] = useState(null); // the test order that this report answers
  const [patientNote, setPatientNote] = useState('');
  const [analyzingReport, setAnalyzingReport] = useState(false);

  const showProfile = useCallback(
    (next) => {
      setProfile(next);
      if (!next) return;
      rename(next.full_name);
      setAge(String(next.age_years));
      setLang((before) => languageCode(next.language) || before);
    },
    [rename],
  );

  useEffect(() => {
    api.myProfile().then(showProfile).catch((err) => {
      showToast(err.message || 'Could not load your profile.', 'danger');
    });
  }, [showProfile, showToast]);

  const pickLanguage = async (code) => {
    const language = languageName(code);
    setLang(code);
    readingLanguage.set(language);
    if (!profile || !consent.granted) return;
    try {
      await api.saveLanguage(language);
      setProfile((p) => ({ ...p, language }));
    } catch (err) {
      showToast(`${err.message} Your choice lasts until you close this page.`, 'danger');
    }
  };

  const loadData = useCallback(async () => {
    try {
      const [list, cons, rpts] = await Promise.all([
        api.listIntakes(),
        api.getConsent(),
        api.listPatientReports().catch(() => []),
      ]);
      setIntakes(Array.isArray(list) ? list : []);
      if (cons) setConsent(cons);
      api.myAppointments().then(countBooked).catch(() => {});
      api.myCheckups().then(countCheckups).catch(() => {});
      api.myTestOrders().then(setTestOrders).catch(() => {});
      setReports(Array.isArray(rpts) ? rpts : []);
    } catch (err) {
      showToast(err.message || 'Could not load intakes.', 'danger');
    }
  }, [showToast, countBooked, countCheckups]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openDetail = async (intakeId) => {
    try {
      const [rec, wf, dr] = await Promise.all([
        api.getIntake(intakeId),
        api.getWorkflow(intakeId).catch(() => null),
        api.listDrafts(intakeId).catch(() => []),
      ]);
      setSelected(rec);
      setWorkflow(wf);
      setDrafts(Array.isArray(dr) ? dr : []);
      setTab('detail');
    } catch (err) {
      showToast(err.message || 'Could not load intake details.', 'danger');
    }
  };

  const handleNav = async (next) => {
    setTab(next);
    setSafetyResult(null);
    if (next === 'guides' && !sourcesData) {
      try {
        setSourcesData(await api.approvedSources());
      } catch (err) {
        showToast(err.message || 'Could not load approved sources.', 'danger');
      }
    }
  };

  const toggleWarning = (val) => {
    setWarningSigns((prev) =>
      prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val],
    );
  };

  const changePregnancy = (value) => {
    setPregnancy(value);
    // Untick signs that are no longer shown, so nothing hidden is sent.
    const hidden = PREGNANCY_SIGNS.filter((s) => !s.stages.includes(value)).map((s) => s.value);
    setWarningSigns((prev) => prev.filter((sign) => !hidden.includes(sign)));
  };

  const submitIntake = async (e) => {
    e.preventDefault();
    if (checking) return;
    const payload = {
      age_years: Number(age),
      duration_days: Number(duration),
      main_concern: concern.trim(),
      warning_signs: warningSigns,
      pregnancy_status: pregnancy || null,
    };
    if (payload.main_concern.length < 3) {
      showToast('Please enter at least 3 characters for main concern.', 'danger');
      return;
    }
    setSafetyResult(null);
    setChecking(true);
    try {
      const res = await api.checkIntake(payload);
      setSafetyResult(res);
      showToast(
        res.escalate ? 'Urgent safety guidance shown.' : 'Intake submitted for review.',
        res.escalate ? 'danger' : 'default',
      );
      if (!res.escalate) {
        setAge(profile ? String(profile.age_years) : '');
        setDuration('');
        setConcern('');
        setWarningSigns([]);
        setPregnancy('');
      }
      loadData();
    } catch (err) {
      showToast(err.message || 'Could not submit intake.', 'danger');
    } finally {
      setChecking(false);
    }
  };

  const toggleConsent = async () => {
    try {
      const next = await api.setConsent(!consent.granted);
      setConsent(next);
      showToast(next.granted ? 'Consent granted.' : 'Consent withdrawn.');
    } catch (err) {
      showToast(err.message || 'Could not update consent.', 'danger');
    }
  };

  const handleSearch = async (q) => {
    try {
      setKbResults(await api.searchKnowledge(q, 5));
    } catch (err) {
      showToast(err.message || 'Search failed.', 'danger');
    }
  };

  const handleReportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReportFile(file);
    setReportFilename(file.name);
    setReportFileNotice('');
    if (reportImageUrl) {
      URL.revokeObjectURL(reportImageUrl);
      setReportImageUrl('');
    }
    if (file.type.startsWith('image/')) {
      setReportImageUrl(URL.createObjectURL(file));
    }
    if (!reportTitle.trim()) {
      setReportTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '));
    }
    try {
      const result = await api.extractReportFile(file);
      if (result.extracted_text) {
        setReportText(result.extracted_text);
        showToast(`Extracted text from ${file.name}`);
      } else {
        showToast(`Attached ${file.name}`);
      }
      if (result.notice) setReportFileNotice(result.notice);
    } catch (err) {
      showToast(err.message || 'Could not process file. Paste the report text below.', 'danger');
    }
  };

  const handleAnalyzeReport = async (e) => {
    e.preventDefault();
    if (reportTitle.trim().length < 2 || reportText.trim().length < 10) {
      showToast('Please enter a title and at least 10 characters of report text.', 'danger');
      return;
    }
    setAnalyzingReport(true);
    try {
      const preview = await api.analyzeReport({
        document_type: docType,
        title: reportTitle.trim(),
        filename: reportFilename || null,
        report_date: reportDate || null,
        raw_text: reportText.trim(),
        order_id: resultFor?.id || null,
      });
      if (reportFile) {
        try {
          const saved = await api.uploadReportFile(preview.report_id, reportFile);
          if (saved) preview.has_file = saved.has_file;
        } catch (err) {
          showToast(`${err.message} The clinic will only see the text.`, 'danger');
        }
      }
      setReportPreview(preview);
      setPatientNote('');
      showToast('AI preview ready — please confirm before sending to the clinic.');
      loadData();
    } catch (err) {
      showToast(err.message || 'Could not analyze report.', 'danger');
    } finally {
      setAnalyzingReport(false);
    }
  };

  const sendResultFor = (order) => {
    setResultFor(order);
    setReportPreview(null);
    setDocType('lab_report');
    setReportTitle(testNames(order).slice(0, 160));
    // Nothing left over from another report may be sent as this result.
    setReportDate('');
    setReportFilename('');
    setReportFile(null);
    setReportFileNotice('');
    setReportImageUrl('');
    setReportText('');
    setTab('reports');
  };

  const handleConfirmReport = async () => {
    if (!reportPreview) return;
    try {
      await api.confirmReport(reportPreview.report_id, patientNote);
      showToast('Confirmed and sent to the clinic for review.');
      setReportPreview(null);
      setResultFor(null);
      setReportTitle('');
      setReportDate('');
      setReportFilename('');
      setReportFile(null);
      setReportFileNotice('');
      if (reportImageUrl) {
        URL.revokeObjectURL(reportImageUrl);
        setReportImageUrl('');
      }
      setReportText('');
      setPatientNote('');
      loadData();
    } catch (err) {
      showToast(err.message || 'Could not send report.', 'danger');
    }
  };

  const navItems = [
    { key: 'overview', label: 'Overview', icon: Home },
    { key: 'assistant', label: 'Write to the clinic', icon: MessageCircle },
    { key: 'appointments', label: 'Appointments', icon: CalendarDays, count: bookedCount },
    { key: 'checkups', label: 'Health check-ups', icon: HeartPulse, count: checkupCount },
    { key: 'intake', label: 'New intake', icon: Plus },
    { key: 'prescriptions', label: 'Prescriptions', icon: Pill },
    { key: 'tests', label: 'Tests', icon: FlaskConical, count: testOrders.filter(isToDo).length },
    { key: 'reports', label: 'Reports', icon: FileText, count: reports.length },
    { key: 'guides', label: 'Health guides', icon: BookOpen },
    { key: 'profile', label: 'Your profile', icon: UserRound },
    { key: 'privacy', label: 'Privacy & consent', icon: ShieldCheck },
  ];

  const titles = {
    overview: 'Overview',
    assistant: 'Write to the clinic',
    appointments: 'Appointments',
    checkups: 'Health check-ups',
    intake: 'New intake',
    detail: 'Intake details',
    prescriptions: 'Prescriptions',
    tests: 'Tests',
    reports: 'Reports & old prescriptions',
    guides: 'Health guides',
    profile: 'Your profile',
    privacy: 'Privacy & consent',
  };

  const arrived = Boolean(selected && (selected.visit?.arrived || arrivedId === selected.id));
  const workflowFailed = workflow?.status === 'failed' || workflow?.status === 'error';

  const reviewDone = workflow?.status === 'approved' || workflow?.status === 'rejected';

  const reviewedCount = intakes.filter(
    (i) => i.workflow_status === 'approved' || i.workflow_status === 'rejected',
  ).length;
  const escalatedCount = intakes.filter(
    (i) => i.escalated || i.workflow_status === 'urgent_stopped',
  ).length;

  return (
    <DashboardShell
      roleLabel="Patient"
      navItems={navItems}
      activeKey={tab === 'detail' ? 'overview' : tab}
      onNav={handleNav}
      title={titles[tab]}
      topbarAction={
        tab !== 'intake' ? (
          <RollButton
            type="button"
            onClick={() => handleNav('intake')}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-action px-3.5 text-[12.5px] font-medium text-action-ink transition hover:bg-action-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New intake</span>
          </RollButton>
        ) : (
          <RollButton
            type="button"
            onClick={() => handleNav('overview')}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink transition hover:bg-hover"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </RollButton>
        )
      }
    >
      {['overview', 'assistant', 'prescriptions', 'tests'].includes(tab) && (
        <LanguagePicker lang={lang} onPick={pickLanguage} />
      )}

      {tab === 'overview' && (
        <>
          {!consent.granted && (
            <div className="flex items-start gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong className="font-semibold">Your consent is not active.</strong> Urgent safety
                checks still work, but forms and your profile cannot be saved until you give consent
                under Privacy &amp; consent.
              </div>
            </div>
          )}

          {profile === null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-elevated px-4 py-3 text-[13px] text-ink">
              <span>
                <strong className="font-semibold">Complete your profile.</strong> Your doctor sees your
                allergies and medicines, and you type less next time.
              </span>
              <RollButton
                type="button"
                onClick={() => setTab('profile')}
                className="h-8 cursor-pointer rounded-lg bg-action px-3 text-[12.5px] font-medium text-action-ink transition hover:bg-action-hover"
              >
                Open your profile
              </RollButton>
            </div>
          )}

          <TodayReminders onOpen={setTab} lang={lang} />

          <TestReminders lang={lang} orders={testOrders} onOpen={() => setTab('tests')} />

          <PatientSummary onOpen={setTab} lang={lang} />

          <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-line bg-elevated sm:grid-cols-3">
            {[
              { label: 'Total intakes', value: intakes.length, sub: 'Sent to the clinic' },
              { label: 'Reviewed by clinician', value: reviewedCount, sub: 'Approved or returned' },
              { label: 'Urgent escalations', value: escalatedCount, sub: 'Stopped by safety rules' },
            ].map((k, idx) => (
              <div
                key={k.label}
                className={`px-6 py-5 ${
                  idx < 2 ? 'border-b border-line sm:border-b-0 sm:border-r' : ''
                }`}
              >
                <div className="text-[12px] font-medium text-ink-muted">{k.label}</div>
                <div className="mt-1.5 text-[28px] font-medium leading-none tracking-[-0.04em] tabular-nums text-ink">
                  {k.value}
                </div>
                <div className="mt-1.5 text-[12px] text-ink-secondary">{k.sub}</div>
              </div>
            ))}
          </div>

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                  Your intakes
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ink-muted">
                  Select one to see its progress and the clinic's reply.
                </p>
              </div>
              <RollButton
                type="button"
                onClick={loadData}
                className="h-8 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink transition hover:bg-hover"
              >
                Refresh
              </RollButton>
            </div>

            {intakes.length ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                      <th className="px-6 py-2.5">Main concern</th>
                      <th className="px-6 py-2.5">Status</th>
                      <th className="px-6 py-2.5">Submitted</th>
                      <th className="px-6 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {intakes.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => openDetail(item.id)}
                        className="cursor-pointer border-b border-line-subtle transition last:border-none hover:bg-hover"
                      >
                        <td className="px-6 py-4">
                          <div className="max-w-[340px] truncate text-[13.5px] font-medium text-ink">
                            {item.main_concern}
                          </div>
                          <div className="mt-0.5 text-[12px] tabular-nums text-ink-muted">
                            ID · {item.id.slice(0, 8)}
                          </div>
                          <VisitLine visit={item.visit} urgent={item.escalated} className="mt-1.5" />
                          {item.clinician_note && (
                            <div className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-ink">
                              <MessageSquare className="h-3.5 w-3.5" />
                              Note from your clinician
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <StatusBadge
                            status={item.workflow_status || (item.escalated ? 'urgent_stopped' : 'awaiting_review')}
                            escalated={item.escalated}
                          />
                        </td>
                        <td className="px-6 py-4 text-[13px] text-ink-secondary">
                          {formatDate(item.submitted_at)}
                        </td>
                        <td className="px-6 py-4 text-right text-ink-muted">
                          <ArrowRight className="ml-auto h-4 w-4" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5 px-6 py-12 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-canvas text-ink-muted">
                  <ClipboardList className="h-4 w-4" />
                </div>
                <h3 className="text-[15px] font-semibold text-ink">No intakes yet</h3>
                <p className="max-w-sm text-[13px] text-ink-secondary">
                  Tell the clinic what is wrong. We check for urgent warning signs first, then send it to a doctor.
                </p>
              </div>
            )}
          </section>
        </>
      )}

      {/* Always there, so that the chat is not lost when the patient looks at another page. */}
      <AssistantPanel
        active={tab === 'assistant'}
        lang={lang}
        consentGranted={consent.granted}
        onOpen={setTab}
        onChanged={loadData}
        onSendForm={(text) => {
          setConcern(text);
          handleNav('intake');
        }}
      />

      {tab === 'appointments' && (
        <AppointmentsPanel
          consentGranted={consent.granted}
          onChanged={countBooked}
          onSendForm={(reason) => {
            setConcern(reason);
            handleNav('intake');
          }}
        />
      )}

      {tab === 'prescriptions' && <MyPrescriptions lang={lang} />}

      {tab === 'intake' && (
        <div className="flex flex-col gap-5">
          <div className="flex items-start gap-3 rounded-xl border border-line bg-subtle px-4 py-3 text-[13px] text-ink-secondary">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
            <div>
              <strong className="font-semibold text-ink">Test version: use made-up details only.</strong> Do not enter
              names, phone numbers, email addresses, or home addresses. For emergencies, call{' '}
              <strong className="font-semibold text-ink">112</strong> immediately.
            </div>
          </div>

          {safetyResult && (
            <div
              role="alert"
              className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 text-[13px] ${
                safetyResult.escalate
                  ? 'border-danger-line bg-danger-soft text-danger'
                  : safetyResult.ai_check === 'unavailable'
                    ? 'border-warn-line bg-warn-soft text-warn'
                    : 'border-line bg-elevated text-ink'
              }`}
            >
              {safetyResult.escalate || safetyResult.ai_check === 'unavailable' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <strong className="font-semibold">
                  {safetyResult.escalate
                    ? 'Urgent safety flag detected'
                    : safetyResult.ai_check === 'unavailable'
                      ? 'Intake submitted, but the safety check is incomplete'
                      : 'Intake submitted. No warning signs were found'}
                </strong>
                <p className="mt-1 leading-relaxed">{safetyResult.message}</p>
                {safetyResult.flags?.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {safetyResult.flags.map((f) => (
                      <span
                        key={f}
                        className="rounded-full border border-danger-line bg-surface px-2.5 py-0.5 text-[11.5px] font-medium text-danger"
                      >
                        {WARNING_LABEL[f] || f}
                      </span>
                    ))}
                  </div>
                )}
                {!safetyResult.escalate && (
                  <RollButton
                    type="button"
                    onClick={() => handleNav('overview')}
                    className="mt-3 h-8 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink transition hover:bg-hover"
                  >
                    View my intakes
                  </RollButton>
                )}
              </div>
            </div>
          )}

          {safetyResult?.escalate && safetyResult.intake_id && (
            <HandoverStatus key={safetyResult.intake_id} intakeId={safetyResult.intake_id} />
          )}

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Submit structured intake
              </h2>
              <p className="mt-0.5 text-[12.5px] text-ink-muted">
                Your answers are checked for urgent warning signs, then sent to the clinic.
              </p>
            </div>
            <form onSubmit={submitIntake} className="flex flex-col gap-5 p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="age_years" className="text-[12.5px] font-medium text-ink">
                    Age (years)
                  </label>
                  <input
                    id="age_years"
                    type="number"
                    min={0}
                    max={120}
                    required
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="e.g. 32"
                    className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="duration_days" className="text-[12.5px] font-medium text-ink">
                    Duration (days)
                  </label>
                  <input
                    id="duration_days"
                    type="number"
                    min={0}
                    max={3650}
                    required
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    placeholder="e.g. 4"
                    className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="pregnancy_status" className="text-[12.5px] font-medium text-ink">
                  Is the patient pregnant, or did they give birth in the last 6 weeks?
                </label>
                <select
                  id="pregnancy_status"
                  value={pregnancy}
                  onChange={(e) => changePregnancy(e.target.value)}
                  className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition hover:border-line-strong focus:border-ink"
                >
                  {PREGNANCY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="main_concern" className="text-[12.5px] font-medium text-ink">
                    Main concern
                  </label>
                  <span className="text-[12px] tabular-nums text-ink-muted">
                    {concern.length} / 1000
                  </span>
                </div>
                <textarea
                  id="main_concern"
                  minLength={3}
                  maxLength={1000}
                  required
                  value={concern}
                  onChange={(e) => setConcern(e.target.value)}
                  placeholder="Describe the main symptom or concern concisely…"
                  className="min-h-[112px] resize-y rounded-lg border border-line bg-surface p-3 text-[13.5px] leading-relaxed text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[12.5px] font-medium text-ink">
                  Warning signs (check any that apply)
                </span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {visibleSigns.map((s) => {
                    const checked = warningSigns.includes(s.value);
                    return (
                      <label
                        key={s.value}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] transition ${
                          checked
                            ? 'border-danger-line bg-danger-soft font-medium text-danger'
                            : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleWarning(s.value)}
                          className="h-4 w-4 accent-[var(--danger)]"
                        />
                        <span>{s.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[12px] text-ink-muted">
                  Urgent warning signs are checked before any AI summary is written.
                </span>
                <RollButton
                  type="submit"
                  disabled={checking}
                  className="inline-flex h-10 cursor-pointer items-center rounded-full bg-action px-5 text-[13px] font-medium text-action-ink transition hover:bg-action-hover disabled:cursor-wait disabled:opacity-60"
                >
                  {checking ? 'Checking for warning signs…' : <>Run safety check &amp; submit</>}
                </RollButton>
              </div>
            </form>
          </section>
        </div>
      )}

      {tab === 'detail' && selected && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_1.05fr]">
          <div className="flex flex-col gap-5">
            {selected.escalated && (
              <HandoverStatus
                key={selected.id}
                intakeId={selected.id}
                onArrived={setArrivedId}
              />
            )}
            {(selected.clinician_note || reviewDone) && (
              <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
                <div className="border-b border-line px-6 py-4">
                  <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                    Note from your clinician
                  </h2>
                  {selected.clinician_note && (
                    <p className="mt-0.5 text-[12.5px] text-ink-muted">
                      {formatDate(selected.clinician_note.written_at)}
                    </p>
                  )}
                </div>
                <div className="p-6 text-[13.5px] leading-relaxed">
                  {selected.clinician_note ? (
                    <>
                      <p className="whitespace-pre-wrap break-words text-ink">
                        {selected.clinician_note.text}
                      </p>
                      <p className="mt-3 text-[12px] text-ink-muted">
                        If you feel worse or are worried, do not wait for a reply here. Call 112 or
                        see a doctor.
                      </p>
                    </>
                  ) : (
                    <p className="text-ink-secondary">
                      A clinician reviewed this intake and did not add a note.
                    </p>
                  )}
                </div>
              </section>
            )}

            <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
              <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                    Intake summary
                  </h2>
                  <p className="mt-0.5 text-[12px] tabular-nums text-ink-muted">
                    ID · {selected.id}
                  </p>
                </div>
                <StatusBadge
                  status={workflow?.status || selected.workflow_status}
                  escalated={selected.escalated}
                />
              </div>
              <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2.5 p-6 text-[13px]">
                <dt className="font-medium text-ink-muted">Main concern</dt>
                <dd className="text-ink">{selected.main_concern}</dd>
                {selected.visit && (
                  <>
                    <dt className="font-medium text-ink-muted">Today&apos;s visit</dt>
                    <dd>
                      <VisitLine
                        visit={{ ...selected.visit, arrived }}
                        urgent={selected.escalated}
                      />
                    </dd>
                  </>
                )}
                <dt className="font-medium text-ink-muted">Submitted</dt>
                <dd className="text-ink">{formatDate(selected.submitted_at)}</dd>
                {selected.age_years !== undefined && (
                  <>
                    <dt className="font-medium text-ink-muted">Age / Duration</dt>
                    <dd className="tabular-nums text-ink">
                      {selected.age_years} yrs · {selected.duration_days} day(s)
                    </dd>
                  </>
                )}
              </dl>
            </section>

            <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
              <div className="border-b border-line px-6 py-4">
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                  Draft summaries
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ink-muted">
                  AI-generated drafts require clinician review before finalization.
                </p>
              </div>
              <div className="p-6">
                {drafts.length ? (
                  <div className="flex flex-col gap-3">
                    {drafts.map((d) => (
                      <div key={d.draft_id} className="rounded-xl border border-line bg-canvas p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-semibold text-ink">
                            Draft v{d.version}
                          </span>
                          <StatusBadge status={d.review_status} />
                        </div>
                        <p className="mt-1.5 text-[13px] text-ink-secondary">{d.notice}</p>
                        <div className="mt-2 text-[12px] text-ink-muted">
                          Model: {d.model_id} · {formatDate(d.created_at)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-ink-secondary">
                    No AI draft was generated
                    {selected.escalated
                      ? ' because urgent warning signs stopped the automatic workflow.'
                      : ' yet.'}
                  </p>
                )}
              </div>
            </section>
          </div>

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Workflow status
              </h2>
              <p className="mt-0.5 text-[12.5px] text-ink-muted">
                {arrived
                  ? 'The hospital marked you as arrived. If you feel worse, tell the staff there at once.'
                  : workflow?.message || 'Tracking review progress.'}
              </p>
            </div>
            <div className="flex flex-col gap-4 p-6">
              {[
                {
                  dot: 'bg-success',
                  title: 'Intake received',
                  meta: formatDate(selected.submitted_at),
                },
                {
                  dot: selected.escalated ? 'bg-danger' : 'bg-success',
                  title: selected.escalated
                    ? 'Stopped by urgent safety rules'
                    : 'Safety check passed',
                  meta: selected.escalated
                    ? 'Urgent instructions were shown immediately.'
                    : 'Draft preparation started.',
                },
                ...(arrived
                  ? [
                      {
                        dot: 'bg-success',
                        title: 'Arrived at the hospital',
                        meta: 'Marked by the hospital staff.',
                      },
                    ]
                  : []),
                ...(!selected.escalated
                  ? [
                      {
                        dot:
                          workflow?.status === 'approved' || workflow?.status === 'rejected'
                            ? 'bg-success'
                            : workflowFailed
                              ? 'bg-danger'
                              : 'bg-ink ring-4 ring-line',
                        title: 'Clinician review',
                        meta:
                          workflow?.status === 'approved' || workflow?.status === 'rejected'
                            ? `Completed (${workflow.status}).`
                            : workflowFailed
                              ? 'Not sent: the summary could not be prepared.'
                              : 'Waiting for a clinician in the review queue.',
                      },
                    ]
                  : []),
              ].map((step) => (
                <div key={step.title} className="flex items-start gap-3">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${step.dot}`} />
                  <div>
                    <div className="text-[13.5px] font-medium text-ink">{step.title}</div>
                    <div className="mt-0.5 text-[12px] text-ink-muted">{step.meta}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'checkups' && (
        <MyCheckups consentGranted={consent.granted} onCount={countCheckups} />
      )}

      {tab === 'tests' && <MyTests lang={lang} onSendResult={sendResultFor} onCount={setTestOrders} />}

      {tab === 'reports' && (
        <div className="flex flex-col gap-5">
          {reportPreview ? (
            <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                    Confirm AI preview before sending to clinic
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-muted">
                    {reportPreview.title} · {reportPreview.document_type.replace('_', ' ')}
                  </p>
                </div>
                <StatusBadge status={reportPreview.status} />
              </div>

              <div className="flex flex-col gap-5 p-6">
                {reportPreview.safety?.escalate && (
                  <div
                    role="alert"
                    className="flex items-start gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] text-danger"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <strong className="font-semibold">Urgent wording detected in report.</strong>
                      <p className="mt-1">{reportPreview.safety.message}</p>
                    </div>
                  </div>
                )}

                <ReportSummaryCard report={reportPreview} heading="Extracted summary preview" />

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="patient-note" className="text-[12.5px] font-medium text-ink">
                    Optional note for the clinician
                  </label>
                  <textarea
                    id="patient-note"
                    value={patientNote}
                    onChange={(e) => setPatientNote(e.target.value)}
                    placeholder="Add anything that helps explain this document…"
                    className="min-h-[72px] resize-y rounded-lg border border-line bg-surface p-3 text-[13px] text-ink outline-none transition placeholder:text-ink-muted focus:border-ink"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <RollButton
                    type="button"
                    onClick={() => setReportPreview(null)}
                    className="h-9.5 cursor-pointer rounded-lg border border-line bg-elevated px-4 text-[13px] font-medium text-ink transition hover:bg-hover"
                  >
                    Edit text
                  </RollButton>
                  <RollButton
                    type="button"
                    onClick={handleConfirmReport}
                    className="inline-flex h-9.5 cursor-pointer items-center gap-1.5 rounded-full bg-action px-5 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
                  >
                    <Check className="h-4 w-4" />
                    <span>Confirm &amp; send to clinic</span>
                  </RollButton>
                </div>
              </div>
            </section>
          ) : (
            <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
              <div className="border-b border-line px-6 py-4">
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                  Add prescription or medical report
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ink-muted">
                  AI prepares a confirmation summary for you first. Nothing is sent to the clinic
                  until you confirm. Use made-up details only.
                </p>
              </div>
              <form onSubmit={handleAnalyzeReport} className="flex flex-col gap-4 p-6">
                {resultFor && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-subtle px-4 py-3 text-[13px] text-ink">
                    <span className="min-w-0 break-words">
                      This is the result of <strong className="font-semibold">{testNames(resultFor)}</strong>, ordered by{' '}
                      {resultFor.doctor.full_name}.
                    </span>
                    <button
                      type="button"
                      onClick={() => setResultFor(null)}
                      className="cursor-pointer font-medium underline"
                    >
                      No, another report
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="doc_type" className="text-[12.5px] font-medium text-ink">
                      Document type
                    </label>
                    <select
                      id="doc_type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                      className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none focus:border-ink"
                    >
                      <option value="lab_report">Lab report</option>
                      <option value="prescription">Prescription</option>
                      <option value="imaging_report">Imaging report</option>
                      <option value="discharge_summary">Discharge summary</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="report_title" className="text-[12.5px] font-medium text-ink">
                      Title
                    </label>
                    <input
                      id="report_title"
                      type="text"
                      required
                      value={reportTitle}
                      onChange={(e) => setReportTitle(e.target.value)}
                      placeholder="e.g. Blood panel summary"
                      className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none placeholder:text-ink-muted focus:border-ink"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="report_date" className="text-[12.5px] font-medium text-ink">
                      Report date (optional)
                    </label>
                    <input
                      id="report_date"
                      type="date"
                      value={reportDate}
                      onChange={(e) => setReportDate(e.target.value)}
                      className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none focus:border-ink"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-canvas px-4 py-5 text-center text-[13px] text-ink-secondary transition hover:border-ink hover:text-ink">
                  <div className="flex items-center gap-2 font-medium text-ink">
                    <Upload className="h-4 w-4" />
                    <span>
                      {reportFilename
                        ? `Attached: ${reportFilename}`
                        : 'Upload PDF, image, or text report'}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-ink-muted">
                    Supports .pdf, .png, .jpg, .webp, .txt, .md, .csv, .json (max 5 MB)
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.json,application/pdf,image/*,text/*"
                    onChange={handleReportFile}
                    className="sr-only"
                  />
                </label>

                {reportImageUrl && (
                  <div className="overflow-hidden rounded-xl border border-line bg-canvas p-2">
                    <img
                      src={reportImageUrl}
                      alt="Uploaded prescription or report preview"
                      className="max-h-56 w-full rounded-lg object-contain"
                    />
                  </div>
                )}

                {reportFileNotice && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-2.5 text-[12.5px] text-warn">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{reportFileNotice}</span>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="report_text" className="text-[12.5px] font-medium text-ink">
                    Report or prescription text
                  </label>
                  <textarea
                    id="report_text"
                    required
                    minLength={10}
                    maxLength={12000}
                    value={reportText}
                    onChange={(e) => setReportText(e.target.value)}
                    placeholder={`Paste made-up findings or prescription lines, e.g.:\nHemoglobin: 10.8 g/dL (Low)\nVitamin D: 18 ng/mL (Low)\nParacetamol 500 mg twice daily for 3 days`}
                    className="min-h-[132px] resize-y rounded-lg border border-line bg-surface p-3 text-[13.5px] leading-relaxed text-ink outline-none placeholder:text-ink-muted focus:border-ink"
                  />
                </div>

                <div className="flex items-center justify-end">
                  <RollButton
                    type="submit"
                    disabled={analyzingReport}
                    className="inline-flex h-10 cursor-pointer items-center rounded-full bg-action px-5 text-[13px] font-medium text-action-ink transition hover:bg-action-hover disabled:opacity-50"
                  >
                    {analyzingReport ? 'Analyzing…' : 'Analyze & preview'}
                  </RollButton>
                </div>
              </form>
            </section>
          )}

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Your uploaded reports
              </h2>
            </div>
            {reports.length ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                      <th className="px-6 py-2.5">Report</th>
                      <th className="px-6 py-2.5">Status</th>
                      <th className="px-6 py-2.5">Clinician note</th>
                      <th className="px-6 py-2.5">Added</th>
                      <th className="px-6 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((r) => (
                      <tr key={r.report_id} className="border-b border-line-subtle last:border-none">
                        <td className="px-6 py-3.5">
                          <div className="text-[13.5px] font-medium text-ink">{r.title}</div>
                          <div className="text-[12px] capitalize text-ink-muted">
                            {r.document_type.replace('_', ' ')}
                          </div>
                        </td>
                        <td className="px-6 py-3.5">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="max-w-[240px] truncate px-6 py-3.5 text-[13px] text-ink-secondary">
                          {r.clinician_comment || '—'}
                        </td>
                        <td className="px-6 py-3.5 text-[13px] text-ink-secondary">
                          {formatDate(r.created_at)}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          {r.status === 'pending_confirmation' && (
                            <RollButton
                              type="button"
                              onClick={() => setReportPreview(r)}
                              className="h-8 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-[12px] font-medium text-ink transition hover:bg-hover"
                            >
                              Confirm
                            </RollButton>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-6 py-10 text-center text-[13px] text-ink-secondary">
                No reports uploaded yet.
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'guides' && (
        <KnowledgePanel results={kbResults} sourcesData={sourcesData} onSearch={handleSearch} />
      )}

      {tab === 'profile' && profile !== undefined && (
        <PatientProfile
          profile={profile}
          name={session?.name}
          lang={lang}
          consentGranted={consent.granted}
          onSaved={showProfile}
          onOpenConsent={() => setTab('privacy')}
        />
      )}
      {tab === 'profile' && <ReminderSettings consentGranted={consent.granted} />}

      {tab === 'privacy' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-elevated px-6 py-5">
            <div>
              <h3 className="text-[14px] font-semibold text-ink">
                Processing consent · Notice v{consent.notice_version}
              </h3>
              <p className="mt-0.5 text-[12.5px] text-ink-secondary">
                {consent.granted
                  ? 'Consent is currently granted. Non-urgent intakes can be saved and prepared for clinician review.'
                  : 'Consent is withdrawn. New non-urgent intakes cannot be saved or reviewed.'}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <StatusBadge status={consent.granted ? 'approved' : 'awaiting_review'} />
              <RollButton
                type="button"
                onClick={toggleConsent}
                className={`h-8 cursor-pointer rounded-lg border px-3 text-[12.5px] font-medium transition ${
                  consent.granted
                    ? 'border-danger-line bg-danger-soft text-danger hover:opacity-90'
                    : 'border-action bg-action text-action-ink hover:bg-action-hover'
                }`}
              >
                {consent.granted ? 'Withdraw consent' : 'Grant consent'}
              </RollButton>
            </div>
          </div>

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Data minimization rules
              </h2>
            </div>
            <ul className="flex flex-col gap-3 p-6 text-[13.5px] text-ink-secondary">
              <li className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-ink" />
                Intakes only accept age, duration, main concern, and configured warning signs.
              </li>
              <li className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 shrink-0 text-ink" />
                Your name, phone, address and health details are kept only in your profile. Doctors see
                it while your consent is active. Reception sees only your name and phone number, to
                book for you. No AI reads it.
              </li>
              <li className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 shrink-0 text-ink" />
                Reminder emails never say what they are about. You can turn them off under Your profile.
              </li>
              <li className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-ink" />
                Urgent warning signs are checked first, so an alert never has to wait for a doctor or for consent.
              </li>
            </ul>
          </section>
        </div>
      )}
    </DashboardShell>
  );
}

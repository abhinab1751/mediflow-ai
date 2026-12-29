import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  Info,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { PageShell } from '../components/PageShell.jsx';
import { KnowledgePanel } from '../components/KnowledgePanel.jsx';
import { ReportSummaryCard } from '../components/ReportSummaryCard.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { ConcernsPanel } from '../components/ConcernsPanel.jsx';
import { DoctorProfile } from '../components/DoctorProfile.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { HandoverPanel } from '../components/HandoverPanel.jsx';
import { PatientBrief } from '../components/PatientBrief.jsx';
import { PrescriptionPanel } from '../components/PrescriptionPanel.jsx';
import { ClinicCheckups, useClinicCheckups } from '../components/ClinicCheckups.jsx';
import { SchedulePanel } from '../components/SchedulePanel.jsx';
import { StayPage } from '../components/StayPage.jsx';
import { StaysPanel } from '../components/StaysPanel.jsx';
import { StuckPanel } from '../components/StuckPanel.jsx';
import { TestOrderPanel } from '../components/TestOrderPanel.jsx';
import { TestsPanel } from '../components/TestsPanel.jsx';
import { TodayPanel } from '../components/TodayPanel.jsx';
import { VideoVisit } from '../components/VideoVisit.jsx';
import { useBookedCounts } from '../lib/bookedCounts.js';
import { useConcerns } from '../lib/concerns.js';
import { EMPTY_NOTES } from '../lib/doctorNotes.js';
import { useStays } from '../lib/stays.js';
import { useStuck } from '../lib/stuck.js';
import { useTestOrders } from '../lib/testOrders.js';
import { useTodaysPatients } from '../lib/today.js';
import { PREGNANCY_LABEL, WARNING_LABEL } from '../lib/safety.js';
import { formatDate } from '../lib/utils.js';
import { RollButton } from '../components/RollButton.jsx';

const ASIDE_BUTTON =
  'inline-flex h-10.5 cursor-pointer items-center gap-2 rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover';
const URGENT_LINE =
  'print:hidden flex w-full cursor-pointer items-center gap-3 rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-left text-[15px] font-medium text-danger';
const SOURCES_ENUM = ['age_years', 'main_concern', 'duration_days', 'warning_signs'];

export function ClinicianDashboard() {
  const { showToast } = useToast();
  const { rename } = useAuth();
  const [tab, setTab] = useState('today'); // today | schedule | brief | prescription | order | tests | queue | escalated | reports | report_detail | review | history | knowledge
  const [queue, setQueue] = useState([]);
  const [escalatedRows, setEscalatedRows] = useState([]);
  const [reportRows, setReportRows] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [selectedReportFile, setSelectedReportFile] = useState(null); // { url, contentType }
  const [reportFrom, setReportFrom] = useState('reports'); // where "Back" goes: reports | tests | order
  const [reportComment, setReportComment] = useState('');
  const [historyRows, setHistoryRows] = useState([]);
  // Which lists have arrived, and which could not be refreshed. An urgent list that did not load
  // must never look like an empty one.
  const [loadedLists, setLoadedLists] = useState({});
  const [failedLists, setFailedLists] = useState({});
  const [filterText, setFilterText] = useState('');
  const today = useTodaysPatients();
  const { reload: reloadToday } = today;
  const booked = useBookedCounts();
  const testOrders = useTestOrders();
  const checkups = useClinicCheckups();
  const concerns = useConcerns();
  const stuck = useStuck();
  const stays = useStays();
  const [stayId, setStayId] = useState(null); // the hospital stay that is open
  const typedPapers = useRef({}); // unsigned discharge papers by stay, kept while the doctor looks elsewhere
  const [reviewFrom, setReviewFrom] = useState('queue'); // where "Back" goes: queue | brief
  const [video, setVideo] = useState(null);
  const [briefId, setBriefId] = useState(null); // the health form whose notes are shown
  const [briefFrom, setBriefFrom] = useState('today'); // where the brief was opened: today | schedule | concerns | stay

  const [notes, setNotes] = useState(EMPTY_NOTES); // the doctor's short notes for this patient, never saved

  // Draft review state
  const [detail, setDetail] = useState(null);
  const [editedSummary, setEditedSummary] = useState('');
  const [editedPoints, setEditedPoints] = useState([]);
  const [editedUncertainties, setEditedUncertainties] = useState('');
  const [reviewComment, setReviewComment] = useState(''); // internal, only clinicians see it
  const [patientNote, setPatientNote] = useState(''); // shown to the patient

  // Knowledge state
  const [kbResults, setKbResults] = useState(null);
  const [sourcesData, setSourcesData] = useState(null);

  const loadQueue = useCallback(async () => {
    const load = async (name, request, show) => {
      try {
        const rows = await request();
        show(Array.isArray(rows) ? rows : []);
        setLoadedLists((lists) => ({ ...lists, [name]: true }));
        setFailedLists((lists) => ({ ...lists, [name]: false }));
      } catch {
        setFailedLists((lists) => ({ ...lists, [name]: true }));
      }
    };
    await Promise.all([
      load('queue', api.reviewQueue, setQueue),
      load('history', api.reviewHistory, setHistoryRows),
      load('escalated', api.reviewEscalated, setEscalatedRows),
      load('reports', api.listClinicReports, setReportRows),
    ]);
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    api.myDetails().then((details) => rename(details?.full_name)).catch(() => {});
  }, [rename]);

  // Another page must not open in the middle.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  const openReview = async (draftId, from = 'queue') => {
    try {
      const d = await api.reviewDetail(draftId);
      setDetail(d);
      const base = d.draft.final_content || d.draft.content || {
        summary: '',
        points: [],
        uncertainties: [],
      };
      setEditedSummary(base.summary || '');
      setEditedPoints((base.points || []).map((p) => ({ statement: p.statement, source: p.source })));
      setEditedUncertainties((base.uncertainties || []).join('\n'));
      setReviewComment('');
      setPatientNote('');
      setReviewFrom(from);
      setTab('review');
    } catch (err) {
      showToast(err.message || 'Could not open draft.', 'danger');
    }
  };

  const handleNav = async (next) => {
    setTab(next);
    if (next === 'today') today.reload();
    booked.reload();
    if (next === 'tests') testOrders.reload();
    if (next === 'concerns') concerns.reload();
    if (next === 'stuck') stuck.reload();
    if (next === 'stays') stays.reload();
    if (next === 'checkups') checkups.reload();
    if (next === 'today' || next === 'queue' || next === 'history' || next === 'escalated' || next === 'reports') {
      loadQueue();
    }
    if (next === 'knowledge' && !sourcesData?.sources) {
      try {
        setSourcesData(await api.approvedSources());
      } catch {
        setSourcesData({ failed: true });
      }
    }
  };

  useEffect(() => {
    return () => {
      if (selectedReportFile?.url) URL.revokeObjectURL(selectedReportFile.url);
    };
  }, [selectedReportFile]);

  const openReportDetail = async (row, from = 'reports') => {
    setReportFrom(from);
    if (selectedReportFile?.url) URL.revokeObjectURL(selectedReportFile.url);
    setSelectedReportFile(null);
    setSelectedReport(row);
    setReportComment(row.clinician_comment || '');
    setTab('report_detail');
    if (row.has_file) {
      try {
        const blob = await api.fetchReportFileBlob(row.report_id);
        setSelectedReportFile(blob);
      } catch (err) {
        showToast(err.message || 'Could not load attached file.', 'danger');
      }
    }
  };

  const openResult = async (reportId, from) => {
    try {
      const rows = await api.listClinicReports();
      const row = rows.find((r) => r.report_id === reportId);
      if (!row) throw new Error('This result can no longer be opened.');
      openReportDetail(row, from);
    } catch (err) {
      showToast(err.message || 'Could not open this result.', 'danger');
    }
  };

  const handleDecideReport = async (status) => {
    if (!selectedReport) return;
    if (status === 'needs_clarification' && reportComment.trim().length < 3) {
      showToast('Add a brief comment explaining what needs clarification.', 'danger');
      return;
    }
    try {
      const updated = await api.decideReport(selectedReport.report_id, status, reportComment);
      setSelectedReport(updated);
      showToast(
        status === 'reviewed' ? 'Report marked as reviewed.' : 'Requested clarification from patient.',
      );
      loadQueue();
      testOrders.reload();
    } catch (err) {
      showToast(err.message || 'Could not update report.', 'danger');
    }
  };

  const lastReview = detail?.history?.at(-1);

  const hasEdits = useMemo(() => {
    const orig = detail?.draft?.content;
    if (!orig) return false;
    const currPoints = editedPoints.filter((p) => p.statement.trim());
    const currUnc = editedUncertainties
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    return (
      editedSummary.trim() !== (orig.summary || '').trim() ||
      JSON.stringify(currPoints) !== JSON.stringify(orig.points || []) ||
      JSON.stringify(currUnc) !== JSON.stringify(orig.uncertainties || [])
    );
  }, [detail, editedSummary, editedPoints, editedUncertainties]);

  const filteredQueue = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return queue;
    return queue.filter(
      (row) =>
        row.main_concern_preview.toLowerCase().includes(q) ||
        String(row.age_years).includes(q) ||
        row.draft_id.toLowerCase().includes(q),
    );
  }, [queue, filterText]);

  const approveDraft = async () => {
    if (!detail) return;
    const edited = hasEdits
      ? {
          summary: editedSummary.trim(),
          points: editedPoints
            .map((p) => ({ statement: p.statement.trim(), source: p.source }))
            .filter((p) => p.statement.length > 0),
          uncertainties: editedUncertainties
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 6),
        }
      : null;

    if (edited && (!edited.summary || edited.points.length === 0)) {
      showToast('Summary and at least one point are required.', 'danger');
      return;
    }

    try {
      await api.approveDraft(detail.draft.draft_id, reviewComment, edited, patientNote);
      showToast(edited ? 'Summary approved with edits.' : 'Summary approved.');
      setTab(reviewFrom);
      loadQueue();
    } catch (err) {
      showToast(err.message || 'Could not approve draft.', 'danger');
    }
  };

  const rejectDraft = async () => {
    if (!detail) return;
    if (reviewComment.trim().length < 3) {
      showToast('Please enter the reason in the internal comment (at least 3 characters).', 'danger');
      return;
    }
    try {
      await api.rejectDraft(detail.draft.draft_id, reviewComment, patientNote);
      showToast('Summary rejected.');
      setTab(reviewFrom);
      loadQueue();
    } catch (err) {
      showToast(err.message || 'Could not reject draft.', 'danger');
    }
  };

  const handleSearch = async (q) => {
    try {
      setKbResults(await api.searchKnowledge(q, 5));
    } catch (err) {
      showToast(err.message || 'Search failed.', 'danger');
    }
  };

  const openBrief = (intakeId, from) => {
    if (intakeId !== briefId) setNotes(EMPTY_NOTES);
    setBriefId(intakeId);
    setBriefFrom(from);
    setTab('brief');
  };

  // The video visit that is open: { id, name, time, reason, intake_id, from }. It goes on in a small
  // window while the doctor reads the notes or writes a prescription.
  const openVideo = (next) => {
    if (video?.id !== next.id) setVideo(next);
    setTab('video');
  };
  const closeVideo = () => {
    setVideo(null);
    if (tab === 'video') handleNav(video.from);
  };
  // The health form can come in during the call.
  const videoIntake =
    video && (today.patients.find((p) => p.appointment?.id === video.id)?.intake_id || video.intake_id);
  const inCallWith = video?.joined ? videoIntake : null;
  useEffect(() => {
    if (!inCallWith) return;
    // Already talking to the doctor, so this patient must not stand under "Waiting". Another doctor
    // may have called first, and then nothing changes.
    api.movePatient(inCallWith, 'call').catch(() => {}).finally(reloadToday);
  }, [inCallWith, reloadToday]);

  const pendingReportsCount = reportRows.filter((r) => r.status === 'submitted_for_review').length;

  // Someone else than the patient whose brief is open.
  const urgentWaiting = today.patients.filter(
    (p) => p.urgent && p.status === 'waiting' && !(['brief', 'prescription', 'order'].includes(tab) && p.intake_id === briefId),
  ).length;

  const waiting = today.patients.filter((p) => p.status !== 'done').length;
  const toCheck = [
    { key: 'schedule', label: 'Bookings to answer', icon: 'calendar', count: booked.requests },
    { key: 'tests', label: 'Test results to read', icon: 'tube', count: testOrders.toRead },
    { key: 'queue', label: 'AI summaries to review', icon: 'sparkle', count: queue.length },
    { key: 'reports', label: 'Reports to read', icon: 'document', count: pendingReportsCount },
  ];
  const menu = [
    {
      items: [
        { key: 'today', label: "Today's patients", icon: 'people', count: waiting, large: true },
        { key: 'concerns', label: 'Patient messages', icon: 'message', count: concerns.unread, large: true },
        { key: 'stays', label: 'Hospital patients', icon: 'bed', count: stays.here, large: true },
        { key: 'stuck', label: "What's stuck", icon: 'checklist', count: stuck.mine, large: true },
      ],
    },
    {
      title: 'To check',
      items: [
        { key: 'tests', label: 'Test results', icon: 'tube', count: testOrders.toRead },
        { key: 'queue', label: 'AI summaries', icon: 'sparkle', count: queue.length },
        { key: 'reports', label: 'Reports', icon: 'document', count: pendingReportsCount },
      ],
    },
    {
      title: 'Your days',
      items: [
        { key: 'schedule', label: 'Appointments', icon: 'calendar', count: booked.requests },
        { key: 'checkups', label: 'Health check-ups', icon: 'cardiology', count: checkups.booked },
      ],
    },
    {
      title: 'Look up',
      items: [
        { key: 'escalated', label: 'Urgent cases', icon: 'alert', count: escalatedRows.length },
        { key: 'history', label: 'Review history', icon: 'clock' },
        { key: 'knowledge', label: 'Knowledge library', icon: 'book' },
        { key: 'profile', label: 'Your profile', icon: 'person' },
      ],
    },
  ];

  const titles = {
    today: "Today's patients",
    concerns: 'Patient messages',
    stuck: "What's stuck",
    stays: 'Hospital patients',
    stay: 'Hospital stay',
    schedule: 'Your appointments',
    video: 'Video visit',
    checkups: 'Health check-ups',
    brief: 'Patient notes',
    prescription: 'Prescription',
    order: 'Order tests',
    tests: 'Test results',
    queue: 'AI summaries',
    reports: 'Patient reports',
    report_detail: 'Report summary',
    escalated: 'Urgent cases',
    review: 'Summary review',
    history: 'Review history',
    knowledge: 'Knowledge library',
    profile: 'Your profile',
  };

  // The page that a patient's notes, a summary or a report was opened from.
  const back = {
    prescription: ['brief', 'Back to the notes'],
    order: ['brief', 'Back to the notes'],
    stay: ['stays', 'Back to hospital patients'],
    video: [video?.from, video?.from === 'schedule' ? 'Back to appointments' : "Back to today's patients"],
    review: [reviewFrom, reviewFrom === 'brief' ? 'Back to the notes' : 'Back to summaries'],
    brief: [
      briefFrom,
      { schedule: 'Back to appointments', concerns: 'Back to messages', stay: 'Back to the hospital stay' }[briefFrom] || "Back to today's patients",
    ],
    report_detail: [
      reportFrom,
      { reports: 'Back to reports', order: 'Back to the order' }[reportFrom] || 'Back to test results',
    ],
  }[tab];
  // The other pages refresh themselves.
  const canRefresh = ['tests', 'queue', 'reports', 'checkups', 'escalated', 'history'].includes(tab);

  return (
    <PageShell
      menu={menu}
      activeKey={
        ['brief', 'prescription', 'order'].includes(tab) || (tab === 'review' && reviewFrom === 'brief')
          ? { stay: 'stays' }[briefFrom] || briefFrom
          : tab === 'stay' ? 'stays'
          : tab === 'video' ? video?.from
          : tab === 'review' ? 'queue' : tab === 'report_detail' ? (reportFrom === 'reports' ? 'reports' : 'tests') : tab
      }
      onNav={handleNav}
      action={
        tab === 'concerns'
          ? { shortLabel: waiting ? `Patients ${waiting}` : 'Patients', onClick: () => handleNav('today') }
          : { shortLabel: concerns.unread ? `Messages ${concerns.unread}` : 'Messages', onClick: () => handleNav('concerns') }
      }
      title={titles[tab]}
      aside={
        back ? (
          <RollButton type="button" onClick={() => handleNav(back[0])} className={ASIDE_BUTTON}>
            <ArrowLeft className="h-4 w-4" />
            {back[1]}
          </RollButton>
        ) : canRefresh ? (
          <RollButton
            type="button"
            onClick={() => {
              loadQueue();
              testOrders.reload();
              checkups.reload();
            }}
            className={ASIDE_BUTTON}
          >
            Refresh
          </RollButton>
        ) : tab === 'today' ? (
          <p className="pb-1.5 text-[16px] text-ink-secondary">
            {new Date().toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}
          </p>
        ) : null
      }
    >
      {tab !== 'today' && urgentWaiting > 0 && (
        <button
          type="button"
          onClick={() => handleNav('today')}
          className={URGENT_LINE}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {urgentWaiting === 1
              ? '1 urgent patient is waiting.'
              : `${urgentWaiting} urgent patients are waiting.`}{' '}
            Show today&apos;s patients
          </span>
        </button>
      )}

      {tab !== 'concerns' && concerns.urgent > 0 && (
        <button
          type="button"
          onClick={() => handleNav('concerns')}
          className={`${URGENT_LINE} ${tab === 'today' ? 'xl:hidden' : ''}`} // a wide page shows the message itself
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {concerns.urgent === 1
              ? '1 urgent message from a patient was not read yet.'
              : `${concerns.urgent} urgent messages from patients were not read yet.`}{' '}
            Show patient messages
          </span>
        </button>
      )}

      {tab === 'concerns' && (
        <ConcernsPanel concerns={concerns} onOpenBrief={(intakeId) => openBrief(intakeId, 'concerns')} />
      )}

      {video && (
        <VideoVisit
          key={video.id}
          visit={video}
          side="doctor"
          mini={tab !== 'video'}
          onExpand={() => setTab('video')}
          onClose={closeVideo}
          onJoined={(room) => {
            setVideo((v) => v && { ...v, intake_id: room.intake_id, joined: true });
          }}
          onFinished={() => setVideo((v) => v && { ...v, joined: false })}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line bg-elevated px-5 py-4 text-[15px]">
            <div className="min-w-[220px] flex-1">
              <p className="break-words">“{video.reason}”</p>
              <p className="mt-0.5 text-[14px] text-ink-secondary">
                {videoIntake
                  ? 'The call stays open in the corner while you read the notes or write a prescription.'
                  : 'The health form has not come in yet. You can ask the patient to send it now. The notes open here when it does.'}
              </p>
            </div>
            {videoIntake && (
              <RollButton type="button" onClick={() => openBrief(videoIntake, 'today')} className={ASIDE_BUTTON}>
                Open notes
              </RollButton>
            )}
          </div>
        </VideoVisit>
      )}

      {tab === 'today' && (
        <TodayPanel
          today={today}
          booked={booked}
          concerns={concerns}
          toCheck={toCheck}
          onOpen={handleNav}
          onOpenBrief={(intakeId) => openBrief(intakeId, 'today')}
          onVideo={({ patient, main_concern, intake_id, appointment: { id, time } }) =>
            openVideo({ id, name: patient, time, reason: main_concern, intake_id, from: 'today' })
          }
        />
      )}

      {tab === 'schedule' && (
        <SchedulePanel
          onOpenBrief={(intakeId) => {
            openBrief(intakeId, 'schedule');
            today.reload(); // a visit that just started is new on that list
          }}
          onVideo={({ id, patient, time, reason, intake_id }) =>
            openVideo({ id, name: patient, time, reason, intake_id, from: 'schedule' })
          }
        />
      )}

      {tab === 'stays' && (
        <StaysPanel
          stays={stays}
          onOpen={(id) => {
            setStayId(id);
            setTab('stay');
          }}
        />
      )}

      {tab === 'stay' && (
        <StayPage
          key={stayId}
          admissionId={stayId}
          typed={typedPapers}
          onOpenNotes={(intakeId) => openBrief(intakeId, 'stay')}
          onOpenProfile={() => handleNav('profile')}
          onChanged={stays.reload}
        />
      )}

      {tab === 'stuck' && <StuckPanel stuck={stuck} onOpen={handleNav} />}

      {tab === 'checkups' && <ClinicCheckups checkups={checkups} />}

      {tab === 'profile' && <DoctorProfile onSaved={rename} />}

      {tab === 'brief' && (
        <PatientBrief
          key={briefId}
          intakeId={briefId}
          onMoved={today.reload}
          onOpenSummary={(draftId) => openReview(draftId, 'brief')}
          onPrescribe={() => setTab('prescription')}
          onOrderTests={() => setTab('order')}
        />
      )}

      {tab === 'prescription' && (
        <PrescriptionPanel
          key={briefId}
          intakeId={briefId}
          notes={notes}
          onNotes={setNotes}
          onOrderTests={() => setTab('order')}
        />
      )}
      {tab === 'order' && (
        <TestOrderPanel
          key={briefId}
          intakeId={briefId}
          notes={notes}
          onNotes={setNotes}
          onPrescribe={() => setTab('prescription')}
          onOpenReport={(id) => openResult(id, 'order')}
          onChanged={testOrders.reload}
        />
      )}
      {tab === 'tests' && (
        <TestsPanel
          orders={testOrders}
          onReload={testOrders.reload}
          onOpenReport={(id) => openResult(id, 'tests')}
        />
      )}

      {failedLists[tab] && loadedLists[tab] && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}

      {tab === 'queue' && (
        <>
          <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-line bg-elevated sm:grid-cols-3">
            {[
              { label: 'Pending review', value: loadedLists.queue ? queue.length : '–', sub: 'Awaiting clinician decision' },
              { label: 'Reviewed', value: loadedLists.history ? historyRows.length : '–', sub: 'Approved or rejected drafts' },
              {
                label: 'Who decides',
                value: 'Always a doctor',
                sub: 'AI summaries are never approved automatically',
                small: true,
              },
            ].map((k, idx) => (
              <div
                key={k.label}
                className={`px-6 py-5 ${
                  idx < 2 ? 'border-b border-line sm:border-b-0 sm:border-r' : ''
                }`}
              >
                <div className="text-[12px] font-medium text-ink-muted">{k.label}</div>
                <div
                  className={`mt-1.5 font-medium leading-none tracking-[-0.035em] text-ink ${
                    k.small ? 'pt-1 text-[20px]' : 'text-[28px] tabular-nums'
                  }`}
                >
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
                  Drafts awaiting review
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ink-muted">
                  Only forms with consent that are not urgent appear here.
                </p>
              </div>
              <div className="relative w-full sm:w-[240px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter concerns…"
                  className="h-9 w-full rounded-lg border border-line bg-surface pl-8 pr-3 text-[13px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
                />
              </div>
            </div>

            {filteredQueue.length ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                      <th className="px-6 py-2.5">Concern preview</th>
                      <th className="px-6 py-2.5">Age</th>
                      <th className="px-6 py-2.5">Draft</th>
                      <th className="px-6 py-2.5">Queued</th>
                      <th className="px-6 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQueue.map((row) => (
                      <tr
                        key={row.draft_id}
                        onClick={() => openReview(row.draft_id)}
                        className="cursor-pointer border-b border-line-subtle transition last:border-none hover:bg-hover"
                      >
                        <td className="px-6 py-4">
                          <div className="max-w-[330px] truncate text-[13.5px] font-medium text-ink">
                            {row.main_concern_preview}
                          </div>
                          <div className="mt-0.5 text-[12px] tabular-nums text-ink-muted">
                            Draft · {row.draft_id.slice(0, 8)}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-[13px] tabular-nums text-ink-secondary">
                          {row.age_years} yrs
                        </td>
                        <td className="px-6 py-4">
                          <span className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[11.5px] font-medium tabular-nums text-ink-secondary">
                            v{row.version}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-[13px] text-ink-secondary">
                          {formatDate(row.queued_at)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="inline-flex h-8 items-center rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink">
                            Review
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                loaded={Boolean(loadedLists.queue)}
                failed={failedLists.queue}
                icon="sparkle"
                title={filterText ? 'No matching drafts' : 'Nothing to review'}
                text={filterText ? 'Try another word.' : 'Every AI summary has been reviewed by a doctor.'}
              />
            )}
          </section>
        </>
      )}

      {tab === 'review' && detail && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_1.12fr]">
          {/* Left column: Patient input + Research + History */}
          <div className="flex flex-col gap-5">
            <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
              <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                    Patient input
                  </h2>
                  <p className="mt-0.5 text-[12px] text-ink-muted">
                    Patient: {detail.patient_input.patient}
                  </p>
                </div>
                <StatusBadge status={detail.draft.review_status} />
              </div>

              <dl className="grid grid-cols-[112px_1fr] gap-x-4 gap-y-2.5 p-6 text-[13px]">
                <dt className="font-medium text-ink-muted">Age</dt>
                <dd className="tabular-nums text-ink">{detail.patient_input.age_years} years</dd>
                <dt className="font-medium text-ink-muted">Duration</dt>
                <dd className="tabular-nums text-ink">
                  {detail.patient_input.duration_days} day(s)
                </dd>
                <dt className="font-medium text-ink-muted">Pregnancy</dt>
                <dd className="text-ink">
                  {PREGNANCY_LABEL[detail.patient_input.pregnancy_status] || 'Not answered'}
                </dd>
                <dt className="font-medium text-ink-muted">Main concern</dt>
                <dd className="leading-relaxed text-ink">{detail.patient_input.main_concern}</dd>
                <dt className="font-medium text-ink-muted">Warning signs</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {detail.patient_input.safety_flags?.length ? (
                    detail.patient_input.safety_flags.map((f) => (
                      <span
                        key={f}
                        className="rounded-full border border-danger-line bg-danger-soft px-2.5 py-0.5 text-[11.5px] font-medium text-danger"
                      >
                        {WARNING_LABEL[f] || f}
                      </span>
                    ))
                  ) : (
                    <span className="text-ink-secondary">None reported</span>
                  )}
                </dd>
                {detail.patient_input.ai_safety && (
                  <>
                    <dt className="font-medium text-ink-muted">AI second check</dt>
                    <dd className="text-ink">
                      {detail.patient_input.ai_safety.status === 'clear'
                        ? 'No extra warning signs found'
                        : detail.patient_input.ai_safety.status === 'alert'
                          ? 'Added an alert'
                          : 'Did not run. Only the fixed rules checked this message.'}
                    </dd>
                  </>
                )}
                <dt className="font-medium text-ink-muted">Submitted</dt>
                <dd className="text-ink">{formatDate(detail.patient_input.submitted_at)}</dd>
              </dl>
            </section>

            <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
              <div className="border-b border-line px-6 py-4">
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                  Supporting passages
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ink-muted">
                  Retrieved from approved knowledge sources only.
                </p>
              </div>
              <div className="p-6">
                {detail.research?.status === 'evidence' ? (
                  <div className="flex flex-col gap-3">
                    <p className="text-[12px] text-ink-muted">{detail.research.notice}</p>
                    <p className="text-[13px] leading-relaxed text-ink">
                      {detail.research.content.summary}
                    </p>
                    {detail.research.content.findings.map((f, i) => (
                      <article key={i} className="rounded-xl border border-line bg-canvas p-4">
                        <p className="text-[13px] leading-relaxed text-ink-secondary">
                          {f.statement}
                        </p>
                        {f.citations.map((c) => (
                          <a
                            key={c.chunk_id}
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 block text-[11.5px] text-ink-muted underline hover:text-ink"
                          >
                            {c.title}
                            {c.section ? ` · ${c.section}` : ''}
                          </a>
                        ))}
                      </article>
                    ))}
                    {detail.research.content.uncertainties.length > 0 && (
                      <p className="text-[12px] text-ink-muted">
                        Not covered: {detail.research.content.uncertainties.join(' ')}
                      </p>
                    )}
                  </div>
                ) : detail.research?.results?.length ? (
                  <div className="flex flex-col gap-3">
                    {detail.research.results.map((r) => (
                      <article
                        key={r.chunk_id}
                        className="rounded-xl border border-line bg-canvas p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[13.5px] font-semibold text-ink">
                            {r.section || r.source.title}
                          </h3>
                          <span className="rounded-full border border-line bg-elevated px-2 py-0.5 text-[11px] font-medium tabular-nums text-ink-secondary">
                            Rank {r.rank}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
                          {r.passage}
                        </p>
                        <div className="mt-2 text-[11.5px] text-ink-muted">{r.source.title}</div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-ink-secondary">
                    {detail.research?.message ||
                      detail.research?.content?.message ||
                      'No supporting passages attached to this health form.'}
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Right column: Editable AI Summary Draft */}
          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                  AI summary draft · v{detail.draft.version}
                </h2>
                <p className="mt-0.5 text-[12px] text-ink-muted">{detail.draft.model_id}</p>
              </div>
              <span className="rounded-full border border-warn-line bg-warn-soft px-2.5 py-0.5 text-[11.5px] font-medium text-warn">
                AI draft
              </span>
            </div>

            <div className="flex flex-col gap-4 p-6">
              <div className="flex items-start gap-2.5 rounded-xl border border-line bg-subtle px-3.5 py-2.5 text-[12.5px] text-ink-secondary">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
                <span>{detail.draft.notice}</span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="draft-summary" className="text-[12.5px] font-medium text-ink">
                  Summary
                </label>
                <textarea
                  id="draft-summary"
                  value={editedSummary}
                  disabled={detail.draft.review_status !== 'pending_review'}
                  onChange={(e) => setEditedSummary(e.target.value)}
                  className="min-h-[92px] resize-y rounded-lg border border-line bg-surface p-3 text-[13.5px] leading-relaxed text-ink outline-none transition focus:border-ink disabled:opacity-60"
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-medium text-ink">Source-linked points</span>
                  {detail.draft.review_status === 'pending_review' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (editedPoints.length >= 8) {
                          showToast('Maximum of 8 summary points allowed.', 'danger');
                          return;
                        }
                        setEditedPoints((p) => [...p, { statement: '', source: 'main_concern' }]);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-ink-secondary transition hover:bg-hover hover:text-ink"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add point
                    </button>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  {editedPoints.map((pt, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_126px_32px] items-center gap-2">
                      <input
                        type="text"
                        value={pt.statement}
                        disabled={detail.draft.review_status !== 'pending_review'}
                        onChange={(e) =>
                          setEditedPoints((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, statement: e.target.value } : row,
                            ),
                          )
                        }
                        className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition focus:border-ink disabled:opacity-60"
                      />
                      <select
                        value={pt.source}
                        disabled={detail.draft.review_status !== 'pending_review'}
                        onChange={(e) =>
                          setEditedPoints((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, source: e.target.value } : row,
                            ),
                          )
                        }
                        className="h-9 rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-ink disabled:opacity-60"
                      >
                        {SOURCES_ENUM.map((src) => (
                          <option key={src} value={src}>
                            {src}
                          </option>
                        ))}
                      </select>
                      {detail.draft.review_status === 'pending_review' ? (
                        <button
                          type="button"
                          aria-label="Remove point"
                          onClick={() => {
                            if (editedPoints.length <= 1) {
                              showToast('At least one summary point is required.', 'danger');
                              return;
                            }
                            setEditedPoints((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-ink-muted transition hover:bg-hover hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="draft-uncertainties" className="text-[12.5px] font-medium text-ink">
                  Uncertainties (one per line)
                </label>
                <textarea
                  id="draft-uncertainties"
                  value={editedUncertainties}
                  disabled={detail.draft.review_status !== 'pending_review'}
                  onChange={(e) => setEditedUncertainties(e.target.value)}
                  className="min-h-[76px] resize-y rounded-lg border border-line bg-surface p-3 text-[13px] leading-relaxed text-ink outline-none transition focus:border-ink disabled:opacity-60"
                />
              </div>

              {detail.draft.review_status === 'pending_review' ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="patient-visible-note" className="text-[12.5px] font-medium text-ink">
                      Note to patient (optional, the patient will see this)
                    </label>
                    <textarea
                      id="patient-visible-note"
                      value={patientNote}
                      maxLength={1000}
                      onChange={(e) => setPatientNote(e.target.value)}
                      placeholder="Next steps or advice for the patient…"
                      className="min-h-[76px] resize-y rounded-lg border border-line bg-surface p-3 text-[13px] text-ink outline-none transition placeholder:text-ink-muted focus:border-ink"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="review-comment" className="text-[12.5px] font-medium text-ink">
                      Internal comment (only clinicians see this, required to reject)
                    </label>
                    <textarea
                      id="review-comment"
                      value={reviewComment}
                      maxLength={1000}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Add notes for the audit log…"
                      className="min-h-[68px] resize-y rounded-lg border border-line bg-surface p-3 text-[13px] text-ink outline-none transition placeholder:text-ink-muted focus:border-ink"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <RollButton
                      type="button"
                      onClick={rejectDraft}
                      className="h-9.5 cursor-pointer rounded-lg border border-danger-line bg-danger-soft px-4 text-[13px] font-medium text-danger transition hover:opacity-90"
                    >
                      Reject draft
                    </RollButton>
                    <RollButton
                      type="button"
                      onClick={approveDraft}
                      className="h-9.5 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
                    >
                      {hasEdits ? 'Approve with edits' : 'Approve draft'}
                    </RollButton>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-subtle px-4 py-3 text-[13px] text-ink-secondary">
                    {detail.draft.review_status === 'approved' ? (
                      <Check className="h-4 w-4 text-success" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-danger" />
                    )}
                    <span>This draft has already been {detail.draft.review_status}.</span>
                  </div>
                  {lastReview && (
                    <dl className="flex flex-col gap-3 text-[13px]">
                      <div>
                        <dt className="font-medium text-ink-muted">Note to patient</dt>
                        <dd className="mt-0.5 whitespace-pre-wrap break-words text-ink">
                          {lastReview.patient_note || 'None'}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-ink-muted">
                          Internal comment (not shown to the patient)
                        </dt>
                        <dd className="mt-0.5 whitespace-pre-wrap break-words text-ink">
                          {lastReview.comment || 'None'}
                        </dd>
                      </div>
                    </dl>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {tab === 'reports' && (
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <div className="border-b border-line px-6 py-4">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
              Patient-confirmed prescriptions &amp; reports
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              Patients confirm the AI preview first before documents appear here for clinic review.
            </p>
          </div>
          {reportRows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                    <th className="px-6 py-2.5">Report</th>
                    <th className="px-6 py-2.5">Patient</th>
                    <th className="px-6 py-2.5">Status</th>
                    <th className="px-6 py-2.5">Confirmed</th>
                    <th className="px-6 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {reportRows.map((row) => (
                    <tr
                      key={row.report_id}
                      onClick={() => openReportDetail(row)}
                      className="cursor-pointer border-b border-line-subtle transition last:border-none hover:bg-hover"
                    >
                      <td className="px-6 py-4">
                        <div className="text-[13.5px] font-medium text-ink">{row.title}</div>
                        <div className="mt-0.5 text-[12px] capitalize text-ink-muted">
                          {row.document_type.replace('_', ' ')}
                          {row.safety_escalated ? ' · Safety flag' : ''}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-[13px] text-ink-secondary">{row.patient}</td>
                      <td className="px-6 py-4">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="px-6 py-4 text-[13px] text-ink-secondary">
                        {formatDate(row.confirmed_at || row.created_at)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span className="inline-flex h-8 items-center rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink">
                          Open
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              loaded={Boolean(loadedLists.reports)}
              failed={failedLists.reports}
              icon="document"
              title="No reports sent yet"
              text="Prescriptions and lab reports show up here after the patient confirms them."
            />
          )}
        </section>
      )}

      {tab === 'report_detail' && selectedReport && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_1.12fr]">
          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                  {selectedReport.title}
                </h2>
                <p className="mt-0.5 text-[12px] capitalize text-ink-muted">
                  {selectedReport.document_type.replace('_', ' ')} · {selectedReport.patient}
                  {selectedReport.report_date ? ` · ${selectedReport.report_date}` : ''}
                </p>
              </div>
              <StatusBadge status={selectedReport.status} />
            </div>
            <div className="flex flex-col gap-4 p-6">
              {selectedReport.patient_note && (
                <div className="rounded-xl border border-line bg-subtle p-3.5 text-[13px]">
                  <div className="mb-1 text-[11.5px] font-semibold text-ink-muted">
                    Patient note
                  </div>
                  <p className="text-ink">{selectedReport.patient_note}</p>
                </div>
              )}

              {selectedReport.has_file && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-canvas p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-medium text-ink">
                      Attached file: {selectedReport.filename || 'report'}
                    </span>
                    {selectedReportFile && (
                      <a
                        href={selectedReportFile.url}
                        download={selectedReport.filename || 'report'}
                        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-[12px] font-medium text-ink transition hover:bg-hover"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </a>
                    )}
                  </div>
                  {selectedReportFile && selectedReportFile.contentType.startsWith('image/') && (
                    <img
                      src={selectedReportFile.url}
                      alt={selectedReport.filename || 'Uploaded report'}
                      className="max-h-72 w-full rounded-lg border border-line object-contain"
                    />
                  )}
                  {selectedReportFile && selectedReportFile.contentType.includes('pdf') && (
                    <iframe
                      src={selectedReportFile.url}
                      title={selectedReport.filename || 'PDF report'}
                      className="h-72 w-full rounded-lg border border-line bg-white"
                    />
                  )}
                </div>
              )}

              <div>
                <div className="mb-1.5 text-[12px] font-medium text-ink-muted">
                  Extracted document text
                </div>
                <pre className="max-h-[380px] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-4 font-sans text-[13px] leading-relaxed text-ink-secondary">
                  {selectedReport.raw_text}
                </pre>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Clinical investigation summary
              </h2>
              <p className="mt-0.5 text-[12px] text-ink-muted">
                Key points extracted to help identify what needs follow-up.
              </p>
            </div>
            <div className="flex flex-col gap-5 p-6">
              <ReportSummaryCard report={selectedReport} heading="Summary for clinic" />

              <div className="flex flex-col gap-1.5 border-t border-line pt-4">
                <label htmlFor="clinic-report-comment" className="text-[12.5px] font-medium text-ink">
                  Clinician note (shown to patient)
                </label>
                <textarea
                  id="clinic-report-comment"
                  value={reportComment}
                  onChange={(e) => setReportComment(e.target.value)}
                  placeholder="Next steps or clarification needed…"
                  className="min-h-[76px] resize-y rounded-lg border border-line bg-surface p-3 text-[13px] text-ink outline-none placeholder:text-ink-muted focus:border-ink"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <RollButton
                  type="button"
                  onClick={() => handleDecideReport('needs_clarification')}
                  className="h-9.5 cursor-pointer rounded-lg border border-danger-line bg-danger-soft px-4 text-[13px] font-medium text-danger transition hover:opacity-90"
                >
                  Request clarification
                </RollButton>
                <RollButton
                  type="button"
                  onClick={() => handleDecideReport('reviewed')}
                  className="h-9.5 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
                >
                  Mark reviewed
                </RollButton>
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === 'escalated' && (
        <div className="flex flex-col gap-5">
          <div className="flex items-start gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong className="font-semibold">Urgent cases.</strong> Urgent health forms
              stop automatic AI drafting immediately and show patients emergency instructions (112
              / Tele-MANAS 14416). Only consented submissions appear here.
            </div>
          </div>

          <HandoverPanel />

          <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Urgent health forms
              </h2>
              <p className="mt-0.5 text-[12.5px] text-ink-muted">
                Flagged by the red-flag rules or by the AI second check.
              </p>
            </div>
            {escalatedRows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                      <th className="px-6 py-2.5">Main concern</th>
                      <th className="px-6 py-2.5">Safety flags</th>
                      <th className="px-6 py-2.5">Age / Duration</th>
                      <th className="px-6 py-2.5">Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {escalatedRows.map((row) => (
                      <tr
                        key={row.intake_id}
                        className="border-b border-line-subtle last:border-none"
                      >
                        <td className="px-6 py-4">
                          <div className="max-w-[320px] text-[13.5px] font-medium text-ink">
                            {row.main_concern}
                          </div>
                          <div className="mt-0.5 text-[12px] text-ink-muted">
                            {row.patient}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap gap-1.5">
                            {(row.safety_flags || []).map((f) => (
                              <span
                                key={f}
                                className="rounded-full border border-danger-line bg-danger-soft px-2.5 py-0.5 text-[11.5px] font-medium text-danger"
                              >
                                {WARNING_LABEL[f] || f}
                              </span>
                            ))}
                          </div>
                          {row.ai_safety?.status === 'alert' && (
                            <div className="mt-1.5 max-w-[260px] text-[12px] text-ink-secondary">
                              Found by the AI second check
                              {row.ai_safety.signs
                                .filter((s) => s.quote)
                                .map((s) => ` · “${s.quote}”`)
                                .join('')}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4 text-[13px] tabular-nums text-ink-secondary">
                          {row.age_years} yrs · {row.duration_days}d
                          {['pregnant', 'after_birth'].includes(row.pregnancy_status) && (
                            <div className="mt-0.5 text-[12px]">
                              {PREGNANCY_LABEL[row.pregnancy_status]}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4 text-[13px] text-ink-secondary">
                          {formatDate(row.submitted_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                loaded={Boolean(loadedLists.escalated)}
                failed={failedLists.escalated}
                icon="shield"
                title="No urgent health forms"
                text="Urgent forms from patients who gave consent show up here."
              />
            )}
          </section>
        </div>
      )}

      {tab === 'history' && (
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <div className="border-b border-line px-6 py-4">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
              Completed reviews
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              Auditable log of approved and rejected AI summary drafts.
            </p>
          </div>
          {historyRows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                    <th className="px-6 py-2.5">Concern preview</th>
                    <th className="px-6 py-2.5">Decision</th>
                    <th className="px-6 py-2.5">Reviewer</th>
                    <th className="px-6 py-2.5">Internal comment</th>
                    <th className="px-6 py-2.5">Note to patient</th>
                    <th className="px-6 py-2.5">Reviewed</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((row) => (
                    <tr
                      key={`${row.draft_id}-${row.reviewed_at}`}
                      onClick={() => openReview(row.draft_id)}
                      className="cursor-pointer border-b border-line-subtle transition last:border-none hover:bg-hover"
                    >
                      <td className="px-6 py-4">
                        <div className="max-w-[260px] truncate text-[13.5px] font-medium text-ink">
                          {row.main_concern_preview}
                        </div>
                        <div className="mt-0.5 text-[12px] tabular-nums text-ink-muted">
                          v{row.version} · {row.age_years} yrs{row.edited ? ' · Edited' : ''}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge status={row.review_status} />
                      </td>
                      <td className="px-6 py-4 text-[13px] text-ink-secondary">{row.by}</td>
                      <td className="max-w-[240px] truncate px-6 py-4 text-[13px] text-ink-secondary">
                        {row.comment || '—'}
                      </td>
                      <td className="max-w-[240px] truncate px-6 py-4 text-[13px] text-ink-secondary">
                        {row.patient_note || '—'}
                      </td>
                      <td className="px-6 py-4 text-[13px] text-ink-secondary">
                        {formatDate(row.reviewed_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              loaded={Boolean(loadedLists.history)}
              failed={failedLists.history}
              icon="clock"
              title="No completed reviews yet"
              text="Approved and rejected summaries show up here."
            />
          )}
        </section>
      )}

      {tab === 'knowledge' && (
        <KnowledgePanel results={kbResults} sourcesData={sourcesData} onSearch={handleSearch} />
      )}
    </PageShell>
  );
}

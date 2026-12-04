import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  Check,
  CircleCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Download,
  BookOpen,
  History,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserRound,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  createAttendanceSession,
  assignAttendanceInstructor,
  finalizeAttendanceSession,
  getAttendanceAccess,
  getAttendanceRosterPage,
  getStudentAttendanceRecords,
  importAttendanceRoster,
  linkAttendanceStudent,
  listAttendanceExceptions,
  listAttendanceImportRuns,
  listAttendanceSections,
  listAttendanceSessions,
  markAttendance,
  reprocessAttendanceExceptions,
} from '../api';
import type { AttendanceRosterEntry } from '../types';
import { parseAttendanceRosterCsv } from '../lib/attendanceCsv';
import './Attendance.css';

const PAGE_SIZE = 50;
const MAX_ROSTER_CSV_BYTES = 20 * 1024 * 1024;
type AttendanceTab = 'check-in' | 'courses' | 'history' | 'excuse';
type CheckInMode = 'A' | 'B';
type CheckInSession = {
  id: string;
  className: string;
  course: string;
  mode: CheckInMode;
};
type CheckInSteps = {
  studentId: boolean;
  fingerprint: boolean;
  classCode: boolean;
};

const INITIAL_CHECK_IN_MODE: CheckInMode = 'B';

function emptyCheckInSteps(): CheckInSteps {
  return { studentId: false, fingerprint: false, classCode: false };
}

function getExpectedCode(timestamp = Date.now()): string {
  return String((Math.floor(timestamp / 30000) * 7919 + 104729) % 900000 + 100000);
}

async function verifyClassCode(code: string, session: CheckInSession): Promise<{ valid: boolean }> {
  const now = Date.now();
  const expectedCodes = [getExpectedCode(now), getExpectedCode(now - 30000)];
  return {
    valid: session.mode === 'B' && Boolean(session.id) && expectedCodes.includes(code.trim()),
  };
}

function accraDateTimeValue(date: Date): string {
  return date.toISOString().slice(0, 16);
}

function formatDateTime(value: string): string {
  if (!value) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Accra',
  }).format(new Date(value));
}

function statusLabel(status: AttendanceRosterEntry['status']): string {
  return status === 'pending' ? 'Not finalized' : status;
}

function isAttendanceStaff(roleNames: string[]): boolean {
  return roleNames.some((role) => ['platform_admin', 'attendance_admin', 'lecturer', 'auditor', 'course_rep'].includes(role));
}

const LINKED_STUDENT_TAIL_STORAGE_KEY = 'pu-circle-attendance-student-tail';

function readStoredStudentTail(): { tail: string | null; warning: string } {
  try {
    const tail = window.localStorage.getItem(LINKED_STUDENT_TAIL_STORAGE_KEY);
    return {
      tail: tail && /^\d{3}$/.test(tail) ? tail : null,
      warning: '',
    };
  } catch {
    return {
      tail: null,
      warning: 'This browser could not access local storage, so you may need to link your record again next time.',
    };
  }
}

export default function Attendance() {
  const queryClient = useQueryClient();
  const [storedStudentLink] = useState(readStoredStudentTail);
  const [linkedStudentTail, setLinkedStudentTail] = useState(storedStudentLink.tail);
  const [storageWarning, setStorageWarning] = useState(storedStudentLink.warning);
  const [activeTab, setActiveTab] = useState<AttendanceTab>('check-in');
  const [checkInClassName, setCheckInClassName] = useState('');
  const [checkInCourse, setCheckInCourse] = useState('');
  const [checkInClassError, setCheckInClassError] = useState('');
  const [checkInSession, setCheckInSession] = useState<CheckInSession | null>(null);
  const [checkInSteps, setCheckInSteps] = useState<CheckInSteps>(emptyCheckInSteps);
  const [classCode, setClassCode] = useState('');
  const [classCodeError, setClassCodeError] = useState('');
  const [isVerifyingClassCode, setIsVerifyingClassCode] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [page, setPage] = useState(0);
  const [rosterSearchInput, setRosterSearchInput] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterFileName, setRosterFileName] = useState('');
  const [rosterRows, setRosterRows] = useState<Record<string, string>[]>([]);
  const [replaceMissing, setReplaceMissing] = useState(false);
  const [studentNumber, setStudentNumber] = useState('');
  const [linkError, setLinkError] = useState('');
  const [excusingStudentId, setExcusingStudentId] = useState('');
  const [excuseReason, setExcuseReason] = useState('');
  const [sessionTitle, setSessionTitle] = useState('');
  const [sessionSectionId, setSessionSectionId] = useState('');
  const [sessionStart, setSessionStart] = useState(() => accraDateTimeValue(new Date()));
  const [sessionEnd, setSessionEnd] = useState(() => accraDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)));
  const [lateAfterMinutes, setLateAfterMinutes] = useState(15);
  const [sourceSystem, setSourceSystem] = useState('');
  const [externalSessionId, setExternalSessionId] = useState('');
  const [lecturerEmail, setLecturerEmail] = useState('');
  const [assignmentSectionId, setAssignmentSectionId] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  const access = useQuery({
    queryKey: ['attendance-access'],
    queryFn: getAttendanceAccess,
  });
  const roles = access.data?.roles ?? [];
  const isStaff = isAttendanceStaff(roles);
  const canManage = roles.some((role) => ['platform_admin', 'attendance_admin', 'lecturer', 'course_rep'].includes(role));
  const canReviewSessions = canManage || roles.includes('auditor');
  const canAdminister = roles.some((role) => ['platform_admin', 'attendance_admin'].includes(role));
  const canManageUsers = roles.includes('platform_admin');

  const sections = useQuery({
    queryKey: ['attendance-sections'],
    queryFn: listAttendanceSections,
    enabled: canReviewSessions,
  });
  const sessions = useQuery({
    queryKey: ['attendance-sessions'],
    queryFn: () => listAttendanceSessions(),
    enabled: isStaff,
  });
  const exceptions = useQuery({
    queryKey: ['attendance-exceptions'],
    queryFn: listAttendanceExceptions,
    enabled: canAdminister,
  });
  const importRuns = useQuery({
    queryKey: ['attendance-import-runs'],
    queryFn: listAttendanceImportRuns,
    enabled: canAdminister || roles.includes('auditor'),
  });
  const selectedSession = useMemo(
    () => sessions.data?.find((session) => session.id === selectedSessionId) ?? null,
    [sessions.data, selectedSessionId],
  );
  const roster = useQuery({
    queryKey: ['attendance-roster', selectedSession?.id, page, rosterSearch],
    queryFn: () => {
      if (!selectedSession) throw new Error('Select a class session.');
      return getAttendanceRosterPage({
        sectionId: selectedSession.sectionId,
        sessionId: selectedSession.id,
        offset: page * PAGE_SIZE,
        pageSize: PAGE_SIZE,
        studentNumber: rosterSearch,
      });
    },
    enabled: !!selectedSession && canReviewSessions,
  });
  const studentRecords = useQuery({
    queryKey: ['attendance-student-records', access.data?.student?.id],
    queryFn: () => getStudentAttendanceRecords(access.data!.student!.id),
    enabled: !!access.data?.student,
  });

  useEffect(() => {
    if (!selectedSessionId && sessions.data?.length) setSelectedSessionId(sessions.data[0].id);
    if (selectedSessionId && sessions.data && !sessions.data.some((session) => session.id === selectedSessionId)) {
      setSelectedSessionId(sessions.data[0]?.id ?? '');
    }
  }, [sessions.data, selectedSessionId]);

  const refreshAttendance = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['attendance-sessions'] }),
      queryClient.invalidateQueries({ queryKey: ['attendance-roster'] }),
      queryClient.invalidateQueries({ queryKey: ['attendance-student-records'] }),
      queryClient.invalidateQueries({ queryKey: ['attendance-exceptions'] }),
      queryClient.invalidateQueries({ queryKey: ['attendance-import-runs'] }),
    ]);
  };

  const linkStudent = useMutation({
    mutationFn: linkAttendanceStudent,
    onSuccess: async (_result, number) => {
      toast.success('Your student record is linked.');
      const tail = number.slice(-3);
      setLinkedStudentTail(tail);
      setStudentNumber('');
      setLinkError('');
      try {
        window.localStorage.setItem(LINKED_STUDENT_TAIL_STORAGE_KEY, tail);
        setStorageWarning('');
      } catch {
        setStorageWarning('Your record is linked for this visit, but this browser could not save the sign-in reminder.');
      }
      await queryClient.invalidateQueries({ queryKey: ['attendance-access'] });
    },
    onError: (error) => setLinkError(error instanceof Error ? error.message : 'Could not link your student record.'),
  });

  const createSession = useMutation({
    mutationFn: createAttendanceSession,
    onSuccess: async (id) => {
      toast.success('Class session opened.');
      setSelectedSessionId(id);
      setPage(0);
      await queryClient.invalidateQueries({ queryKey: ['attendance-sessions'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not create the class session.'),
  });

  const importRoster = useMutation({
    mutationFn: importAttendanceRoster,
    onSuccess: async (result) => {
      toast.success(`Imported ${result.enrollmentsUpserted.toLocaleString()} enrolments.`);
      setRosterRows([]);
      setRosterFileName('');
      setReplaceMissing(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['attendance-sections'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance-sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance-import-runs'] }),
      ]);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Roster import failed.'),
  });

  const updateAttendance = useMutation({
    mutationFn: markAttendance,
    onSuccess: async () => {
      toast.success('Attendance updated and recorded in the audit history.');
      setExcusingStudentId('');
      setExcuseReason('');
      await refreshAttendance();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not update attendance.'),
  });

  const finalizeSession = useMutation({
    mutationFn: finalizeAttendanceSession,
    onSuccess: async (result) => {
      toast.success(`Session finalized. ${result.absencesCreated.toLocaleString()} absent record(s) added.`);
      await refreshAttendance();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not finalize the session.'),
  });
  const assignLecturer = useMutation({
    mutationFn: () => assignAttendanceInstructor(assignmentSectionId, lecturerEmail),
    onSuccess: () => {
      toast.success('Lecturer assigned to the selected section.');
      setLecturerEmail('');
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not assign lecturer.'),
  });
  const retryEvents = useMutation({
    mutationFn: reprocessAttendanceExceptions,
    onSuccess: async (result) => {
      toast.success(`Retried events: ${result.processedCount} matched; ${result.unmatchedCount} remain unmatched and ${result.rejectedCount} remain rejected.`);
      await refreshAttendance();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not retry unmatched events.'),
  });

  async function onRosterFileChange(file?: File) {
    setRosterRows([]);
    setRosterFileName('');
    setReplaceMissing(false);
    if (!file) return;
    if (file.size > MAX_ROSTER_CSV_BYTES) {
      toast.error('Choose a CSV smaller than 20 MB.');
      return;
    }
    try {
      const parsed = parseAttendanceRosterCsv(await file.text());
      if (parsed.length > 25000) throw new Error('A roster import is limited to 25,000 rows.');
      setRosterRows(parsed);
      setRosterFileName(file.name);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read the CSV file.');
    }
  }

  function submitSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionSectionId) {
      toast.error('Choose a section from the imported Registrar roster.');
      return;
    }
    const start = new Date(`${sessionStart}:00+00:00`);
    const end = new Date(`${sessionEnd}:00+00:00`);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) {
      toast.error('The session end must be after its start.');
      return;
    }
    if (Boolean(sourceSystem.trim()) !== Boolean(externalSessionId.trim())) {
      toast.error('Provide both external system and session ID, or leave both empty.');
      return;
    }
    createSession.mutate({
      sectionId: sessionSectionId,
      title: sessionTitle.trim() || 'Class session',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      lateAfterMinutes,
      sourceSystem,
      externalSessionId,
    });
  }

  function markStudent(
    studentId: string,
    status: 'present' | 'late' | 'excused',
    currentStatus: AttendanceRosterEntry['status'],
    reason?: string,
  ) {
    if (!selectedSession) return;
    let auditReason = reason?.trim();
    if (currentStatus !== 'pending' && currentStatus !== status && !auditReason) {
      const correction = window.prompt('Explain why this existing attendance record is being changed:');
      if (correction === null) return;
      auditReason = correction.trim();
      if (!auditReason) {
        toast.error('A reason is required to correct an existing attendance record.');
        return;
      }
    }
    updateAttendance.mutate({ sessionId: selectedSession.id, studentId, status, reason: auditReason });
  }

  async function downloadSessionReport() {
    if (!selectedSession) return;
    setIsExporting(true);
    try {
      const firstPage = await getAttendanceRosterPage({
        sectionId: selectedSession.sectionId,
        sessionId: selectedSession.id,
        offset: 0,
        pageSize: 500,
      });
      const rows = [...firstPage.rows];
      for (let offset = rows.length; offset < firstPage.total; offset += 500) {
        const nextPage = await getAttendanceRosterPage({
          sectionId: selectedSession.sectionId,
          sessionId: selectedSession.id,
          offset,
          pageSize: 500,
        });
        rows.push(...nextPage.rows);
      }
      const csvCell = (value: string | null) => {
        const text = value ?? '';
        const safeText = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      };
      const lines = [
        ['student_number', 'student_name', 'status', 'first_check_in_at', 'reason'].join(','),
        ...rows.map((entry) => [
          entry.studentNumber,
          entry.fullName,
          entry.status,
          entry.firstCheckInAt ?? '',
          entry.reason ?? '',
        ].map(csvCell).join(',')),
      ];
      const file = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(file);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${selectedSession.courseCode}-${selectedSession.sectionCode}-attendance.csv`.replace(/[^\w.-]+/g, '_');
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not export this session.');
    } finally {
      setIsExporting(false);
    }
  }

  function submitStudentLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const number = studentNumber.trim();
    if (!/^\d{6,}$/.test(number)) {
      setLinkError('Enter the registration ID using at least 6 digits.');
      return;
    }
    setLinkError('');
    linkStudent.mutate(number);
  }

  function startStudentCheckIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const className = checkInClassName.trim();
    const course = checkInCourse.trim();
    if (!className || !course) {
      setCheckInClassError('Enter both the class name and course.');
      return;
    }
    setCheckInClassError('');
    setCheckInSteps(emptyCheckInSteps());
    setClassCode('');
    setClassCodeError('');
    setCheckInSession({
      id: window.crypto.randomUUID(),
      className,
      course,
      mode: INITIAL_CHECK_IN_MODE,
    });
  }

  function changeStudentCheckInClass() {
    setCheckInSession(null);
    setCheckInSteps(emptyCheckInSteps());
    setClassCode('');
    setClassCodeError('');
  }

  async function submitClassCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checkInSession || checkInSession.mode !== 'B' || isVerifyingClassCode) return;
    setIsVerifyingClassCode(true);
    setClassCodeError('');
    try {
      const result = await verifyClassCode(classCode, checkInSession);
      if (result.valid) {
        setCheckInSteps((steps) => ({ ...steps, classCode: true }));
        setClassCodeError('');
      } else {
        setClassCodeError('That class code is incorrect or expired. Enter the current code.');
      }
    } catch (error) {
      setClassCodeError(error instanceof Error ? error.message : 'Could not verify the class code.');
    } finally {
      setIsVerifyingClassCode(false);
    }
  }

  if (access.isLoading) {
    return (
      <div className="attendance-view">
        <section className="attendance-page attendance-state" aria-busy="true">
          <p>Loading attendance…</p>
        </section>
      </div>
    );
  }

  if (access.error) {
    return (
      <div className="attendance-view">
        <section className="attendance-page">
          <div className="page-heading attendance-heading">
            <div>
              <span className="eyebrow">PU Circle · Academic tools</span>
              <h1>Attendance</h1>
              <p>Secure attendance management for Registrar rosters and external attendance events.</p>
            </div>
          </div>
          <div className="attendance-alert" role="alert">
            <CircleAlert aria-hidden="true" />
            <div>
              <strong>Attendance setup is not available yet.</strong>
              <p>{access.error instanceof Error ? access.error.message : 'Could not load attendance permissions.'}</p>
              <p>Apply the Supabase attendance migrations and assign the initial attendance administrator before using this page.</p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const linkedStudentEnding = linkedStudentTail
    ?? access.data?.student?.studentNumber.slice(-3)
    ?? null;

  if (!isStaff && !access.data?.student && !linkedStudentEnding) {
    return (
      <div className="attendance-view">
        <section className="attendance-page">
          <div className="page-heading attendance-heading">
            <div>
              <span className="eyebrow">PU Circle</span>
              <h1>Attendance</h1>
            </div>
          </div>
          <section className="attendance-panel attendance-link-panel attendance-gate-card">
            <div className="attendance-panel-heading">
              <ShieldCheck size={20} aria-hidden="true" />
              <div>
                <h2>Link your university record</h2>
                <p>Enter the ID number you used during registration to link your university record.</p>
              </div>
            </div>
            <form className="attendance-link-form" onSubmit={submitStudentLink}>
              <label className="field">
                <span>Registration ID number</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={studentNumber}
                  aria-invalid={Boolean(linkError)}
                  aria-describedby={linkError ? 'attendance-link-error' : undefined}
                  onChange={(event) => {
                    setStudentNumber(event.target.value);
                    if (linkError) setLinkError('');
                  }}
                />
              </label>
              <button className="button button-primary" type="submit" disabled={linkStudent.isPending}>
                {linkStudent.isPending ? 'Verifying…' : 'Link student record'}
              </button>
            </form>
            {linkError && <p className="field-error" id="attendance-link-error" role="alert">{linkError}</p>}
            {storageWarning && <p className="attendance-storage-warning" role="status">{storageWarning}</p>}
          </section>
        </section>
      </div>
    );
  }

  const sessionIsOpen = selectedSession?.status === 'open';
  const totalPages = Math.max(1, Math.ceil((roster.data?.total ?? 0) / PAGE_SIZE));
  const requiredCheckInSteps = checkInSession
    ? [
        checkInSteps.studentId,
        checkInSteps.fingerprint,
        ...(checkInSession.mode === 'B' ? [checkInSteps.classCode] : []),
      ]
    : [];
  const completedCheckInSteps = requiredCheckInSteps.filter(Boolean).length;
  const remainingCheckInSteps = requiredCheckInSteps.length - completedCheckInSteps;
  const checkInStatus = !checkInSession
    ? 'Class not entered yet'
    : remainingCheckInSteps === 0
      ? 'You are marked present'
      : completedCheckInSteps === 0
        ? 'Not checked in yet'
        : 'Almost there';
  const checkInStatusState = !checkInSession
    ? 'not-entered'
    : remainingCheckInSteps === 0
      ? 'present'
      : completedCheckInSteps === 0
        ? 'not-started'
        : 'in-progress';

  return (
    <div className="attendance-view">
    <section
      className="attendance-page"
      id="attendance-tabpanel"
      role="tabpanel"
      aria-labelledby={`attendance-tab-${activeTab}`}
    >
      <div className="page-heading attendance-heading">
        <div>
          <span className="eyebrow">PU Circle · Academic tools</span>
          <h1>Attendance</h1>
          <p>Registrar-backed class rosters, auditable attendance, and external event reconciliation.</p>
        </div>
        <span className="attendance-scale"><Users size={16} aria-hidden="true" /> Built for 5,000+ students</span>
      </div>

      {linkedStudentEnding && (
        <div className="attendance-linked-status" role="status">
          <ShieldCheck size={17} aria-hidden="true" />
          <span>Linked to student number ending <strong>{linkedStudentEnding}</strong>.</span>
        </div>
      )}
      {storageWarning && <p className="attendance-storage-warning" role="status">{storageWarning}</p>}

      {activeTab === 'courses' && canManageUsers && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <Upload size={20} aria-hidden="true" />
            <div>
              <h2>Import Registrar roster</h2>
              <p>Upload an authoritative CSV. Student identity is matched only by official student number.</p>
            </div>
          </div>
          <div className="attendance-roster-import">
            <label className="field">
              <span>Roster CSV</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  void onRosterFileChange(file);
                }}
              />
              <span className="field-hint">Required columns: student_number, student_name, course_code, section_code, term_code. Optional: student_email, course_title, term_title, term_start, term_end, program, department, year, gender, external_section_id.</span>
            </label>
            {rosterFileName && (
              <div className="attendance-preview">
                <strong>{rosterFileName}</strong>
                <span>{rosterRows.length.toLocaleString()} valid rows parsed</span>
                <span>Example student: {rosterRows[0]?.student_number} · {rosterRows[0]?.course_code} / {rosterRows[0]?.section_code}</span>
              </div>
            )}
            <label className="attendance-checkbox">
              <input
                type="checkbox"
                checked={replaceMissing}
                onChange={(event) => setReplaceMissing(event.target.checked)}
              />
              <span>
                This is a complete roster snapshot. Withdraw active enrolments missing from the imported rows for sections included in this file.
              </span>
            </label>
            {replaceMissing && (
              <p className="attendance-warning">
                <CircleAlert size={16} aria-hidden="true" />
                Missing students will be withdrawn from included sections. Review the CSV carefully before importing.
              </p>
            )}
            <button
              className="button button-primary"
              type="button"
              disabled={!rosterRows.length || importRoster.isPending}
              onClick={() => importRoster.mutate({ rows: rosterRows, replaceSections: replaceMissing })}
            >
              {importRoster.isPending ? 'Importing roster…' : `Import ${rosterRows.length.toLocaleString()} row(s)`}
            </button>
          </div>
        </section>
      )}

      {activeTab === 'history' && (canAdminister || roles.includes('auditor')) && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <ClipboardCheck size={20} aria-hidden="true" />
            <div>
              <h2>Recent import history</h2>
              <p>Reconcile received, processed, duplicate, and rejected event totals.</p>
            </div>
          </div>
          {importRuns.isLoading && <p className="muted-message">Loading import history…</p>}
          {importRuns.error && <p className="field-error" role="alert">{importRuns.error.message}</p>}
          {importRuns.data?.length ? (
            <div className="attendance-table-wrap">
              <table className="attendance-table">
                <thead><tr><th>Started</th><th>Type</th><th>Source</th><th>Status</th><th>Received</th><th>Applied / processed</th><th>Duplicates</th><th>Exceptions</th></tr></thead>
                <tbody>
                  {importRuns.data.map((run) => (
                    <tr key={run.id}>
                      <td data-label="Started">{formatDateTime(run.startedAt)}</td>
                      <td data-label="Type">{run.importType}</td>
                      <td data-label="Source">{run.sourceSystem}</td>
                      <td data-label="Status"><span className={`attendance-status status-${run.status}`}>{run.status.replaceAll('_', ' ')}</span></td>
                      <td data-label="Received">{run.receivedCount.toLocaleString()}</td>
                      <td data-label="Applied / processed">{(run.importType === 'roster' ? run.insertedCount : run.processedCount).toLocaleString()}</td>
                      <td data-label="Duplicates">{run.duplicateCount.toLocaleString()}</td>
                      <td data-label="Exceptions">{run.rejectedCount.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : !importRuns.isLoading && !importRuns.error ? (
            <div className="attendance-empty"><ClipboardCheck size={22} aria-hidden="true" /><p>No import runs have been recorded.</p></div>
          ) : null}
        </section>
      )}

      {activeTab === 'courses' && canManageUsers && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <Users size={20} aria-hidden="true" />
            <div>
              <h2>Assign a lecturer</h2>
              <p>Assignments are limited to verified PU Circle accounts and control access to the selected section.</p>
            </div>
          </div>
          <form
            className="attendance-link-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (assignmentSectionId && lecturerEmail.trim()) assignLecturer.mutate();
            }}
          >
            <label className="field">
              <span>Section</span>
              <select value={assignmentSectionId} onChange={(event) => setAssignmentSectionId(event.target.value)} required>
                <option value="">Select section</option>
                {(sections.data ?? []).map((section) => (
                  <option key={section.id} value={section.id}>{section.courseCode} · {section.sectionCode} · {section.termCode}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Lecturer's verified account email</span>
              <input type="email" value={lecturerEmail} onChange={(event) => setLecturerEmail(event.target.value)} maxLength={254} required />
            </label>
            <button className="button button-outline" type="submit" disabled={assignLecturer.isPending || !sections.data?.length}>
              {assignLecturer.isPending ? 'Assigning…' : 'Assign lecturer'}
            </button>
          </form>
        </section>
      )}

      {activeTab === 'courses' && canManage && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <CalendarDays size={20} aria-hidden="true" />
            <div>
              <h2>Open a class session</h2>
              <p>Only enrolled students appear in the session roster. Absences are created only at finalization.</p>
            </div>
          </div>
          <form className="attendance-session-form" onSubmit={submitSession}>
            <label className="field field-wide">
              <span>Course section</span>
              <select value={sessionSectionId} onChange={(event) => setSessionSectionId(event.target.value)} required>
                <option value="">Select a section</option>
                {(sections.data ?? []).map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.courseCode} · {section.sectionCode} · {section.termCode}
                  </option>
                ))}
              </select>
              {sections.error && <span className="field-error">{sections.error.message}</span>}
              {!sections.isLoading && !sections.error && !sections.data?.length && (
                <span className="field-hint">No assigned or imported sections are available yet.</span>
              )}
            </label>
            <label className="field">
              <span>Session title</span>
              <input value={sessionTitle} onChange={(event) => setSessionTitle(event.target.value)} placeholder="e.g. Week 4 lecture" maxLength={120} />
            </label>
            <label className="field">
              <span>Late after (minutes)</span>
              <input type="number" min={0} max={720} value={lateAfterMinutes} onChange={(event) => setLateAfterMinutes(Number(event.target.value))} required />
            </label>
            <label className="field">
              <span>Starts (Africa/Accra)</span>
              <input type="datetime-local" value={sessionStart} onChange={(event) => setSessionStart(event.target.value)} required />
            </label>
            <label className="field">
              <span>Ends (Africa/Accra)</span>
              <input type="datetime-local" value={sessionEnd} onChange={(event) => setSessionEnd(event.target.value)} required />
            </label>
            <label className="field">
              <span>External system (optional)</span>
              <input value={sourceSystem} onChange={(event) => setSourceSystem(event.target.value)} placeholder="e.g. campus-reader" maxLength={80} />
            </label>
            <label className="field">
              <span>External session ID (optional)</span>
              <input value={externalSessionId} onChange={(event) => setExternalSessionId(event.target.value)} placeholder="ID provided by attendance system" maxLength={160} />
            </label>
            <div className="form-actions field-wide">
              <button className="button button-primary" type="submit" disabled={createSession.isPending || !sections.data?.length}>
                {createSession.isPending ? 'Opening session…' : 'Open session'}
              </button>
            </div>
          </form>
        </section>
      )}

      {(activeTab === 'check-in' || activeTab === 'excuse') && canReviewSessions && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading attendance-panel-heading-between">
            <div className="attendance-panel-heading">
              <ClipboardCheck size={20} aria-hidden="true" />
              <div>
                <h2>{activeTab === 'excuse' ? 'Excuse a student' : 'Class sessions'}</h2>
                <p>
                  {activeTab === 'excuse'
                    ? 'Select an open class session and record an excuse with its reason.'
                    : 'Sessions are permission-filtered and limited to the latest 100.'}
                </p>
              </div>
            </div>
            <button className="button button-outline" type="button" onClick={() => void refreshAttendance()}>
              <RefreshCw size={15} aria-hidden="true" /> Refresh
            </button>
          </div>
          {sessions.isLoading ? <p className="muted-message">Loading sessions…</p> : null}
          {sessions.error && <p className="field-error" role="alert">{sessions.error.message}</p>}
          {!sessions.isLoading && !sessions.error && !sessions.data?.length && (
            <div className="attendance-empty"><CalendarDays size={22} aria-hidden="true" /><p>No sessions yet. Import a roster, then open a session for one of your sections.</p></div>
          )}
          {!!sessions.data?.length && (
            <>
              <div className="attendance-session-list">
                {sessions.data.map((session) => (
                  <button
                    className={`attendance-session-card${session.id === selectedSessionId ? ' is-selected' : ''}`}
                    key={session.id}
                    type="button"
                    onClick={() => { setSelectedSessionId(session.id); setPage(0); setRosterSearch(''); setRosterSearchInput(''); }}
                  >
                    <span className={`attendance-status status-${session.status}`}>{session.status}</span>
                    <strong>{session.courseCode} · {session.sectionCode}</strong>
                    <span>{session.title || 'Class session'} · {formatDateTime(session.startsAt)}</span>
                  </button>
                ))}
              </div>
              {selectedSession && (
                <div className="attendance-roster">
                  <div className="attendance-roster-heading">
                    <div>
                      <h3>{selectedSession.courseCode} · {selectedSession.sectionCode}</h3>
                      <p>{selectedSession.courseTitle} · {selectedSession.termCode} · {formatDateTime(selectedSession.startsAt)}–{formatDateTime(selectedSession.endsAt)}</p>
                    </div>
                    <div className="attendance-session-actions">
                      <button className="button button-outline" type="button" disabled={isExporting} onClick={() => void downloadSessionReport()}>
                        <Download size={15} aria-hidden="true" /> {isExporting ? 'Exporting…' : 'Download CSV'}
                      </button>
                      {selectedSession.status === 'open' && canManage && (
                        <button
                          className="button button-gold"
                          type="button"
                          disabled={finalizeSession.isPending}
                          onClick={() => {
                            const okay = window.confirm('Finalize this session? Every still-unmarked actively enrolled student will be recorded absent. This action closes the session.');
                            if (okay) finalizeSession.mutate(selectedSession.id);
                          }}
                        >
                          {finalizeSession.isPending ? 'Finalizing…' : 'Finalize session'}
                        </button>
                      )}
                    </div>
                  </div>
                  {!sessionIsOpen && <p className="attendance-readonly"><ShieldCheck size={16} aria-hidden="true" /> This session is closed or cancelled and can no longer be marked by lecturers.</p>}
                  {roster.isLoading ? <p className="muted-message">Loading roster…</p> : null}
                  {roster.error && <p className="field-error" role="alert">{roster.error.message}</p>}
                  {roster.data && (
                    <>
                      <p className="attendance-count">{roster.data.total.toLocaleString()} enrolled student(s) · page {page + 1} of {totalPages}</p>
                      <form
                        className="attendance-search"
                        onSubmit={(event) => {
                          event.preventDefault();
                          setRosterSearch(rosterSearchInput.trim());
                          setPage(0);
                        }}
                      >
                        <label className="field">
                          <span>Find a student by exact university number</span>
                          <input value={rosterSearchInput} onChange={(event) => setRosterSearchInput(event.target.value)} maxLength={80} />
                        </label>
                        <button className="button button-outline" type="submit">Search</button>
                        {rosterSearch && (
                          <button className="button button-quiet" type="button" onClick={() => { setRosterSearch(''); setRosterSearchInput(''); setPage(0); }}>Clear</button>
                        )}
                      </form>
                      <div className="attendance-table-wrap">
                        <table className="attendance-table">
                          <thead><tr><th>Student number</th><th>Student</th><th>Attendance</th><th>Actions</th></tr></thead>
                          <tbody>
                            {roster.data.rows.map((entry) => (
                              <tr key={entry.studentId}>
                                <td data-label="Student number">{entry.studentNumber}</td>
                                <td data-label="Student">{entry.fullName}</td>
                                <td data-label="Attendance">
                                  <span className={`attendance-status status-${entry.status}`}>{statusLabel(entry.status)}</span>
                                  {entry.firstCheckInAt && <small className="attendance-checkin">Check-in {formatDateTime(entry.firstCheckInAt)}</small>}
                                  {entry.reason && <small className="attendance-checkin">{entry.reason}</small>}
                                </td>
                                <td data-label="Actions">
                                  {((sessionIsOpen && canManage) || (selectedSession.status === 'closed' && canAdminister)) ? (
                                    <div className="attendance-row-actions">
                                      {activeTab === 'check-in' ? (
                                        <>
                                          <button className="attendance-action" type="button" disabled={updateAttendance.isPending} onClick={() => markStudent(entry.studentId, 'present', entry.status)}><Check size={14} aria-hidden="true" /> Present</button>
                                          <button className="attendance-action" type="button" disabled={updateAttendance.isPending} onClick={() => markStudent(entry.studentId, 'late', entry.status)}>Late</button>
                                        </>
                                      ) : excusingStudentId === entry.studentId ? (
                                        <div className="attendance-excuse">
                                          <input aria-label={`Reason for excusing ${entry.fullName}`} value={excuseReason} onChange={(event) => setExcuseReason(event.target.value)} placeholder="Reason required" maxLength={500} />
                                          <button className="attendance-action" type="button" disabled={!excuseReason.trim() || updateAttendance.isPending} onClick={() => markStudent(entry.studentId, 'excused', entry.status, excuseReason)}>Save</button>
                                          <button className="attendance-action" type="button" onClick={() => { setExcusingStudentId(''); setExcuseReason(''); }}>Cancel</button>
                                        </div>
                                      ) : (
                                        <button className="attendance-action" type="button" disabled={updateAttendance.isPending} onClick={() => { setExcusingStudentId(entry.studentId); setExcuseReason(''); }}>Excuse</button>
                                      )}
                                    </div>
                                  ) : <span className="muted-message">Read only</span>}
                                </td>
                              </tr>
                            ))}
                            {!roster.data.rows.length && <tr><td colSpan={4}>No active enrolments were found for this section.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                      <div className="attendance-pagination">
                        <button className="button button-outline" type="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft size={16} aria-hidden="true" /> Previous</button>
                        <span>Showing {roster.data.total ? page * PAGE_SIZE + 1 : 0}–{Math.min((page + 1) * PAGE_SIZE, roster.data.total)} of {roster.data.total.toLocaleString()}</span>
                        <button className="button button-outline" type="button" disabled={(page + 1) * PAGE_SIZE >= roster.data.total} onClick={() => setPage((value) => value + 1)}>Next <ChevronRight size={16} aria-hidden="true" /></button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {activeTab === 'history' && canAdminister && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading attendance-panel-heading-between">
            <div className="attendance-panel-heading">
              <CircleAlert size={20} aria-hidden="true" />
              <div>
                <h2>External event exceptions</h2>
                <p>Unresolved events can be retried after correcting roster or session mappings. Events still outside the valid session or roster rules remain rejected.</p>
              </div>
            </div>
            <button
              className="button button-outline"
              type="button"
              disabled={retryEvents.isPending || !exceptions.data?.length}
              onClick={() => retryEvents.mutate()}
            >
              <RefreshCw size={15} aria-hidden="true" /> {retryEvents.isPending ? 'Retrying…' : 'Retry unresolved'}
            </button>
          </div>
          {exceptions.isLoading && <p className="muted-message">Loading event exceptions…</p>}
          {exceptions.error && <p className="field-error" role="alert">{exceptions.error.message}</p>}
          {exceptions.data?.length ? (
            <div className="attendance-table-wrap">
              <table className="attendance-table">
                <thead><tr><th>State</th><th>Student</th><th>Session</th><th>Source event</th><th>Details</th></tr></thead>
                <tbody>
                  {exceptions.data.map((item) => (
                    <tr key={item.id}>
                      <td data-label="State"><span className={`attendance-status status-${item.processingStatus}`}>{item.processingStatus}</span></td>
                      <td data-label="Student">{item.studentNumber}</td>
                      <td data-label="Session">{item.externalSessionId}</td>
                      <td data-label="Source event">{item.sourceSystem} · {item.eventType} · {formatDateTime(item.occurredAt)}</td>
                      <td data-label="Details">{item.errorMessage ?? 'Needs review'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : !exceptions.isLoading && !exceptions.error ? (
            <div className="attendance-empty"><CircleCheck size={22} aria-hidden="true" /><p>No unmatched or rejected events in the latest 100 results.</p></div>
          ) : null}
        </section>
      )}

      {activeTab === 'history' && access.data?.student && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <UserRound size={20} aria-hidden="true" />
            <div>
              <h2>My attendance</h2>
              <p>{access.data.student.fullName} · {access.data.student.studentNumber}</p>
            </div>
          </div>
          {studentRecords.isLoading && <p className="muted-message">Loading your attendance…</p>}
          {studentRecords.error && <p className="field-error" role="alert">{studentRecords.error.message}</p>}
          {studentRecords.data?.length ? (
            <div className="attendance-student-records">
              {studentRecords.data.map((record) => (
                <article className="attendance-student-record" key={record.id}>
                  <div><strong>{record.courseCode} · {record.sectionCode}</strong><span>{record.courseTitle} · {record.termCode}</span><small>{formatDateTime(record.startsAt)} · {record.sessionTitle}</small></div>
                  <span className={`attendance-status status-${record.status}`}>{record.status}</span>
                </article>
              ))}
            </div>
          ) : !studentRecords.isLoading && !studentRecords.error ? (
            <div className="attendance-empty"><ClipboardCheck size={22} aria-hidden="true" /><p>No finalized attendance records are available yet.</p></div>
          ) : null}
        </section>
      )}

      {activeTab === 'history' && !access.data?.student && !canAdminister && !roles.includes('auditor') && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <History size={20} aria-hidden="true" />
            <div>
              <h2>Attendance history</h2>
              <p>Class attendance records are available from the selected session in Check in.</p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'check-in' && !canReviewSessions && (
        <section className="attendance-panel attendance-student-checkin">
          {checkInSession ? (
            <div className="attendance-checkin-class-summary">
              <div>
                <span>Checking in for</span>
                <h2>{checkInSession.className} ({checkInSession.course})</h2>
              </div>
              <button className="button button-outline" type="button" onClick={changeStudentCheckInClass} disabled={isVerifyingClassCode}>
                Change
              </button>
            </div>
          ) : (
            <>
              <div className="attendance-panel-heading">
                <BookOpen size={20} aria-hidden="true" />
                <div>
                  <h2>Which class are you in?</h2>
                  <p>Enter your class name and course to start check-in.</p>
                </div>
              </div>
              <form className="attendance-checkin-class-form" onSubmit={startStudentCheckIn}>
                <label className="field">
                  <span>Class name</span>
                  <input
                    type="text"
                    value={checkInClassName}
                    onChange={(event) => {
                      setCheckInClassName(event.target.value);
                      setCheckInClassError('');
                    }}
                    required
                  />
                </label>
                <label className="field">
                  <span>Course</span>
                  <input
                    type="text"
                    value={checkInCourse}
                    onChange={(event) => {
                      setCheckInCourse(event.target.value);
                      setCheckInClassError('');
                    }}
                    required
                  />
                </label>
                <button className="button button-primary" type="submit" disabled={!checkInClassName.trim() || !checkInCourse.trim()}>
                  Start check-in
                </button>
              </form>
              {checkInClassError && <p className="field-error" role="alert">{checkInClassError}</p>}
            </>
          )}

          <div className={`attendance-checkin-status is-${checkInStatusState}`} role="status" aria-live="polite">
            <strong>{checkInStatus}</strong>
            {checkInSession && checkInStatusState === 'in-progress' && (
              <span>{remainingCheckInSteps} required step{remainingCheckInSteps === 1 ? '' : 's'} remaining.</span>
            )}
            {checkInSession && checkInStatusState === 'not-started' && (
              <span>Complete all {requiredCheckInSteps.length} required steps to be marked present.</span>
            )}
            {!checkInSession && <span>Enter your class and course to unlock check-in.</span>}
          </div>

          <ol className="attendance-checkin-steps">
            <li className={checkInSteps.studentId ? 'is-complete' : ''}>
              <span className={`attendance-step-indicator${checkInSteps.studentId ? ' is-complete' : ''}`} aria-hidden="true">
                {checkInSteps.studentId && <Check size={17} />}
              </span>
              <div className="attendance-step-content">
                <strong>Tap your student ID</strong>
                <span>Required</span>
              </div>
              <button
                className="button button-outline"
                type="button"
                disabled={!checkInSession || checkInSteps.studentId}
                onClick={() => setCheckInSteps((steps) => ({ ...steps, studentId: true }))}
              >
                {checkInSteps.studentId ? 'Done' : 'Simulate'}
              </button>
            </li>
            <li className={checkInSteps.fingerprint ? 'is-complete' : ''}>
              <span className={`attendance-step-indicator${checkInSteps.fingerprint ? ' is-complete' : ''}`} aria-hidden="true">
                {checkInSteps.fingerprint && <Check size={17} />}
              </span>
              <div className="attendance-step-content">
                <strong>Press your finger on the scanner</strong>
                <span>Required</span>
              </div>
              <button
                className="button button-outline"
                type="button"
                disabled={!checkInSession || checkInSteps.fingerprint}
                onClick={() => setCheckInSteps((steps) => ({ ...steps, fingerprint: true }))}
              >
                {checkInSteps.fingerprint ? 'Done' : 'Simulate'}
              </button>
            </li>
            <li className={checkInSteps.classCode ? 'is-complete' : ''}>
              <span className={`attendance-step-indicator${checkInSteps.classCode ? ' is-complete' : ''}`} aria-hidden="true">
                {checkInSteps.classCode && <Check size={17} />}
              </span>
              <div className="attendance-step-content">
                <strong>Enter the class code or face check</strong>
                <span>{checkInSession?.mode === 'B' ? 'Required' : 'Not required for this session'}</span>
              </div>
              <form className="attendance-class-code-form" onSubmit={submitClassCode}>
                <label className="field">
                  <span className="sr-only">Class code</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={classCode}
                    onChange={(event) => {
                      setClassCode(event.target.value);
                      setClassCodeError('');
                    }}
                    aria-label="Class code"
                    aria-invalid={Boolean(classCodeError)}
                    aria-describedby={classCodeError ? 'attendance-class-code-error' : undefined}
                    maxLength={6}
                    disabled={!checkInSession || checkInSession.mode !== 'B' || checkInSteps.classCode}
                  />
                </label>
                <button
                  className="button button-outline"
                  type="submit"
                  disabled={!checkInSession || checkInSession.mode !== 'B' || classCode.length !== 6 || isVerifyingClassCode || checkInSteps.classCode}
                >
                  {isVerifyingClassCode ? 'Checking…' : checkInSteps.classCode ? 'Done' : 'Submit'}
                </button>
              </form>
              {classCodeError && <span className="field-error attendance-class-code-error" id="attendance-class-code-error" role="alert">{classCodeError}</span>}
            </li>
          </ol>
        </section>
      )}

      {activeTab === 'courses' && !canManage && !canAdminister && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <BookOpen size={20} aria-hidden="true" />
            <div>
              <h2>Courses</h2>
              <p>Course assignments are maintained by the Registrar. Check History for attendance records associated with your courses.</p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'excuse' && !canReviewSessions && (
        <section className="attendance-panel">
          <div className="attendance-panel-heading">
            <ShieldCheck size={20} aria-hidden="true" />
            <div>
              <h2>Request an excuse</h2>
              <p>Contact your lecturer to request an excuse. Approved excused attendance will appear in History.</p>
            </div>
          </div>
        </section>
      )}

    </section>
    <nav className="attendance-bottom-nav" aria-label="Attendance sections">
      <div className="attendance-bottom-nav-inner">
        <button
          id="attendance-tab-check-in"
          type="button"
          aria-controls="attendance-tabpanel"
          aria-current={activeTab === 'check-in' ? 'page' : undefined}
          onClick={() => setActiveTab('check-in')}
        >
          <Check size={19} aria-hidden="true" />
          <span>Check in</span>
        </button>
        <button
          id="attendance-tab-courses"
          type="button"
          aria-controls="attendance-tabpanel"
          aria-current={activeTab === 'courses' ? 'page' : undefined}
          onClick={() => setActiveTab('courses')}
        >
          <BookOpen size={19} aria-hidden="true" />
          <span>Courses</span>
        </button>
        <button
          id="attendance-tab-history"
          type="button"
          aria-controls="attendance-tabpanel"
          aria-current={activeTab === 'history' ? 'page' : undefined}
          onClick={() => setActiveTab('history')}
        >
          <History size={19} aria-hidden="true" />
          <span>History</span>
        </button>
        <button
          id="attendance-tab-excuse"
          type="button"
          aria-controls="attendance-tabpanel"
          aria-current={activeTab === 'excuse' ? 'page' : undefined}
          onClick={() => setActiveTab('excuse')}
        >
          <ShieldCheck size={19} aria-hidden="true" />
          <span>Excuse</span>
        </button>
      </div>
    </nav>
    </div>
  );
}

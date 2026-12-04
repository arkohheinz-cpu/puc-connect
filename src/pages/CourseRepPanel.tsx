import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellRing,
  CalendarDays,
  Check,
  Clock3,
  Megaphone,
  Pencil,
  Play,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  createAttendanceSession,
  createCourseAnnouncement,
  createCourseLiveUpdate,
  deleteCourseTimetableEntry,
  generateUUID,
  getAttendanceRosterPage,
  getAuthSession,
  listAttendanceSessions,
  listCourseAnnouncements,
  listCourseClassSections,
  listCourseClassStatuses,
  listCourseLiveUpdates,
  listCourseRepClassOptions,
  listCourseTimetable,
  saveCourseTimetableEntry,
  setCourseClassStatus,
} from '../api';
import supabase from '../supabase';
import type { AttendanceRosterEntry, AttendanceSession, CourseTimetableEntry } from '../types';

const weekDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const classStatuses = [
  { value: 'holding', label: 'Class Holding' },
  { value: 'cancelled', label: 'Class Cancelled' },
  { value: 'lecturer_late', label: 'Lecturer Late' },
] as const;

async function loadAttendanceRoster(session: AttendanceSession): Promise<AttendanceRosterEntry[]> {
  const pageSize = 500;
  const firstPage = await getAttendanceRosterPage({
    sectionId: session.sectionId,
    sessionId: session.id,
    offset: 0,
    pageSize,
  });
  const rows = [...firstPage.rows];
  for (let offset = rows.length; offset < firstPage.total; offset += pageSize) {
    const page = await getAttendanceRosterPage({
      sectionId: session.sectionId,
      sessionId: session.id,
      offset,
      pageSize,
    });
    rows.push(...page.rows);
  }
  return rows;
}

function displayTime(value: string): string {
  return value.slice(0, 5);
}

export default function CourseRepPanel() {
  const queryClient = useQueryClient();
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [title, setTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [liveMessage, setLiveMessage] = useState('');
  const [subject, setSubject] = useState('');
  const [weekday, setWeekday] = useState(new Date().getDay());
  const [startsAt, setStartsAt] = useState('08:00');
  const [endsAt, setEndsAt] = useState('09:00');
  const [venue, setVenue] = useState('');
  const [lecturer, setLecturer] = useState('');
  const [editingTimetableId, setEditingTimetableId] = useState<string | undefined>();
  const [realtimeError, setRealtimeError] = useState<string | null>(null);

  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: ({ signal }) => getAuthSession(signal),
  });
  const isAdmin = auth.data?.user?.role === 'admin' || auth.data?.user?.role === 'super_admin';
  const isCourseRep = auth.data?.user?.role === 'course_rep';
  const classAssigned = isCourseRep ? auth.data?.user?.classAssigned ?? '' : selectedClass;
  const classOptions = useQuery({
    queryKey: ['course-rep-class-options'],
    queryFn: listCourseRepClassOptions,
    enabled: isAdmin,
  });
  const sections = useQuery({
    queryKey: ['course-class-sections', classAssigned],
    queryFn: () => listCourseClassSections(classAssigned),
    enabled: Boolean(classAssigned),
  });
  const announcements = useQuery({
    queryKey: ['course-announcements', classAssigned],
    queryFn: () => listCourseAnnouncements(classAssigned),
    enabled: Boolean(classAssigned),
  });
  const statuses = useQuery({
    queryKey: ['course-class-status', classAssigned],
    queryFn: () => listCourseClassStatuses(classAssigned),
    enabled: Boolean(classAssigned),
  });
  const timetable = useQuery({
    queryKey: ['course-timetable', classAssigned],
    queryFn: () => listCourseTimetable(classAssigned),
    enabled: Boolean(classAssigned),
  });
  const liveUpdates = useQuery({
    queryKey: ['course-live-updates', classAssigned],
    queryFn: () => listCourseLiveUpdates(classAssigned),
    enabled: Boolean(classAssigned),
  });
  const sessions = useQuery({
    queryKey: ['attendance-sessions'],
    queryFn: () => listAttendanceSessions(),
    enabled: Boolean(classAssigned),
  });

  useEffect(() => {
    if (isCourseRep && auth.data?.user?.classAssigned) {
      setSelectedClass(auth.data.user.classAssigned);
    } else if (isAdmin && !selectedClass && classOptions.data?.length) {
      setSelectedClass(classOptions.data[0]);
    } else if (isAdmin && selectedClass && classOptions.data && !classOptions.data.includes(selectedClass)) {
      setSelectedClass(classOptions.data[0] ?? '');
    }
  }, [auth.data?.user?.classAssigned, classOptions.data, isAdmin, isCourseRep, selectedClass]);

  useEffect(() => {
    setSelectedSectionId('');
    setSelectedSessionId('');
  }, [classAssigned]);

  useEffect(() => {
    if (!sections.data?.length) {
      setSelectedSectionId('');
      return;
    }
    if (!sections.data.some((section) => section.id === selectedSectionId)) {
      setSelectedSectionId(sections.data[0].id);
    }
  }, [sections.data, selectedSectionId]);

  const selectedSession = useMemo(() => (
    sessions.data?.find((session) => (
      session.id === selectedSessionId
      && session.sectionId === selectedSectionId
      && session.status === 'open'
    ))
      ?? sessions.data?.find((session) => session.sectionId === selectedSectionId && session.status === 'open')
      ?? null
  ), [selectedSectionId, selectedSessionId, sessions.data]);
  useEffect(() => {
    if (selectedSession?.id && selectedSession.id !== selectedSessionId) {
      setSelectedSessionId(selectedSession.id);
    } else if (!selectedSession && selectedSessionId) {
      setSelectedSessionId('');
    }
  }, [selectedSession, selectedSessionId]);

  const roster = useQuery({
    queryKey: ['course-rep-roster', selectedSession?.id],
    queryFn: () => {
      if (!selectedSession) throw new Error('Start or select an open attendance session.');
      return loadAttendanceRoster(selectedSession);
    },
    enabled: Boolean(selectedSession),
  });

  useEffect(() => {
    if (!classAssigned) return;
    const channel = supabase
      .channel(`course-rep-control-${classAssigned}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'course_announcements',
        filter: `class_assigned=eq.${classAssigned}`,
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-announcements', classAssigned] });
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'course_class_status',
        filter: `class_assigned=eq.${classAssigned}`,
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-class-status', classAssigned] });
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'course_timetable',
        filter: `class_assigned=eq.${classAssigned}`,
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-timetable', classAssigned] });
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'course_live_updates',
        filter: `class_assigned=eq.${classAssigned}`,
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-live-updates', classAssigned] });
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'attendance_records',
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-rep-roster'] });
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'attendance_sessions',
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['attendance-sessions'] });
      })
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') setRealtimeError(null);
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeError(error?.message ?? `Live updates unavailable (${status}).`);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [classAssigned, queryClient]);

  const refreshClass = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['course-announcements', classAssigned] }),
      queryClient.invalidateQueries({ queryKey: ['course-class-status', classAssigned] }),
      queryClient.invalidateQueries({ queryKey: ['course-timetable', classAssigned] }),
      queryClient.invalidateQueries({ queryKey: ['course-live-updates', classAssigned] }),
    ]);
  };
  const postAnnouncement = useMutation({
    mutationFn: () => createCourseAnnouncement({ classAssigned, title, body: announcementBody }),
    onSuccess: async () => {
      toast.success('Class announcement posted.');
      setTitle('');
      setAnnouncementBody('');
      await queryClient.invalidateQueries({ queryKey: ['course-announcements', classAssigned] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not post this announcement.'),
  });
  const updateStatus = useMutation({
    mutationFn: (status: typeof classStatuses[number]['value']) => setCourseClassStatus({ classAssigned, status }),
    onSuccess: refreshClass,
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not update class status.'),
  });
  const saveTimetable = useMutation({
    mutationFn: () => saveCourseTimetableEntry({
      id: editingTimetableId,
      classAssigned,
      subject,
      weekday,
      startsAt,
      endsAt,
      venue,
      lecturer,
    }),
    onSuccess: async () => {
      toast.success('Timetable entry saved.');
      resetTimetableForm();
      await queryClient.invalidateQueries({ queryKey: ['course-timetable', classAssigned] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not save this timetable entry.'),
  });
  const deleteTimetable = useMutation({
    mutationFn: deleteCourseTimetableEntry,
    onSuccess: async () => {
      toast.success('Timetable entry removed.');
      await queryClient.invalidateQueries({ queryKey: ['course-timetable', classAssigned] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not remove this timetable entry.'),
  });
  const postLiveUpdate = useMutation({
    mutationFn: () => createCourseLiveUpdate({ classAssigned, message: liveMessage }),
    onSuccess: async () => {
      toast.success('Live class update sent.');
      setLiveMessage('');
      await queryClient.invalidateQueries({ queryKey: ['course-live-updates', classAssigned] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not send this live update.'),
  });
  const startAttendance = useMutation({
    mutationFn: () => {
      if (!selectedSectionId) throw new Error('Select a class section first.');
      const start = new Date();
      return createAttendanceSession({
        sectionId: selectedSectionId,
        title: `Course Rep attendance - ${classAssigned}`,
        startsAt: start.toISOString(),
        endsAt: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(),
        lateAfterMinutes: 15,
        sourceSystem: 'esp32-steno',
        externalSessionId: generateUUID(),
      });
    },
    onSuccess: async (id) => {
      toast.success('ESP32 Steno attendance session opened.');
      setSelectedSessionId(id);
      await queryClient.invalidateQueries({ queryKey: ['attendance-sessions'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not start attendance.'),
  });

  function resetTimetableForm() {
    setEditingTimetableId(undefined);
    setSubject('');
    setWeekday(new Date().getDay());
    setStartsAt('08:00');
    setEndsAt('09:00');
    setVenue('');
    setLecturer('');
  }

  function editTimetableEntry(entry: CourseTimetableEntry) {
    setEditingTimetableId(entry.id);
    setSubject(entry.subject);
    setWeekday(entry.weekday);
    setStartsAt(displayTime(entry.startsAt));
    setEndsAt(displayTime(entry.endsAt));
    setVenue(entry.venue);
    setLecturer(entry.lecturer);
  }

  function submitAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    postAnnouncement.mutate();
  }

  function submitTimetable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (startsAt >= endsAt) {
      toast.error('The timetable end time must be after its start time.');
      return;
    }
    saveTimetable.mutate();
  }

  function submitLiveUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    postLiveUpdate.mutate();
  }

  if (!classAssigned && isCourseRep) {
    return (
      <section className="course-rep-page">
        <p className="field-error" role="alert">
          This Course Rep account has no assigned class. Ask an administrator to set classAssigned.
        </p>
      </section>
    );
  }

  const currentStatus = statuses.data?.[0] ?? null;
  const currentOpenSession = sessions.data?.find(
    (session) => session.sectionId === selectedSectionId && session.status === 'open',
  );
  const sessionForRoster = selectedSession ?? currentOpenSession ?? null;

  return (
    <section className="course-rep-page">
      <header className="course-rep-header">
        <div>
          <span className="course-rep-kicker">{isAdmin ? 'ADMINISTRATOR' : 'COURSE REP'} CONTROL</span>
          <h1>My Class Control</h1>
          <p>Manage announcements, attendance, class status, timetable, and live updates.</p>
        </div>
        {isAdmin ? (
          <label className="course-rep-class-select">
            Select class or course
            <select value={classAssigned} onChange={(event) => setSelectedClass(event.target.value)}>
              {(classOptions.data ?? []).map((value) => <option value={value} key={value}>{value}</option>)}
            </select>
          </label>
        ) : (
          <span className="course-rep-assignment">COURSE REP — {classAssigned}</span>
        )}
      </header>

      {realtimeError && <p className="course-rep-realtime-error" role="status">{realtimeError}</p>}
      {classOptions.error && <p className="field-error" role="alert">Could not load class options: {classOptions.error.message}</p>}
      {sections.error && <p className="field-error" role="alert">Could not load assigned sections: {sections.error.message}</p>}
      {announcements.error && <p className="field-error" role="alert">Could not load class announcements: {announcements.error.message}</p>}
      {statuses.error && <p className="field-error" role="alert">Could not load class status: {statuses.error.message}</p>}
      {timetable.error && <p className="field-error" role="alert">Could not load timetable: {timetable.error.message}</p>}
      {liveUpdates.error && <p className="field-error" role="alert">Could not load live updates: {liveUpdates.error.message}</p>}
      {classAssigned && (
        <div className="course-rep-grid">
          <section className="academic-form-panel course-rep-panel" aria-labelledby="course-announcement-heading">
            <div className="academic-panel-heading">
              <span className="academic-panel-icon"><Megaphone size={19} aria-hidden="true" /></span>
              <div><span className="eyebrow">Class communication</span><h2 id="course-announcement-heading">Class Announcement</h2></div>
            </div>
            <form className="course-rep-form" onSubmit={submitAnnouncement}>
              <label className="field">Title<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={140} /></label>
              <label className="field">Announcement<textarea value={announcementBody} onChange={(event) => setAnnouncementBody(event.target.value)} required rows={3} maxLength={2000} /></label>
              <button className="button button-primary" type="submit" disabled={postAnnouncement.isPending}>
                {postAnnouncement.isPending ? 'Posting…' : 'Post announcement'}
              </button>
            </form>
            <div className="course-rep-announcement-list">
              {(announcements.data ?? []).map((item) => (
                <article className="course-rep-announcement" key={item.id}>
                  <span className="course-rep-badge">From Course Rep</span>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                  <time>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.createdAt))}</time>
                </article>
              ))}
              {!announcements.isLoading && !announcements.data?.length && <p className="muted-message">No announcements for this class yet.</p>}
            </div>
          </section>

          <section className="academic-form-panel course-rep-panel" aria-labelledby="class-status-heading">
            <div className="academic-panel-heading">
              <span className="academic-panel-icon"><BellRing size={19} aria-hidden="true" /></span>
              <div><span className="eyebrow">Today's class</span><h2 id="class-status-heading">Class Status</h2></div>
            </div>
            <div className="course-rep-status-buttons">
              {classStatuses.map((status) => (
                <button
                  className={`button ${currentStatus?.status === status.value ? 'button-primary' : 'button-outline'}`}
                  type="button"
                  key={status.value}
                  disabled={updateStatus.isPending}
                  onClick={() => updateStatus.mutate(status.value)}
                >
                  {currentStatus?.status === status.value && <Check size={15} aria-hidden="true" />}
                  {status.label}
                </button>
              ))}
            </div>
            <p className="course-rep-help">
              {currentStatus ? `Current status: ${classStatuses.find((status) => status.value === currentStatus.status)?.label}` : 'No status update has been posted today.'}
            </p>
          </section>

          <section className="academic-form-panel course-rep-panel" aria-labelledby="attendance-session-heading">
            <div className="academic-panel-heading">
              <span className="academic-panel-icon"><Users size={19} aria-hidden="true" /></span>
              <div><span className="eyebrow">ESP32 Steno</span><h2 id="attendance-session-heading">Attendance</h2></div>
            </div>
            <label className="field">
              Class section
              <select value={selectedSectionId} onChange={(event) => setSelectedSectionId(event.target.value)}>
                {(sections.data ?? []).map((section) => (
                  <option value={section.id} key={section.id}>{section.courseCode} · {section.sectionCode}</option>
                ))}
              </select>
            </label>
            <button
              className="button button-primary course-rep-start-attendance"
              type="button"
              disabled={!selectedSectionId || Boolean(currentOpenSession) || startAttendance.isPending}
              onClick={() => startAttendance.mutate()}
            >
              <Play size={16} aria-hidden="true" />
              {startAttendance.isPending ? 'Starting…' : currentOpenSession ? 'Attendance in progress' : 'Start Attendance'}
            </button>
            {sessionForRoster && (
              <>
                <p className="course-rep-session-code">
                  ESP32 session ID: <code>{sessionForRoster.externalSessionId ?? sessionForRoster.id}</code>
                </p>
                {roster.isLoading ? <p className="muted-message">Loading live attendance…</p> : roster.error ? (
                  <p className="field-error" role="alert">Could not load the live attendance list: {roster.error.message}</p>
                ) : (
                  <ul className="course-rep-roster">
                    {(roster.data ?? []).map((entry) => (
                      <li key={entry.studentId}>
                        <span>{entry.fullName}</span>
                        <strong className={`attendance-status status-${entry.status}`}>{entry.status === 'pending' ? 'Waiting' : entry.status}</strong>
                      </li>
                    ))}
                    {!roster.data?.length && <li className="muted-message">No students are enrolled in this section.</li>}
                  </ul>
                )}
              </>
            )}
          </section>

          <section className="academic-form-panel course-rep-panel" aria-labelledby="live-update-heading">
            <div className="academic-panel-heading">
              <span className="academic-panel-icon"><Clock3 size={19} aria-hidden="true" /></span>
              <div><span className="eyebrow">Live communication</span><h2 id="live-update-heading">Quick Live Update</h2></div>
            </div>
            <form className="course-rep-form" onSubmit={submitLiveUpdate}>
              <label className="field">Message<textarea value={liveMessage} onChange={(event) => setLiveMessage(event.target.value)} required rows={2} maxLength={500} placeholder="Come to Room 4, not Room 2" /></label>
              <button className="button button-primary" type="submit" disabled={postLiveUpdate.isPending}>
                {postLiveUpdate.isPending ? 'Sending…' : 'Send live update'}
              </button>
            </form>
            <ul className="course-rep-live-list">
              {(liveUpdates.data ?? []).slice(0, 5).map((update) => (
                <li key={update.id}>
                  <span>{update.message}</span>
                  <time>{new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(update.createdAt))}</time>
                </li>
              ))}
              {!liveUpdates.data?.length && <li className="muted-message">No live updates today.</li>}
            </ul>
          </section>

          <section className="academic-form-panel course-rep-panel course-rep-timetable" aria-labelledby="rep-timetable-heading">
            <div className="academic-panel-heading">
              <span className="academic-panel-icon"><CalendarDays size={19} aria-hidden="true" /></span>
              <div><span className="eyebrow">Class schedule</span><h2 id="rep-timetable-heading">Timetable</h2></div>
            </div>
            <form className="course-rep-timetable-form" onSubmit={submitTimetable}>
              <label className="field">Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} required maxLength={140} /></label>
              <label className="field">Day<select value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>{weekDays.map((day, index) => <option value={index} key={day}>{day}</option>)}</select></label>
              <label className="field">Start time<input type="time" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required /></label>
              <label className="field">End time<input type="time" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required /></label>
              <label className="field">Venue<input value={venue} onChange={(event) => setVenue(event.target.value)} required maxLength={120} /></label>
              <label className="field">Lecturer<input value={lecturer} onChange={(event) => setLecturer(event.target.value)} required maxLength={120} /></label>
              <div className="course-rep-form-actions">
                <button className="button button-primary" type="submit" disabled={saveTimetable.isPending}>
                  {saveTimetable.isPending ? 'Saving…' : editingTimetableId ? 'Update timetable entry' : 'Add timetable entry'}
                </button>
                {editingTimetableId && <button className="button button-outline" type="button" onClick={resetTimetableForm}>Cancel edit</button>}
              </div>
            </form>
            <div className="course-rep-timetable-list">
              {(timetable.data ?? []).map((entry) => (
                <article className="course-rep-timetable-entry" key={entry.id}>
                  <div>
                    <strong>{weekDays[entry.weekday]} · {displayTime(entry.startsAt)}–{displayTime(entry.endsAt)}</strong>
                    <span>{entry.subject} · {entry.venue} · {entry.lecturer}</span>
                  </div>
                  <button className="button button-quiet" type="button" aria-label={`Edit ${entry.subject}`} onClick={() => editTimetableEntry(entry)}><Pencil size={15} aria-hidden="true" /></button>
                  <button className="button button-quiet" type="button" aria-label={`Delete ${entry.subject}`} disabled={deleteTimetable.isPending} onClick={() => deleteTimetable.mutate(entry.id)}><Trash2 size={15} aria-hidden="true" /></button>
                </article>
              ))}
              {!timetable.data?.length && <p className="muted-message">No timetable entries have been added for this class.</p>}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useContext } from 'react';
import { toast } from 'sonner';
import {
  AcademicCalendarGrid,
  calendarDateKey,
  calendarMonthRange,
  calendarMonthStart,
} from '../components/AcademicCalendarGrid';
import {
  getAttendanceAccess,
  getAuthSession,
  getStats,
  getStudent,
  getStudentAttendanceRecords,
  listCourseAnnouncements,
  listCourseClassStatuses,
  listCourseLiveUpdates,
  listCourseTimetable,
  listAcademicCalendarEvents,
  listAttendanceSessions,
  listDashboardAttendanceRecords,
  listAttendanceSections,
  listStudyResources,
} from '../api';
import {
  getAttendanceByLevel,
  getAttendanceChartDisplayData,
  summarizeDashboardAttendance,
} from '../lib/dashboardAttendance';
import supabase from '../supabase';
import { AdminPreviewContext } from '../contexts/AdminPreviewContext';
import type {
  AttendanceStatus,
  AttendanceSession,
  DashboardAttendanceRecord,
  StudyResource,
} from '../types';

const attendanceStatuses: { status: Exclude<AttendanceStatus, 'pending'>; label: string; color: string }[] = [
  { status: 'present', label: 'Present', color: 'present' },
  { status: 'late', label: 'Late', color: 'late' },
  { status: 'absent', label: 'Absent', color: 'absent' },
  { status: 'excused', label: 'Excused', color: 'excused' },
];

const galleryImages = [
  {
    src: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=480&q=75',
    alt: 'University students celebrating at a campus event',
  },
  {
    src: 'https://images.unsplash.com/photo-1517486808906-6ca8b3f04846?auto=format&fit=crop&w=480&q=75',
    alt: 'Students meeting together on campus',
  },
  {
    src: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=480&q=75',
    alt: 'University graduation ceremony',
  },
  {
    src: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=480&q=75',
    alt: 'Students collaborating in a study group',
  },
];

const DashboardChart = lazy(() => import('./DashboardChart'));

export default function Dashboard() {
  const adminPreview = useContext(AdminPreviewContext);
  const [location, navigate] = useLocation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [today] = useState(() => calendarDateKey(new Date()));
  const [selectedDate, setSelectedDate] = useState(today);
  const [month, setMonth] = useState(calendarMonthStart());
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: ({ signal }) => getAuthSession(signal),
  });
  const studentId = auth.data?.user?.studentId;
  const profile = useQuery({
    queryKey: ['student', studentId],
    queryFn: () => {
      if (studentId == null) throw new Error('Your profile is not set up.');
      return getStudent(studentId);
    },
    enabled: studentId != null,
  });
  const stats = useQuery({ queryKey: ['stats'], queryFn: getStats });
  const resources = useQuery({
    queryKey: ['study-resources', profile.data?.program ?? ''],
    queryFn: () => listStudyResources(profile.data?.program),
    enabled: Boolean(profile.data),
  });
  const access = useQuery({
    queryKey: ['attendance-access'],
    queryFn: getAttendanceAccess,
  });
  const sections = useQuery({
    queryKey: ['attendance-sections'],
    queryFn: listAttendanceSections,
    enabled: access.isSuccess,
  });
  const attendanceRecords = useQuery({
    queryKey: ['attendance-student-records', access.data?.student?.id],
    queryFn: () => {
      if (!access.data?.student) throw new Error('Your student record is not linked.');
      return getStudentAttendanceRecords(access.data.student.id);
    },
    enabled: Boolean(access.data?.student),
  });
  const range = useMemo(() => calendarMonthRange(month), [month]);
  const attendanceRange = useMemo(() => getDashboardAttendanceRange(today), [today]);
  const events = useQuery({
    queryKey: ['academic-calendar-events', range.from],
    queryFn: () => listAcademicCalendarEvents(range.from, range.to),
  });
  const sessions = useQuery({
    queryKey: ['attendance-sessions', range.from],
    queryFn: () => listAttendanceSessions(range.from, range.to),
  });
  const dashboardAttendance = useQuery({
    queryKey: ['dashboard-attendance', attendanceRange.from, attendanceRange.to],
    queryFn: () => listDashboardAttendanceRecords(attendanceRange.from, attendanceRange.to),
  });
  const courseAnnouncements = useQuery({
    queryKey: ['course-announcements'],
    queryFn: () => listCourseAnnouncements(),
  });
  const courseStatuses = useQuery({
    queryKey: ['course-class-status'],
    queryFn: () => listCourseClassStatuses(),
  });
  const courseTimetable = useQuery({
    queryKey: ['course-timetable'],
    queryFn: () => listCourseTimetable(),
  });
  const courseLiveUpdates = useQuery({
    queryKey: ['course-live-updates'],
    queryFn: () => listCourseLiveUpdates(),
  });

  useEffect(() => {
    const userId = auth.data?.user?.id;
    if (!userId) return;

    const channel = supabase
      .channel(`dashboard-attendance-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_records' },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance'] });
          void queryClient.invalidateQueries({ queryKey: ['attendance-student-records'] });
        },
      )
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeError(null);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeError(error?.message ?? `Realtime subscription status: ${status}`);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [auth.data?.user?.id, queryClient]);

  useEffect(() => {
    const userId = auth.data?.user?.id;
    if (!userId) return;

    const channel = supabase
      .channel(`dashboard-course-updates-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'course_announcements' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-announcements'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'course_class_status' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-class-status'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'course_timetable' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['course-timetable'] });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'course_live_updates' }, (payload) => {
        const update = payload.new as { class_assigned?: string; message?: string };
        if (update.message) {
          toast.info(`${update.class_assigned ?? 'Class'}: ${update.message}`);
        }
        void queryClient.invalidateQueries({ queryKey: ['course-live-updates'] });
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [auth.data?.user?.id, queryClient]);

  const displayName = profile.data?.name || auth.data?.user?.email.split('@')[0] || 'student';
  const latestResources = resources.data?.slice(0, 4) ?? [];
  const records = attendanceRecords.data ?? [];
  const statusCounts = attendanceStatuses.map(({ status, label, color }) => ({
    label,
    color,
    count: records.filter((record) => record.status === status).length,
  }));
  const eligibleAttendance = records.length - (statusCounts.find((item) => item.color === 'excused')?.count ?? 0);
  const attendedCount = (statusCounts.find((item) => item.color === 'present')?.count ?? 0)
    + (statusCounts.find((item) => item.color === 'late')?.count ?? 0);
  const attendanceRate = eligibleAttendance
    ? `${Math.round((attendedCount / eligibleAttendance) * 100)}%`
    : '—';
  const eventCount = events.data?.length;
  const dashboardRecords = dashboardAttendance.data ?? [];
  const todayRecords = dashboardRecords.filter((record) => calendarDateKey(record.startsAt) === today);
  const todaySummary = summarizeDashboardAttendance(todayRecords);
  const attendanceChartData = useMemo(
    () => getAttendanceChartData(dashboardRecords, today),
    [dashboardRecords, today],
  );
  const hasRecentAttendance = attendanceChartData.some((point) => point.attendance !== null);
  const attendanceChartDisplayData = getAttendanceChartDisplayData(attendanceChartData);
  const attendanceByLevel = getAttendanceByLevel(todayRecords);
  const selectedDayEvents = (events.data ?? [])
    .filter((event) => calendarDateKey(event.startsAt) === selectedDate)
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt));
  const selectedDaySessions = (sessions.data ?? [])
    .filter((session) => session.status !== 'cancelled' && calendarDateKey(session.startsAt) === selectedDate)
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt));
  const selectedDateLabel = formatDashboardDate(selectedDate);
  const selectedWeekday = new Date(`${selectedDate}T12:00:00Z`).getUTCDay();
  const selectedDayCourseTimetable = (courseTimetable.data ?? [])
    .filter((entry) => entry.weekday === selectedWeekday)
    .map((entry) => ({
      time: formatDashboardTime(`${selectedDate}T${entry.startsAt}+00:00`),
      title: `${entry.classAssigned} · ${entry.subject} · ${entry.venue} · ${entry.lecturer}`,
      startsAt: `${selectedDate}T${entry.startsAt}+00:00`,
    }));
  const selectedDayLiveUpdates = (courseLiveUpdates.data ?? [])
    .filter((update) => calendarDateKey(update.createdAt) === selectedDate)
    .map((update) => ({
      time: formatDashboardTime(update.createdAt),
      title: `${update.classAssigned}: ${update.message}`,
      startsAt: update.createdAt,
    }));
  const selectedActivities = [
    ...selectedDayEvents.map((event) => ({
      time: formatDashboardTime(event.startsAt),
      title: event.title,
      startsAt: event.startsAt,
    })),
    ...selectedDaySessions.map((session) => ({
      time: formatDashboardTime(session.startsAt),
      title: formatAttendanceSessionTitle(session),
      startsAt: session.startsAt,
    })),
    ...selectedDayCourseTimetable,
    ...selectedDayLiveUpdates,
  ].sort((left, right) => left.startsAt.localeCompare(right.startsAt));

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    navigate(query ? `/directory?q=${encodeURIComponent(query)}` : '/directory');
  }

  function changeMonth(offset: number) {
    const nextMonth = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
    setMonth(nextMonth);
    setSelectedDate(nextMonth.toISOString().slice(0, 10));
  }

  return (
    <section className="dashboard-app">
      <aside className="dashboard-sidebar">
        <span className="dashboard-sidebar-label">STUDENT PORTAL</span>
        <nav aria-label="Dashboard navigation">
          <Link
            href="/dashboard"
            className={`dashboard-sidebar-link${location === '/dashboard' ? ' is-active' : ''}`}
            aria-current={location === '/dashboard' ? 'page' : undefined}
          >
            <LayoutDashboard size={17} aria-hidden="true" />
            Dashboard
          </Link>
          <Link href="/directory" className="dashboard-sidebar-link">
            <Users size={17} aria-hidden="true" />
            Students
          </Link>
          <Link href="/classes" className="dashboard-sidebar-link">
            <GraduationCap size={17} aria-hidden="true" />
            Classes
          </Link>
          <Link
            href="/projects"
            className={`dashboard-sidebar-link${location.startsWith('/projects') ? ' is-active' : ''}`}
            aria-current={location.startsWith('/projects') ? 'page' : undefined}
          >
            <FolderKanban size={17} aria-hidden="true" />
            Class Projects
          </Link>
          <Link href="/calendar" className="dashboard-sidebar-link">
            <CalendarDays size={17} aria-hidden="true" />
            Timetable
          </Link>
          <Link href="/resources" className="dashboard-sidebar-link">
            <BookOpen size={17} aria-hidden="true" />
            Study resources
          </Link>
          <Link href="/attendance" className="dashboard-sidebar-link">
            <CalendarCheck size={17} aria-hidden="true" />
            Attendance
          </Link>
          {auth.data?.user?.role === 'super_admin' && !adminPreview && (
            <Link href="/admin" className="dashboard-sidebar-link">
              <ShieldCheck size={17} aria-hidden="true" />
              Admin Panel
            </Link>
          )}
          {(auth.data?.user?.role === 'super_admin'
            || auth.data?.user?.role === 'admin'
            || auth.data?.user?.role === 'course_rep')
            && !(auth.data?.user?.role === 'super_admin' && adminPreview) && (
            <Link href="/course-control" className="dashboard-sidebar-link">
              <GraduationCap size={17} aria-hidden="true" />
              My Class Control
            </Link>
          )}
          <Link href={studentId ? `/profile/${studentId}` : '/join'} className="dashboard-sidebar-link">
            <UserRound size={17} aria-hidden="true" />
            My profile
          </Link>
        </nav>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-topbar">
          <div>
            <span className="dashboard-eyebrow">OVERVIEW</span>
            <h1>Dashboard</h1>
            <p>Welcome back, {displayName}. Here’s your university at a glance.</p>
          </div>
          <form className="dashboard-search" onSubmit={submitSearch} role="search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Search students"
              placeholder="Search students"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <button type="submit">Search</button>
          </form>
        </header>

        {(courseStatuses.data ?? []).map((status) => (
          <div
            className={`course-dashboard-status course-dashboard-status-${status.status}`}
            key={status.id}
            role="status"
          >
            <strong>{status.classAssigned}</strong>
            {status.status === 'cancelled'
              ? ' - Class Cancelled Today by Course Rep'
              : status.status === 'lecturer_late'
                ? ' - Lecturer will be 15 mins late'
                : ' - Class Holding Today'}
          </div>
        ))}
        {(courseAnnouncements.data ?? []).slice(0, 3).map((announcement) => (
          <article className="course-dashboard-announcement" key={announcement.id}>
            <span className="course-rep-badge">From Course Rep · {announcement.classAssigned}</span>
            <h2>{announcement.title}</h2>
            <p>{announcement.body}</p>
          </article>
        ))}

        {(stats.error || access.error || sections.error || events.error || sessions.error || dashboardAttendance.error || realtimeError || courseAnnouncements.error || courseStatuses.error || courseTimetable.error || courseLiveUpdates.error) && (
          <div className="dashboard-alerts" role="alert">
            {stats.error && <p>Could not load community statistics: {stats.error.message}</p>}
            {access.error && <p>Could not load attendance access: {access.error.message}</p>}
            {sections.error && <p>Could not load classes: {sections.error.message}</p>}
            {events.error && <p>Could not load calendar events: {events.error.message}</p>}
            {sessions.error && <p>Could not load timetable sessions: {sessions.error.message}</p>}
            {dashboardAttendance.error && <p>Attendance data is unavailable: {dashboardAttendance.error.message}</p>}
            {realtimeError && <p>Live attendance updates are unavailable: {realtimeError}</p>}
            {courseAnnouncements.error && <p>Course announcements are unavailable: {courseAnnouncements.error.message}</p>}
            {courseStatuses.error && <p>Class status updates are unavailable: {courseStatuses.error.message}</p>}
            {courseTimetable.error && <p>Class timetable is unavailable: {courseTimetable.error.message}</p>}
            {courseLiveUpdates.error && <p>Live class updates are unavailable: {courseLiveUpdates.error.message}</p>}
          </div>
        )}

        <div className="dashboard-feature-layout">
          <div className="dashboard-primary-column">
            <section className="dashboard-feature-summary" aria-labelledby="dashboard-summary-heading">
              <div className="dashboard-feature-heading">
                <div>
                  <span className="dashboard-eyebrow">AT A GLANCE</span>
                  <h2 id="dashboard-summary-heading">Today's Summary</h2>
                </div>
              </div>
              <div className="dashboard-feature-stat-grid">
                {[
                  { label: "Today's Attendance", value: todaySummary.presentStudentCount, icon: <CalendarCheck size={19} aria-hidden="true" /> },
                  { label: 'Male Students', value: todaySummary.maleStudentCount, icon: <Users size={19} aria-hidden="true" /> },
                  { label: 'Female Students', value: todaySummary.femaleStudentCount, icon: <Users size={19} aria-hidden="true" /> },
                  { label: 'Total Absence', value: todaySummary.absentStudentCount, icon: <CalendarDays size={19} aria-hidden="true" /> },
                ].map((item) => (
                  <FeatureStatCard
                    key={item.label}
                    icon={item.icon}
                    label={item.label}
                    value={item.value}
                  />
                ))}
              </div>
              <p className="dashboard-chart-note" aria-live="polite">
                {dashboardAttendance.isLoading
                  ? 'Loading today’s attendance records…'
                  : dashboardAttendance.error
                    ? 'Today’s attendance totals are unavailable.'
                    : todaySummary.markedRecordCount === 0
                      ? 'No attendance marked yet today'
                      : `${todaySummary.studentsWithoutGenderCount ? `${todaySummary.studentsWithoutGenderCount} present student${todaySummary.studentsWithoutGenderCount === 1 ? '' : 's'} have no recorded male/female category. ` : ''}Counts reflect records your account is authorized to view.`}
              </p>
            </section>

            <section className="dashboard-feature-panel" aria-labelledby="attendance-overview-heading">
              <div className="dashboard-feature-heading">
                <div>
                  <span className="dashboard-eyebrow">LAST 7 DAYS</span>
                  <h2 id="attendance-overview-heading">Attendance Overview</h2>
                </div>
                <span className="dashboard-chart-caption">Recorded attendance</span>
              </div>
              <div className="dashboard-chart dashboard-line-chart">
                <Suspense fallback={<p className="dashboard-muted">Loading attendance chart…</p>}>
                  <DashboardChart type="attendance" data={attendanceChartDisplayData} />
                </Suspense>
              </div>
              <p className="dashboard-chart-note">
                {dashboardAttendance.error
                  ? 'Live attendance data is temporarily unavailable; displayed values may be stale.'
                  : dashboardAttendance.isLoading
                    ? 'Loading attendance records…'
                    : hasRecentAttendance
                      ? 'Daily percentage from attendance records visible to your account; excused sessions are excluded.'
                      : 'No attendance recorded yet - waiting for Steno device'}
              </p>
            </section>

            <section className="dashboard-feature-panel" aria-labelledby="attendance-level-heading">
              <div className="dashboard-feature-heading">
                <div>
                  <span className="dashboard-eyebrow">STUDENT DISTRIBUTION</span>
                  <h2 id="attendance-level-heading">Attendance by Level</h2>
                </div>
                <span className="dashboard-chart-caption">Today’s present students</span>
              </div>
              <div className="dashboard-chart dashboard-level-chart">
                {dashboardAttendance.isLoading ? (
                  <p className="dashboard-muted">Loading attendance…</p>
                ) : dashboardAttendance.error ? (
                  <p className="dashboard-inline-error" role="alert">Could not load attendance by level.</p>
                ) : (
                  <Suspense fallback={<p className="dashboard-muted">Loading chart…</p>}>
                    <DashboardChart type="level" data={attendanceByLevel} />
                  </Suspense>
                )}
              </div>
              <p className="dashboard-chart-note">
                {todaySummary.markedRecordCount === 0
                  ? 'No attendance marked yet today.'
                  : 'Present students are grouped by their recorded year, program, or department.'}
              </p>
            </section>
          </div>

          <aside className="dashboard-side-column" aria-label="Calendar and campus activities">
            <section className="dashboard-feature-panel dashboard-calendar-panel" aria-labelledby="dashboard-calendar-heading">
              <div className="dashboard-feature-heading">
                <div>
                  <span className="dashboard-eyebrow">SCHEDULE</span>
                  <h2 id="dashboard-calendar-heading">Calendar</h2>
                </div>
                <Link href="/calendar" className="dashboard-panel-link">View all <ArrowRight size={14} /></Link>
              </div>
              {events.isLoading ? (
                <p className="dashboard-muted">Loading calendar…</p>
              ) : events.error ? (
                <p className="dashboard-inline-error" role="alert">Could not load calendar: {events.error.message}</p>
              ) : (
                <AcademicCalendarGrid
                  month={month}
                  events={events.data ?? []}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  onMonthChange={changeMonth}
                  compact
                />
              )}
              <p className="dashboard-calendar-caption">
                {eventCount === undefined ? 'Select a date to view its events.' : `${eventCount} event${eventCount === 1 ? '' : 's'} this month`}
              </p>
            </section>

            <section className="dashboard-feature-panel" aria-labelledby="dashboard-activities-heading">
              <div className="dashboard-feature-heading">
                <div>
                  <span className="dashboard-eyebrow">{selectedDateLabel}</span>
                  <h2 id="dashboard-activities-heading">
                    {selectedDate === today ? "Today's Activities" : 'Scheduled Activities'}
                  </h2>
                </div>
              </div>
              {events.isLoading || sessions.isLoading || courseTimetable.isLoading || courseLiveUpdates.isLoading ? (
                <p className="dashboard-muted">Loading activities…</p>
              ) : selectedActivities.length ? (
                <ActivityList activities={selectedActivities} />
              ) : events.error || sessions.error ? (
                <p className="dashboard-inline-error" role="alert">Schedule data is unavailable.</p>
              ) : (
                <p className="dashboard-muted">
                  {selectedDate === today ? 'No activities scheduled today' : 'No activities scheduled for this date'}
                </p>
              )}
            </section>

            <section className="dashboard-feature-panel" aria-labelledby="dashboard-gallery-heading">
              <div className="dashboard-feature-heading">
                <div>
                  <span className="dashboard-eyebrow">CAMPUS LIFE</span>
                  <h2 id="dashboard-gallery-heading">Today's Gallery</h2>
                </div>
              </div>
              <div className="dashboard-gallery-grid">
                {galleryImages.map((image) => (
                  <img key={image.src} src={image.src} alt={image.alt} loading="lazy" />
                ))}
              </div>
            </section>
          </aside>
        </div>

        <section className="dashboard-community-section" aria-labelledby="community-overview-heading">
          <div className="dashboard-feature-heading">
            <div>
              <span className="dashboard-eyebrow">LIVE PORTAL DATA</span>
              <h2 id="community-overview-heading">Community Overview</h2>
            </div>
          </div>
          <div className="dashboard-kpis" aria-label="Live community overview">
            <StatCard icon={<Users />} label="Students" value={stats.data?.totalStudents} accent="orange" />
            <StatCard icon={<GraduationCap />} label="Faculties" value={stats.data?.departments} accent="blue" />
            <StatCard icon={<BookOpen />} label="Programs" value={stats.data?.programs} accent="purple" />
            <StatCard icon={<CalendarDays />} label="Classes" value={sections.data?.length} accent="teal" />
            <StatCard icon={<CalendarCheck />} label="Attendance rate" value={attendanceRate} accent="green" />
            <StatCard icon={<CalendarDays />} label="Calendar events" value={eventCount} accent="cyan" />
          </div>
        </section>

        <div className="dashboard-widget-grid dashboard-secondary-grid">
          <section className="dashboard-dark-panel dashboard-attendance-panel" aria-labelledby="dashboard-attendance-heading">
            <div className="dashboard-dark-panel-heading">
              <div>
                <span className="dashboard-eyebrow">MY RECORD</span>
                <h2 id="dashboard-attendance-heading">Student attendance</h2>
              </div>
              <Link href="/attendance" className="dashboard-panel-link">Attendance <ArrowRight size={14} /></Link>
            </div>
            {access.isLoading ? (
              <p className="dashboard-muted">Checking attendance access…</p>
            ) : access.error ? (
              <p className="dashboard-inline-error" role="alert">
                Could not check attendance access: {access.error.message}
              </p>
            ) : attendanceRecords.error ? (
              <p className="dashboard-inline-error" role="alert">
                Could not load your attendance: {attendanceRecords.error.message}
              </p>
            ) : attendanceRecords.isLoading ? (
              <p className="dashboard-muted">Loading your attendance…</p>
            ) : access.data?.student ? (
              <div className="dashboard-attendance-content">
                <div className="dashboard-attendance-rate">
                  <strong>{attendanceRate}</strong>
                  <span>attendance rate across recent recorded sessions</span>
                  <small>{records.length} recent record{records.length === 1 ? '' : 's'}</small>
                </div>
                <div className="dashboard-status-bars">
                  {statusCounts.map((item) => {
                    const width = records.length ? `${(item.count / records.length) * 100}%` : '0%';
                    return (
                      <div className="dashboard-status-row" key={item.color}>
                        <span className={`dashboard-status-dot ${item.color}`} />
                        <span>{item.label}</span>
                        <div className="dashboard-bar-track">
                          <span className={`dashboard-bar-fill ${item.color}`} style={{ width }} />
                        </div>
                        <strong>{item.count}</strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="dashboard-empty-dark">
                <p>Link your verified Registrar student record to see your attendance here.</p>
                <Link href="/attendance" className="dashboard-panel-link">Open attendance <ArrowRight size={14} /></Link>
              </div>
            )}
          </section>

          <section className="dashboard-dark-panel dashboard-profile-panel" aria-labelledby="dashboard-profile-heading">
            <div className="dashboard-dark-panel-heading">
              <div>
                <span className="dashboard-eyebrow">YOUR DETAILS</span>
                <h2 id="dashboard-profile-heading">Profile overview</h2>
              </div>
              <Link href={studentId ? `/edit/${studentId}` : '/join'} className="dashboard-panel-link">
                {studentId ? 'Edit' : 'Set up'} <ArrowRight size={14} />
              </Link>
            </div>
            {profile.isLoading ? (
              <p className="dashboard-muted">Loading your profile…</p>
            ) : profile.error ? (
              <p className="dashboard-inline-error" role="alert">Could not load your profile: {profile.error.message}</p>
            ) : profile.data ? (
              <div className="dashboard-profile-details">
                <strong>{profile.data.name}</strong>
                <span>{profile.data.program}</span>
                <span>{profile.data.department} · {profile.data.year}</span>
              </div>
            ) : (
              <div className="dashboard-empty-dark">
                <p>Complete your profile so classmates can find and connect with you.</p>
                <Link href="/join" className="dashboard-panel-link">Create profile <ArrowRight size={14} /></Link>
              </div>
            )}
          </section>

          <section className="dashboard-dark-panel dashboard-resources-panel" aria-labelledby="dashboard-resources-heading">
            <div className="dashboard-dark-panel-heading">
              <div>
                <span className="dashboard-eyebrow">{profile.data?.program || 'LEARNING HUB'}</span>
                <h2 id="dashboard-resources-heading">Recent study resources</h2>
              </div>
              <Link href="/resources" className="dashboard-panel-link">Browse <ArrowRight size={14} /></Link>
            </div>
            {!profile.data ? (
              <p className="dashboard-muted">Create your profile to see resources for your program.</p>
            ) : resources.isLoading ? (
              <p className="dashboard-muted">Loading resources…</p>
            ) : resources.error ? (
              <p className="dashboard-inline-error" role="alert">Could not load resources: {resources.error.message}</p>
            ) : latestResources.length ? (
              <ul className="dashboard-resource-list">
                {latestResources.map((resource) => <ResourceItem key={resource.id} resource={resource} />)}
              </ul>
            ) : (
              <div className="dashboard-empty-dark">
                <p>No study resources have been shared for your program yet.</p>
                <Link href="/resources" className="dashboard-panel-link">Explore resources <ArrowRight size={14} /></Link>
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}

function getDashboardAttendanceRange(today: string): { from: string; to: string } {
  const start = new Date(`${today}T00:00:00.000Z`);
  const from = new Date(start);
  from.setUTCDate(from.getUTCDate() - 6);
  const to = new Date(start);
  to.setUTCDate(to.getUTCDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

function getAttendanceChartData(records: DashboardAttendanceRecord[], today: string) {
  const recordsByDate = new Map<string, DashboardAttendanceRecord[]>();
  for (const record of records) {
    if (!record.startsAt) continue;
    const date = calendarDateKey(record.startsAt);
    const recordsForDate = recordsByDate.get(date) ?? [];
    recordsForDate.push(record);
    recordsByDate.set(date, recordsForDate);
  }

  const todayAtNoon = new Date(`${today}T12:00:00.000Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(todayAtNoon);
    date.setUTCDate(date.getUTCDate() - 6 + index);
    const dateKey = date.toISOString().slice(0, 10);
    const dayRecords = recordsByDate.get(dateKey) ?? [];
    const eligibleRecords = dayRecords.filter((record) => (
      record.status !== 'excused' && record.status !== 'pending'
    ));
    const attended = eligibleRecords.filter((record) => (
      record.status === 'present' || record.status === 'late'
    )).length;

    return {
      date: dateKey,
      day: new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(date),
      attendance: eligibleRecords.length
        ? Math.round((attended / eligibleRecords.length) * 100)
        : null,
    };
  });
}

function formatAttendanceSessionTitle(session: AttendanceSession): string {
  const title = session.courseTitle || session.title || session.courseCode || 'Class session';
  const details = [session.courseCode, session.sectionCode].filter(Boolean).join(' · ');
  return details && !title.includes(details) ? `${title} · ${details}` : title;
}

function formatDashboardDate(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function formatDashboardTime(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Accra',
  }).format(new Date(date));
}

function FeatureStatCard({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: number | string;
}) {
  return (
    <article className="dashboard-feature-stat">
      <span className="dashboard-feature-stat-icon">{icon}</span>
      <strong>{value.toLocaleString()}</strong>
      <span>{label}</span>
    </article>
  );
}

function ActivityList({ activities }: { activities: { time: string; title: string }[] }) {
  return (
    <ul className="dashboard-activity-list">
      {activities.map((activity, index) => (
        <li key={`${activity.time}-${activity.title}-${index}`}>
          <time>{activity.time}</time>
          <span>{activity.title}</span>
        </li>
      ))}
    </ul>
  );
}

function StatCard({
  icon,
  label,
  value,
  accent,
}: {
  icon: ReactNode;
  label: string;
  value?: number | string;
  accent: string;
}) {
  return (
    <div className="dashboard-kpi-card">
      <span className={`dashboard-kpi-icon ${accent}`}>{icon}</span>
      <span className="dashboard-kpi-label">{label}</span>
      <strong>{value ?? '—'}</strong>
      <small>PU Circle overview</small>
    </div>
  );
}

function ResourceItem({ resource }: { resource: StudyResource }) {
  return (
    <li>
      <Link href="/resources" className="dashboard-resource-link">
        <span>
          <strong>{resource.title}</strong>
          <small>{resource.kind === 'announcement' ? 'Announcement' : resource.kind} · {resource.program}</small>
        </span>
        <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </li>
  );
}

import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  GraduationCap,
  LayoutDashboard,
  Search,
  UserRound,
  Users,
} from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { AcademicCalendarGrid, calendarMonthRange, calendarMonthStart } from '../components/AcademicCalendarGrid';
import {
  getAttendanceAccess,
  getAuthSession,
  getStats,
  getStudent,
  getStudentAttendanceRecords,
  listAcademicCalendarEvents,
  listAttendanceSections,
  listStudyResources,
} from '../api';
import type { AttendanceStatus, StudyResource } from '../types';

const attendanceStatuses: { status: Exclude<AttendanceStatus, 'pending'>; label: string; color: string }[] = [
  { status: 'present', label: 'Present', color: 'present' },
  { status: 'late', label: 'Late', color: 'late' },
  { status: 'absent', label: 'Absent', color: 'absent' },
  { status: 'excused', label: 'Excused', color: 'excused' },
];

export default function Dashboard() {
  const [, navigate] = useLocation();
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState(calendarMonthStart());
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
  const events = useQuery({
    queryKey: ['academic-calendar-events', range.from],
    queryFn: () => listAcademicCalendarEvents(range.from, range.to),
  });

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

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    navigate(query ? `/directory?q=${encodeURIComponent(query)}` : '/directory');
  }

  function changeMonth(offset: number) {
    setMonth((current) => new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + offset, 1)));
  }

  return (
    <section className="dashboard-app">
      <aside className="dashboard-sidebar">
        <span className="dashboard-sidebar-label">STUDENT PORTAL</span>
        <nav aria-label="Dashboard navigation">
          <Link href="/dashboard" className="dashboard-sidebar-link is-active" aria-current="page">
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

        <div className="dashboard-kpis" aria-label="Community overview">
          <StatCard icon={<Users />} label="Students" value={stats.data?.totalStudents} accent="orange" />
          <StatCard icon={<GraduationCap />} label="Faculties" value={stats.data?.departments} accent="blue" />
          <StatCard icon={<BookOpen />} label="Programs" value={stats.data?.programs} accent="purple" />
          <StatCard icon={<CalendarDays />} label="Classes" value={sections.data?.length} accent="teal" />
          <StatCard icon={<CalendarCheck />} label="Attendance rate" value={attendanceRate} accent="green" />
          <StatCard icon={<CalendarDays />} label="Calendar events" value={eventCount} accent="cyan" />
        </div>

        {(stats.error || access.error || sections.error || events.error) && (
          <div className="dashboard-alerts" role="alert">
            {stats.error && <p>Could not load community statistics: {stats.error.message}</p>}
            {access.error && <p>Could not load attendance access: {access.error.message}</p>}
            {sections.error && <p>Could not load classes: {sections.error.message}</p>}
            {events.error && <p>Could not load calendar events: {events.error.message}</p>}
          </div>
        )}

        <div className="dashboard-widget-grid">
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

          <section className="dashboard-dark-panel dashboard-calendar-panel" aria-label="Academic calendar preview">
            <div className="dashboard-dark-panel-heading">
              <div>
                <span className="dashboard-eyebrow">SCHEDULE</span>
                <h2>Academic calendar</h2>
              </div>
              <Link href="/calendar" className="dashboard-panel-link">View all <ArrowRight size={14} /></Link>
            </div>
            {events.isLoading ? (
              <p className="dashboard-muted">Loading calendar…</p>
            ) : (
              <AcademicCalendarGrid
                month={month}
                events={events.data ?? []}
                selectedDate=""
                onSelectDate={() => navigate('/calendar')}
                onMonthChange={changeMonth}
                compact
              />
            )}
            <p className="dashboard-calendar-caption">
              {eventCount === undefined ? 'Calendar events' : `${eventCount} event${eventCount === 1 ? '' : 's'} this month`}
            </p>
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

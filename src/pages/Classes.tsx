import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CalendarDays, Plus, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { toast } from 'sonner';
import { createAttendanceClass, getAttendanceAccess, listAttendanceSections } from '../api';

const adminRoles = ['platform_admin', 'attendance_admin'];

export default function Classes() {
  const queryClient = useQueryClient();
  const [termCode, setTermCode] = useState('');
  const [termTitle, setTermTitle] = useState('');
  const [termStartsOn, setTermStartsOn] = useState('');
  const [termEndsOn, setTermEndsOn] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [sectionCode, setSectionCode] = useState('');

  const access = useQuery({
    queryKey: ['attendance-access'],
    queryFn: getAttendanceAccess,
  });
  const sections = useQuery({
    queryKey: ['attendance-sections'],
    queryFn: listAttendanceSections,
    enabled: access.isSuccess,
  });
  const canManage = access.data?.roles.some((role) => adminRoles.includes(role)) ?? false;
  const createClass = useMutation({
    mutationFn: createAttendanceClass,
    onSuccess: async () => {
      toast.success('Class created or updated.');
      setSectionCode('');
      await queryClient.invalidateQueries({ queryKey: ['attendance-sections'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not save the class.'),
  });

  function submitClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (termStartsOn && termEndsOn && termStartsOn > termEndsOn) {
      toast.error('The term start date must be before its end date.');
      return;
    }
    createClass.mutate({
      termCode,
      termTitle,
      termStartsOn,
      termEndsOn,
      courseCode,
      courseTitle,
      sectionCode,
    });
  }

  return (
    <section className="academic-page">
      <header className="academic-page-heading">
        <div>
          <span className="eyebrow">Academic workspace</span>
          <h1>Classes</h1>
          <p>Review the course sections available to your account and manage class setup.</p>
        </div>
        <Link href="/attendance" className="button button-outline">
          <Users size={16} aria-hidden="true" />
          Rosters & lecturers
        </Link>
      </header>

      {access.error && (
        <p className="field-error" role="alert">Could not check class access: {access.error.message}</p>
      )}
      {sections.error && (
        <p className="field-error" role="alert">Could not load classes: {sections.error.message}</p>
      )}

      {canManage && (
        <section className="academic-form-panel" aria-labelledby="create-class-heading">
          <div className="academic-panel-heading">
            <span className="academic-panel-icon"><Plus size={19} aria-hidden="true" /></span>
            <div>
              <span className="eyebrow">Administrator</span>
              <h2 id="create-class-heading">Create or update a class</h2>
            </div>
          </div>
          <p className="academic-form-note">
            Reusing a term and course code updates their titles and adds the section without duplicating them.
            Enrolments and lecturer assignments stay managed through Attendance.
          </p>
          <form className="academic-class-form" onSubmit={submitClass}>
            <label className="field">
              Term code
              <input value={termCode} onChange={(event) => setTermCode(event.target.value)} required maxLength={40} />
            </label>
            <label className="field">
              Term title
              <input value={termTitle} onChange={(event) => setTermTitle(event.target.value)} required maxLength={120} />
            </label>
            <label className="field">
              Term starts
              <input type="date" value={termStartsOn} onChange={(event) => setTermStartsOn(event.target.value)} />
            </label>
            <label className="field">
              Term ends
              <input type="date" value={termEndsOn} onChange={(event) => setTermEndsOn(event.target.value)} />
            </label>
            <label className="field">
              Course code
              <input value={courseCode} onChange={(event) => setCourseCode(event.target.value)} required maxLength={40} />
            </label>
            <label className="field">
              Course title
              <input value={courseTitle} onChange={(event) => setCourseTitle(event.target.value)} required maxLength={160} />
            </label>
            <label className="field">
              Section code
              <input value={sectionCode} onChange={(event) => setSectionCode(event.target.value)} required maxLength={60} />
            </label>
            <button className="button button-primary academic-class-submit" type="submit" disabled={createClass.isPending}>
              <Plus size={16} aria-hidden="true" />
              {createClass.isPending ? 'Saving class…' : 'Save class'}
            </button>
          </form>
        </section>
      )}

      <section className="academic-class-panel" aria-labelledby="class-list-heading">
        <div className="academic-panel-heading">
          <span className="academic-panel-icon"><BookOpen size={19} aria-hidden="true" /></span>
          <div>
            <span className="eyebrow">{sections.data?.length ?? 0} visible sections</span>
            <h2 id="class-list-heading">Course sections</h2>
          </div>
          <Link href="/calendar" className="text-link">
            Open timetable <CalendarDays size={15} aria-hidden="true" />
          </Link>
        </div>
        {sections.isLoading ? (
          <p className="muted-message">Loading your classes…</p>
        ) : sections.data?.length ? (
          <div className="academic-class-list">
            {sections.data.map((section) => (
              <article className="academic-class-card" key={section.id}>
                <span className="academic-class-code">{section.courseCode}</span>
                <div>
                  <h3>{section.courseTitle || 'Course title not available'}</h3>
                  <p>{section.sectionCode} · {section.termTitle || section.termCode}</p>
                </div>
                <Link href="/calendar" className="button button-quiet">
                  Schedule
                </Link>
              </article>
            ))}
          </div>
        ) : (
          <div className="academic-empty-state">
            <BookOpen size={24} aria-hidden="true" />
            <h3>No classes are available yet</h3>
            <p>
              {canManage
                ? 'Create a class above or import the official roster from Attendance.'
                : 'Your enrolled or assigned classes will appear here once they are linked to your account.'}
            </p>
            <Link href="/attendance" className="text-link">Go to Attendance</Link>
          </div>
        )}
      </section>
    </section>
  );
}

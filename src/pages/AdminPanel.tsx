import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, CalendarDays, ClipboardCheck, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { toast } from 'sonner';
import { assignCourseRep, listCourseRepCandidates, listCourseRepClassOptions } from '../api';

const adminSections = [
  {
    href: '/resources',
    title: 'Announcements',
    description: 'Publish and review announcements for students.',
    icon: BookOpen,
  },
  {
    href: '/attendance',
    title: 'Attendance',
    description: 'Review attendance sessions and records.',
    icon: ClipboardCheck,
  },
  {
    href: '/calendar',
    title: 'Academic calendar',
    description: 'Review the academic calendar and scheduled events.',
    icon: CalendarDays,
  },
];

export default function AdminPanel() {
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState('');
  const [classAssigned, setClassAssigned] = useState('');
  const candidates = useQuery({
    queryKey: ['course-rep-candidates'],
    queryFn: listCourseRepCandidates,
  });
  const classOptions = useQuery({
    queryKey: ['course-rep-class-options'],
    queryFn: listCourseRepClassOptions,
  });
  const promote = useMutation({
    mutationFn: () => assignCourseRep(userId, classAssigned),
    onSuccess: async () => {
      toast.success('Course representative access assigned.');
      setUserId('');
      setClassAssigned('');
      await queryClient.invalidateQueries({ queryKey: ['course-rep-candidates'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not assign course representative access.'),
  });

  function submitCourseRep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    promote.mutate();
  }

  return (
    <section className="admin-panel-page">
      <header className="admin-panel-heading">
        <span className="eyebrow">PU Circle administration</span>
        <h1>Admin Panel</h1>
        <p>Manage the administrative tools currently connected to this account.</p>
      </header>

      <div className="admin-panel-cards">
        {adminSections.map(({ href, title, description, icon: Icon }) => (
          <Link className="admin-panel-card" href={href} key={href}>
            <span className="admin-panel-icon"><Icon size={20} aria-hidden="true" /></span>
            <span className="admin-panel-card-copy">
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        ))}
      </div>

      <section className="academic-form-panel admin-course-rep-panel" aria-labelledby="course-rep-heading">
        <div className="academic-panel-heading">
          <span className="academic-panel-icon"><ShieldCheck size={19} aria-hidden="true" /></span>
          <div>
            <span className="eyebrow">Role assignment</span>
            <h2 id="course-rep-heading">Promote a student to Course Rep</h2>
          </div>
        </div>
        <p className="academic-form-note">
          Representatives can manage only their assigned course or class. Only linked active Registrar accounts are eligible.
        </p>
        {candidates.error && <p className="field-error" role="alert">Could not load eligible students: {candidates.error.message}</p>}
        {classOptions.error && <p className="field-error" role="alert">Could not load classes: {classOptions.error.message}</p>}
        {candidates.data?.length === 0 && (
          <p className="muted-message">No linked active Registrar student accounts are available to promote.</p>
        )}
        <form className="academic-event-form" onSubmit={submitCourseRep}>
          <label className="field">
            Student account
            <select value={userId} onChange={(event) => setUserId(event.target.value)} required>
              <option value="">Select a student</option>
              {(candidates.data ?? []).map((candidate) => (
                <option key={candidate.userId} value={candidate.userId}>
                  {candidate.fullName} · {candidate.studentNumber}
                  {candidate.classAssigned ? ` · Current rep: ${candidate.classAssigned}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Assigned class or course
            <select value={classAssigned} onChange={(event) => setClassAssigned(event.target.value)} required>
              <option value="">Select a class or course</option>
              {(classOptions.data ?? []).map((value) => (
                <option value={value} key={value}>{value}</option>
              ))}
            </select>
          </label>
          <button
            className="button button-primary academic-event-submit"
            type="submit"
            disabled={promote.isPending || !candidates.data?.length || !classOptions.data?.length}
          >
            {promote.isPending ? 'Saving assignment…' : 'Assign Course Rep'}
          </button>
        </form>
      </section>

      <aside className="admin-panel-note" role="note">
        <ShieldCheck size={19} aria-hidden="true" />
        <p>
          Announcement permissions are enforced by Supabase policies. Gallery management and
          project approvals are not available yet because those features do not have persistent
          backend tables in this project.
        </p>
      </aside>
    </section>
  );
}

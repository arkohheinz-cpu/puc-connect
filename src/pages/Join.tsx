import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Redirect, useLocation } from 'wouter';
import { toast } from 'sonner';
import { createStudent, getAuthSession } from '../api';
import { StudentForm } from '../components/StudentForm';
import type { AuthSession, StudentInput } from '../types';

export default function Join() {
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const auth = useQuery({ queryKey: ['auth'], queryFn: () => getAuthSession() });
  const create = useMutation({ mutationFn: (data: StudentInput) => createStudent(data) });

  async function onSubmit(data: StudentInput) {
    const student = await create.mutateAsync(data);
    await queryClient.invalidateQueries();
    toast.success('Your profile is ready. Meet your classmates on Home.');
    queryClient.setQueryData<AuthSession>(['auth'], (session) => (
      session?.user ? { ...session, user: { ...session.user, studentId: student.id } } : session
    ));
    navigate(`/profile/${student.id}`);
  }

  if (auth.isLoading) return <p className="content-section muted-message">Checking your account…</p>;
  if (auth.error || !auth.data?.user) {
    return (
      <section className="content-section empty-state">
        <h1>Could not verify your account</h1>
        <p>{auth.error instanceof Error ? auth.error.message : 'Sign in again before creating a profile.'}</p>
      </section>
    );
  }
  if (auth.data.user.studentId) return <Redirect to={`/profile/${auth.data.user.studentId}`} />;

  return (
    <section className="content-section form-page">
      <div className="page-heading">
        <span className="eyebrow">Join the community</span>
        <h1>Create your profile</h1>
        <p>
          Choose your Faculty and program so Home can show students studying
          alongside you. Add your name and year to finish your profile.
        </p>
      </div>
      <div className="form-card">
        <StudentForm
          accountEmail={auth.data.user.email}
          submitLabel="Publish profile"
          pending={create.isPending}
          onSubmit={onSubmit}
        />
      </div>
      <p className="privacy-note">Only share contact information you are comfortable making visible to others using this directory.</p>
      <Link href="/directory" className="back-link">Cancel and return to directory</Link>
    </section>
  );
}

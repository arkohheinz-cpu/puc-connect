import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { Redirect, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { Layout } from './components/layout/Layout';
import { getAuthSession, signOut } from './api';
import { AdminPreviewContext } from './contexts/AdminPreviewContext';
import supabase from './supabase';
import AdminPanel from './pages/AdminPanel';
import { Login, Register } from './pages/Auth';
import AcademicCalendar from './pages/AcademicCalendar';
import Attendance from './pages/Attendance';
import Classes from './pages/Classes';
import ClassProjects, { ClassProjectDetail } from './pages/ClassProjects';
import CourseRepPanel from './pages/CourseRepPanel';
import Dashboard from './pages/Dashboard';
import Directory from './pages/Directory';
import EditProfile from './pages/EditProfile';
import Home from './pages/Home';
import Join from './pages/Join';
import NotFound from './pages/NotFound';
import Profile from './pages/Profile';
import Resources from './pages/Resources';
import VerifyEmail from './pages/VerifyEmail';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

function ProtectedAdminPanel({ allowed }: { allowed: boolean }) {
  const [, navigate] = useLocation();

  useEffect(() => {
    if (!allowed) {
      toast.error('Access denied');
      navigate('/dashboard');
    }
  }, [allowed, navigate]);

  return allowed ? <AdminPanel /> : <p className="content-section muted-message" role="alert">Access denied</p>;
}

function ProtectedCourseRepPanel({ allowed }: { allowed: boolean }) {
  const [, navigate] = useLocation();

  useEffect(() => {
    if (!allowed) {
      toast.error('Access denied');
      navigate('/dashboard');
    }
  }, [allowed, navigate]);

  return allowed
    ? <CourseRepPanel />
    : <p className="content-section muted-message" role="alert">Access denied</p>;
}

function Router() {
  const queryClient = useQueryClient();
  const [location, navigate] = useLocation();
  const [adminPreview, setAdminPreview] = useState(false);
  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: ({ signal }) => getAuthSession(signal),
    staleTime: 30_000,
  });
  useEffect(() => {
    const userId = auth.data?.user?.id;
    if (!userId) return;
    const channel = supabase
      .channel(`auth-role-${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'attendance_roles',
        filter: `user_id=eq.${userId}`,
      }, () => {
        void queryClient.invalidateQueries({ queryKey: ['auth'] });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [auth.data?.user?.id, queryClient]);
  useEffect(() => {
    if (!auth.data?.user || auth.data.user.role !== 'super_admin') setAdminPreview(false);
  }, [auth.data?.user?.id, auth.data?.user?.role]);
  const logout = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      await queryClient.cancelQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      });
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      });
      const session = await getAuthSession();
      queryClient.setQueryData(['auth'], session);
      setAdminPreview(false);
      navigate('/login');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Could not sign out.');
    },
  });

  return (
    <AdminPreviewContext.Provider value={adminPreview}>
      <Layout
        user={auth.data?.user ?? null}
        adminPreview={adminPreview}
        onAdminPreviewChange={setAdminPreview}
        onLogout={() => logout.mutate()}
      >
        <Switch>
          <Route path="/verify-email" component={VerifyEmail} />
          <Route path="/login" component={Login} />
          <Route path="/register" component={Register} />
          <Route>
            {auth.isLoading ? (
              <p className="content-section muted-message">Checking your sign-in…</p>
            ) : auth.data?.user ? (
              auth.data.user.role === 'student' &&
              !auth.data.user.studentId &&
              location !== '/join' &&
              location !== '/directory' &&
              location !== '/resources' &&
              location !== '/attendance' &&
              location !== '/dashboard' &&
              location !== '/admin' &&
              location !== '/course-control' &&
              location !== '/classes' &&
              location !== '/calendar' &&
              location !== '/projects' &&
              !location.startsWith('/projects/') ? (
                <Redirect to="/join" />
              ) : (
                <Switch>
                  <Route path="/" component={Home} />
                  <Route path="/dashboard" component={Dashboard} />
                  <Route path="/admin">
                    <ProtectedAdminPanel allowed={auth.data.user.role === 'super_admin' && !adminPreview} />
                  </Route>
                  <Route path="/course-control">
                    <ProtectedCourseRepPanel
                      allowed={
                        (auth.data.user.role === 'super_admin'
                          || auth.data.user.role === 'admin'
                          || auth.data.user.role === 'course_rep')
                        && !(auth.data.user.role === 'super_admin' && adminPreview)
                      }
                    />
                  </Route>
                  <Route path="/directory" component={Directory} />
                  <Route path="/classes" component={Classes} />
                  <Route path="/projects/:id" component={ClassProjectDetail} />
                  <Route path="/projects" component={ClassProjects} />
                  <Route path="/calendar" component={AcademicCalendar} />
                  <Route path="/resources" component={Resources} />
                  <Route path="/attendance" component={Attendance} />
                  <Route path="/profile/:id" component={Profile} />
                  <Route path="/join" component={Join} />
                  <Route path="/edit/:id" component={EditProfile} />
                  <Route component={NotFound} />
                </Switch>
              )
            ) : (
              <Redirect to="/login" />
            )}
          </Route>
        </Switch>
      </Layout>
    </AdminPreviewContext.Provider>
  );
}

export default function App() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return (
    <QueryClientProvider client={queryClient}>
      <WouterRouter base={base}>
        <Router />
      </WouterRouter>
      <Toaster position="top-right" richColors />
    </QueryClientProvider>
  );
}

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'wouter';
import {
  BookOpen,
  CalendarDays,
  CalendarCheck,
  GraduationCap,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  ShieldCheck,
  UserPlus,
  Users,
  UserRound,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../types';

export function Navbar({
  user,
  adminPreview,
  onAdminPreviewChange,
  onLogout,
}: {
  user: AuthUser | null;
  adminPreview: boolean;
  onAdminPreviewChange: (preview: boolean) => void;
  onLogout: () => void;
}) {
  const [location] = useLocation();
const [menuOpen, setMenuOpen] = useState(false);

const isAuthPage = location === '/auth' || location === '/login' || location === '/register' || location === '/signin' || location === '/signup';

if (isAuthPage) {
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-center px-4">
        <span className="text-xl font-bold">PU Circle</span>
      </div>
    </header>
  );
}
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);

  function closeMenu() {
    setMenuOpen(false);
    toggleRef.current?.focus();
  }

  useEffect(() => {
    if (!menuOpen) return;
    drawerRef.current?.querySelector<HTMLElement>('button, a[href]')?.focus();
    function handlePointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node
        && !menuRef.current?.contains(event.target)
        && !drawerRef.current?.contains(event.target)
        && !backdropRef.current?.contains(event.target)
      ) {
        closeMenu();
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeMenu();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
        if (!focusable?.length) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <Link href="/" className="brand" aria-label="PU Circle home">
            <span className="brand-mark">
              <img src="/pentecost-university-logo.jpg" alt="" />
            </span>
            <span>PU Circle</span>
          </Link>
          {user?.role === 'super_admin' && (
            <div className="admin-view-toggle" aria-label="Administrator preview mode">
              <span>View as:</span>
              <button
                type="button"
                aria-pressed={!adminPreview}
                onClick={() => onAdminPreviewChange(false)}
              >
                Admin
              </button>
              <button
                type="button"
                aria-pressed={adminPreview}
                onClick={() => onAdminPreviewChange(true)}
              >
                Student
              </button>
            </div>
          )}
          {!user && (
            <nav className="main-nav" aria-label="Main navigation">
              <Link href="/login">Sign in</Link>
              <Link href="/register">Create account</Link>
            </nav>
          )}
          {!user && (
            <Link href="/register" className="button button-primary header-cta header-cta-guest">
              <UserPlus size={16} aria-hidden="true" />
              Sign up
            </Link>
          )}
        </div>
      </header>
      {user ? (
        <div className="student-menu-row">
          <div className="menu-wrapper" ref={menuRef}>
            <button
              ref={toggleRef}
              className="button button-outline menu-toggle"
              type="button"
              aria-label={menuOpen ? 'Close student menu' : 'Open student menu'}
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? 'student-menu' : undefined}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <MenuIcon size={20} aria-hidden="true" />
            </button>
            {menuOpen && createPortal(
              <>
                <button
                  ref={backdropRef}
                  className="student-menu-backdrop"
                  type="button"
                  aria-label="Close student menu"
                  onClick={closeMenu}
                />
                <nav
                  ref={drawerRef}
                  id="student-menu"
                  className="student-menu"
                  aria-label="Student menu"
                  role="dialog"
                  aria-modal="true"
                >
                  <div className="student-menu-heading">
                    <span>PU Circle</span>
                    <button className="student-menu-close" type="button" aria-label="Close menu" onClick={closeMenu}>
                      <X size={20} aria-hidden="true" />
                    </button>
                  </div>
                  <Link href="/dashboard" className="student-menu-dashboard" onClick={closeMenu}>
                    <LayoutDashboard size={17} aria-hidden="true" />
                    Dashboard
                  </Link>
                  {user.role === 'super_admin' && !adminPreview && (
                    <Link href="/admin" className="student-menu-link" onClick={closeMenu}>
                      <ShieldCheck size={17} aria-hidden="true" />
                      Admin Panel
                    </Link>
                  )}
                  {(user.role === 'super_admin' || user.role === 'admin' || user.role === 'course_rep')
                    && !(user.role === 'super_admin' && adminPreview) && (
                    <Link href="/course-control" className="student-menu-link" onClick={closeMenu}>
                      <GraduationCap size={17} aria-hidden="true" />
                      My Class Control
                    </Link>
                  )}
                  <Link href="/directory" className="student-menu-link" onClick={closeMenu}>
                    <Users size={17} aria-hidden="true" />
                    Directory
                  </Link>
                  <Link href="/classes" className="student-menu-link" onClick={closeMenu}>
                    <GraduationCap size={17} aria-hidden="true" />
                    Classes
                  </Link>
                  <Link href="/projects" className="student-menu-link" onClick={closeMenu}>
                    <FolderKanban size={17} aria-hidden="true" />
                    Class Projects
                  </Link>
                  <Link href="/calendar" className="student-menu-link" onClick={closeMenu}>
                    <CalendarDays size={17} aria-hidden="true" />
                    Timetable & calendar
                  </Link>
                  <Link href="/resources" className="student-menu-link" onClick={closeMenu}>
                    <BookOpen size={17} aria-hidden="true" />
                    Study resources
                  </Link>
                  <Link href="/attendance" className="student-menu-link" onClick={closeMenu}>
                    <CalendarCheck size={17} aria-hidden="true" />
                    Attendance
                  </Link>
                  <Link
                    href={user.studentId ? `/profile/${user.studentId}` : '/join'}
                    className="student-menu-link"
                    onClick={closeMenu}
                  >
                    <UserRound size={17} aria-hidden="true" />
                    {user.studentId ? 'My profile' : 'Join Directory'}
                  </Link>
                  <button
                    className="student-menu-action"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                  >
                    <LogOut size={16} aria-hidden="true" />
                    Sign out
                  </button>
                </nav>
              </>,
              document.body,
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

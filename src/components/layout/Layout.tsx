import type { ReactNode } from 'react';
import type { AuthUser } from '../../types';
import { Footer } from './Footer';
import { Navbar } from './Navbar';


export function Layout({
  children,
  user,
  adminPreview,
  onAdminPreviewChange,
  onLogout,
}: {
  children: ReactNode;
  user: AuthUser | null;
  adminPreview: boolean;
  onAdminPreviewChange: (preview: boolean) => void;
  onLogout: () => void;
}) {
  return (
    <div className="app-shell">
      <Navbar
        user={user}
        adminPreview={adminPreview}
        onAdminPreviewChange={onAdminPreviewChange}
        onLogout={onLogout}
      />
      <main className="page-main">{children}</main>
      <Footer />
    </div>
  );
}

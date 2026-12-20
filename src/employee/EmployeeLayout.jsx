import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import EmployeeSidebar from './components/EmployeeSidebar';
import EmployeeTopbar from './components/EmployeeTopbar';
import WorkflowHelpFab from './components/WorkflowHelpFab';
import { useEmployee } from '../context/EmployeeContext';
import { useAuthStore } from '../store/authStore';
import { DEMO_MODE } from '../config/demoMode';
import { wakeAlignmentEngine } from '../Script/api';

const titleByPath = {
  '/dashboard': 'Dashboard',
  '/new-case': 'New Case',
  '/my-cases': 'My Cases',
  // '/library': 'Library',
  '/subscription': 'Subscription & Billing',
  // '/credits': 'Credit History',
  '/settings': 'Settings',
};

/**
 * Zustand's persist middleware rehydrates synchronously from localStorage,
 * so by the time this component renders the auth state is already available.
 * We only show a brief skeleton if hydration is still pending (edge case).
 */
const EmployeeLayout = () => {
  const { employeeAuth } = useEmployee();
  const { pathname } = useLocation();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  // Mobile drawer: the sidebar is hidden below lg, so this controls whether it
  // is shown as an overlay drawer. Toggled from the topbar hamburger button.
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const hasHydrated = useAuthStore.persist?.hasHydrated?.() ?? true;

  // Warm the alignment engine while a dentist is using the app. When it runs
  // on demand it takes a minute or two to start, and this way that usually
  // happens before the first case is opened. Re-sent on navigation so an
  // active session keeps it from powering down.
  useEffect(() => {
    if (!DEMO_MODE && employeeAuth.isAuthenticated) wakeAlignmentEngine();
  }, [employeeAuth.isAuthenticated, pathname]);

  if (!hasHydrated) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#fcfdf6]">
        <div className="h-10 w-10 rounded-full border-2 border-[#072ac8] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!DEMO_MODE && !employeeAuth.isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="employee-shell flex w-full overflow-x-hidden">
      <EmployeeSidebar
        collapsed={isSidebarCollapsed}
        mobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />
      <div
        className={`flex-1 min-h-screen min-w-0 bg-white transition-[padding] duration-300 ease-in-out ${
          isSidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[280px]'
        }`}
      >
        <EmployeeTopbar
          title={titleByPath[pathname] || 'MyPathFinder'}
          onToggleSidebar={() => setIsMobileSidebarOpen((open) => !open)}
        />
        <main
          className={`p-3 sm:p-4 lg:p-6 max-w-full min-h-[calc(100vh-88px)] overflow-x-hidden ${
            pathname === '/dashboard' ? 'bg-white' : 'bg-[#FCFDF6]'
          }`}
        >
          <Outlet />
        </main>
      </div>
      <WorkflowHelpFab />
    </div>
  );
};

export default EmployeeLayout;

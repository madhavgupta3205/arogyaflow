import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/auth/auth-provider';
import { HomeRedirect, RequireRole } from '@/auth/require-role';
import LoginPage from '@/pages/login/login-page';
import DoctorPage from '@/pages/doctor/doctor-page';
import DiagnosticsPage from '@/pages/diagnostics/diagnostics-page';
import StaffLayout from '@/pages/staff/staff-layout';
import RegisterPage from '@/pages/staff/register/register-page';
import QueuesPage from '@/pages/staff/queues/queues-page';
import CheckinPage from '@/pages/staff/checkin/checkin-page';
import MissedPage from '@/pages/staff/missed/missed-page';
import RosterPage from '@/pages/staff/roster/roster-page';
import AuditPage from '@/pages/staff/audit/audit-page';
import DemoPage from '@/pages/staff/demo/demo-page';
import PatientPage from '@/pages/patient/patient-page';
import TvPage from '@/pages/tv/tv-page';
import RulesPage from '@/pages/rules/rules-page';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true } },
});

// Dev-only styleguide routes; tree-shaken out of production builds.
// Recharts is only needed on the Stats page, so it loads with that page.
const StatsPage = lazy(() => import('./pages/staff/stats/stats-page'));
const Styleguide = import.meta.env.DEV ? lazy(() => import('./pages/dev/styleguide')) : null;
const StyleguidePublic = import.meta.env.DEV
  ? lazy(() => import('./pages/dev/styleguide-public'))
  : null;
const StyleguideTv = import.meta.env.DEV ? lazy(() => import('./pages/dev/styleguide-tv')) : null;

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={null}>
            <Routes>
              {Styleguide && StyleguidePublic && StyleguideTv ? (
                <>
                  <Route path="/dev/styleguide" element={<Styleguide />} />
                  <Route path="/dev/styleguide/public" element={<StyleguidePublic />} />
                  <Route path="/dev/styleguide/tv" element={<StyleguideTv />} />
                </>
              ) : null}
              {/* Public (no login): §11.5, §11.6, §13 F6 */}
              <Route path="/p/:publicId" element={<PatientPage />} />
              <Route path="/tv" element={<TvPage />} />
              <Route path="/rules" element={<RulesPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route element={<RequireRole role="STAFF" />}>
                <Route path="/staff" element={<StaffLayout />}>
                  <Route index element={<Navigate to="register" replace />} />
                  <Route path="register" element={<RegisterPage />} />
                  <Route path="queues" element={<QueuesPage />} />
                  <Route path="checkin" element={<CheckinPage />} />
                  <Route path="missed" element={<MissedPage />} />
                  <Route path="roster" element={<RosterPage />} />
                  <Route path="stats" element={<StatsPage />} />
                  <Route path="audit" element={<AuditPage />} />
                  <Route path="demo" element={<DemoPage />} />
                </Route>
              </Route>
              <Route element={<RequireRole role="DOCTOR" />}>
                <Route path="/doctor" element={<DoctorPage />} />
              </Route>
              <Route element={<RequireRole role="TECHNICIAN" />}>
                <Route path="/diagnostics" element={<DiagnosticsPage />} />
              </Route>
              <Route path="*" element={<HomeRedirect />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

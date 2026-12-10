import React, { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { setAuthToken, decodeToken } from './api';
import DashboardLayout from './components/Layout/DashboardLayout';
import Login from './pages/Login/Login';
import Launcher from './pages/Launcher/Launcher';
import ErrorBoundary from './components/ErrorBoundary';
import ToastProvider from './components/ToastNotification';
import PageLoader from './components/PageLoader';
import { ModulesProvider, ModuleGate, pro } from './modules';
import './App.css';

// Lazy load pages for code splitting
const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));
const CounterForecast = lazy(() => import('./pages/Dashboard/CounterForecast'));
const Preferences = lazy(() => import('./pages/Preferences/Preferences'));
const DataTools = lazy(() => import('./pages/DataTools/DataTools'));
const About = lazy(() => import('./pages/About/About'));
const TicketsList = lazy(() => import('./pages/Tickets/TicketsList'));
const TicketDetails = lazy(() => import('./pages/Tickets/TicketDetails'));
const ServicesManagement = lazy(() => import('./pages/Services/ServicesManagement'));
const ServiceTemplates = lazy(() => import('./pages/ServiceTemplates/ServiceTemplates'));
const AgentsManagement = lazy(() => import('./pages/Agents/AgentsManagement'));
const CountersManagement = lazy(() => import('./pages/Counters/CountersManagement'));
const SlaManagement = lazy(() => import('./pages/SLA/SlaManagement'));
const WrapUpCodesManagement = lazy(() => import('./pages/WrapUpCodes/WrapUpCodesManagement'));
const TokensManagement = lazy(() => import('./pages/Tokens/TokensManagement'));
const TestCenter = lazy(() => import('./pages/TestCenter/TestCenter'));
const AgentEdit = lazy(() => import('./pages/Agents/AgentEdit'));
const AgentCaller = lazy(() => import('./pages/Agents/AgentCaller'));
const AgentMessaging = lazy(() => import('./pages/Agents/AgentMessaging'));
const SystemControl = lazy(() => import('./pages/System/SystemControl'));
const MediaManager = lazy(() => import('./pages/Media/MediaManager'));
const BreakingNewsManagement = lazy(() => import('./pages/BreakingNews/BreakingNewsManagement.jsx'));
const EmergencyInfoManagement = lazy(() => import('./pages/EmergencyInfo/EmergencyInfoManagement.jsx'));
const SetupWizard = lazy(() => import('./pages/Setup/SetupWizard'));

// Loading fallback component
const SuspenseFallback = () => <PageLoader message="Loading page..." />;

// Removed outdated Display/TicketDisplay pages
function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [userRole, setUserRole] = useState('agent');
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      setAuthToken(token);
      const decoded = decodeToken(token);
      setUserRole(decoded?.role || 'agent');
      setIsAuthenticated(true);
    }
    setIsLoading(false);
  }, []);

  const handleLogin = (token, roleHint) => {
    localStorage.setItem('token', token);
    setAuthToken(token);
    const decoded = decodeToken(token);
    const resolvedRole = roleHint || decoded?.role || 'agent';
    setUserRole(resolvedRole);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    setAuthToken(null);
    setIsAuthenticated(false);
    setUserRole('agent');
  };

  // In-app path to return to after sign-in (?next=/...), never an external URL.
  const safeNext = () => {
    const next = new URLSearchParams(window.location.search).get('next');
    return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
  };

  const ProtectedRoute = ({ children, roles }) => {
    const location = useLocation();
    if (!isAuthenticated) {
      // The bare root opens the start page; deep links go to sign-in and come back.
      if (location.pathname === '/') return <Navigate to="/welcome" replace />;
      const next = encodeURIComponent(location.pathname + location.search);
      return <Navigate to={`/login?next=${next}`} replace />;
    }
    const allowed = !roles || roles.length === 0 || roles.includes(userRole);
    if (!allowed) {
      const fallback = userRole === 'admin' ? '/' : '/agent/caller';
      return <Navigate to={fallback} replace />;
    }
    return children;
  };

  if (isLoading) {
    return <PageLoader message="Initializing..." />;
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <ModulesProvider>
        <Router>
          <Routes>
            {/* Start page: choose Admin, Agent, Kiosk or Calling screen (public) */}
            <Route path="/welcome" element={<Launcher isAuthenticated={isAuthenticated} />} />

            {/* Login route redirects away once authenticated */}
            <Route
              path="/login"
              element={
                isAuthenticated
                  ? <Navigate to={safeNext() || (userRole === 'admin' ? '/' : '/agent/caller')} replace />
                  : <Login onLogin={handleLogin} />
              }
            />

            {/* Agent caller is available to both admin and agents */}
            <Route
              path="/agent/caller"
              element={
                <ProtectedRoute roles={['admin', 'agent']}>
                  <Suspense fallback={<SuspenseFallback />}>
                    <AgentCaller />
                  </Suspense>
                </ProtectedRoute>
              }
            />

            {/* Protected routes with layout */}
            <Route
              path="/*"
              element={
                <ProtectedRoute roles={['admin', 'agent']}>
                  <DashboardLayout
                    onLogout={handleLogout}
                    userRole={userRole}
                    theme={theme}
                    toggleTheme={toggleTheme}
                  >
                    <Suspense fallback={<SuspenseFallback />}>
                      <Routes>
                        <Route path="/" element={<Dashboard />} />
                        <Route path="/counter-forecast" element={<CounterForecast />} />
                        <Route path="/messages" element={<AgentMessaging />} />
                        <Route path="/tickets" element={<TicketsList />} />
                        <Route path="/tickets/:id" element={<TicketDetails />} />
                        <Route
                          path="/service-templates"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <ServiceTemplates />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/services"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <ServicesManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/services/:id"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <ServicesManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/agents"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <AgentsManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/test-center"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <TestCenter />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/slas"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <SlaManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/about"
                          element={
                            <ProtectedRoute roles={['admin', 'agent']}>
                              <About />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/data-tools"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <DataTools />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/tokens"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <TokensManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/wrap-up-codes"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <WrapUpCodesManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/counters"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <CountersManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/agents/:id"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <AgentEdit />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/breaking-news"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <BreakingNewsManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/emergency-info"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <EmergencyInfoManagement />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/setup"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <SetupWizard />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/preferences"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <Preferences />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/system"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <SystemControl />
                            </ProtectedRoute>
                          }
                        />
                        <Route
                          path="/media"
                          element={
                            <ProtectedRoute roles={['admin']}>
                              <MediaManager />
                            </ProtectedRoute>
                          }
                        />
                        {/* BlitQS Pro pages (src/pro), each shown while its module is licensed */}
                        {(pro?.routes || []).map(r => (
                          <Route
                            key={r.path}
                            path={r.path}
                            element={
                              <ProtectedRoute roles={r.roles || ['admin']}>
                                <ModuleGate module={r.module} name={r.name}>{r.element}</ModuleGate>
                              </ProtectedRoute>
                            }
                          />
                        ))}
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </DashboardLayout>
                </ProtectedRoute>
              }
            />
          </Routes>
        </Router>
        </ModulesProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;

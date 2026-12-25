import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Clapperboard } from 'lucide-react';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import VerifyEmail from './pages/VerifyEmail';
import Dashboard from './pages/Dashboard';
import VideoStudio from './pages/VideoStudio';
import VideoLibrary from './pages/VideoLibrary';
import ContentGenerator from './pages/ContentGenerator';
import ContentHistory from './pages/ContentHistory';
import Analytics from './pages/Analytics';
import ProfileSettings from './pages/ProfileSettings';
import MainLayout from './layouts/MainLayout';
import { useAuthStore } from './store/authStore';

// The 3D agent pulls in three.js (~600 kB of engine, before gzip). Keeping these
// two routes lazy means a visitor who never opens the studio — or a landing-page
// reader who never clicks "wake the agent" — never downloads it.
const AgentStudio = lazy(() => import('./pages/AgentStudio'));
const AgentEmbed = lazy(() => import('./pages/AgentEmbed'));

const RouteFallback = () => (
  <div className="grid min-h-[40vh] place-items-center">
    <span className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-white/50">
      <span className="h-1.5 w-1.5 animate-blink rounded-full bg-brand-300" /> loading
    </span>
  </div>
);

const RouteFallbackLight = () => (
  <div className="grid min-h-[40vh] place-items-center text-gray-400">
    <span className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em]">
      <Clapperboard className="h-4 w-4 animate-pulse" /> loading…
    </span>
  </div>
);

const PrivateRoute = ({ children }: { children: React.ReactNode }) => {
  const token = useAuthStore((state) => state.token);
  return token ? <>{children}</> : <Navigate to="/login" />;
};

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmail />} />

        {/* Public iframe target for embedded agents: no auth, no app chrome. */}
        <Route
          path="/widget/agent"
          element={
            <Suspense fallback={<RouteFallback />}>
              <AgentEmbed />
            </Suspense>
          }
        />

        <Route path="/app" element={<PrivateRoute><MainLayout /></PrivateRoute>}>
          <Route index element={<Dashboard />} />
          {/* headline feature */}
          <Route path="studio" element={<VideoStudio />} />
          <Route path="videos" element={<VideoLibrary />} />
          {/* second free surface: the embeddable 3D agent */}
          <Route
            path="agent"
            element={
              <Suspense fallback={<RouteFallbackLight />}>
                <AgentStudio />
              </Suspense>
            }
          />
          {/* the writer */}
          <Route path="generate" element={<ContentGenerator />} />
          <Route path="history" element={<ContentHistory />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="profile" element={<ProfileSettings />} />
        </Route>

        {/* /app/video was the first slug for the studio; keep it working */}
        <Route path="/video" element={<Navigate to="/app/studio" replace />} />
      </Routes>
    </Router>
  );
}

export default App;

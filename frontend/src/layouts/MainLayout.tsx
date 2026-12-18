import { useEffect, useRef, useState } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import api from '../api/axios';
import {
  BarChart3,
  Clapperboard,
  Film,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  PenTool,
  Settings2,
  Sparkles,
  User as UserIcon,
  X,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import { VideoStats, fetchVideoStats } from '../lib/video';
import { useOverlayFocus } from '../components/Dialog';

const NAV_GROUPS: { label: string; items: { name: string; path: string; icon: any; badge?: string }[] }[] = [
  {
    label: 'Studio',
    items: [
      { name: 'Dashboard', path: '/app', icon: LayoutDashboard },
      { name: 'Video Studio', path: '/app/studio', icon: Clapperboard, badge: 'free' },
      { name: 'My Clips', path: '/app/videos', icon: Film },
      { name: '3D Agent', path: '/app/agent', icon: MessageSquareText, badge: 'new' },
    ],
  },
  {
    label: 'Words (bonus)',
    items: [
      { name: 'Writer', path: '/app/generate', icon: PenTool },
      { name: 'Writing History', path: '/app/history', icon: History },
    ],
  },
  {
    label: 'Account',
    items: [
      { name: 'Usage', path: '/app/analytics', icon: BarChart3 },
      { name: 'Profile', path: '/app/profile', icon: Settings2 },
    ],
  },
];

const MainLayout = () => {
  const { setUser, logout, user } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [videoStats, setVideoStats] = useState<VideoStats | null>(null);
  const [drawer, setDrawer] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const res = await api.get('/users/me');
        setUser(res.data);
      } catch (err) {
        logout();
        navigate('/login');
      }
    };
    fetchUser();
    fetchVideoStats().then(setVideoStats).catch(() => undefined);
  }, [setUser, logout, navigate]);

  // A drawer that stays open after you pick a page is the classic mobile bug.
  useEffect(() => setDrawer(false), [location.pathname]);

  // Escape, focus trap, scroll lock and focus return come from the same place
  // as the clip dialog, so every overlay behaves the same way.
  useOverlayFocus(drawer, () => setDrawer(false), drawerRef);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  if (!user) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink-950">
        <div className="flex items-center gap-3 text-white/60">
          <Clapperboard className="h-5 w-5 animate-pulse" />
          <span className="font-display text-sm">Loading WriteLoop…</span>
        </div>
      </div>
    );
  }

  const isActive = (path: string) =>
    path === '/app' ? location.pathname === '/app' : location.pathname.startsWith(path);

  const sidebar = (
    <>
      <div className="flex h-16 items-center gap-2.5 border-b border-white/5 px-5">
        <Link to="/app" className="flex flex-1 items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-neon-violet text-white shadow-glow">
            <Clapperboard className="h-[18px] w-[18px]" />
          </span>
          <div className="leading-tight">
            <p className="font-display text-[15px] font-bold text-white">WriteLoop</p>
            <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-white/35">video studio</p>
          </div>
        </Link>
        {/* only the drawer version has a close button */}
        <button
          data-autofocus
          onClick={() => setDrawer(false)}
          className="-mr-1 grid h-10 w-10 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="px-3 py-5 space-y-6">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-white/30">{group.label}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                return (
                  <Link
                    key={item.name}
                    to={item.path}
                    className={clsx(
                      'flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors active:bg-white/10',
                      active
                        ? 'bg-gradient-to-r from-brand-500/20 to-transparent text-white shadow-[inset_2px_0_0_0_#598bff]'
                        : 'text-white/55 hover:bg-white/5 hover:text-white',
                    )}
                  >
                    <Icon className={clsx('h-[18px] w-[18px] shrink-0', active ? 'text-brand-200' : 'text-white/35')} />
                    <span className="flex-1">{item.name}</span>
                    {item.badge && (
                      <span className="rounded-md bg-emerald-400/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-300">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {videoStats && (
        <div className="mx-3 mb-4 rounded-xl border border-white/5 bg-white/[0.03] p-3.5">
          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-white/40">
            <Zap className="h-3 w-3" /> free render pool
          </p>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-white/60">Clips done</span>
            <span className="font-mono text-white">{videoStats.succeeded}</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-xs">
            <span className="text-white/60">GPU seconds</span>
            <span className="font-mono text-white">{videoStats.gpu_seconds.toFixed(0)}</span>
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-white/45">
            <Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
            {videoStats.authenticated ? 'HF token: 5 GPU-min/day' : 'No HF token: 2 GPU-min/day shared'}
          </p>
          {videoStats.stub_mode && (
            <p className="mt-2 rounded-md bg-amber-400/15 px-2 py-1 text-[10px] font-medium text-amber-300">
              stub mode — no real renders
            </p>
          )}
        </div>
      )}

      <div className="mt-auto border-t border-white/5 p-3">
        <div className="flex items-center gap-2.5 px-2 py-2">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-brand-200">
            <UserIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{user.full_name || 'Creator'}</p>
            <p className="truncate text-[11px] text-white/40">{user.email}</p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="mt-1 flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-white/50 transition-colors hover:bg-red-500/10 hover:text-red-300"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-gray-50 lg:flex">
      <a
        href="#wl-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-gray-900 focus:shadow-lg"
      >
        Skip to content
      </a>
      {/* --------------------------------------------------- mobile top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-white/10 bg-ink-900 px-4 pt-[env(safe-area-inset-top)] text-white lg:hidden">
        <button
          onClick={() => setDrawer(true)}
          className="-ml-1 grid h-11 w-11 place-items-center rounded-lg text-white/70 transition-[background-color,color] duration-140 hover:bg-white/10 hover:text-white"
          aria-label="Open menu"
          aria-expanded={drawer}
        >
          <Menu className="h-5 w-5" />
        </button>
        <Link to="/app" className="flex min-w-0 items-center gap-2">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-neon-violet">
            <Clapperboard className="h-4 w-4 text-white" />
          </span>
          <span className="truncate font-display text-[15px] font-bold">WriteLoop</span>
        </Link>
        {videoStats?.stub_mode && (
          <span className="ml-auto shrink-0 rounded-md bg-amber-400/15 px-2 py-1 font-mono text-[9px] uppercase text-amber-300">
            stub
          </span>
        )}
      </header>

      {/* ------------------------------------------ mobile drawer + backdrop */}
      {drawer && (
        <div ref={drawerRef} className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="dialog-backdrop absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <aside className="drawer-in absolute inset-y-0 left-0 flex w-[85vw] max-w-[320px] flex-col overflow-y-auto border-r border-white/5 bg-ink-900 pb-[env(safe-area-inset-bottom)] scrollbar-dark">
            {sidebar}
          </aside>
        </div>
      )}

      {/* -------------------------------------------------------- desktop rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto border-r border-white/5 bg-ink-900 scrollbar-dark lg:flex">
        {sidebar}
      </aside>

      {/* ------------------------------------------------------- main content */}
      <div className="min-w-0 flex-1 lg:ml-64">
        <main id="wl-main" className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default MainLayout;

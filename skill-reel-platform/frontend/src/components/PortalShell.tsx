import {
  BadgeCheck,
  Briefcase,
  Building2,
  Home,
  LogOut,
  MessageCircle,
  Plus,
  PlusSquare,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  UserRound,
  Users,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useTheme } from '../context/ThemeContext';
import { cx } from '../lib/format';
import { api, mediaUrl } from '../lib/api';
import CertHubPage from '../pages/seeker/CertHubPage';
import SeekerDirectoryPage from '../pages/seeker/DirectoryPage';
import SeekerProfilePage from '../pages/seeker/SeekerProfilePage';
import SeekerReelsPage from '../pages/seeker/ReelsPage';
import SkillAIPage from '../pages/seeker/SkillAIPage';
import ProviderJobsPage from '../pages/provider/JobsPage';
import ProviderProfilePage from '../pages/provider/ProfilePage';
import ProviderReelsPage from '../pages/provider/ReelsPage';
import ProviderSearchPage from '../pages/provider/SearchPage';
import ProviderStudioPage from '../pages/provider/StudioPage';
import MessagesPage from '../pages/MessagesPage';
import PublicProfilePage from '../pages/PublicProfilePage';
import SettingsPage from '../pages/SettingsPage';
import { Avatar, Logo, ProviderBlueBadge, Spinner } from './ui';
import type { ProfileCard } from '../types';

interface Tab {
  key: string;
  label: string;
  icon: LucideIcon;
}

const SEEKER_TABS: Tab[] = [
  { key: 'reels', label: 'Home', icon: Home },
  { key: 'skill-ai', label: 'Skill AI', icon: Sparkles },
  { key: 'cert-hub', label: 'Post +', icon: PlusSquare },
  { key: 'directory', label: 'Network', icon: Users },
  { key: 'profile', label: 'Profile', icon: UserRound },
];

const PROVIDER_TABS: Tab[] = [
  { key: 'reels', label: 'Home', icon: Home },
  { key: 'jobs', label: 'Jobs', icon: Briefcase },
  { key: 'studio', label: 'Studio', icon: Video },
  { key: 'search', label: 'Search', icon: Search },
  { key: 'profile', label: 'Profile', icon: Building2 },
];

function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cx(
        'inline-flex min-w-[17px] items-center justify-center rounded-full bg-[#CC1016] px-1 py-px text-[10px] font-bold leading-none text-white shadow-sm',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

export default function PortalShell() {
  const { user, loading, logout } = useAuth();
  const { unread } = useRealtime();
  const { setTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [searchHits, setSearchHits] = useState<ProfileCard[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [menu, setMenu] = useState<'me' | 'plus' | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  // Apply the saved account theme on sign-in so it follows the user across devices.
  useEffect(() => {
    if (!user) return;
    let active = true;
    api.settings
      .get()
      .then((settings) => {
        if (active) setTheme(settings.theme);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.id, setTheme]);

  useEffect(() => {
    setMenu(null);
  }, [location.pathname]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMenu(null);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2) {
      setSearchHits([]);
      setSearchBusy(false);
      return;
    }
    let active = true;
    setSearchBusy(true);
    const timer = window.setTimeout(() => {
      api
        .directory({ q: trimmed })
        .then((res) => {
          if (active) setSearchHits((res.profiles ?? []).slice(0, 6));
        })
        .catch(() => {
          if (active) setSearchHits([]);
        })
        .finally(() => {
          if (active) setSearchBusy(false);
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Logo />
          <Spinner label="Opening your portal…" />
        </div>
      </div>
    );
  }
  if (!user) {
    const dest = `${location.pathname}${location.search}`;
    const nextParam = dest.startsWith('/app/profile/') ? `?next=${encodeURIComponent(dest)}` : '';
    return <Navigate to={`/${nextParam}`} replace />;
  }

  const isSeeker = user.role === 'job_seeker';
  const tabs = isSeeker ? SEEKER_TABS : PROVIDER_TABS;
  const section = location.pathname.split('/')[2] || 'reels';
  const displayName = isSeeker ? user.name : user.provider_profile?.company_name || user.name;
  const avatarSrc = user.avatar_url ? mediaUrl(user.avatar_url) : undefined;

  const signOut = () => {
    logout();
    navigate('/', { replace: true });
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setMenu(null);
    setSearchOpen(false);
    navigate(isSeeker ? '/app/directory' : '/app/search', { state: { query: search.trim(), preferPeople: true } });
  };

  const openPersonFromSearch = (personId: number) => {
    setSearchOpen(false);
    setMenu(null);
    navigate(`/app/profile/${personId}`);
  };

  const searchDropdown = searchOpen && search.trim().length >= 2 && (
    <div className="absolute left-0 right-0 top-11 z-50 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-soft">
      {searchBusy ? (
        <p className="px-3 py-2 text-xs text-ink-soft">Searching people & companies…</p>
      ) : searchHits.length === 0 ? (
        <p className="px-3 py-2 text-xs text-ink-soft">No matching people found. Press Enter to search all sections.</p>
      ) : (
        <>
          <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">People & Companies</p>
          {searchHits.map((person) => {
            const title = person.role === 'job_provider' ? person.company_name || person.name : person.name;
            return (
              <button
                key={person.id}
                type="button"
                onClick={() => openPersonFromSearch(person.id)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-cloud"
              >
                <Avatar name={title} src={person.avatar_url ? mediaUrl(person.avatar_url) : undefined} size="sm" className="!rounded-full" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="truncate text-xs font-bold text-ink">{title}</span>
                    {person.role === 'job_provider' && <ProviderBlueBadge size="sm" verified={Boolean(person.is_verified)} />}
                  </div>
                  <p className="truncate text-[11px] text-ink-soft">
                    {person.headline || (person.role === 'job_provider' ? 'Company' : 'SkillPulse Member')}
                  </p>
                </div>
              </button>
            );
          })}
        </>
      )}
    </div>
  );

  const createItems: Array<{ label: string; to: string; icon: LucideIcon }> = isSeeker
    ? [
        { label: 'Post a certificate', to: '/app/cert-hub', icon: BadgeCheck },
        { label: 'Post a video reel', to: '/app/cert-hub?tab=reel', icon: Video },
        { label: 'Run Skill AI analysis', to: '/app/skill-ai', icon: Sparkles },
      ]
    : [
        { label: 'Post a reel', to: '/app/studio', icon: Video },
        { label: 'Post a job', to: '/app/jobs', icon: Briefcase },
        { label: 'Find candidates', to: '/app/search', icon: Search },
      ];

  const meMenu = (
    <div className="absolute left-0 top-12 z-50 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-soft lg:left-auto lg:right-0">
      <div className="px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-bold text-ink">{displayName}</p>
          {!isSeeker && <ProviderBlueBadge size="sm" title="Company · Job Provider" />}
        </div>
        <p className="truncate text-[11px] text-ink-soft">{user.email}</p>
      </div>
      <div className="my-1 border-t border-slate-100" />
      <button
        type="button"
        onClick={() => navigate('/app/profile')}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-ink transition hover:bg-cloud"
      >
        <UserRound className="h-4 w-4 text-ink-soft" /> View profile
      </button>
      <button
        type="button"
        onClick={() => navigate('/app/settings')}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-ink transition hover:bg-cloud"
      >
        <SettingsIcon className="h-4 w-4 text-ink-soft" /> Settings
      </button>
      <div className="my-1 border-t border-slate-100" />
      <button
        type="button"
        onClick={signOut}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-rose-600 transition hover:bg-rose-50"
      >
        <LogOut className="h-4 w-4" /> Log out
      </button>
    </div>
  );

  const plusMenu = (
    <div className="absolute right-0 top-12 z-50 w-60 rounded-xl border border-slate-200 bg-white p-2 shadow-soft">
      <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Create</p>
      {createItems.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.to}
            type="button"
            onClick={() => navigate(item.to)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-ink transition hover:bg-cloud"
          >
            <Icon className="h-4 w-4 text-ink-soft" /> {item.label}
          </button>
        );
      })}
    </div>
  );

  const desktopLinkClass = (active: boolean) =>
    cx(
      'relative flex h-14 min-w-[60px] flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium transition',
      active ? 'text-ink' : 'text-ink-soft hover:text-ink',
    );

  return (
    <div className="min-h-screen overflow-x-hidden">
      {/* Fixed app header: keeps its buttons clickable on every screen size. */}
      <header
        ref={headerRef}
        className="sticky top-0 z-40 border-b border-slate-200 bg-white"
      >
        {/* Mobile top bar: avatar, search pill, create, messages */}
        <div className="flex h-14 items-center gap-2 px-3 lg:hidden">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenu(menu === 'me' ? null : 'me')}
              className="rounded-full"
              aria-label="Your account and menu"
              aria-expanded={menu === 'me'}
            >
              <Avatar name={displayName} src={avatarSrc} size="sm" className="!rounded-full" />
            </button>
            {menu === 'me' && meMenu}
          </div>

          <form onSubmit={submitSearch} className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <input
              value={search}
              onFocus={() => setSearchOpen(true)}
              onChange={(event) => {
                setSearch(event.target.value);
                setSearchOpen(true);
              }}
              placeholder="Search people, roles, companies…"
              aria-label="Search SkillPulse"
              className="h-9 w-full rounded-lg border border-slate-200 bg-cloud/70 pl-9 pr-3 text-sm text-ink outline-none transition placeholder:text-ink-soft focus:border-linkedin focus:bg-white focus:ring-2 focus:ring-linkedin/15"
            />
            {searchDropdown}
          </form>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenu(menu === 'plus' ? null : 'plus')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-ink text-white transition hover:bg-slate-700"
              aria-label="Create"
              aria-expanded={menu === 'plus'}
            >
              <Plus className="h-5 w-5" strokeWidth={2.4} />
            </button>
            {menu === 'plus' && plusMenu}
          </div>

          <NavLink
            to="/app/messages"
            className={({ isActive }) =>
              cx(
                'relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition',
                isActive ? 'bg-cloud text-ink' : 'text-ink-soft hover:bg-cloud hover:text-ink',
              )
            }
            aria-label={unread > 0 ? `Messages, ${unread} unread` : 'Messages'}
            title="Messages"
          >
            <MessageCircle className="h-[23px] w-[23px]" />
            <UnreadBadge count={unread} className="absolute right-0 top-0.5" />
          </NavLink>
        </div>

        {/* Desktop top bar: logo, search, tabs, messages, settings, me */}
        <div className="mx-auto hidden h-14 max-w-6xl items-center gap-3 px-4 sm:px-6 lg:flex lg:px-8">
          <button type="button" onClick={() => navigate('/app/reels')} className="shrink-0 rounded-xl" aria-label="SkillPulse home">
            <Logo />
          </button>
          <form onSubmit={submitSearch} className="relative w-64 shrink-0 xl:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <input
              value={search}
              onFocus={() => setSearchOpen(true)}
              onChange={(event) => {
                setSearch(event.target.value);
                setSearchOpen(true);
              }}
              placeholder="Search people, roles, companies…"
              aria-label="Search SkillPulse"
              className="h-9 w-full rounded-lg border border-slate-200 bg-cloud/70 pl-9 pr-3 text-sm text-ink outline-none transition placeholder:text-ink-soft focus:border-linkedin focus:bg-white focus:ring-2 focus:ring-linkedin/15"
            />
            {searchDropdown}
          </form>

          <div className="flex-1" />

          <div className="flex items-center">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.key;
              return (
                <NavLink key={tab.key} to={`/app/${tab.key}`} className={desktopLinkClass(active)}>
                  {active && <span className="absolute inset-x-2 top-0 h-0.5 rounded-b bg-ink" />}
                  <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.3 : 1.8} />
                  <span className="whitespace-nowrap leading-none">{tab.label}</span>
                </NavLink>
              );
            })}
          </div>

          <div className="mx-1 h-7 w-px shrink-0 bg-slate-200" />

          <NavLink to="/app/messages" className={({ isActive }) => desktopLinkClass(isActive)} title="Messages">
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute inset-x-2 top-0 h-0.5 rounded-b bg-ink" />}
                <span className="relative">
                  <MessageCircle className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.3 : 1.8} />
                  <UnreadBadge count={unread} className="absolute -right-2 -top-1.5" />
                </span>
                <span className="whitespace-nowrap leading-none">Messages</span>
              </>
            )}
          </NavLink>

          <NavLink to="/app/settings" className={({ isActive }) => desktopLinkClass(isActive)} title="Settings">
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute inset-x-2 top-0 h-0.5 rounded-b bg-ink" />}
                <SettingsIcon className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.3 : 1.8} />
                <span className="whitespace-nowrap leading-none">Settings</span>
              </>
            )}
          </NavLink>

          <div className="relative ml-1 shrink-0">
            <button
              type="button"
              onClick={() => setMenu(menu === 'me' ? null : 'me')}
              className="flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-soft transition hover:text-ink"
              aria-label="Your account and menu"
              aria-expanded={menu === 'me'}
            >
              <Avatar name={displayName} src={avatarSrc} size="sm" className="!rounded-full" />
              <span className="leading-none">Me</span>
            </button>
            {menu === 'me' && meMenu}
        </div>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-6xl px-3 pb-28 pt-3 sm:px-6 sm:pt-5 lg:px-8 lg:pb-12">
        <Routes>
          <Route path="reels" element={isSeeker ? <SeekerReelsPage /> : <ProviderReelsPage />} />
          {isSeeker ? (
            <>
              <Route path="skill-ai" element={<SkillAIPage />} />
              <Route path="cert-hub" element={<CertHubPage />} />
              <Route path="directory" element={<SeekerDirectoryPage />} />
              <Route path="profile" element={<SeekerProfilePage />} />
            </>
          ) : (
            <>
              <Route path="jobs" element={<ProviderJobsPage />} />
              <Route path="studio" element={<ProviderStudioPage />} />
              <Route path="search" element={<ProviderSearchPage />} />
              <Route path="profile" element={<ProviderProfilePage />} />
            </>
          )}
          <Route path="profile/:userId" element={<PublicProfilePage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="messages/:conversationId" element={<MessagesPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/app/reels" replace />} />
        </Routes>
      </main>

      {/* Mobile bottom navigation: full-width bar, active tab has a top line */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Primary navigation"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.key;
          return (
            <NavLink
              key={tab.key}
              to={`/app/${tab.key}`}
              className={cx(
                'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 pb-2 pt-2.5 text-[10px] font-medium transition sm:text-[11px]',
                active ? 'text-ink' : 'text-ink-soft hover:text-ink',
              )}
            >
              {active && <span className="absolute inset-x-4 top-0 h-0.5 rounded-b bg-ink sm:inset-x-6" />}
              <Icon className="mx-auto block h-[22px] w-[22px]" strokeWidth={active ? 2.3 : 1.8} />
              <span className="whitespace-nowrap leading-none">{tab.label}</span>
            </NavLink>
          );
        })}
      </nav>

    </div>
  );
}

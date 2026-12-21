import type {
  Analysis,
  Application,
  ApplicationStatus,
  AuthResponse,
  Certification,
  CommunityFeedItem,
  Conversation,
  DirectoryResponse,
  DomainRanker,
  FollowRequestItem,
  FollowResult,
  Job,
  Message,
  Meta,
  OtpRequestResult,
  ProfileCard,
  ProfileConnectionsResponse,
  ProviderAnalytics,
  PublicVerification,
  RateProfileResult,
  Reel,
  RejectionLog,
  RegisterPayload,
  RoadmapStep,
  SecurityOtpResult,
  SecurityOverview,
  ShowcaseItem,
  SyncResult,
  TotpSetupResult,
  User,
  UserSettings,
  WhatIfResult,
} from '../types';
import { ApiError } from './errors';
import { offlineRequest } from './offline';

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
export const TOKEN_KEY = 'skillpulse_token';
export type ConnectionMode = 'live' | 'offline' | 'unknown';

let connectionMode: ConnectionMode = 'unknown';

export function getConnectionMode(): ConnectionMode {
  return connectionMode;
}

function setConnectionMode(mode: ConnectionMode): void {
  if (connectionMode === mode) return;
  connectionMode = mode;
  window.dispatchEvent(new CustomEvent('skillpulse:mode', { detail: mode }));
}

interface RequestOptions {
  body?: unknown;
  form?: FormData;
  auth?: boolean;
  timeoutMs?: number;
}

function errorDetail(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const detail = (payload as { detail?: unknown }).detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (item && typeof item === 'object' && 'msg' in item) {
          const msg = String((item as { msg: unknown }).msg);
          const loc = Array.isArray((item as { loc?: unknown[] }).loc)
            ? (item as { loc: unknown[] }).loc.filter((part) => part !== 'body').join('.')
            : '';
          return loc ? `${loc}: ${msg}` : msg;
        }
        return String(item);
      })
      .join(' · ');
  }
  return fallback;
}

function buildQuery(params: object): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
}

function isStandaloneOfflineMode(): boolean {
  if (import.meta.env.VITE_STANDALONE_APK === 'true') return true;
  if (typeof window === 'undefined' || API_BASE) return false;
  const proto = window.location.protocol;
  if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') return true;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const offlineBody = options.form ?? options.body;
  if (isStandaloneOfflineMode()) {
    setConnectionMode('offline');
    return (await offlineRequest(method, path, offlineBody, token)) as T;
  }

  const headers: Record<string, string> = {};
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`;
  let fetchBody: BodyInit | undefined;
  if (options.form) {
    fetchBody = options.form;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
  try {
    const response = await fetch(`${API_BASE}${path}`, { method, headers, body: fetchBody, signal: controller.signal });
    const contentType = response.headers.get('content-type') || '';
    if (response.status !== 204 && response.ok && !contentType.includes('application/json')) {
      throw new Error('Static host returned non-JSON response.');
    }
    if (!response.ok) {
      let payload: unknown = null;
      if (contentType.includes('application/json')) {
        try {
          payload = await response.json();
        } catch {
          // The body was not JSON; keep the fallback message.
        }
      }
      const fallback =
        response.status === 413
          ? 'File is too large for serverless upload. Try a smaller image.'
          : `Request failed with status ${response.status}.`;
      throw new ApiError(response.status, errorDetail(payload, fallback));
    }
    setConnectionMode('live');
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // Network failure or timeout: switch to the local demo engine seamlessly.
    setConnectionMode('offline');
    return (await offlineRequest(method, path, offlineBody, token)) as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function realtimeWsUrl(token: string): string {
  const base = API_BASE || (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8000');
  return `${base.replace(/^http/i, 'ws')}/api/ws?token=${encodeURIComponent(token)}`;
}

export function mediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith('offline-')) return '';
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

export interface JobInput {
  title: string;
  description: string;
  domain_tag: string;
  required_skills: string[];
  preferred_skills: string[];
  experience_level: string;
  location: string;
  employment_type: string;
}

export interface DirectoryParams {
  q?: string;
  domain?: string;
  high_match?: boolean;
  verified?: boolean;
  active_reels?: boolean;
}

export const api = {
  health: () =>
    request<{ status: string; database: string; vector_mode: string; embedding_mode: string; embedding_dim: number }>('GET', '/api/health', { auth: false }),
  meta: () => request<Meta>('GET', '/api/meta', { auth: false }),

  auth: {
    login: (email: string, password: string) =>
      request<AuthResponse>('POST', '/api/auth/login', { body: { email, password }, auth: false }),
    requestRegisterOtp: (payload: { role: string; name: string; email: string; password: string; phone: string }) =>
      request<OtpRequestResult>('POST', '/api/auth/register/otp', { body: payload, auth: false }),
    register: (payload: RegisterPayload) => request<AuthResponse>('POST', '/api/auth/register', { body: payload, auth: false }),
    requestOtp: (identifier: string) =>
      request<OtpRequestResult>('POST', '/api/auth/otp/request', { body: { identifier }, auth: false }),
    verifyOtp: (
      identifier: string,
      emailCode: string,
      phoneCode: string,
      tokens?: { otp_token?: string; firebase_phone_id_token?: string; firebase_email_id_token?: string },
    ) =>
      request<AuthResponse>('POST', '/api/auth/otp/verify', {
        body: {
          identifier,
          email_code: emailCode,
          phone_code: phoneCode,
          ...(tokens?.otp_token ? { otp_token: tokens.otp_token } : {}),
          ...(tokens?.firebase_phone_id_token ? { firebase_phone_id_token: tokens.firebase_phone_id_token } : {}),
          ...(tokens?.firebase_email_id_token ? { firebase_email_id_token: tokens.firebase_email_id_token } : {}),
        },
        auth: false,
      }),
    requestForgotPasswordOtp: (identifier: string) =>
      request<OtpRequestResult>('POST', '/api/auth/forgot-password/otp', { body: { identifier }, auth: false }),
    resetForgotPassword: (payload: {
      identifier: string;
      email_code: string;
      phone_code: string;
      new_password: string;
      otp_token?: string;
      firebase_phone_id_token?: string;
      firebase_email_id_token?: string;
    }) =>
      request<AuthResponse & { reset: boolean; message: string }>('POST', '/api/auth/forgot-password/reset', {
        body: payload,
        auth: false,
      }),
    recoverAccount: (identifier: string, password: string) =>
      request<AuthResponse & { recovered: boolean; message: string }>('POST', '/api/auth/account/recover', {
        body: { identifier, password },
        auth: false,
      }),
    me: () => request<User>('GET', '/api/auth/me'),
    logout: () => request<{ logged_out: boolean }>('POST', '/api/auth/logout'),
  },

  profile: {
    me: () => request<User>('GET', '/api/profile/me'),
    update: (data: Record<string, unknown>) => request<User>('PATCH', '/api/profile/me', { body: data }),
    uploadAvatar: (form: FormData) => request<{ user: User }>('POST', '/api/profile/avatar', { form, timeoutMs: 30_000 }),
    uploadCover: (form: FormData) => request<{ user: User }>('POST', '/api/profile/cover', { form, timeoutMs: 30_000 }),
    verifyCompany: () => request<{ verified: boolean; user: User }>('POST', '/api/profile/provider/verify'),
    analytics: () => request<ProviderAnalytics>('GET', '/api/profile/provider/analytics'),
  },

  jobs: {
    list: (params: { q?: string; domain?: string; provider_id?: number; mine?: boolean; active_only?: boolean; sort?: string } = {}) =>
      request<{ items: Job[]; total: number }>('GET', `/api/jobs${buildQuery(params)}`),
    get: (id: number) => request<Job>('GET', `/api/jobs/${id}`),
    create: (payload: JobInput) => request<Job>('POST', '/api/jobs', { body: payload }),
    update: (id: number, payload: Partial<JobInput> & { is_active?: boolean }) => request<Job>('PATCH', `/api/jobs/${id}`, { body: payload }),
    close: (id: number) => request<{ closed: boolean; job_id: number }>('DELETE', `/api/jobs/${id}`),
    applicants: (id: number) => request<{ job: Job; applicants: Application[]; total: number; note: string }>('GET', `/api/jobs/${id}/applicants`),
    updateApplicant: (jobId: number, applicationId: number, status: ApplicationStatus) =>
      request<Application>('PATCH', `/api/jobs/${jobId}/applicants/${applicationId}`, { body: { status } }),
    apply: (id: number) => request<{ application: Application; already_applied: boolean }>('POST', `/api/jobs/${id}/apply`),
    myApplications: () => request<{ items: Application[]; total: number; profile: User }>('GET', '/api/applications/me'),
  },

  reels: {
    list: (domain = '') =>
      request<{ items: Reel[]; community_items?: CommunityFeedItem[]; total: number; role_context: string }>(
        'GET',
        `/api/reels${buildQuery({ domain })}`,
      ),
    create: (form: FormData) => request<Reel>('POST', '/api/reels', { form, timeoutMs: 90_000 }),
    remove: (id: number) => request<{ deleted: boolean; reel_id: number }>('DELETE', `/api/reels/${id}`),
    like: (id: number) => request<{ reel_id: number; liked: boolean; likes_count: number }>('POST', `/api/reels/${id}/like`),
    interest: (id: number) => request<{ reel_id: number; saved_interest: boolean }>('POST', `/api/reels/${id}/interest`),
    comment: (id: number, text: string) =>
      request<{ reel_id: number; comments: Reel['comments']; comments_count: number }>('POST', `/api/reels/${id}/comments`, { body: { text } }),
    share: (id: number) => request<{ reel_id: number; shares_count: number; share_path: string }>('POST', `/api/reels/${id}/share`),
    view: (id: number) => request<{ reel_id: number; views_count: number }>('POST', `/api/reels/${id}/view`),
    apply: (id: number) => request<{ application: Application; already_applied: boolean }>('POST', `/api/reels/${id}/apply`),
  },

  ai: {
    history: (jobId?: number, limit = 30) =>
      request<{ items: Analysis[]; total: number }>('GET', `/api/ai/history${buildQuery({ job_id: jobId, limit })}`),
    latest: (jobId?: number) => request<{ analysis: Analysis | null }>('GET', `/api/ai/latest${buildQuery({ job_id: jobId })}`),
    analyze: (jobId: number) => request<{ analysis: Analysis }>('POST', '/api/ai/analyze', { body: { job_id: jobId } }),
    uploadResume: (file: File, jobId?: number) => {
      const form = new FormData();
      form.append('file', file);
      if (jobId) form.append('job_id', String(jobId));
      return request<{
        filename: string;
        resume_url: string;
        resume_preview: string;
        parsed_skills: string[];
        all_skills: string[];
        sync: SyncResult;
        analysis: Analysis | null;
        domain_ranker?: DomainRanker;
        user: User;
      }>('POST', '/api/ai/resume', { form, timeoutMs: 60_000 });
    },
    domainRanker: () => request<DomainRanker>('GET', '/api/ai/domain-ranker'),
    whatIf: (jobId: number, extraSkills: string[]) =>
      request<WhatIfResult>('POST', '/api/ai/what-if', { body: { job_id: jobId, extra_skills: extraSkills } }),
    logRejection: (payload: { application_id?: number | null; job_id?: number | null; company_name?: string; tags: string[]; notes: string }) =>
      request<{ log: RejectionLog; analysis: Analysis; application: Application | null; updated_applications: SyncResult['updated_applications'] }>(
        'POST',
        '/api/ai/rejections',
        { body: payload },
      ),
    rejections: () => request<{ items: RejectionLog[]; total: number; roadmap: RoadmapStep[] }>('GET', '/api/ai/rejections'),
    roadmap: () => request<{ roadmap: RoadmapStep[] }>('GET', '/api/ai/roadmap'),
  },

  certs: {
    list: () => request<{ items: Certification[]; total: number }>('GET', '/api/certifications'),
    upload: (form: FormData) => request<{ certificate: Certification; sync: SyncResult; message: string }>('POST', '/api/certifications', { form, timeoutMs: 60_000 }),
    verify: (
      id: number,
      proof?: { credential_id?: string; verification_url?: string; qr_payload?: string; qr_verified?: boolean },
    ) =>
      request<{ certificate: Certification; sync: SyncResult; already_verified?: boolean; message?: string }>(
        'POST',
        `/api/certifications/${id}/verify`,
        proof ? { body: proof } : {},
      ),
    remove: (id: number) => request<{ deleted: boolean; sync: SyncResult }>('DELETE', `/api/certifications/${id}`),
    showcase: () => request<{ items: ShowcaseItem[]; total: number }>('GET', '/api/certifications/showcase'),
    addShowcase: (form: FormData) => request<ShowcaseItem>('POST', '/api/certifications/showcase', { form, timeoutMs: 90_000 }),
    deleteShowcase: (id: number) => request<{ deleted: boolean; showcase_id: number }>('DELETE', `/api/certifications/showcase/${id}`),
    publicVerify: (hash: string) => request<PublicVerification>('GET', `/api/verify/${encodeURIComponent(hash)}`, { auth: false }),
  },

  social: {
    follow: (userId: number) => request<FollowResult>('POST', `/api/social/follow/${userId}`),
    followRequests: () =>
      request<{ incoming: FollowRequestItem[]; outgoing: FollowRequestItem[]; incoming_count: number }>(
        'GET',
        '/api/social/follow-requests',
      ),
    acceptFollowRequest: (requestId: number) =>
      request<{
        accepted: boolean;
        request_id: number;
        requester_id: number;
        follow_status: 'accepted';
        followers_count: number;
        following_count: number;
        is_mutual: boolean;
      }>('POST', `/api/social/follow-requests/${requestId}/accept`),
    declineFollowRequest: (requestId: number) =>
      request<{ declined: boolean; request_id: number }>('POST', `/api/social/follow-requests/${requestId}/decline`),
    profile: (userId: number) => request<ProfileCard>('GET', `/api/social/profiles/${userId}`),
    connections: (userId: number, kind: 'followers' | 'following') =>
      request<ProfileConnectionsResponse>('GET', `/api/social/profiles/${userId}/connections${buildQuery({ kind })}`),
    rate: (userId: number, stars: number, note = '') =>
      request<RateProfileResult>('POST', `/api/social/profiles/${userId}/rate`, { body: { stars, note } }),
  },

  messages: {
    unread: () => request<{ unread: number }>('GET', '/api/messages/unread-count'),
    conversations: () => request<{ items: Conversation[]; total: number; unread_total: number }>('GET', '/api/messages/conversations'),
    open: (userId: number) => request<Conversation>('POST', '/api/messages/conversations', { body: { user_id: userId } }),
    thread: (conversationId: number, afterId?: number) =>
      request<{ items: Message[]; conversation: Conversation; has_more: boolean }>(
        'GET',
        `/api/messages/conversations/${conversationId}/messages${buildQuery({ after_id: afterId })}`,
      ),
    send: (conversationId: number, form: FormData) =>
      request<Message>('POST', `/api/messages/conversations/${conversationId}/messages`, { form, timeoutMs: 60_000 }),
    read: (conversationId: number) => request<{ read: boolean; conversation_id: number }>('POST', `/api/messages/conversations/${conversationId}/read`),
    delete: (messageId: number) =>
      request<{ deleted: boolean; message_id: number; conversation_id: number }>('DELETE', `/api/messages/${messageId}`),
  },

  settings: {
    get: () => request<UserSettings>('GET', '/api/settings'),
    update: (data: Partial<UserSettings>) => request<UserSettings>('PATCH', '/api/settings', { body: data }),
    requestSecurityOtp: (payload: {
      purpose: 'password_change' | 'account_change' | 'delete_account';
      current_password: string;
      target_email?: string;
    }) => request<SecurityOtpResult>('POST', '/api/settings/security-otp', { body: payload }),
    deleteAccount: (payload: { current_password: string; otp_code: string; confirmation: string }) =>
      request<{
        scheduled: boolean;
        delete_requested_at: string;
        scheduled_delete_at: string;
        grace_hours: number;
        message: string;
      }>('POST', '/api/settings/account/delete', { body: payload }),
    changePassword: (payload: { current_password: string; new_password: string; otp_code: string }) =>
      request<{ changed: boolean; message: string; access_token?: string }>('POST', '/api/settings/password', { body: payload }),
    updateAccount: (data: { name?: string; email?: string; phone?: string; current_password: string; otp_code: string }) =>
      request<{ user: User; access_token?: string | null }>('PATCH', '/api/settings/account', { body: data }),
    security: () => request<SecurityOverview>('GET', '/api/settings/security'),
    revokeSession: (jti: string) => request<{ revoked: boolean; jti: string }>('DELETE', `/api/settings/sessions/${encodeURIComponent(jti)}`),
    revokeAllSessions: () => request<{ revoked_count: number; access_token: string }>('POST', '/api/settings/sessions/revoke-all'),
    setupTotp: (current_password: string) => request<TotpSetupResult>('POST', '/api/settings/totp/setup', { body: { current_password } }),
    enableTotp: (current_password: string, code: string) =>
      request<{ enabled: boolean; user: User }>('POST', '/api/settings/totp/enable', { body: { current_password, code } }),
    disableTotp: (current_password: string, code: string) =>
      request<{ enabled: boolean; user: User }>('POST', '/api/settings/totp/disable', { body: { current_password, code } }),
  },

  directory: (params: DirectoryParams = {}) => request<DirectoryResponse>('GET', `/api/directory${buildQuery(params)}`),
};

export { ApiError };

export type Role = 'job_seeker' | 'job_provider';
export type ApplicationStatus = 'quick_applied' | 'shortlisted' | 'interview' | 'offer' | 'rejected';
export type CertStatus = 'self_declared' | 'pending_review' | 'verified';
export type RoadmapStatus = 'pending' | 'recovering' | 'recovered';

export interface Certification {
  id: number;
  seeker_id: number;
  title: string;
  issuer: string;
  credential_id: string;
  verification_hash: string;
  verification_url: string;
  file_url: string;
  file_name: string;
  mapped_skills: string[];
  verified_status: CertStatus;
  status_label: string;
  uploaded_at: string;
  verified_at: string | null;
  verify_endpoint: string;
}

export interface ShowcaseItem {
  id: number;
  seeker_id: number;
  title: string;
  video_url: string;
  skill_tags: string[];
  status: 'learning' | 'showcase' | 'completed';
  notes: string;
  created_at: string;
}

export interface SkillAIStrengthField {
  domain: string;
  readiness_pct: number;
  probability: number;
  matched_skills: string[];
  missing_skills: string[];
  jobs_in_field: number;
  cert_skills_count: number;
}

export interface SkillAIStrengthSkill {
  skill: string;
  domain: string;
  strength_pct: number;
  sources: string[];
  verified: boolean;
}

export interface SkillAISummary {
  top_field: string | null;
  top_field_pct: number;
  posts_analyzed: number;
  certificates_count: number;
  showcase_count: number;
  resume_analyzed: boolean;
  total_skills: number;
  fields: SkillAIStrengthField[];
  strong_skills: SkillAIStrengthSkill[];
}

export interface SeekerProfile {
  college: string;
  degree: string;
  grad_year: number | null;
  resume_url: string;
  resume_file_name: string;
  resume_text_preview: string;
  portfolio_url: string;
  github_url: string;
  skills: string[];
  claimed_skills: string[];
  profile_vector_dims: number;
  certificates: Certification[];
  showcase: ShowcaseItem[];
  skill_ai_summary?: SkillAISummary;
}

export interface ProviderProfile {
  company_name: string;
  industry: string;
  website_url: string;
  company_size: string;
  location: string;
  is_verified: boolean;
  verified_at: string | null;
  open_roles: number;
}

export interface User {
  id: number;
  role: Role;
  name: string;
  email: string;
  phone: string;
  avatar_url: string;
  cover_url?: string;
  totp_enabled?: boolean;
  posts_count?: number;
  certs_count?: number;
  reels_count?: number;
  rating_avg?: number;
  rating_count?: number;
  followers_count?: number;
  following_count?: number;
  pending_follow_requests_count?: number;
  headline: string;
  bio: string;
  interests: string[];
  created_at: string;
  seeker_profile: SeekerProfile | null;
  provider_profile: ProviderProfile | null;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface OtpRequestResult {
  sent: boolean;
  dual_channel?: boolean;
  verification_mode?: 'dual_sms' | 'firebase_phone' | 'email_plus_totp' | 'email_only';
  firebase_phone?: boolean;
  email_via_firebase?: boolean;
  terminal_fallback?: boolean;
  otp_token?: string;
  channels: { email: boolean; sms: boolean };
  masked_email: string;
  masked_phone: string;
  expires_in: number;
  resend_after: number;
  dev_code?: string | null;
  dev_email_code?: string | null;
  dev_phone_code?: string | null;
  providers_configured: { email: boolean; sms: boolean; firebase?: boolean };
  delivery_errors: string[];
}

export interface FirebasePublicConfig {
  enabled: boolean;
  api_key: string;
  auth_domain: string;
  project_id: string;
  app_id: string;
}

export interface RegisterPayload {
  role: Role;
  name: string;
  email: string;
  password: string;
  phone: string;
  email_code: string;
  phone_code?: string;
  otp_token?: string;
  firebase_phone_id_token?: string;
  firebase_email_id_token?: string;
  avatar_url?: string;
  cover_url?: string;
  headline?: string;
  bio?: string;
  interests: string[];
  college?: string;
  degree?: string;
  grad_year?: number | null;
  portfolio_url?: string;
  github_url?: string;
  company_name?: string;
  industry?: string;
  website_url?: string;
  company_size?: string;
  location?: string;
}

export interface Company {
  id: number;
  name: string;
  company_name: string;
  industry: string;
  website_url: string;
  company_size: string;
  location: string;
  is_verified: boolean;
  verified_at: string | null;
  headline: string;
  bio: string;
  avatar_url: string;
  cover_url?: string;
  open_roles?: number;
  reels_count?: number;
  total_views?: number;
  total_likes?: number;
  domains?: string[];
  top_domains?: string[];
}

export interface HardSkillsComponent {
  score: number;
  weighted: number;
  max_points: number;
  required_total: number;
  preferred_total: number;
  required: string[];
  preferred: string[];
  required_matched: string[];
  required_missing: string[];
  preferred_matched: string[];
  preferred_missing: string[];
  matched: string[];
  missing: string[];
  alias_normalized: boolean;
}

export interface SemanticComponent {
  score: number;
  weighted: number;
  max_points: number;
  cosine: number;
  vector_source: string;
  vector_dim: number;
  profile_dims: number;
  job_dims: number;
}

export interface CertComponent {
  score: number;
  weighted: number;
  max_points: number;
  verified_count: number;
  pending_count: number;
  self_declared_count: number;
  status_factors: Record<string, number>;
  contributors: Array<{ skill: string; factor: number; status: string; certificates: string[] }>;
}

export interface FeedbackComponent {
  score: number;
  weighted: number;
  baseline: number;
  raw_delta: number;
  log_count: number;
  penalty_per_unresolved_tag: number;
  recovery_per_verified_tag: number;
  penalties: Array<{ tag: string; skill: string; log_id: number; company_name: string; delta: number }>;
  recoveries: Array<{ tag: string; skill: string; log_id: number; company_name: string; factor: number; delta: number }>;
}

export interface RoadmapStep {
  skill: string;
  priority: 'critical' | 'high' | 'medium';
  status: RoadmapStatus;
  why: string;
  source: string;
  evidence: string;
  estimated_hours: number;
  actions: string[];
}

export interface ScoreBreakdown {
  total: number;
  weights: { hard_skills: number; semantic: number; verified_credentials: number; rejection_loop: number };
  weight_points: { hard_skills: number; semantic: number; verified_credentials: number; rejection_loop: number };
  formula: string;
  components: {
    hard_skills: HardSkillsComponent;
    semantic: SemanticComponent;
    verified_credentials: CertComponent;
    rejection_loop: FeedbackComponent;
  };
  matched_skills: string[];
  missing_skills: string[];
  acquired_skills: string[];
  base_skills: string[];
  extra_skills: string[];
  job_skills: string[];
  cold_start: boolean;
  cold_start_basis: string[];
  interests: string[];
  roadmap?: RoadmapStep[];
  recommendations?: RoadmapStep[];
}

export interface Job {
  id: number;
  provider_id: number;
  title: string;
  description: string;
  domain_tag: string;
  required_skills: string[];
  preferred_skills: string[];
  experience_level: string;
  location: string;
  employment_type: string;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
  company: Company | null;
  applicants_count: number;
  reels_count: number;
  match_score: number | null;
  match_breakdown: ScoreBreakdown | null;
}

export interface Application {
  id: number;
  job_id: number;
  seeker_id: number;
  source_reel_id: number | null;
  match_score: number;
  score_breakdown: ScoreBreakdown | Record<string, never>;
  status: ApplicationStatus;
  status_label: string;
  applied_at: string;
  updated_at: string;
  job?: Job | null;
  rejection_logged?: boolean;
  latest_rejection?: RejectionLog;
  candidate?: SeekerCandidate | null;
  read_only_breakdown?: { hard_skills: number; semantic: number; credentials: number; rejection_loop: number };
}

export interface SeekerCandidate {
  id: number;
  name: string;
  headline: string;
  bio: string;
  avatar_url: string;
  college: string;
  degree: string;
  grad_year: number | null;
  portfolio_url: string;
  github_url: string;
  interests: string[];
  skills: string[];
  verified_skills: string[];
  certificates: Certification[];
  verified_certificates_count: number;
  showcase_count: number;
}

export interface ReelComment {
  id: number;
  text: string;
  author_name?: string;
  created_at: string;
}

export interface Reel {
  id: number;
  author_id: number;
  author: {
    id: number;
    name: string;
    headline: string;
    role: Role;
    avatar_url: string;
    posts_count?: number;
    rating_avg?: number;
    rating_count?: number;
  };
  company: Company | null;
  is_verified_recruiter: boolean;
  role_type: Role;
  linked_job_id: number | null;
  linked_job: Pick<
    Job,
    'id' | 'title' | 'domain_tag' | 'location' | 'employment_type' | 'experience_level' | 'required_skills' | 'preferred_skills' | 'is_active'
  > | null;
  video_url: string;
  caption: string;
  domain_tag: string;
  likes_count: number;
  views_count: number;
  shares_count: number;
  comments_count: number;
  comments: ReelComment[];
  created_at: string;
  liked: boolean;
  saved_interest: boolean;
  match_score: number | null;
  match_breakdown: ScoreBreakdown | null;
  application: Application | null;
  is_owner: boolean;
}

export interface Analysis {
  id: number;
  seeker_id: number;
  job_id: number;
  job_title: string;
  domain_tag: string;
  company_name: string;
  company_verified: boolean;
  trigger: string;
  match_score: number;
  hard_skill_score: number;
  semantic_score: number;
  cert_score: number;
  rejection_adjustment_score: number;
  matched_skills: string[];
  missing_skills: string[];
  score_breakdown: ScoreBreakdown;
  ai_recommendations: RoadmapStep[];
  formula_snapshot: {
    weights: Record<string, number>;
    formula: string;
    vector_source: string;
    cold_start: boolean;
    cold_start_basis: string[];
  };
  created_at: string;
}

export interface RejectionLog {
  id: number;
  analysis_id: number | null;
  seeker_id: number;
  application_id: number | null;
  job_id: number | null;
  job_title: string;
  company_name: string;
  rejection_tags: string[];
  notes: string;
  weight_adjustments: {
    model?: string;
    baseline?: number;
    raw_delta?: number;
    effective_adjustment?: number;
    weighted_points?: number;
    max_weighted_points?: number;
    tag_impacts?: Array<{
      tag: string;
      mapped_skills: string[];
      relevant_to_job: boolean;
      relevant_skills: string[];
      delta_when_unresolved: number;
      recovery_hint: string;
    }>;
    penalties?: FeedbackComponent['penalties'];
    recoveries?: FeedbackComponent['recoveries'];
  };
  updated_roadmap: RoadmapStep[];
  created_at: string;
}

export interface DomainRankRow {
  domain: string;
  probability: number;
  readiness_pct?: number;
  raw_score: number;
  skill_signal: number;
  interest_signal: number;
  semantic_signal: number;
  evidence_skills: string[];
  matched_skills?: string[];
  missing_skills?: string[];
  jobs_in_field?: number;
  cert_skills_count?: number;
  benchmark_target_count?: number;
  domain_skills: string[];
}

export interface DomainRanker {
  source: string;
  analyzed?: boolean;
  interests: string[];
  acquired_skills: string[];
  ranking: DomainRankRow[];
  top_domain: string | null;
  top_readiness_domain?: string | null;
  top_readiness_pct?: number;
  method: string;
}

export interface ProfileCertificate {
  id: number;
  title: string;
  issuer: string;
  file_url?: string;
  file_name?: string;
  mapped_skills: string[];
  verified_status: CertStatus;
  status_label: string;
  uploaded_at: string;
}

export type FollowStatus = 'none' | 'pending' | 'accepted';

export interface ProfileStrength {
  score: number;
  checklist: Array<{ label: string; done: boolean }>;
}

export interface ProfilePerformance {
  reels_count: number;
  jobs_count: number;
  open_roles: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  quick_applies: number;
  applicants: number;
  conversion_pct: number;
  avg_engagement_pct: number;
  funnel: Record<string, number>;
}

export interface ProfileCard {
  id: number;
  role: Role;
  name: string;
  headline: string;
  bio: string;
  avatar_url: string;
  cover_url?: string;
  created_at: string;
  is_self: boolean;
  posts_count?: number;
  certs_count?: number;
  reels_count?: number;
  rating_avg?: number;
  rating_count?: number;
  my_rating?: number | null;
  followers_count: number;
  following_count: number;
  pending_requests_count?: number;
  is_following: boolean;
  follow_status?: FollowStatus;
  follows_you: boolean;
  incoming_request_id?: number | null;
  is_mutual?: boolean;
  // provider
  company_name?: string;
  industry?: string;
  website_url?: string;
  company_size?: string;
  location?: string;
  is_verified?: boolean;
  open_roles?: number;
  performance?: ProfilePerformance;
  open_jobs?: Array<{
    id: number;
    title: string;
    domain_tag: string;
    location: string;
    employment_type: string;
    experience_level: string;
    required_skills: string[];
  }>;
  reels?: Array<{
    id: number;
    caption: string;
    video_url: string;
    domain_tag: string;
    views_count: number;
    likes_count: number;
    created_at: string;
  }>;
  // seeker
  college?: string;
  degree?: string;
  grad_year?: number | null;
  portfolio_url?: string;
  github_url?: string;
  skills?: string[];
  verified_skills?: string[];
  interests?: string[];
  verified_certificates_count?: number;
  total_certificates_count?: number;
  active_applications_count?: number;
  interviews_count?: number;
  profile_strength?: ProfileStrength;
  showcase_count?: number;
  showcase?: ShowcaseItem[];
  skill_ai_summary?: SkillAISummary;
  certificates?: ProfileCertificate[];
}

export interface RateProfileResult {
  user_id: number;
  rating_avg: number;
  rating_count: number;
  my_rating: number | null;
}

export interface CommunityFeedAuthor {
  id: number;
  name: string;
  person_name?: string;
  headline: string;
  role: Role;
  avatar_url: string;
  is_verified?: boolean;
  posts_count: number;
  rating_avg: number;
  rating_count: number;
  my_rating?: number | null;
}

export interface CommunityFeedItem {
  uid: string;
  kind: 'certificate' | 'showcase' | 'reel';
  item_id: number;
  author_id: number;
  author: CommunityFeedAuthor;
  created_at: string;
  is_owner: boolean;
  // certificate
  title?: string;
  issuer?: string;
  file_url?: string;
  file_name?: string;
  media_type?: 'image' | 'pdf' | 'none';
  verified_status?: CertStatus;
  status_label?: string;
  skills?: string[];
  domain_tag?: string;
  // showcase
  notes?: string;
  video_url?: string;
  status?: ShowcaseItem['status'];
  // company reel
  reel?: Reel;
}

export interface FollowResult {
  user_id: number;
  following: boolean;
  follow_status?: FollowStatus;
  requested?: boolean;
  follows_you?: boolean;
  is_mutual?: boolean;
  followers_count: number;
  following_count: number;
  viewer_following_count?: number;
  viewer_followers_count?: number;
}

export interface ProfileConnectionUser {
  id: number;
  name: string;
  role: Role;
  headline: string;
  avatar_url: string;
  company_name: string;
  is_verified: boolean;
  is_following: boolean;
  follow_status: FollowStatus;
  follows_you: boolean;
  is_mutual: boolean;
  followers_count: number;
  following_count: number;
}

export interface FollowRequestItem {
  id: number;
  user: ProfileConnectionUser;
  created_at: string | null;
}

export interface ProfileConnectionsResponse {
  user_id: number;
  kind: 'followers' | 'following';
  allowed: boolean;
  reason?: string;
  message?: string;
  followers_count: number;
  following_count: number;
  items: ProfileConnectionUser[];
}

export interface DirectoryResponse {
  jobs: Job[];
  companies: Company[];
  candidates: SeekerCandidate[];
  profiles?: ProfileCard[];
  applications?: Application[];
  candidate_privacy: string;
  filters: Record<string, unknown>;
  generated_at: string;
}

export interface ConversationPeer {
  id: number;
  name: string;
  role: Role;
  headline: string;
  avatar_url: string;
  company_name: string;
  is_verified: boolean;
}

export interface Message {
  id: number;
  conversation_id: number;
  sender_id: number;
  body: string;
  attachment_url: string;
  attachment_name: string;
  attachment_type: string;
  attachment_size: number;
  created_at: string;
  read_at: string | null;
}

export interface Conversation {
  id: number;
  peer: ConversationPeer | null;
  last_message: Message | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  email_notifications: boolean;
  message_notifications: boolean;
  message_sounds: boolean;
  profile_visible: boolean;
}

export interface SecurityOtpResult {
  sent: boolean;
  purpose: 'password_change' | 'account_change';
  terminal_fallback?: boolean;
  channels: { email: boolean; sms: boolean };
  masked_email: string;
  masked_phone: string;
  expires_in: number;
  resend_after: number;
  dev_code: string | null;
  providers_configured: { email: boolean; sms: boolean };
  delivery_errors: string[];
}

export interface AuthSessionItem {
  jti: string;
  is_current: boolean;
  ip_address: string;
  user_agent: string;
  created_at: string | null;
  last_seen_at: string | null;
  expires_at: string | null;
}

export interface SecurityAuditItem {
  id: number;
  event_type: string;
  ip_address: string;
  detail: string;
  created_at: string | null;
}

export interface SecurityOverview {
  is_gmail: boolean;
  gmail_required_for_changes: boolean;
  totp_enabled?: boolean;
  token_version: number;
  active_sessions: AuthSessionItem[];
  audit_logs: SecurityAuditItem[];
}

export interface TotpSetupResult {
  secret: string;
  otpauth_url: string;
  issuer: string;
}

export interface RealtimeEvent {
  type: string;
  [key: string]: unknown;
}

export interface ProviderAnalytics {
  totals: {
    reels: number;
    jobs: number;
    open_jobs: number;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    quick_applies: number;
    conversion_pct: number;
    applicants: number;
    avg_engagement_pct: number;
  };
  funnel: Record<ApplicationStatus, number>;
  reels: Array<{
    reel_id: number;
    caption: string;
    domain_tag: string;
    linked_job_id: number | null;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    quick_applies: number;
    conversion_pct: number;
    created_at: string;
  }>;
  jobs: Array<{
    job_id: number;
    title: string;
    domain_tag: string;
    is_active: boolean;
    applicants: number;
    stages: Record<ApplicationStatus, number>;
    avg_match_score: number;
  }>;
}

export interface Meta {
  app_name: string;
  domains: string[];
  skills: Array<{ name: string; domain: string }>;
  rejection_tags: string[];
  application_statuses: ApplicationStatus[];
  certificate_statuses: CertStatus[];
  weights: Record<string, number>;
  formula: string;
  firebase?: FirebasePublicConfig;
  demo_accounts: Array<{ role: Role; email: string; password: string; label: string }>;
}

export interface SyncResult {
  updated_applications: Array<{ application_id: number; job_id: number; status: string; match_score: number }>;
  new_analyses: Array<{ analysis_id: number; job_id: number; job_title: string; match_score: number; trigger: string }>;
}

export interface WhatIfResult {
  job_id: number;
  job_title: string;
  extra_skills: string[];
  before: { total: number; breakdown: ScoreBreakdown };
  after: { total: number; breakdown: ScoreBreakdown };
  delta: number;
  persisted: boolean;
}

export interface PublicVerification {
  hash: string;
  hash_valid: boolean;
  title: string;
  issuer: string;
  holder: string;
  mapped_skills: string[];
  verified_status: CertStatus;
  status_label: string;
  credential_id_last4: string;
  uploaded_at: string;
  verified_at: string | null;
  file_name: string;
}

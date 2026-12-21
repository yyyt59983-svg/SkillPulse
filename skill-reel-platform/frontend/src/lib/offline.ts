/**
 * Offline demo backend.
 *
 * When the FastAPI server cannot be reached, the typed API client routes the
 * same requests here. State lives in localStorage, so interactions, analyses,
 * certificate verification and the provider pipeline keep working at a demo.
 * Scoring mirrors the server's 50/25/15/10 formula with a deterministic
 * lexical cosine fallback instead of pgvector.
 */
import type {
  Analysis,
  Application,
  ApplicationStatus,
  CertComponent,
  Certification,
  Company,
  Conversation,
  DirectoryResponse,
  DomainRanker,
  DomainRankRow,
  FeedbackComponent,
  HardSkillsComponent,
  Job,
  Message,
  Meta,
  ProfileCard,
  ProviderAnalytics,
  PublicVerification,
  Reel,
  ReelComment,
  RejectionLog,
  RoadmapStep,
  ScoreBreakdown,
  SeekerCandidate,
  ShowcaseItem,
  SyncResult,
  User,
  UserSettings,
} from '../types';
import { ApiError } from './errors';
import { checkPasswordStrength, isGmailEmail } from './security';

const STORAGE_KEY = 'skillpulse_offline_db_v5';
const SEED_VERSION = 5;

export const OFFLINE_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];

const SKILL_ROWS: Array<[string, string]> = [
  ['SQL', 'Data Analysis'], ['PostgreSQL', 'Data Analysis'], ['Python', 'AI/ML'], ['Excel', 'Data Analysis'],
  ['Power BI', 'Data Analysis'], ['Tableau', 'Data Analysis'], ['Statistics', 'Data Analysis'], ['Pandas', 'Data Analysis'],
  ['NumPy', 'Data Analysis'], ['Data Modeling', 'Data Analysis'], ['A/B Testing', 'Data Analysis'], ['ETL', 'Data Analysis'],
  ['Data Visualization', 'Data Analysis'], ['Data Warehousing', 'Data Analysis'],
  ['Machine Learning', 'AI/ML'], ['Deep Learning', 'AI/ML'], ['NLP', 'AI/ML'], ['Computer Vision', 'AI/ML'],
  ['PyTorch', 'AI/ML'], ['TensorFlow', 'AI/ML'], ['Scikit-learn', 'AI/ML'], ['LLMs', 'AI/ML'], ['MLOps', 'AI/ML'],
  ['Prompt Engineering', 'AI/ML'], ['Vector Databases', 'AI/ML'], ['Data Science', 'AI/ML'],
  ['JavaScript', 'Full-Stack'], ['TypeScript', 'Full-Stack'], ['React', 'Full-Stack'], ['Next.js', 'Full-Stack'],
  ['Node.js', 'Full-Stack'], ['Express', 'Full-Stack'], ['FastAPI', 'Full-Stack'], ['Django', 'Full-Stack'],
  ['REST APIs', 'Full-Stack'], ['GraphQL', 'Full-Stack'], ['HTML', 'Full-Stack'], ['CSS', 'Full-Stack'],
  ['Tailwind CSS', 'Full-Stack'], ['Bootstrap', 'Full-Stack'], ['Java', 'Full-Stack'], ['Spring Boot', 'Full-Stack'],
  ['C', 'Full-Stack'], ['C++', 'Full-Stack'], ['C#', 'Full-Stack'], ['PHP', 'Full-Stack'], ['Go', 'Full-Stack'],
  ['Kotlin', 'Full-Stack'], ['Angular', 'Full-Stack'], ['Vue.js', 'Full-Stack'], ['Flutter', 'Full-Stack'],
  ['MongoDB', 'Full-Stack'], ['Git', 'Full-Stack'], ['Testing', 'Full-Stack'],
  ['Data Structures & Algorithms', 'Full-Stack'], ['System Design', 'Full-Stack'],
  ['AWS', 'Cloud/DevOps'], ['Azure', 'Cloud/DevOps'], ['GCP', 'Cloud/DevOps'], ['Docker', 'Cloud/DevOps'],
  ['Kubernetes', 'Cloud/DevOps'], ['Terraform', 'Cloud/DevOps'], ['Linux', 'Cloud/DevOps'], ['CI/CD', 'Cloud/DevOps'],
  ['Jenkins', 'Cloud/DevOps'], ['GitHub Actions', 'Cloud/DevOps'], ['Prometheus', 'Cloud/DevOps'], ['Grafana', 'Cloud/DevOps'],
  ['Cloud Computing', 'Cloud/DevOps'], ['Microservices', 'Cloud/DevOps'], ['Bash', 'Cloud/DevOps'], ['Nginx', 'Cloud/DevOps'],
  ['Network Security', 'Cybersecurity'], ['Penetration Testing', 'Cybersecurity'], ['SIEM', 'Cybersecurity'], ['SOC', 'Cybersecurity'],
  ['Incident Response', 'Cybersecurity'], ['Cryptography', 'Cybersecurity'], ['OWASP', 'Cybersecurity'], ['IAM', 'Cybersecurity'],
  ['Risk Assessment', 'Cybersecurity'], ['Compliance', 'Cybersecurity'], ['Cloud Security', 'Cybersecurity'], ['Cybersecurity', 'Cybersecurity'],
  ['Communication', 'Core'], ['Problem Solving', 'Core'], ['Teamwork', 'Core'], ['Leadership', 'Core'], ['Agile', 'Core'],
];

const SKILL_DOMAIN: Record<string, string> = Object.fromEntries(SKILL_ROWS);
const CANONICAL: Record<string, string> = Object.fromEntries(SKILL_ROWS.map(([name]) => [name.toLowerCase(), name]));
const ALIASES: Record<string, string> = {
  k8s: 'Kubernetes', kubectl: 'Kubernetes', eks: 'Kubernetes', gke: 'Kubernetes',
  postgres: 'PostgreSQL', postgresql: 'PostgreSQL', psql: 'PostgreSQL',
  js: 'JavaScript', javascript: 'JavaScript', ecmascript: 'JavaScript', es6: 'JavaScript',
  ts: 'TypeScript', typescript: 'TypeScript',
  reactjs: 'React', 'react.js': 'React', react: 'React',
  nextjs: 'Next.js', 'next.js': 'Next.js', nodejs: 'Node.js', 'node.js': 'Node.js',
  expressjs: 'Express', 'express.js': 'Express', fastapi: 'FastAPI', 'rest api': 'REST APIs', restful: 'REST APIs', 'rest apis': 'REST APIs',
  html5: 'HTML', html: 'HTML', css3: 'CSS', css: 'CSS', tailwind: 'Tailwind CSS', 'tailwind css': 'Tailwind CSS', bootstrap: 'Bootstrap',
  java: 'Java', 'core java': 'Java', 'java 17': 'Java', 'spring boot': 'Spring Boot', springboot: 'Spring Boot',
  'c language': 'C', 'c programming': 'C', 'c/c++': 'C', 'c++': 'C++', cpp: 'C++', 'c#': 'C#', csharp: 'C#', '.net': 'C#',
  php: 'PHP', laravel: 'PHP', golang: 'Go', kotlin: 'Kotlin', angular: 'Angular', angularjs: 'Angular',
  vue: 'Vue.js', 'vue.js': 'Vue.js', vuejs: 'Vue.js', flutter: 'Flutter', dart: 'Flutter', 'data science': 'Data Science',
  cybersecurity: 'Cybersecurity', 'cyber security': 'Cybersecurity', infosec: 'Cybersecurity',
  mongo: 'MongoDB', mongodb: 'MongoDB', github: 'Git', git: 'Git', gitlab: 'Git',
  dsa: 'Data Structures & Algorithms', 'data structures': 'Data Structures & Algorithms', algorithms: 'Data Structures & Algorithms',
  'data structures and algorithms': 'Data Structures & Algorithms', leetcode: 'Data Structures & Algorithms',
  'system design': 'System Design', hld: 'System Design', lld: 'System Design', 'distributed systems': 'System Design',
  ml: 'Machine Learning', 'machine learning': 'Machine Learning', dl: 'Deep Learning', 'deep learning': 'Deep Learning',
  nlp: 'NLP', 'natural language processing': 'NLP', 'computer vision': 'Computer Vision', opencv: 'Computer Vision',
  pytorch: 'PyTorch', torch: 'PyTorch', tensorflow: 'TensorFlow', keras: 'TensorFlow', sklearn: 'Scikit-learn', 'scikit-learn': 'Scikit-learn',
  llm: 'LLMs', llms: 'LLMs', 'large language models': 'LLMs', genai: 'LLMs', 'generative ai': 'LLMs', rag: 'LLMs', langchain: 'LLMs',
  mlops: 'MLOps', 'prompt engineering': 'Prompt Engineering', pgvector: 'Vector Databases', 'vector database': 'Vector Databases', 'vector databases': 'Vector Databases',
  aws: 'AWS', 'amazon web services': 'AWS', azure: 'Azure', gcp: 'GCP', 'google cloud': 'GCP', 'google cloud platform': 'GCP',
  docker: 'Docker', containers: 'Docker', terraform: 'Terraform', 'infrastructure as code': 'Terraform', iac: 'Terraform',
  linux: 'Linux', unix: 'Linux', ubuntu: 'Linux', 'ci/cd': 'CI/CD', cicd: 'CI/CD', 'continuous integration': 'CI/CD',
  jenkins: 'Jenkins', 'github actions': 'GitHub Actions', prometheus: 'Prometheus', grafana: 'Grafana',
  'cloud computing': 'Cloud Computing', cloud: 'Cloud Computing', microservices: 'Microservices', bash: 'Bash', 'shell scripting': 'Bash', nginx: 'Nginx',
  sql: 'SQL', mysql: 'SQL', 'sql server': 'SQL', 't-sql': 'SQL', excel: 'Excel', 'ms excel': 'Excel', spreadsheets: 'Excel',
  'power bi': 'Power BI', powerbi: 'Power BI', tableau: 'Tableau', statistics: 'Statistics', 'statistical analysis': 'Statistics', probability: 'Statistics',
  pandas: 'Pandas', numpy: 'NumPy', 'data modeling': 'Data Modeling', 'data modelling': 'Data Modeling', 'a/b testing': 'A/B Testing', 'ab testing': 'A/B Testing',
  etl: 'ETL', elt: 'ETL', airflow: 'ETL', 'data pipelines': 'ETL', 'data visualization': 'Data Visualization', dashboards: 'Data Visualization', matplotlib: 'Data Visualization',
  'data warehouse': 'Data Warehousing', snowflake: 'Data Warehousing', bigquery: 'Data Warehousing', redshift: 'Data Warehousing',
  'network security': 'Network Security', firewall: 'Network Security', firewalls: 'Network Security', 'penetration testing': 'Penetration Testing', pentest: 'Penetration Testing', 'ethical hacking': 'Penetration Testing',
  siem: 'SIEM', splunk: 'SIEM', soc: 'SOC', 'security operations': 'SOC', 'incident response': 'Incident Response', 'threat hunting': 'Incident Response',
  cryptography: 'Cryptography', encryption: 'Cryptography', owasp: 'OWASP', 'web application security': 'OWASP', iam: 'IAM', oauth: 'IAM', sso: 'IAM',
  'risk assessment': 'Risk Assessment', 'risk management': 'Risk Assessment', 'vulnerability assessment': 'Risk Assessment', compliance: 'Compliance', gdpr: 'Compliance', 'iso 27001': 'Compliance',
  'cloud security': 'Cloud Security', 'zero trust': 'Cloud Security', communication: 'Communication', presentation: 'Communication',
  'problem solving': 'Problem Solving', 'critical thinking': 'Problem Solving', teamwork: 'Teamwork', collaboration: 'Teamwork', leadership: 'Leadership', agile: 'Agile', scrum: 'Agile',
};
const ALIAS_KEYS = Object.keys(ALIASES).sort((a, b) => b.length - a.length);
const REJECTION_TAG_MAP: Record<string, string[]> = {
  SQL: ['SQL', 'PostgreSQL'],
  DSA: ['Data Structures & Algorithms'],
  'System Design': ['System Design', 'Microservices'],
  Cloud: ['AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Terraform', 'Linux', 'CI/CD', 'Cloud Computing', 'Cloud Security'],
  Communication: ['Communication'],
};
const REJECTION_TAGS = Object.keys(REJECTION_TAG_MAP);
const CERT_FACTOR: Record<string, number> = { self_declared: 0.25, pending_review: 0.5, verified: 1.0 };
const WEIGHTS = { hard_skills: 0.5, semantic: 0.25, verified_credentials: 0.15, rejection_loop: 0.1 };
const WEIGHT_POINTS = { hard_skills: 50, semantic: 25, verified_credentials: 15, rejection_loop: 10 };

type OfflineUser = User & { password: string };
type OfflineJob = Omit<Job, 'company' | 'applicants_count' | 'reels_count' | 'match_score' | 'match_breakdown'>;
type OfflineReel = {
  id: number;
  author_id: number;
  linked_job_id: number | null;
  video_url: string;
  caption: string;
  domain_tag: string;
  likes_count: number;
  views_count: number;
  shares_count: number;
  created_at: string;
};
type OfflineApplication = Omit<Application, 'job' | 'status_label' | 'rejection_logged' | 'latest_rejection' | 'candidate' | 'read_only_breakdown'>;
type OfflineInteraction = {
  id: number;
  user_id: number;
  reel_id: number;
  liked: boolean;
  saved_interest: boolean;
  comment_text: string | null;
  created_at: string;
};

type OfflineFollowRow = { id: number; follower_id: number; following_id: number; status?: 'pending' | 'accepted'; created_at: string };
type OfflineConversationRow = { id: number; user_a_id: number; user_b_id: number; created_at: string; updated_at: string };
type OfflineSettingRow = { user_id: number } & UserSettings;

interface OfflineDB {
  seed_version: number;
  users: OfflineUser[];
  jobs: OfflineJob[];
  reels: OfflineReel[];
  interactions: OfflineInteraction[];
  applications: OfflineApplication[];
  analyses: Analysis[];
  rejections: RejectionLog[];
  follows: OfflineFollowRow[];
  conversations: OfflineConversationRow[];
  messages: Message[];
  settings: OfflineSettingRow[];
}

let memoryDb: OfflineDB | null = null;

// Another browser tab may write to localStorage; drop the cache so polling reads the new data.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) memoryDb = null;
  });
}

const clean = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const nowIso = () => new Date().toISOString();
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const round = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const nextId = (rows: Array<{ id: number }>) => (rows.length ? Math.max(...rows.map((row) => row.id)) + 1 : 1);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeSkill(raw: string): string {
  const key = clean(raw).replace(/[.,;]+$/g, '');
  if (!key) return '';
  if (CANONICAL[key]) return CANONICAL[key];
  if (ALIASES[key]) return ALIASES[key];
  const found = extractSkills(raw);
  if (found.length === 1) return found[0];
  return raw.trim();
}

export function normalizeSkills(values: string[] | null | undefined): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of values ?? []) {
    const canonical = normalizeSkill(String(raw));
    if (canonical && !seen.has(canonical.toLowerCase())) {
      seen.add(canonical.toLowerCase());
      result.push(canonical);
    }
  }
  return result;
}

export function extractSkills(text: string | null | undefined): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const found: string[] = [];
  const seen = new Set<string>();
  for (const key of ALIAS_KEYS) {
    const pattern = new RegExp(`(?<![a-z0-9])${escapeRegex(key)}(?![a-z0-9])`);
    if (pattern.test(lower)) {
      const canonical = ALIASES[key];
      if (!seen.has(canonical)) {
        seen.add(canonical);
        found.push(canonical);
      }
    }
  }
  return found;
}

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9+#./-]*/g) ?? [])
    .map((token) => token.replace(/^[.\-/]+|[.\-/]+$/g, ''))
    .filter((token) => token.length >= 2);
}

function offlineMeta(): Meta {
  return {
    app_name: 'SkillPulse',
    domains: OFFLINE_DOMAINS,
    skills: SKILL_ROWS.map(([name, domain]) => ({ name, domain })),
    rejection_tags: REJECTION_TAGS,
    application_statuses: ['quick_applied', 'shortlisted', 'interview', 'offer', 'rejected'],
    certificate_statuses: ['self_declared', 'pending_review', 'verified'],
    weights: WEIGHTS,
    formula: '50% Hard Skills + 25% Vector Fit + 15% Verified Credentials + 10% Rejection-Loop Adjustment',
    demo_accounts: [
      { role: 'job_provider', email: 'recruiter@technova.dev', password: 'demo1234', label: 'TechNova Labs (Company Demo)' },
    ],
  };
}

function statusLabel(status: ApplicationStatus): string {
  return { quick_applied: 'Quick Applied', shortlisted: 'Shortlisted', interview: 'Interview', offer: 'Offer', rejected: 'Rejected' }[status];
}

function certStatusLabel(status: Certification['verified_status']): string {
  return { self_declared: 'Self-Declared', pending_review: 'Pending Review', verified: 'Verified' }[status];
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new ApiError(400, 'Could not read that image.'));
    reader.readAsDataURL(file);
  });
}

async function fakeHash(seed: string): Promise<string> {
  try {
    const bytes = new TextEncoder().encode(seed + Math.random().toString(36));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

function makeUser(partial: Partial<OfflineUser> & Pick<OfflineUser, 'id' | 'role' | 'name' | 'email' | 'password'>): OfflineUser {
  return {
    phone: '', avatar_url: '', cover_url: '', headline: '', bio: '', interests: [], created_at: daysAgo(30),
    seeker_profile: null, provider_profile: null, ...partial,
  };
}

function buildSeed(): OfflineDB {
  const technovaLogo = `data:image/svg+xml;utf8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#0F172A"/><stop offset="100%" stop-color="#2563EB"/>' +
      '</linearGradient></defs>' +
      '<rect width="120" height="120" rx="28" fill="url(#g)"/>' +
      '<text x="60" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="44" font-weight="800" fill="#FFFFFF">TN</text>' +
      '</svg>',
  )}`;
  const technova = makeUser({
    id: 1, role: 'job_provider', name: 'Priya Sharma', email: 'recruiter@technova.dev', password: 'demo1234',
    phone: '+91 80 4000 1200', avatar_url: technovaLogo, headline: 'Talent Partner at TechNova Labs',
    bio: 'We build decision intelligence products for retail and fintech teams. Our early-career tracks pair every hire with a senior mentor and a real production problem.',
    interests: ['Data Analysis', 'AI/ML', 'Full-Stack'], created_at: daysAgo(40),
    provider_profile: { company_name: 'TechNova Labs', industry: 'Applied AI & Data Platforms', website_url: 'https://technova.example.com', company_size: '180-250', location: 'Bengaluru, India', is_verified: true, verified_at: daysAgo(40), open_roles: 2 },
  });

  const job1: OfflineJob = {
    id: 1, provider_id: 1, title: 'Junior Data Analyst',
    description: 'Turn product and retail telemetry into decisions using SQL, Python, Power BI, and clear storytelling.',
    domain_tag: 'Data Analysis', required_skills: ['SQL', 'Python', 'Excel', 'Power BI', 'Statistics'],
    preferred_skills: ['PostgreSQL', 'Data Visualization', 'Pandas', 'Communication'],
    experience_level: 'Entry level', location: 'Bengaluru, India (Hybrid)', employment_type: 'Full-time',
    is_active: true, created_at: daysAgo(5),
  };
  const job2: OfflineJob = {
    id: 2, provider_id: 1, title: 'Associate AI/ML Engineer',
    description: 'Build explainable semantic retrieval, ranking models, and FastAPI inference endpoints in Python.',
    domain_tag: 'AI/ML', required_skills: ['Python', 'Machine Learning', 'PyTorch', 'NLP', 'Vector Databases'],
    preferred_skills: ['LLMs', 'MLOps', 'Docker', 'FastAPI', 'Statistics'],
    experience_level: 'Entry level', location: 'Remote (India)', employment_type: 'Full-time',
    is_active: true, created_at: daysAgo(4),
  };

  const reel1: OfflineReel = {
    id: 1, author_id: 1, linked_job_id: 1, domain_tag: 'Data Analysis',
    caption: 'Inside TechNova Labs: how our Data Analysts turn live retail streams into dashboards.',
    video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    likes_count: 14, views_count: 120, shares_count: 4, created_at: daysAgo(4),
  };
  const reel2: OfflineReel = {
    id: 2, author_id: 1, linked_job_id: 2, domain_tag: 'AI/ML',
    caption: '60-second walkthrough of our Applied AI pod shipping vector ranking in production.',
    video_url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
    likes_count: 11, views_count: 100, shares_count: 3, created_at: daysAgo(3),
  };

  return {
    seed_version: SEED_VERSION, users: [technova], jobs: [job1, job2], reels: [reel1, reel2], interactions: [], applications: [], analyses: [], rejections: [],
    follows: [], conversations: [], messages: [], settings: [],
  };
}

function loadDb(): OfflineDB {
  if (memoryDb) return memoryDb;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as OfflineDB;
      if (parsed && parsed.seed_version === SEED_VERSION && Array.isArray(parsed.users) && parsed.users.length) {
        parsed.follows = parsed.follows ?? [];
        parsed.conversations = parsed.conversations ?? [];
        parsed.messages = parsed.messages ?? [];
        parsed.settings = parsed.settings ?? [];
        memoryDb = parsed;
        return parsed;
      }
    }
  } catch {
    // Corrupt storage falls through to a fresh seed.
  }
  memoryDb = buildSeed();
  saveDb(memoryDb);
  return memoryDb;
}

function saveDb(db: OfflineDB): void {
  memoryDb = db;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage may be full or blocked; in-memory state still works for this session.
  }
}

export function resetOfflineDemo(): void {
  memoryDb = buildSeed();
  saveDb(memoryDb);
}

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

function tokenUserId(token: string | null): number | null {
  if (!token) return null;
  if (token.startsWith('offline:')) return Number(token.slice('offline:'.length)) || null;
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return Number(payload.sub) || null;
  } catch {
    return null;
  }
}

const offlineOtps = new Map<string, { emailCode: string; phoneCode: string; createdAt: number; expiresAt: number; consumed: boolean }>();
const offlineSecurityOtps = new Map<string, { code: string; createdAt: number; expiresAt: number; targetEmail?: string }>();

function offlineNormalizePhone(raw: string): string {
  const text = (raw ?? '').trim();
  if (!text) return '';
  const hasPlus = text.startsWith('+');
  const digits = text.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
}

function offlineFindUser(db: OfflineDB, identifier: string): OfflineUser | null {
  const ident = identifier.trim();
  if (!ident) return null;
  if (ident.includes('@')) return db.users.find((row) => row.email === ident.toLowerCase()) ?? null;
  const wanted = offlineNormalizePhone(ident).replace(/\D/g, '');
  if (wanted.length < 7) return null;
  return (
    db.users.find((row) => {
      if (!row.phone) return false;
      const stored = offlineNormalizePhone(row.phone).replace(/\D/g, '');
      return stored === wanted || stored.endsWith(wanted);
    }) ?? null
  );
}

function offlineMaskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}${'*'.repeat(Math.max(3, local.length - shown.length))}@${domain}`;
}

function offlineMaskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '*'.repeat(digits.length);
  return `+${digits.slice(0, 2)} ***** ${digits.slice(-4)}`;
}

function requireUser(db: OfflineDB, token: string | null): OfflineUser {
  const id = tokenUserId(token);
  let user = id ? db.users.find((row) => row.id === id) : undefined;
  if (!user && token && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem('skillpulse_auth_user');
      const snap = raw ? (JSON.parse(raw) as User) : null;
      if (snap && (snap.id === id || !id)) {
        const byEmail = db.users.find((row) => row.email === snap.email.toLowerCase());
        if (byEmail) {
          user = byEmail;
        } else {
          const hydrated: OfflineUser = {
            ...snap,
            id: id || snap.id || nextId(db.users),
            password: '',
          };
          db.users.push(hydrated);
          saveDb(db);
          user = hydrated;
        }
      }
    } catch {
      // Ignore storage errors and fall through to 401.
    }
  }
  if (!user) throw new ApiError(401, 'Sign in to continue.');
  return user;
}

function requireRole(user: OfflineUser, role: OfflineUser['role']): void {
  if (user.role !== role) {
    throw new ApiError(403, `Access denied. This action requires role: ${role}. Your role is: ${user.role}.`);
  }
}

function publicUser(user: OfflineUser, db?: OfflineDB): User {
  const { password: _password, ...rest } = user;
  const copy = JSON.parse(JSON.stringify(rest)) as User;
  if (db) {
    const stats = followStats(db, user.id);
    copy.followers_count = stats.followers_count;
    copy.following_count = stats.following_count;
    copy.pending_follow_requests_count = stats.pending_requests_count;
    if (copy.role === 'job_seeker' && copy.seeker_profile) {
      copy.seeker_profile.skill_ai_summary = buildOfflineSkillAISummary(db, user);
    }
  }
  return copy;
}

function getSeeker(db: OfflineDB, id: number): OfflineUser {
  const user = db.users.find((row) => row.id === id && row.role === 'job_seeker');
  if (!user) throw new ApiError(404, 'Candidate not found.');
  return user;
}

// ---------------------------------------------------------------------------
// Matching (offline mirror of the server's explainable formula)
// ---------------------------------------------------------------------------

function certFactors(certs: Certification[]): Record<string, number> {
  const factors: Record<string, number> = {};
  for (const cert of certs) {
    const factor = CERT_FACTOR[cert.verified_status] ?? 0.25;
    for (const skill of normalizeSkills(cert.mapped_skills)) factors[skill] = Math.max(factors[skill] ?? 0, factor);
  }
  return factors;
}

function baseSkills(user: OfflineUser): string[] {
  const profile = user.seeker_profile;
  if (!profile) return [];
  return normalizeSkills([
    ...(profile.claimed_skills ?? []),
    ...extractSkills(profile.resume_text_preview),
    ...extractSkills(user.headline),
    ...extractSkills(user.bio),
  ]);
}

function refreshSkills(user: OfflineUser): void {
  const profile = user.seeker_profile;
  if (!profile) return;
  profile.skills = normalizeSkills([...(profile.claimed_skills ?? []), ...profile.certificates.flatMap((cert) => cert.mapped_skills)]);
}

function providerName(db: OfflineDB, id: number): string {
  return db.users.find((row) => row.id === id)?.provider_profile?.company_name ?? '';
}

function tagsForJob(job: OfflineJob, tags: string[], factors: Record<string, number>) {
  const jobSkills = new Set([...job.required_skills, ...job.preferred_skills]);
  const penalties: FeedbackComponent['penalties'] = [];
  const recoveries: FeedbackComponent['recoveries'] = [];
  for (const tag of tags) {
    const mapped = REJECTION_TAG_MAP[tag] ?? normalizeSkills([tag]);
    const relevant = mapped.filter((skill) => jobSkills.has(skill));
    if (!relevant.length) continue;
    const best = Math.max(0, ...mapped.map((skill) => factors[skill] ?? 0));
    const chosen = relevant.find((skill) => (factors[skill] ?? 0) === best) ?? relevant[0];
    // The log id is filled by the caller when available.
    if (best > 0) recoveries.push({ tag, skill: chosen, log_id: 0, company_name: '', factor: round(best, 2), delta: round(0.25 * best, 3) });
    else penalties.push({ tag, skill: chosen, log_id: 0, company_name: '', delta: -0.18 });
  }
  return { penalties, recoveries };
}

function semanticSimilarity(user: OfflineUser, job: OfflineJob): number {
  const profile = new Map<string, number>();
  const jobMap = new Map<string, number>();
  const add = (map: Map<string, number>, text: string, weight: number) => {
    if (!text) return;
    const phrase = clean(text);
    if (phrase) map.set(phrase, (map.get(phrase) ?? 0) + weight * 1.5);
    for (const token of tokenize(text)) map.set(token, (map.get(token) ?? 0) + weight);
  };
  add(profile, user.headline, 1.5);
  add(profile, user.bio, 0.7);
  add(profile, user.seeker_profile?.degree ?? '', 1);
  add(profile, user.interests.join(' '), 3.2);
  for (const skill of user.seeker_profile?.skills ?? []) add(profile, skill, 4);
  for (const interest of user.interests) add(profile, interest, 2);
  for (const cert of user.seeker_profile?.certificates ?? []) {
    add(profile, cert.title, 1.2);
    for (const skill of cert.mapped_skills) add(profile, skill, 3);
  }
  add(profile, user.seeker_profile?.resume_text_preview ?? '', 0.8);

  add(jobMap, job.title, 2);
  add(jobMap, job.domain_tag, 3.5);
  add(jobMap, job.description, 0.6);
  add(jobMap, job.experience_level, 0.4);
  for (const skill of job.required_skills) add(jobMap, skill, 4);
  for (const skill of job.preferred_skills) add(jobMap, skill, 2);

  let dot = 0;
  let normP = 0;
  let normJ = 0;
  profile.forEach((value) => { normP += value * value; });
  jobMap.forEach((value, key) => {
    normJ += value * value;
    dot += value * (profile.get(key) ?? 0);
  });
  if (!normP || !normJ) return 0;
  return clamp(dot / (Math.sqrt(normP) * Math.sqrt(normJ)));
}

function explainTags(job: OfflineJob | OfflineJob, tags: string[]) {
  const jobSkills = new Set([...job.required_skills, ...job.preferred_skills]);
  return tags.map((tag) => {
    const mapped = REJECTION_TAG_MAP[tag] ?? normalizeSkills([tag]);
    const relevant = mapped.filter((skill) => jobSkills.has(skill));
    return {
      tag,
      mapped_skills: mapped,
      relevant_to_job: relevant.length > 0,
      relevant_skills: relevant,
      delta_when_unresolved: relevant.length ? -0.18 : 0,
      recovery_hint: 'Upload and verify a certificate mapped to a relevant skill to recover up to +0.25.',
    };
  });
}

function buildRoadmap(job: OfflineJob, breakdown: Pick<ScoreBreakdown, 'components'>): RoadmapStep[] {
  const steps = new Map<string, RoadmapStep>();
  const addStep = (skill: string, why: string, priority: RoadmapStep['priority'], status: RoadmapStep['status'], source: string, evidence = '') => {
    const existing = steps.get(skill);
    if (!existing) {
      steps.set(skill, {
        skill, priority, status, why, source, evidence,
        estimated_hours: 18 + (Array.from(skill).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 3) * 6,
        actions: [
          `Complete one guided module or project that applies ${skill}.`,
          `Publish a small proof of work for ${skill} on your profile.`,
          `Upload a certificate mapped to ${skill} in Cert Hub+ and verify it.`,
        ],
      });
      return;
    }
    existing.evidence = [existing.evidence, evidence].filter(Boolean).join('; ');
    if (priority === 'critical') { existing.priority = 'critical'; existing.why = why; }
    if (status === 'recovered') existing.status = 'recovered';
    else if (status === 'recovering' && existing.status !== 'recovered') { existing.status = 'recovering'; existing.why = why; }
  };
  const hard = breakdown.components.hard_skills;
  hard.required_missing.forEach((skill) => addStep(skill, `Required for ${job.title}.`, 'high', 'pending', 'skill_gap'));
  hard.preferred_missing.forEach((skill) => addStep(skill, `Preferred for ${job.title}; adds a bonus to hard-skill coverage.`, 'medium', 'pending', 'skill_gap'));
  const feedback = breakdown.components.rejection_loop;
  feedback.penalties.forEach((item) => addStep(item.skill, `Recent rejection feedback (${item.company_name || 'interview'}) flagged ${item.tag}.`, 'critical', 'pending', 'rejection_feedback', `${item.tag} at ${item.company_name || 'interview'}`));
  feedback.recoveries.forEach((item) => addStep(
    item.skill,
    item.factor >= 1 ? `Certificate addresses the ${item.tag} rejection signal. Credential is verified.` : `Certificate addresses the ${item.tag} rejection signal. Verify the credential to unlock full recovery.`,
    'critical', item.factor >= 1 ? 'recovered' : 'recovering', 'rejection_recovery', `${item.tag} at ${item.company_name || 'interview'}`,
  ));
  const priorityOrder = { critical: 0, high: 1, medium: 2 };
  const statusOrder = { pending: 0, recovering: 1, recovered: 2 };
  return Array.from(steps.values()).sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || priorityOrder[a.priority] - priorityOrder[b.priority] || a.skill.localeCompare(b.skill));
}

function computeMatch(db: OfflineDB, user: OfflineUser, job: OfflineJob, extraSkills: string[] = []): ScoreBreakdown {
  const profile = user.seeker_profile;
  if (!profile) throw new ApiError(400, 'Seeker profile is missing for this user.');
  const certs = profile.certificates ?? [];
  const factors = certFactors(certs);
  const base = baseSkills(user);
  const extra = normalizeSkills(extraSkills);
  const acquired = normalizeSkills([...base, ...Object.keys(factors), ...extra]);
  const acquiredSet = new Set(acquired);
  const required = normalizeSkills(job.required_skills);
  const preferred = normalizeSkills(job.preferred_skills).filter((skill) => !required.includes(skill));
  const requiredMatched = required.filter((skill) => acquiredSet.has(skill));
  const requiredMissing = required.filter((skill) => !acquiredSet.has(skill));
  const preferredMatched = preferred.filter((skill) => acquiredSet.has(skill));
  const preferredMissing = preferred.filter((skill) => !acquiredSet.has(skill));
  const totalWeight = required.length + preferred.length * 0.5;
  const coveredWeight = requiredMatched.length + preferredMatched.length * 0.5;
  const hardScore = totalWeight > 0 ? coveredWeight / totalWeight : 0;

  const cosine = semanticSimilarity(user, job);
  const semanticScore = clamp(cosine);

  let certPoints = 0;
  const contributors: CertComponent['contributors'] = [];
  for (const skill of required) {
    const factor = factors[skill] ?? 0;
    certPoints += factor;
    if (factor > 0) {
      const matching = certs.filter((cert) => cert.mapped_skills.includes(skill));
      const verifiedCert = matching.find((cert) => cert.verified_status === 'verified');
      contributors.push({ skill, factor, status: (verifiedCert ?? matching[0]).verified_status, certificates: matching.map((cert) => cert.title) });
    }
  }
  const certScore = required.length ? certPoints / required.length : 0;

  const logs = db.rejections
    .filter((log) => log.seeker_id === user.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    .slice(0, 10);
  const penalties: FeedbackComponent['penalties'] = [];
  const recoveries: FeedbackComponent['recoveries'] = [];
  for (const log of logs) {
    const result = tagsForJob(job, log.rejection_tags, factors);
    result.penalties.forEach((item) => penalties.push({ ...item, log_id: log.id, company_name: log.company_name }));
    result.recoveries.forEach((item) => recoveries.push({ ...item, log_id: log.id, company_name: log.company_name }));
  }
  const rawDelta = sum(recoveries.map((item) => item.delta)) + sum(penalties.map((item) => item.delta));
  const adjusted = clamp(0.5 + rawDelta);

  const hardWeighted = hardScore * WEIGHT_POINTS.hard_skills;
  const semanticWeighted = semanticScore * WEIGHT_POINTS.semantic;
  const certWeighted = certScore * WEIGHT_POINTS.verified_credentials;
  const feedbackWeighted = adjusted * WEIGHT_POINTS.rejection_loop;
  const total = clamp((hardWeighted + semanticWeighted + certWeighted + feedbackWeighted) / 100) * 100;

  const hard: HardSkillsComponent = {
    score: round(hardScore), weighted: round(hardWeighted, 2), max_points: 50,
    required_total: required.length, preferred_total: preferred.length, required, preferred,
    required_matched: requiredMatched, required_missing: requiredMissing, preferred_matched: preferredMatched, preferred_missing: preferredMissing,
    matched: [...requiredMatched, ...preferredMatched], missing: [...requiredMissing, ...preferredMissing], alias_normalized: true,
  };
  const feedback: FeedbackComponent = {
    score: round(adjusted), weighted: round(feedbackWeighted, 2), baseline: 0.5, raw_delta: round(rawDelta, 3), log_count: logs.length,
    penalty_per_unresolved_tag: 0.18, recovery_per_verified_tag: 0.25, penalties, recoveries,
  };
  const coldStart = !profile.resume_url && !(profile.claimed_skills ?? []).length && !certs.length;
  const breakdown: ScoreBreakdown = {
    total: round(total, 1),
    weights: { ...WEIGHTS }, weight_points: { ...WEIGHT_POINTS },
    formula: '0.50*Hard + 0.25*Semantic + 0.15*Credentials + 0.10*RejectionLoop',
    components: {
      hard_skills: hard,
      semantic: { score: round(semanticScore), weighted: round(semanticWeighted, 2), max_points: 25, cosine: round(cosine), vector_source: 'offline-lexical-cosine', vector_dim: 64, profile_dims: 64, job_dims: 64 },
      verified_credentials: {
        score: round(certScore), weighted: round(certWeighted, 2), max_points: 15,
        verified_count: certs.filter((cert) => cert.verified_status === 'verified').length,
        pending_count: certs.filter((cert) => cert.verified_status === 'pending_review').length,
        self_declared_count: certs.filter((cert) => cert.verified_status === 'self_declared').length,
        status_factors: { ...CERT_FACTOR }, contributors,
      },
      rejection_loop: feedback,
    },
    matched_skills: hard.matched, missing_skills: hard.missing, acquired_skills: acquired, base_skills: base, extra_skills: extra,
    job_skills: [...required, ...preferred], cold_start: coldStart,
    cold_start_basis: coldStart ? ['Interest Matrix', 'Degree and headline'] : !profile.resume_url ? ['Profile skills', 'Interest Matrix', 'Certificates'] : [],
    interests: [...user.interests],
  };
  breakdown.roadmap = buildRoadmap(job, breakdown);
  breakdown.recommendations = breakdown.roadmap;
  return breakdown;
}

function sum(values: number[]): number { return values.reduce((total, value) => total + value, 0); }

// ---------------------------------------------------------------------------
// Serializers and snapshots
// ---------------------------------------------------------------------------

function findJob(db: OfflineDB, id: number): OfflineJob {
  const job = db.jobs.find((row) => row.id === id);
  if (!job) throw new ApiError(404, 'Job not found.');
  return job;
}

function companySummary(db: OfflineDB, providerId: number): Company | null {
  const user = db.users.find((row) => row.id === providerId);
  if (!user?.provider_profile) return null;
  return {
    id: user.id, name: user.name, ...user.provider_profile,
    headline: user.headline, bio: user.bio, avatar_url: user.avatar_url, cover_url: user.cover_url ?? '',
  };
}

function jobOut(db: OfflineDB, job: OfflineJob, viewer?: OfflineUser | null): Job {
  const company = companySummary(db, job.provider_id);
  const applicants = db.applications.filter((app) => app.job_id === job.id).length;
  const reelsCount = db.reels.filter((reel) => reel.linked_job_id === job.id).length;
  let matchScore: number | null = null;
  let matchBreakdown: ScoreBreakdown | null = null;
  if (viewer?.role === 'job_seeker') {
    matchBreakdown = computeMatch(db, viewer, job);
    matchScore = matchBreakdown.total;
  }
  return {
    ...job, company, applicants_count: applicants, reels_count: reelsCount, match_score: matchScore, match_breakdown: matchBreakdown,
  };
}

function certOut(cert: Certification): Certification {
  return { ...cert, status_label: certStatusLabel(cert.verified_status), mapped_skills: normalizeSkills(cert.mapped_skills), verify_endpoint: `/api/verify/${cert.verification_hash}` };
}

function showcaseOut(row: ShowcaseItem): ShowcaseItem {
  return { ...row };
}

function appOut(db: OfflineDB, app: OfflineApplication, includeJob = true): Application {
  const row: Application = {
    ...app, status_label: statusLabel(app.status),
    score_breakdown: app.score_breakdown ?? {},
  };
  if (includeJob) row.job = jobOut(db, findJob(db, app.job_id));
  return row;
}

function candidateOut(db: OfflineDB, user: OfflineUser): SeekerCandidate {
  const profile = user.seeker_profile;
  if (!profile) {
    return { id: user.id, name: user.name, headline: '', bio: '', avatar_url: '', college: '', degree: '', grad_year: null, portfolio_url: '', github_url: '', interests: [], skills: [], verified_skills: [], certificates: [], verified_certificates_count: 0, showcase_count: 0 };
  }
  const verifiedSkills = normalizeSkills(profile.certificates.filter((cert) => cert.verified_status === 'verified').flatMap((cert) => cert.mapped_skills));
  return {
    id: user.id, name: user.name, headline: user.headline, bio: user.bio, avatar_url: user.avatar_url,
    college: profile.college, degree: profile.degree, grad_year: profile.grad_year,
    portfolio_url: profile.portfolio_url, github_url: profile.github_url, interests: [...user.interests],
    skills: normalizeSkills(profile.skills), verified_skills: verifiedSkills,
    certificates: profile.certificates.map(certOut), verified_certificates_count: profile.certificates.filter((cert) => cert.verified_status === 'verified').length,
    showcase_count: profile.showcase.length,
  };
}

function analysisPayload(db: OfflineDB, analysis: Analysis): Analysis {
  return { ...analysis };
}

function snapshotAnalysis(db: OfflineDB, user: OfflineUser, job: OfflineJob, trigger: string, extraSkills: string[] = []) {
  const breakdown = computeMatch(db, user, job, extraSkills);
  const company = companySummary(db, job.provider_id);
  const analysis: Analysis = {
    id: nextId(db.analyses), seeker_id: user.id, job_id: job.id, job_title: job.title, domain_tag: job.domain_tag,
    company_name: company?.company_name ?? '', company_verified: Boolean(company?.is_verified), trigger,
    match_score: breakdown.total, hard_skill_score: breakdown.components.hard_skills.score,
    semantic_score: breakdown.components.semantic.score, cert_score: breakdown.components.verified_credentials.score,
    rejection_adjustment_score: breakdown.components.rejection_loop.score,
    matched_skills: breakdown.matched_skills, missing_skills: breakdown.missing_skills,
    score_breakdown: breakdown, ai_recommendations: breakdown.roadmap ?? [],
    formula_snapshot: {
      weights: { ...WEIGHTS }, formula: breakdown.formula, vector_source: breakdown.components.semantic.vector_source,
      cold_start: breakdown.cold_start, cold_start_basis: breakdown.cold_start_basis,
    },
    created_at: nowIso(),
  };
  db.analyses.push(analysis);
  return { analysis, breakdown };
}

function trackedJobIds(db: OfflineDB, seekerId: number): number[] {
  const ids: number[] = [];
  const analyses = db.analyses.filter((row) => row.seeker_id === seekerId).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const apps = db.applications.filter((row) => row.seeker_id === seekerId).sort((a, b) => b.applied_at.localeCompare(a.applied_at));
  for (const jobId of [...analyses.map((row) => row.job_id), ...apps.map((row) => row.job_id)]) {
    if (!ids.includes(jobId)) ids.push(jobId);
  }
  return ids;
}

function syncAfterEvent(db: OfflineDB, user: OfflineUser, trigger: string, jobIds?: number[]): SyncResult {
  const updatedApplications: SyncResult['updated_applications'] = [];
  for (const app of db.applications.filter((row) => row.seeker_id === user.id)) {
    const job = db.jobs.find((row) => row.id === app.job_id);
    if (!job) continue;
    const breakdown = computeMatch(db, user, job);
    app.match_score = breakdown.total;
    app.score_breakdown = breakdown;
    updatedApplications.push({ application_id: app.id, job_id: app.job_id, status: app.status, match_score: breakdown.total });
  }
  const targets = jobIds ?? trackedJobIds(db, user.id);
  const newAnalyses: SyncResult['new_analyses'] = [];
  for (const jobId of targets) {
    const job = db.jobs.find((row) => row.id === jobId);
    if (!job) continue;
    const { analysis, breakdown } = snapshotAnalysis(db, user, job, trigger);
    newAnalyses.push({ analysis_id: analysis.id, job_id: job.id, job_title: job.title, match_score: breakdown.total, trigger });
  }
  return { updated_applications: updatedApplications, new_analyses: newAnalyses };
}

function reelOut(db: OfflineDB, reel: OfflineReel, viewer: OfflineUser): Reel {
  const author = db.users.find((row) => row.id === reel.author_id);
  const company = companySummary(db, reel.author_id);
  const linked = reel.linked_job_id ? db.jobs.find((row) => row.id === reel.linked_job_id) ?? null : null;
  const rows = db.interactions.filter((row) => row.reel_id === reel.id && row.user_id === viewer.id).sort((a, b) => a.id - b.id);
  const comments: ReelComment[] = db.interactions
    .filter((row) => row.reel_id === reel.id && row.comment_text)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
    .map((row) => ({ id: row.id, text: row.comment_text as string, author_name: db.users.find((u) => u.id === row.user_id)?.name ?? 'SkillPulse member', created_at: row.created_at }));
  let match: { score: number; breakdown: ScoreBreakdown } | null = null;
  let application: Application | null = null;
  if (viewer.role === 'job_seeker' && linked) {
    const breakdown = computeMatch(db, viewer, linked);
    match = { score: breakdown.total, breakdown };
    const app = db.applications.find((row) => row.job_id === linked.id && row.seeker_id === viewer.id);
    application = app ? appOut(db, app, false) : null;
  }
  return {
    id: reel.id, author_id: reel.author_id,
    author: { id: author?.id ?? reel.author_id, name: author?.name ?? 'SkillPulse creator', headline: author?.headline ?? '', role: author?.role ?? 'job_provider', avatar_url: author?.avatar_url ?? '' },
    company, is_verified_recruiter: Boolean(company?.is_verified), role_type: 'job_provider', linked_job_id: reel.linked_job_id,
    linked_job: linked ? { id: linked.id, title: linked.title, domain_tag: linked.domain_tag, location: linked.location, employment_type: linked.employment_type, experience_level: linked.experience_level, required_skills: linked.required_skills, preferred_skills: linked.preferred_skills, is_active: linked.is_active } : null,
    video_url: reel.video_url, caption: reel.caption, domain_tag: reel.domain_tag, likes_count: reel.likes_count, views_count: reel.views_count, shares_count: reel.shares_count,
    comments_count: comments.length, comments, created_at: reel.created_at, liked: rows.some((row) => row.liked), saved_interest: rows.some((row) => row.saved_interest),
    match_score: match?.score ?? null, match_breakdown: match?.breakdown ?? null, application, is_owner: reel.author_id === viewer.id,
  };
}

// ---------------------------------------------------------------------------
// Social, messaging and settings helpers
// ---------------------------------------------------------------------------

function isAcceptedFollow(row: OfflineFollowRow): boolean {
  return (row.status ?? 'accepted') === 'accepted';
}

function followStats(db: OfflineDB, userId: number, viewerId?: number) {
  const acceptedFollowers = db.follows.filter((row) => row.following_id === userId && isAcceptedFollow(row)).length;
  const acceptedFollowing = db.follows.filter((row) => row.follower_id === userId && isAcceptedFollow(row)).length;
  const pendingRequestsCount = db.follows.filter((row) => row.following_id === userId && row.status === 'pending').length;
  const viewerRow =
    viewerId !== undefined && viewerId !== userId
      ? db.follows.find((row) => row.follower_id === viewerId && row.following_id === userId)
      : undefined;
  const targetRow =
    viewerId !== undefined && viewerId !== userId
      ? db.follows.find((row) => row.follower_id === userId && row.following_id === viewerId)
      : undefined;
  const followStatus: 'none' | 'pending' | 'accepted' = viewerRow ? (viewerRow.status ?? 'accepted') : 'none';
  const isFollowing = followStatus === 'accepted';
  const followsYou = Boolean(targetRow && isAcceptedFollow(targetRow));
  const incomingRequestId = targetRow && targetRow.status === 'pending' ? targetRow.id : null;
  return {
    followers_count: acceptedFollowers,
    following_count: acceptedFollowing,
    pending_requests_count: pendingRequestsCount,
    is_following: isFollowing,
    follow_status: followStatus,
    follows_you: followsYou,
    incoming_request_id: incomingRequestId,
    is_mutual: isFollowing && followsYou,
  };
}

function offlineConnectionSummary(db: OfflineDB, person: OfflineUser, viewerId: number) {
  const stats = followStats(db, person.id, viewerId);
  return {
    id: person.id,
    name: person.name,
    role: person.role,
    headline: person.headline,
    avatar_url: person.avatar_url,
    company_name: person.provider_profile?.company_name ?? '',
    is_verified: Boolean(person.provider_profile?.is_verified),
    is_following: stats.is_following,
    follow_status: stats.follow_status,
    follows_you: stats.follows_you,
    is_mutual: stats.is_mutual,
    followers_count: stats.followers_count,
    following_count: stats.following_count,
  };
}

function profileCard(db: OfflineDB, target: OfflineUser, viewer: OfflineUser): ProfileCard {
  const base: ProfileCard = {
    id: target.id, role: target.role, name: target.name, headline: target.headline, bio: target.bio,
    avatar_url: target.avatar_url, cover_url: target.cover_url ?? '', created_at: target.created_at, is_self: target.id === viewer.id,
    ...followStats(db, target.id, viewer.id),
  };
  if (target.role === 'job_provider') {
    const provider = target.provider_profile;
    const providerReels = db.reels.filter((reel) => reel.author_id === target.id);
    const providerJobs = db.jobs.filter((job) => job.provider_id === target.id);
    const openJobs = providerJobs.filter((job) => job.is_active);
    const views = providerReels.reduce((sum, r) => sum + r.views_count, 0);
    const likes = providerReels.reduce((sum, r) => sum + r.likes_count, 0);
    const shares = providerReels.reduce((sum, r) => sum + r.shares_count, 0);
    const comments = providerReels.reduce(
      (sum, r) => sum + db.interactions.filter((item) => item.reel_id === r.id && item.comment_text).length,
      0,
    );
    const quickApplies = db.applications.filter(
      (app) => app.source_reel_id && providerReels.some((r) => r.id === app.source_reel_id),
    ).length;
    if (provider) {
      base.company_name = provider.company_name;
      base.industry = provider.industry;
      base.website_url = provider.website_url;
      base.company_size = provider.company_size;
      base.location = provider.location;
      base.is_verified = provider.is_verified;
      base.interests = [...target.interests];
      base.open_roles = openJobs.length;
      base.reels_count = providerReels.length;
      base.posts_count = providerReels.length;
      base.performance = {
        reels_count: providerReels.length,
        jobs_count: providerJobs.length,
        open_roles: openJobs.length,
        views,
        likes,
        comments,
        shares,
        quick_applies: quickApplies,
        applicants: db.applications.filter((app) => providerJobs.some((j) => j.id === app.job_id)).length,
        conversion_pct: views ? round((quickApplies / views) * 100, 2) : 0,
        avg_engagement_pct: views ? round(((likes + comments + shares) / views) * 100, 2) : 0,
        funnel: {},
      };
      base.open_jobs = openJobs.map((j) => ({
        id: j.id,
        title: j.title,
        domain_tag: j.domain_tag,
        location: j.location,
        employment_type: j.employment_type,
        experience_level: j.experience_level,
        required_skills: j.required_skills,
      }));
      base.reels = providerReels.map((r) => ({
        id: r.id,
        caption: r.caption,
        video_url: r.video_url,
        domain_tag: r.domain_tag,
        views_count: r.views_count,
        likes_count: r.likes_count,
        created_at: r.created_at,
      }));
    }
  } else {
    const profile = target.seeker_profile;
    if (profile) {
      const verifiedSkills = normalizeSkills(profile.certificates.filter((cert) => cert.verified_status === 'verified').flatMap((cert) => cert.mapped_skills));
      const apps = db.applications.filter((app) => app.seeker_id === target.id);
      const verifiedCertsCount = profile.certificates.filter((cert) => cert.verified_status === 'verified').length;
      const checklist = [
        { label: 'Headline added', done: Boolean(target.headline.trim()) },
        { label: 'About section written', done: Boolean(target.bio.trim()) },
        { label: 'Education added', done: Boolean(profile.college && profile.degree) },
        { label: 'Resume uploaded', done: Boolean(profile.resume_url) },
        { label: 'Three or more skills', done: normalizeSkills(profile.skills).length >= 3 },
        { label: 'Portfolio or GitHub link', done: Boolean(profile.portfolio_url || profile.github_url) },
        { label: 'Verified certificate', done: verifiedCertsCount > 0 },
        { label: 'Showcase video added', done: profile.showcase.length > 0 },
        { label: 'First application sent', done: apps.length > 0 },
      ];
      base.college = profile.college;
      base.degree = profile.degree;
      base.grad_year = profile.grad_year;
      base.portfolio_url = profile.portfolio_url;
      base.github_url = profile.github_url;
      base.skills = normalizeSkills(profile.skills);
      base.verified_skills = verifiedSkills;
      base.interests = [...target.interests];
      base.verified_certificates_count = verifiedCertsCount;
      base.total_certificates_count = profile.certificates.length;
      base.active_applications_count = apps.filter((a) => a.status !== 'rejected' && a.status !== 'offer').length;
      base.interviews_count = apps.filter((a) => a.status === 'interview' || a.status === 'offer').length;
      base.profile_strength = {
        score: Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100),
        checklist,
      };
      base.showcase_count = profile.showcase.length;
      base.showcase = [...profile.showcase];
      base.skill_ai_summary = buildOfflineSkillAISummary(db, target);
      base.posts_count = profile.certificates.length + profile.showcase.length;
      base.certificates = profile.certificates.map((cert) => ({
        id: cert.id, title: cert.title, issuer: cert.issuer, file_url: cert.file_url, file_name: cert.file_name, mapped_skills: normalizeSkills(cert.mapped_skills),
        verified_status: cert.verified_status, status_label: certStatusLabel(cert.verified_status), uploaded_at: cert.uploaded_at,
      }));
    }
  }
  return base;
}

function ensureSetting(db: OfflineDB, userId: number): OfflineSettingRow {
  let row = db.settings.find((item) => item.user_id === userId);
  if (!row) {
    row = { user_id: userId, theme: 'system', email_notifications: true, message_notifications: true, message_sounds: true, profile_visible: true };
    db.settings.push(row);
  }
  return row;
}

function settingsOut(row: OfflineSettingRow): UserSettings {
  return {
    theme: ['light', 'dark', 'system'].includes(row.theme) ? row.theme : 'system',
    email_notifications: row.email_notifications,
    message_notifications: row.message_notifications,
    message_sounds: row.message_sounds,
    profile_visible: row.profile_visible,
  };
}

function conversationPeerId(row: OfflineConversationRow, viewerId: number): number {
  return row.user_a_id === viewerId ? row.user_b_id : row.user_a_id;
}

function conversationOut(db: OfflineDB, row: OfflineConversationRow, viewer: OfflineUser): Conversation {
  const peer = db.users.find((item) => item.id === conversationPeerId(row, viewer.id));
  const messages = db.messages.filter((item) => item.conversation_id === row.id).sort((a, b) => a.id - b.id);
  const last = messages.length ? messages[messages.length - 1] : null;
  return {
    id: row.id,
    peer: peer
      ? {
          id: peer.id, name: peer.name, role: peer.role, headline: peer.headline, avatar_url: peer.avatar_url,
          company_name: peer.provider_profile?.company_name ?? '', is_verified: Boolean(peer.provider_profile?.is_verified),
        }
      : null,
    last_message: last ? { ...last } : null,
    unread_count: messages.filter((item) => item.sender_id !== viewer.id && !item.read_at).length,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function messageAttachmentType(filename: string): string {
  const lower = filename.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'].includes(ext)) return 'image';
  if (['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi'].includes(ext)) return 'video';
  if (ext === '.pdf') return 'pdf';
  if (['.doc', '.docx', '.odt', '.rtf'].includes(ext)) return 'document';
  if (['.txt', '.md', '.csv', '.json', '.log'].includes(ext)) return 'text';
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) return 'archive';
  if (['.mp3', '.wav', '.ogg', '.m4a', '.aac'].includes(ext)) return 'audio';
  return 'file';
}

// ---------------------------------------------------------------------------
// Form helpers
// ---------------------------------------------------------------------------

type FormObject = Record<string, string | File | null>;

function formObject(body: unknown): FormObject {
  if (body instanceof FormData) {
    const result: FormObject = {};
    body.forEach((value, key) => {
      if (typeof value === 'string' || value instanceof File) result[key] = value;
    });
    return result;
  }
  return {};
}

function field(form: FormObject, key: string): string {
  const value = form[key];
  return typeof value === 'string' ? value : '';
}

function formSkills(raw: string): string[] {
  const text = (raw ?? '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      return normalizeSkills(Array.isArray(parsed) ? parsed.map(String) : [String(parsed)]);
    } catch {
      return normalizeSkills(text.split(','));
    }
  }
  return normalizeSkills(text.split(','));
}

function resumeSnippet(text: string, limit = 320): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length <= limit ? compact : `${compact.slice(0, limit - 1).trim()}…`;
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function route(method: string, seg: string[], q: URLSearchParams, body: unknown, token: string | null): Promise<unknown> {
  const db = loadDb();
  const path = `/${seg.join('/')}`;

  // Meta and health
  if (method === 'GET' && path === '/api/health') {
    return { status: 'ok', database: 'offline-localstorage', vector_mode: 'offline-lexical-fallback', embedding_mode: 'offline-lexical-cosine', embedding_dim: 64 };
  }
  if (method === 'GET' && path === '/api/meta') return offlineMeta();

  // Auth
  if (method === 'POST' && path === '/api/auth/login') {
    const data = body as { email?: string; password?: string };
    const email = (data.email ?? '').toLowerCase().trim();
    const user = db.users.find((row) => row.email === email);
    if (!user || user.password !== data.password) throw new ApiError(401, 'Email or password is not correct.');
    return { access_token: `offline:${user.id}`, token_type: 'bearer', user: publicUser(user) };
  }
  if (method === 'POST' && path === '/api/auth/register/otp') {
    const data = body as Record<string, string | undefined>;
    const email = String(data.email ?? '').toLowerCase().trim();
    if (!isGmailEmail(email)) throw new ApiError(422, 'Only Gmail accounts (@gmail.com) are allowed.');
    if (db.users.some((row) => row.email === email)) throw new ApiError(409, 'An account with this Gmail already exists.');
    const pwCheck = checkPasswordStrength(String(data.password ?? ''), email);
    if (!pwCheck.valid) throw new ApiError(422, pwCheck.error);
    const phone = offlineNormalizePhone(String(data.phone ?? ''));
    if (phone.replace(/\D/g, '').length < 10) throw new ApiError(422, 'A valid mobile number (at least 10 digits) is required.');
    if (db.users.some((row) => offlineNormalizePhone(row.phone) === phone)) {
      throw new ApiError(409, 'An account with this mobile number already exists.');
    }
    const key = `reg:${email}`;
    const now = Date.now();
    const existing = offlineOtps.get(key);
    if (existing && !existing.consumed && now - existing.createdAt < 30_000) {
      throw new ApiError(429, `Please wait ${Math.ceil((30_000 - (now - existing.createdAt)) / 1000)} seconds before requesting new codes.`);
    }
    const emailCode = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    let phoneCode = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    if (phoneCode === emailCode) phoneCode = String((Number(emailCode) + 137) % 1_000_000).padStart(6, '0');
    offlineOtps.set(key, { emailCode, phoneCode, createdAt: now, expiresAt: now + 10 * 60_000, consumed: false });
    return {
      sent: true, dual_channel: false, verification_mode: 'email_only', channels: { email: false, sms: false },
      masked_email: offlineMaskEmail(email), masked_phone: offlineMaskPhone(phone),
      expires_in: 600, resend_after: 30, dev_email_code: emailCode, dev_phone_code: null,
      providers_configured: { email: false, sms: false }, delivery_errors: [],
    };
  }
  if (method === 'POST' && path === '/api/auth/register') {
    const data = body as Record<string, string | number | string[] | null | undefined>;
    const email = String(data.email ?? '').toLowerCase().trim();
    if (!isGmailEmail(email)) throw new ApiError(422, 'Only Gmail accounts (@gmail.com) are allowed.');
    if (db.users.some((row) => row.email === email)) throw new ApiError(409, 'An account with this Gmail already exists.');
    const role = data.role === 'job_provider' ? 'job_provider' : 'job_seeker';
    const name = String(data.name ?? '').trim();
    if (name.length < 2) throw new ApiError(422, 'Name must have at least 2 characters.');
    const pwCheck = checkPasswordStrength(String(data.password ?? ''), email);
    if (!pwCheck.valid) throw new ApiError(422, pwCheck.error);
    const key = `reg:${email}`;
    const entry = offlineOtps.get(key);
    if (!entry || entry.consumed) throw new ApiError(400, 'Request new email and phone verification codes first.');
    if (Date.now() > entry.expiresAt) { entry.consumed = true; throw new ApiError(400, 'Verification codes expired.'); }
    if (entry.emailCode !== String(data.email_code ?? '').replace(/\D/g, '')) {
      throw new ApiError(400, 'Incorrect email verification code.');
    }
    entry.consumed = true;
    const newUser = makeUser({
      id: nextId(db.users), role, name, email, password: String(data.password ?? ''),
      phone: String(data.phone ?? ''), avatar_url: String(data.avatar_url ?? ''), cover_url: String(data.cover_url ?? ''), headline: String(data.headline ?? ''), bio: String(data.bio ?? ''),
      interests: (Array.isArray(data.interests) ? data.interests : []).filter((item): item is string => OFFLINE_DOMAINS.includes(String(item))),
      created_at: nowIso(),
    });
    if (role === 'job_provider') {
      if (!String(data.company_name ?? '').trim()) throw new ApiError(422, 'Company name is required for provider accounts.');
      newUser.provider_profile = {
        company_name: String(data.company_name ?? '').trim(), industry: String(data.industry ?? ''), website_url: String(data.website_url ?? ''),
        company_size: String(data.company_size ?? ''), location: String(data.location ?? ''), is_verified: false, verified_at: null, open_roles: 0,
      };
    } else {
      if (!String(data.college ?? '').trim() || !String(data.degree ?? '').trim()) throw new ApiError(422, 'College and degree are required for job seeker accounts.');
      newUser.seeker_profile = {
        college: String(data.college ?? '').trim(), degree: String(data.degree ?? '').trim(), grad_year: data.grad_year ? Number(data.grad_year) : null,
        resume_url: '', resume_file_name: '', resume_text_preview: '', portfolio_url: String(data.portfolio_url ?? ''), github_url: String(data.github_url ?? ''),
        skills: [], claimed_skills: [], profile_vector_dims: 64, certificates: [], showcase: [],
      };
    }
    db.users.push(newUser);
    return { access_token: `offline:${newUser.id}`, token_type: 'bearer', user: publicUser(newUser) };
  }
  if (method === 'POST' && path === '/api/auth/otp/request') {
    const identifier = String((body as { identifier?: string }).identifier ?? '').trim();
    const target = offlineFindUser(db, identifier);
    if (!target) throw new ApiError(404, 'No account matches this email or mobile number.');
    const key = `login:${target.id}`;
    const now = Date.now();
    const existing = offlineOtps.get(key);
    if (existing && !existing.consumed && now - existing.createdAt < 30_000) {
      throw new ApiError(429, `Please wait ${Math.ceil((30_000 - (now - existing.createdAt)) / 1000)} seconds before requesting new codes.`);
    }
    const emailCode = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    let phoneCode = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    if (phoneCode === emailCode) phoneCode = String((Number(emailCode) + 137) % 1_000_000).padStart(6, '0');
    offlineOtps.set(key, { emailCode, phoneCode, createdAt: now, expiresAt: now + 10 * 60_000, consumed: false });
    const phone = offlineNormalizePhone(target.phone);
    return {
      sent: true,
      dual_channel: false,
      verification_mode: 'email_only',
      channels: { email: false, sms: false },
      masked_email: offlineMaskEmail(target.email),
      masked_phone: offlineMaskPhone(phone),
      expires_in: 600,
      resend_after: 30,
      dev_email_code: emailCode,
      dev_phone_code: null,
      providers_configured: { email: false, sms: false },
      delivery_errors: [],
    };
  }
  if (method === 'POST' && path === '/api/auth/otp/verify') {
    const data = body as { identifier?: string; email_code?: string; phone_code?: string };
    const target = offlineFindUser(db, String(data.identifier ?? '').trim());
    if (!target) throw new ApiError(400, 'Invalid or expired codes.');
    const entry = offlineOtps.get(`login:${target.id}`);
    if (!entry || entry.consumed) throw new ApiError(400, 'Request a new email verification code to sign in.');
    if (Date.now() > entry.expiresAt) {
      entry.consumed = true;
      throw new ApiError(400, 'This code has expired. Request a new code.');
    }
    if (entry.emailCode !== String(data.email_code ?? '').replace(/\D/g, '')) {
      throw new ApiError(400, 'Incorrect email verification code.');
    }
    entry.consumed = true;
    return { access_token: `offline:${target.id}`, token_type: 'bearer', user: publicUser(target) };
  }
  if (method === 'POST' && path === '/api/auth/forgot-password/otp') {
    const identifier = String((body as { identifier?: string }).identifier ?? '').trim();
    const target = offlineFindUser(db, identifier);
    if (!target) throw new ApiError(404, 'No account matches this email or mobile number.');
    const key = `fp:${target.id}`;
    const now = Date.now();
    const existing = offlineOtps.get(key);
    if (existing && !existing.consumed && now - existing.createdAt < 30_000) {
      throw new ApiError(429, `Please wait ${Math.ceil((30_000 - (now - existing.createdAt)) / 1000)} seconds before requesting new codes.`);
    }
    const emailCode = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    let phoneCode = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    if (phoneCode === emailCode) phoneCode = String((Number(emailCode) + 137) % 1_000_000).padStart(6, '0');
    offlineOtps.set(key, { emailCode, phoneCode, createdAt: now, expiresAt: now + 10 * 60_000, consumed: false });
    const phone = offlineNormalizePhone(target.phone);
    return {
      sent: true, dual_channel: false, verification_mode: 'email_only', channels: { email: false, sms: false },
      masked_email: offlineMaskEmail(target.email), masked_phone: offlineMaskPhone(phone),
      expires_in: 600, resend_after: 30, dev_email_code: emailCode, dev_phone_code: null,
      providers_configured: { email: false, sms: false }, delivery_errors: [],
    };
  }
  if (method === 'POST' && path === '/api/auth/forgot-password/reset') {
    const data = body as { identifier?: string; email_code?: string; phone_code?: string; new_password?: string };
    const target = offlineFindUser(db, String(data.identifier ?? '').trim());
    if (!target) throw new ApiError(400, 'Invalid or expired reset codes.');
    const pwCheck = checkPasswordStrength(String(data.new_password ?? ''), target.email);
    if (!pwCheck.valid) throw new ApiError(422, pwCheck.error);
    const entry = offlineOtps.get(`fp:${target.id}`);
    if (!entry || entry.consumed) throw new ApiError(400, 'Request a new email reset code first.');
    if (Date.now() > entry.expiresAt) { entry.consumed = true; throw new ApiError(400, 'Reset code expired.'); }
    if (entry.emailCode !== String(data.email_code ?? '').replace(/\D/g, '')) {
      throw new ApiError(400, 'Incorrect email reset code.');
    }
    entry.consumed = true;
    target.password = String(data.new_password);
    return { reset: true, access_token: `offline:${target.id}`, token_type: 'bearer', user: publicUser(target), message: 'Password reset successfully.' };
  }
  if (method === 'GET' && path === '/api/auth/me') return publicUser(requireUser(db, token));
  if (method === 'POST' && path === '/api/auth/logout') return { logged_out: true };

  const user = requireUser(db, token);

  // Profile
  if (method === 'GET' && path === '/api/profile/me') return publicUser(user);
  if (method === 'PATCH' && path === '/api/profile/me') {
    const data = body as Record<string, unknown>;
    for (const key of ['name', 'phone', 'avatar_url', 'cover_url', 'headline', 'bio'] as const) {
      if (typeof data[key] === 'string') (user as unknown as Record<string, unknown>)[key] = String(data[key]).trim();
    }
    let interestsChanged = false;
    if (Array.isArray(data.interests)) {
      user.interests = data.interests.map(String).filter((item) => OFFLINE_DOMAINS.includes(item));
      interestsChanged = true;
    }
    let skillsChanged = false;
    if (user.role === 'job_seeker' && user.seeker_profile) {
      const profile = user.seeker_profile;
      for (const key of ['college', 'degree', 'portfolio_url', 'github_url'] as const) {
        if (typeof data[key] === 'string') profile[key] = String(data[key]);
      }
      if (data.grad_year !== undefined && data.grad_year !== null) profile.grad_year = Number(data.grad_year);
      if (Array.isArray(data.skills)) {
        profile.claimed_skills = normalizeSkills(data.skills.map(String));
        refreshSkills(user);
        skillsChanged = true;
      }
      syncAfterEvent(db, user, 'profile_update', skillsChanged || interestsChanged ? trackedJobIds(db, user.id) : []);
    } else if (user.role === 'job_provider' && user.provider_profile) {
      const provider = user.provider_profile;
      for (const key of ['company_name', 'industry', 'website_url', 'company_size', 'location'] as const) {
        if (typeof data[key] === 'string') provider[key] = String(data[key]);
      }
      provider.open_roles = db.jobs.filter((job) => job.provider_id === user.id && job.is_active).length;
    }
    return publicUser(user);
  }
  if (method === 'POST' && path === '/api/profile/avatar') {
    const form = formObject(body);
    const file = form.file;
    if (!(file instanceof File)) throw new ApiError(422, 'Choose an image file.');
    if (!file.type.startsWith('image/')) throw new ApiError(400, 'Unsupported image format. Allowed types: .png, .jpg, .jpeg, .webp, .gif.');
    if (file.size > 25 * 1024 * 1024) throw new ApiError(400, 'Image is larger than 25 MB.');
    user.avatar_url = await fileToDataUrl(file);
    const preservedCover = field(form, 'preserve_cover_url').trim();
    if (preservedCover && !user.cover_url) user.cover_url = preservedCover;
    return { user: publicUser(user, db) };
  }
  if (method === 'POST' && path === '/api/profile/cover') {
    const form = formObject(body);
    const file = form.file;
    if (!(file instanceof File)) throw new ApiError(422, 'Choose an image file.');
    if (!file.type.startsWith('image/')) throw new ApiError(400, 'Unsupported image format. Allowed types: .png, .jpg, .jpeg, .webp, .gif.');
    if (file.size > 25 * 1024 * 1024) throw new ApiError(400, 'Image is larger than 25 MB.');
    user.cover_url = await fileToDataUrl(file);
    const preservedAvatar = field(form, 'preserve_avatar_url').trim();
    if (preservedAvatar && !user.avatar_url) user.avatar_url = preservedAvatar;
    return { user: publicUser(user, db) };
  }
  if (method === 'POST' && path === '/api/profile/provider/verify') {
    requireRole(user, 'job_provider');
    if (!user.provider_profile?.company_name.trim()) throw new ApiError(400, 'Add a company name before requesting verification.');
    if (user.provider_profile) { user.provider_profile.is_verified = true; user.provider_profile.verified_at = nowIso(); }
    return { verified: true, user: publicUser(user) };
  }
  if (method === 'GET' && path === '/api/profile/provider/analytics') {
    requireRole(user, 'job_provider');
    return providerAnalytics(db, user.id);
  }

  // Jobs
  if (method === 'GET' && path === '/api/jobs') {
    const mine = q.get('mine') === 'true';
    if (mine) requireRole(user, 'job_provider');
    const providerId = q.get('provider_id');
    const domain = q.get('domain') ?? '';
    const activeOnly = q.get('active_only') !== 'false';
    const needle = (q.get('q') ?? '').trim().toLowerCase();
    let jobs = db.jobs.filter((job) => (!activeOnly || job.is_active) && (!mine || job.provider_id === user.id));
    if (providerId) jobs = jobs.filter((job) => job.provider_id === Number(providerId));
    if (domain) jobs = jobs.filter((job) => job.domain_tag === domain);
    if (needle) {
      jobs = jobs.filter((job) => [job.title, job.description, job.domain_tag, job.required_skills.join(' '), job.preferred_skills.join(' '), providerName(db, job.provider_id)].join(' ').toLowerCase().includes(needle));
    }
    const items = jobs.map((job) => jobOut(db, job, user.role === 'job_seeker' ? user : null)).sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (user.role === 'job_seeker' && (q.get('sort') ?? 'match') === 'match') items.sort((a, b) => (b.match_score ?? 0) - (a.match_score ?? 0));
    return { items, total: items.length };
  }
  if (method === 'POST' && path === '/api/jobs') {
    requireRole(user, 'job_provider');
    const data = body as Record<string, unknown>;
    const required = normalizeSkills(Array.isArray(data.required_skills) ? data.required_skills.map(String) : []);
    if (!required.length) throw new ApiError(422, 'Add at least one valid required skill.');
    if (String(data.title ?? '').trim().length < 3) throw new ApiError(422, 'Title must have at least 3 characters.');
    const preferred = normalizeSkills(Array.isArray(data.preferred_skills) ? data.preferred_skills.map(String) : []).filter((skill) => !required.includes(skill));
    const job: OfflineJob = {
      id: nextId(db.jobs), provider_id: user.id, title: String(data.title).trim(), description: String(data.description ?? '').trim(),
      domain_tag: String(data.domain_tag ?? 'Full-Stack'), required_skills: required, preferred_skills: preferred,
      experience_level: String(data.experience_level ?? 'Entry level'), location: String(data.location ?? 'Remote'),
      employment_type: String(data.employment_type ?? 'Full-time'), is_active: true, created_at: nowIso(), updated_at: nowIso(),
    };
    db.jobs.push(job);
    if (user.provider_profile) user.provider_profile.open_roles = db.jobs.filter((row) => row.provider_id === user.id && row.is_active).length;
    return jobOut(db, job);
  }
  if (seg[1] === 'jobs' && seg[2]) {
    const jobId = Number(seg[2]);
    const job = db.jobs.find((row) => row.id === jobId);
    if (!job) throw new ApiError(404, 'Job not found.');
    if (method === 'GET' && seg.length === 3) return jobOut(db, job, user.role === 'job_seeker' ? user : null);
    if (method === 'PATCH' && seg.length === 3) {
      requireRole(user, 'job_provider');
      if (job.provider_id !== user.id) throw new ApiError(403, 'You can only manage jobs posted by your company.');
      const data = body as Record<string, unknown>;
      let changed = false;
      for (const key of ['title', 'description', 'domain_tag', 'experience_level', 'location', 'employment_type'] as const) {
        if (typeof data[key] === 'string') { job[key] = String(data[key]).trim(); changed = true; }
      }
      if (Array.isArray(data.required_skills)) {
        const required = normalizeSkills(data.required_skills.map(String));
        if (!required.length) throw new ApiError(422, 'A job needs at least one valid required skill.');
        job.required_skills = required;
        job.preferred_skills = job.preferred_skills.filter((skill) => !required.includes(skill));
        changed = true;
      }
      if (Array.isArray(data.preferred_skills)) {
        job.preferred_skills = normalizeSkills(data.preferred_skills.map(String)).filter((skill) => !job.required_skills.includes(skill));
        changed = true;
      }
      if (typeof data.is_active === 'boolean') job.is_active = data.is_active;
      job.updated_at = nowIso();
      if (changed) {
        for (const app of db.applications.filter((row) => row.job_id === job.id)) {
          const seeker = db.users.find((row) => row.id === app.seeker_id);
          if (seeker) { const next = computeMatch(db, seeker, job); app.match_score = next.total; app.score_breakdown = next; }
        }
      }
      return jobOut(db, job);
    }
    if (method === 'DELETE' && seg.length === 3) {
      requireRole(user, 'job_provider');
      if (job.provider_id !== user.id) throw new ApiError(403, 'You can only manage jobs posted by your company.');
      job.is_active = false;
      return { closed: true, job_id: job.id };
    }
    if (method === 'GET' && seg[3] === 'applicants' && seg.length === 4) {
      requireRole(user, 'job_provider');
      if (job.provider_id !== user.id) throw new ApiError(403, 'You can only manage jobs posted by your company.');
      const applicants = db.applications.filter((app) => app.job_id === job.id).sort((a, b) => b.match_score - a.match_score).map((app) => {
        const candidate = db.users.find((row) => row.id === app.seeker_id);
        const row = appOut(db, app, false);
        const breakdown = (app.score_breakdown ?? {}) as Partial<ScoreBreakdown>;
        row.candidate = candidate ? candidateOut(db, candidate) : null;
        row.read_only_breakdown = {
          hard_skills: breakdown.components?.hard_skills?.weighted ?? 0, semantic: breakdown.components?.semantic?.weighted ?? 0,
          credentials: breakdown.components?.verified_credentials?.weighted ?? 0, rejection_loop: breakdown.components?.rejection_loop?.weighted ?? 0,
        };
        return row;
      });
      return { job: jobOut(db, job), applicants, total: applicants.length, note: 'Match % is read-only for providers. The AI Resume & Skill Gap Engine is seeker-only.' };
    }
    if (method === 'PATCH' && seg[3] === 'applicants' && seg[4]) {
      requireRole(user, 'job_provider');
      if (job.provider_id !== user.id) throw new ApiError(403, 'You can only manage jobs posted by your company.');
      const app = db.applications.find((row) => row.id === Number(seg[4]) && row.job_id === job.id);
      if (!app) throw new ApiError(404, 'Application not found for this job.');
      const nextStatus = String((body as { status?: string }).status ?? '');
      if (!['quick_applied', 'shortlisted', 'interview', 'offer', 'rejected'].includes(nextStatus)) throw new ApiError(422, 'Invalid application status.');
      app.status = nextStatus as ApplicationStatus;
      app.updated_at = nowIso();
      return appOut(db, app, false);
    }
    if (method === 'POST' && seg[3] === 'apply' && seg.length === 4) {
      requireRole(user, 'job_seeker');
      if (!job.is_active) throw new ApiError(400, 'This role is no longer accepting applications.');
      const existing = db.applications.find((row) => row.job_id === job.id && row.seeker_id === user.id);
      if (existing) return { application: appOut(db, existing), already_applied: true };
      const breakdown = computeMatch(db, user, job);
      const app: OfflineApplication = {
        id: nextId(db.applications), job_id: job.id, seeker_id: user.id, source_reel_id: null, match_score: breakdown.total,
        score_breakdown: breakdown, status: 'quick_applied', applied_at: nowIso(), updated_at: nowIso(),
      };
      db.applications.push(app);
      snapshotAnalysis(db, user, job, 'quick_apply');
      return { application: appOut(db, app), already_applied: false };
    }
  }

  // Seeker pipeline
  if (method === 'GET' && path === '/api/applications/me') {
    requireRole(user, 'job_seeker');
    const apps = db.applications.filter((row) => row.seeker_id === user.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((app) => {
      const row = appOut(db, app);
      const log = db.rejections.filter((item) => item.application_id === app.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      row.rejection_logged = Boolean(log);
      if (log) row.latest_rejection = { ...log, job_title: findJob(db, app.job_id).title, updated_roadmap: log.updated_roadmap };
      return row;
    });
    return { items: apps, total: apps.length, profile: publicUser(user) };
  }

  // Reels collection
  if (method === 'GET' && path === '/api/reels') {
    const domain = q.get('domain') ?? '';
    const limit = Number(q.get('limit') ?? 30);
    let reels = db.reels.filter((reel) => !domain || reel.domain_tag === domain).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
    const rows = reels.map((reel) => reelOut(db, reel, user));
    if (user.role === 'job_seeker') {
      const interests = new Set(user.interests);
      rows.sort((a, b) => ((b.match_score ?? 0) + (interests.has(b.domain_tag) ? 4 : 0) + (b.is_verified_recruiter ? 1 : 0)) - ((a.match_score ?? 0) + (interests.has(a.domain_tag) ? 4 : 0) + (a.is_verified_recruiter ? 1 : 0)));
    }
    const community = [
      ...rows.map((reel) => ({
        uid: `reel-${reel.id}`,
        kind: 'reel' as const,
        item_id: reel.id,
        author_id: reel.author_id,
        author: {
          id: reel.author_id,
          name: reel.company?.company_name ?? reel.author.name,
          headline: reel.author.headline,
          role: reel.author.role,
          avatar_url: reel.company?.avatar_url ?? reel.author.avatar_url,
          is_verified: reel.is_verified_recruiter,
          posts_count: 1,
          rating_avg: 0,
          rating_count: 0,
        },
        reel,
        created_at: reel.created_at,
        is_owner: reel.is_owner,
      })),
      ...db.users.flatMap((u) =>
        (u.seeker_profile?.certificates ?? []).map((cert) => ({
          uid: `cert-${cert.id}`,
          kind: 'certificate' as const,
          item_id: cert.id,
          author_id: u.id,
          author: {
            id: u.id,
            name: u.name,
            headline: u.headline,
            role: u.role,
            avatar_url: u.avatar_url,
            posts_count: (u.seeker_profile?.certificates.length ?? 0) + (u.seeker_profile?.showcase.length ?? 0),
            rating_avg: 0,
            rating_count: 0,
          },
          title: cert.title,
          issuer: cert.issuer,
          file_url: cert.file_url,
          file_name: cert.file_name,
          media_type: /\.(png|jpe?g|webp|gif)$/i.test(cert.file_name) ? ('image' as const) : ('pdf' as const),
          verified_status: cert.verified_status,
          status_label: cert.status_label,
          skills: cert.mapped_skills,
          domain_tag: '',
          created_at: cert.uploaded_at,
          is_owner: u.id === user.id,
        })),
      ),
    ];
    return { items: rows, community_items: community, total: rows.length, role_context: user.role };
  }
  if (method === 'POST' && path === '/api/reels') {
    requireRole(user, 'job_provider');
    const form = formObject(body);
    const linkedJobId = Number(field(form, 'linked_job_id'));
    const job = db.jobs.find((row) => row.id === linkedJobId && row.provider_id === user.id);
    if (!job) throw new ApiError(404, 'Linked job not found for your company.');
    const caption = field(form, 'caption').trim();
    if (caption.length < 4) throw new ApiError(422, 'Add a caption with at least 4 characters.');
    let videoUrl = field(form, 'video_url').trim();
    const file = form.file;
    if (file instanceof File) videoUrl = URL.createObjectURL(file);
    if (!videoUrl) throw new ApiError(422, 'Upload a short video file or provide a video URL.');
    const reel: OfflineReel = {
      id: nextId(db.reels), author_id: user.id, linked_job_id: job.id, video_url: videoUrl, caption,
      domain_tag: field(form, 'domain_tag').trim() || job.domain_tag, likes_count: 0, views_count: 0, shares_count: 0, created_at: nowIso(),
    };
    db.reels.push(reel);
    return reelOut(db, reel, user);
  }
  if (seg[1] === 'reels' && seg[2]) {
    const reelId = Number(seg[2]);
    const reel = db.reels.find((row) => row.id === reelId);
    if (!reel) throw new ApiError(404, 'Reel not found.');
    if (method === 'DELETE' && seg.length === 3) {
      requireRole(user, 'job_provider');
      if (reel.author_id !== user.id) throw new ApiError(403, 'You can only delete reels from your own company.');
      db.interactions = db.interactions.filter((row) => row.reel_id !== reel.id);
      for (const app of db.applications) if (app.source_reel_id === reel.id) app.source_reel_id = null;
      db.reels = db.reels.filter((row) => row.id !== reel.id);
      return { deleted: true, reel_id: reel.id };
    }
    if (method === 'POST' && seg[3] === 'like' && seg.length === 4) {
      const rows = db.interactions.filter((row) => row.user_id === user.id && row.reel_id === reel.id);
      const wasLiked = rows.some((row) => row.liked);
      if (wasLiked) { rows.forEach((row) => { row.liked = false; }); reel.likes_count = Math.max(0, reel.likes_count - 1); }
      else if (rows.length) rows[0].liked = true; else db.interactions.push({ id: nextId(db.interactions), user_id: user.id, reel_id: reel.id, liked: true, saved_interest: false, comment_text: null, created_at: nowIso() });
      if (!wasLiked) reel.likes_count += 1;
      return { reel_id: reel.id, liked: !wasLiked, likes_count: reel.likes_count };
    }
    if (method === 'POST' && seg[3] === 'interest' && seg.length === 4) {
      const rows = db.interactions.filter((row) => row.user_id === user.id && row.reel_id === reel.id);
      const wasSaved = rows.some((row) => row.saved_interest);
      if (wasSaved) rows.forEach((row) => { row.saved_interest = false; });
      else if (rows.length) rows[0].saved_interest = true; else db.interactions.push({ id: nextId(db.interactions), user_id: user.id, reel_id: reel.id, liked: false, saved_interest: true, comment_text: null, created_at: nowIso() });
      return { reel_id: reel.id, saved_interest: !wasSaved };
    }
    if (method === 'POST' && seg[3] === 'comments' && seg.length === 4) {
      const text = String((body as { text?: string }).text ?? '').trim();
      if (!text) throw new ApiError(422, 'Comment cannot be empty.');
      db.interactions.push({ id: nextId(db.interactions), user_id: user.id, reel_id: reel.id, liked: false, saved_interest: false, comment_text: text, created_at: nowIso() });
      const comments = db.interactions.filter((row) => row.reel_id === reel.id && row.comment_text).map((row) => ({ id: row.id, text: row.comment_text as string, created_at: row.created_at }));
      return { reel_id: reel.id, comments, comments_count: comments.length };
    }
    if (method === 'POST' && seg[3] === 'share' && seg.length === 4) { reel.shares_count += 1; return { reel_id: reel.id, shares_count: reel.shares_count, share_path: `/reels/${reel.id}` }; }
    if (method === 'POST' && seg[3] === 'view' && seg.length === 4) { reel.views_count += 1; return { reel_id: reel.id, views_count: reel.views_count }; }
    if (method === 'POST' && seg[3] === 'apply' && seg.length === 4) {
      requireRole(user, 'job_seeker');
      if (!reel.linked_job_id) throw new ApiError(400, 'This reel is not linked to a job.');
      const job = db.jobs.find((row) => row.id === reel.linked_job_id);
      if (!job) throw new ApiError(404, 'The linked job no longer exists.');
      if (!job.is_active) throw new ApiError(400, 'This role is no longer accepting applications.');
      const existing = db.applications.find((row) => row.job_id === job.id && row.seeker_id === user.id);
      if (existing) return { application: appOut(db, existing), already_applied: true };
      const breakdown = computeMatch(db, user, job);
      const app: OfflineApplication = {
        id: nextId(db.applications), job_id: job.id, seeker_id: user.id, source_reel_id: reel.id, match_score: breakdown.total,
        score_breakdown: breakdown, status: 'quick_applied', applied_at: nowIso(), updated_at: nowIso(),
      };
      db.applications.push(app);
      snapshotAnalysis(db, user, job, 'quick_apply');
      return { application: appOut(db, app), already_applied: false };
    }
  }

  // AI engine (seeker-only)
  if (path.startsWith('/api/ai') || (seg[1] === 'certifications' && seg[2] === 'showcase')) {
    // handled below with individual role checks
  }
  if (method === 'GET' && path === '/api/ai/history') {
    requireRole(user, 'job_seeker');
    const jobId = q.get('job_id');
    const limit = Number(q.get('limit') ?? 30);
    const all = db.analyses.filter((row) => row.seeker_id === user.id && (!jobId || row.job_id === Number(jobId)));
    const rows = [...all].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).slice(0, limit).map((row) => analysisPayload(db, row));
    return { items: rows, total: all.length };
  }
  if (method === 'GET' && path === '/api/ai/latest') {
    requireRole(user, 'job_seeker');
    const jobId = q.get('job_id');
    const row = db.analyses.filter((item) => item.seeker_id === user.id && (!jobId || item.job_id === Number(jobId))).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0];
    return { analysis: row ? analysisPayload(db, row) : null };
  }
  if (method === 'POST' && path === '/api/ai/analyze') {
    requireRole(user, 'job_seeker');
    const job = findJob(db, Number((body as { job_id?: number }).job_id));
    const { analysis } = snapshotAnalysis(db, user, job, 'manual');
    return { analysis: analysisPayload(db, analysis) };
  }
  if (method === 'POST' && path === '/api/ai/resume') {
    requireRole(user, 'job_seeker');
    const profile = user.seeker_profile;
    if (!profile) throw new ApiError(404, 'Seeker profile not found.');
    const form = formObject(body);
    const file = form.file;
    if (!(file instanceof File)) throw new ApiError(400, 'Choose a resume file to upload.');
    const lower = file.name.toLowerCase();
    if (!['.pdf', '.docx', '.txt', '.md'].some((ext) => lower.endsWith(ext))) throw new ApiError(400, 'Unsupported resume format. Upload a PDF, DOCX, TXT or MD file.');
    let text = '';
    try { text = await file.text(); } catch { text = ''; }
    const parsed = extractSkills(`${file.name} ${text}`);
    if (!text.trim()) text = `${user.name} — ${user.headline}. Skills: ${profile.skills.join(', ')}`;
    profile.resume_url = `offline-resume:${file.name}`;
    profile.resume_file_name = file.name;
    profile.resume_text_preview = resumeSnippet(text, 1200);
    profile.claimed_skills = normalizeSkills([...(profile.claimed_skills ?? []), ...parsed]);
    refreshSkills(user);
    const jobId = form.job_id ? Number(field(form, 'job_id')) : null;
    const targetIds = trackedJobIds(db, user.id);
    if (jobId) {
      if (!db.jobs.some((row) => row.id === jobId)) throw new ApiError(404, 'Selected target job not found.');
      if (!targetIds.includes(jobId)) targetIds.unshift(jobId); else { targetIds.splice(targetIds.indexOf(jobId), 1); targetIds.unshift(jobId); }
    }
    const sync = targetIds.length ? syncAfterEvent(db, user, 'resume_upload', targetIds) : { updated_applications: [], new_analyses: [] };
    const latest = jobId ? db.analyses.filter((row) => row.seeker_id === user.id && row.job_id === jobId).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0] : null;
    return {
      filename: file.name, resume_url: profile.resume_url, resume_preview: resumeSnippet(text, 1200), parsed_skills: parsed,
      all_skills: profile.skills, sync, analysis: latest ? analysisPayload(db, latest) : null, domain_ranker: domainRank(db, user), user: publicUser(user, db),
    };
  }
  if (method === 'GET' && path === '/api/ai/domain-ranker') {
    requireRole(user, 'job_seeker');
    return domainRank(db, user);
  }
  if (method === 'POST' && path === '/api/ai/what-if') {
    requireRole(user, 'job_seeker');
    const data = body as { job_id?: number; extra_skills?: string[] };
    const job = findJob(db, Number(data.job_id));
    const extra = normalizeSkills(data.extra_skills ?? []);
    const before = computeMatch(db, user, job, []);
    const after = computeMatch(db, user, job, extra);
    return { job_id: job.id, job_title: job.title, extra_skills: extra, before: { total: before.total, breakdown: before }, after: { total: after.total, breakdown: after }, delta: round(after.total - before.total, 1), persisted: false };
  }
  if (method === 'POST' && path === '/api/ai/rejections') {
    requireRole(user, 'job_seeker');
    const data = body as { application_id?: number | null; job_id?: number | null; company_name?: string; tags?: string[]; notes?: string };
    const tags = (data.tags ?? []).map((tag) => tag.trim()).filter((tag) => REJECTION_TAGS.includes(tag));
    if (!tags.length) throw new ApiError(422, `Pick at least one structured rejection tag: ${REJECTION_TAGS.join(', ')}.`);
    let application: OfflineApplication | undefined;
    if (data.application_id) {
      application = db.applications.find((row) => row.id === Number(data.application_id) && row.seeker_id === user.id);
      if (!application) throw new ApiError(404, 'Application not found.');
    }
    const job = application ? db.jobs.find((row) => row.id === application?.job_id) : data.job_id ? db.jobs.find((row) => row.id === Number(data.job_id)) : undefined;
    if (!job) throw new ApiError(422, 'Select an application or a target job for this rejection.');
    if (!application) application = db.applications.find((row) => row.job_id === job.id && row.seeker_id === user.id);
    const companyName = (data.company_name ?? '').trim() || providerName(db, job.provider_id) || 'Interview panel';
    if (application) { application.status = 'rejected'; application.updated_at = nowIso(); }
    const log: RejectionLog = {
      id: nextId(db.rejections), analysis_id: null, seeker_id: user.id, application_id: application?.id ?? null, job_id: job.id,
      job_title: job.title, company_name: companyName, rejection_tags: tags, notes: (data.notes ?? '').trim(),
      weight_adjustments: {}, updated_roadmap: [], created_at: nowIso(),
    };
    db.rejections.push(log);
    const { analysis, breakdown } = snapshotAnalysis(db, user, job, 'rejection_feedback');
    const feedback = breakdown.components.rejection_loop;
    log.analysis_id = analysis.id;
    log.weight_adjustments = {
      model: 'neutral 0.50; -0.18 per unresolved relevant tag; +0.25*factor per certificate recovery',
      baseline: 0.5, raw_delta: feedback.raw_delta, effective_adjustment: feedback.score, weighted_points: feedback.weighted,
      max_weighted_points: 10, tag_impacts: explainTags(job, tags), penalties: feedback.penalties, recoveries: feedback.recoveries,
    };
    log.updated_roadmap = breakdown.roadmap ?? [];
    const updatedApplications: SyncResult['updated_applications'] = [];
    for (const app of db.applications.filter((row) => row.seeker_id === user.id)) {
      const appJob = db.jobs.find((row) => row.id === app.job_id);
      if (!appJob) continue;
      const next = computeMatch(db, user, appJob); app.match_score = next.total; app.score_breakdown = next;
      updatedApplications.push({ application_id: app.id, job_id: app.job_id, status: app.status, match_score: next.total });
    }
    return { log: { ...log }, analysis: analysisPayload(db, analysis), application: application ? appOut(db, application) : null, updated_applications: updatedApplications };
  }
  if (method === 'GET' && path === '/api/ai/rejections') {
    requireRole(user, 'job_seeker');
    const logs = db.rejections.filter((row) => row.seeker_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).map((row) => ({ ...row, job_title: db.jobs.find((job) => job.id === row.job_id)?.title ?? row.job_title }));
    const latestLog = logs[0];
    const latestAnalysis = db.analyses.filter((row) => row.seeker_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0];
    return { items: logs, total: logs.length, roadmap: latestLog?.updated_roadmap ?? latestAnalysis?.ai_recommendations ?? [] };
  }
  if (method === 'GET' && path === '/api/ai/roadmap') {
    requireRole(user, 'job_seeker');
    const latestLog = db.rejections.filter((row) => row.seeker_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0];
    const latestAnalysis = db.analyses.filter((row) => row.seeker_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0];
    return { roadmap: latestLog?.updated_roadmap ?? latestAnalysis?.ai_recommendations ?? [] };
  }

  // Certifications
  if (method === 'GET' && path === '/api/certifications') {
    requireRole(user, 'job_seeker');
    const items = (user.seeker_profile?.certificates ?? []).slice().sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)).map(certOut);
    return { items, total: items.length };
  }
  if (method === 'POST' && path === '/api/certifications') {
    requireRole(user, 'job_seeker');
    const profile = user.seeker_profile;
    if (!profile) throw new ApiError(404, 'Seeker profile not found.');
    const form = formObject(body);
    const title = field(form, 'title').trim();
    const issuer = field(form, 'issuer').trim() || 'Uploaded Certificate';
    const credentialId = field(form, 'credential_id').trim();
    let verificationUrl = field(form, 'verification_url').trim();
    const qrPayload = field(form, 'qr_payload').trim();
    const autoVerify = field(form, 'auto_verify') === 'true';
    if (!verificationUrl && /^https?:\/\//i.test(qrPayload)) verificationUrl = qrPayload;
    const file = form.file instanceof File ? form.file : null;
    const explicitSkills = formSkills(field(form, 'mapped_skills'));
    const skills = explicitSkills.length > 0 ? explicitSkills : extractSkills(`${title} ${file?.name ?? ''}`);
    const declarationType = field(form, 'declaration_type') || 'upload';
    if (title.length < 2) throw new ApiError(422, 'Certificate title is required.');
    if (!['upload', 'self_declared'].includes(declarationType)) throw new ApiError(422, "declaration_type must be 'upload' or 'self_declared'.");
    if (declarationType === 'upload' && !file && !credentialId && !verificationUrl && !qrPayload) {
      throw new ApiError(422, 'Upload a certificate file, or add a QR scan / verification link / credential ID.');
    }
    const hasProof = Boolean(credentialId || /^https?:\/\//i.test(verificationUrl) || qrPayload);
    const status: Certification['verified_status'] =
      declarationType === 'self_declared'
        ? 'self_declared'
        : autoVerify && hasProof
          ? 'verified'
          : 'pending_review';
    const hash = await fakeHash(`${user.id}|${title}|${issuer}|${credentialId}|${verificationUrl}`);
    const cert: Certification = {
      id: nextId(profile.certificates), seeker_id: user.id, title, issuer, credential_id: credentialId, verification_hash: hash,
      verification_url: verificationUrl, file_url: file ? `offline-file:${file.name}` : '', file_name: file?.name ?? '',
      mapped_skills: skills, verified_status: status, status_label: certStatusLabel(status), uploaded_at: nowIso(),
      verified_at: status === 'verified' ? nowIso() : null,
      verify_endpoint: `/api/verify/${hash}`,
    };
    profile.certificates.unshift(cert);
    refreshSkills(user);
    const sync = syncAfterEvent(db, user, status === 'verified' ? 'certificate_verified' : 'certificate_sync');
    return {
      certificate: certOut(cert), sync,
      message:
        status === 'self_declared'
          ? 'Certificate saved as Self-Declared. Upload proof and verify it to unlock full credential weight.'
          : status === 'verified'
            ? 'Device look check and QR/link proof passed. Certificate is Verified.'
            : 'Certificate is Pending Review. Its mapped skills are synced and scores were recalculated.',
    };
  }
  if (seg[1] === 'certifications' && seg[2] !== 'showcase' && seg[2]) {
    requireRole(user, 'job_seeker');
    const profile = user.seeker_profile;
    if (!profile) throw new ApiError(404, 'Seeker profile not found.');
    const cert = profile.certificates.find((row) => row.id === Number(seg[2]));
    if (!cert) throw new ApiError(404, 'Certificate not found.');
    if (method === 'POST' && seg[3] === 'verify' && seg.length === 4) {
      const payload = body && typeof body === 'object' && !(body instanceof FormData) ? (body as Record<string, unknown>) : {};
      const nextCred = typeof payload.credential_id === 'string' ? payload.credential_id.trim() : '';
      const nextUrl = typeof payload.verification_url === 'string' ? payload.verification_url.trim() : '';
      const nextQr = typeof payload.qr_payload === 'string' ? payload.qr_payload.trim() : '';
      const qrVerified = Boolean(payload.qr_verified || nextQr);
      if (nextCred) cert.credential_id = nextCred;
      if (nextUrl) cert.verification_url = nextUrl;
      else if (/^https?:\/\//i.test(nextQr)) cert.verification_url = nextQr;
      else if (nextQr && !cert.credential_id.trim()) cert.credential_id = nextQr;
      const hasProof = Boolean(cert.credential_id.trim() || /^https?:\/\//i.test(cert.verification_url) || qrVerified);
      if (!hasProof) {
        throw new ApiError(400, 'Add a credential ID, verification link, or QR scan before this certificate can pass verification.');
      }
      if (cert.verified_status === 'verified') return { certificate: certOut(cert), sync: { updated_applications: [], new_analyses: [] }, already_verified: true };
      cert.verified_status = 'verified';
      cert.verified_at = nowIso();
      cert.status_label = 'Verified';
      const sync = syncAfterEvent(db, user, 'certificate_verified');
      return { certificate: certOut(cert), sync, already_verified: false, message: 'Certificate proof and document hash checked. Certificate is now Verified.' };
    }
    if (method === 'DELETE' && seg.length === 3) {
      profile.certificates = profile.certificates.filter((row) => row.id !== cert.id);
      refreshSkills(user);
      const sync = syncAfterEvent(db, user, 'certificate_removed');
      return { deleted: true, sync };
    }
  }
  if (method === 'GET' && path === '/api/certifications/showcase') {
    requireRole(user, 'job_seeker');
    const items = (user.seeker_profile?.showcase ?? []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).map(showcaseOut);
    return { items, total: items.length };
  }
  if (method === 'POST' && path === '/api/certifications/showcase') {
    requireRole(user, 'job_seeker');
    const profile = user.seeker_profile;
    if (!profile) throw new ApiError(404, 'Seeker profile not found.');
    const form = formObject(body);
    const title = field(form, 'title').trim();
    if (title.length < 2) throw new ApiError(422, 'Showcase title is required.');
    const status = field(form, 'status') || 'showcase';
    if (!['learning', 'showcase', 'completed'].includes(status)) throw new ApiError(422, 'status must be learning, showcase or completed.');
    let videoUrl = field(form, 'video_url').trim();
    const file = form.file;
    if (file instanceof File) videoUrl = URL.createObjectURL(file);
    if (!videoUrl) throw new ApiError(422, 'Upload a short video or add a video URL.');
    const row: ShowcaseItem = {
      id: nextId(profile.showcase), seeker_id: user.id, title, video_url: videoUrl, skill_tags: formSkills(field(form, 'skill_tags')),
      status: status as ShowcaseItem['status'], notes: field(form, 'notes').trim(), created_at: nowIso(),
    };
    profile.showcase.unshift(row);
    return showcaseOut(row);
  }
  if (method === 'DELETE' && seg[1] === 'certifications' && seg[2] === 'showcase' && seg[3]) {
    requireRole(user, 'job_seeker');
    const profile = user.seeker_profile;
    if (!profile) throw new ApiError(404, 'Seeker profile not found.');
    const exists = profile.showcase.some((row) => row.id === Number(seg[3]));
    if (!exists) throw new ApiError(404, 'Showcase entry not found.');
    profile.showcase = profile.showcase.filter((row) => row.id !== Number(seg[3]));
    return { deleted: true, showcase_id: Number(seg[3]) };
  }
  if (method === 'GET' && seg[1] === 'verify' && seg[2]) {
    return publicVerify(db, seg[2]);
  }

  // Follow requests, mutual connections and public profiles
  if (method === 'POST' && seg[1] === 'social' && seg[2] === 'follow' && seg[3]) {
    const targetId = Number(seg[3]);
    if (targetId === user.id) throw new ApiError(400, 'You cannot follow your own account.');
    const target = db.users.find((row) => row.id === targetId);
    if (!target) throw new ApiError(404, 'Profile not found.');
    const existing = db.follows.find((row) => row.follower_id === user.id && row.following_id === targetId);
    let follow_status: 'none' | 'pending' | 'accepted';
    let requested = false;
    if (existing) {
      db.follows = db.follows.filter((row) => row !== existing);
      follow_status = 'none';
    } else {
      db.follows.push({ id: nextId(db.follows), follower_id: user.id, following_id: targetId, status: 'pending', created_at: nowIso() });
      follow_status = 'pending';
      requested = true;
    }
    const stats = followStats(db, targetId, user.id);
    return {
      user_id: targetId,
      following: false,
      follow_status,
      requested,
      follows_you: stats.follows_you,
      is_mutual: false,
      followers_count: stats.followers_count,
      following_count: stats.following_count,
    };
  }
  if (method === 'GET' && path === '/api/social/follow-requests') {
    const incoming = db.follows
      .filter((row) => row.following_id === user.id && row.status === 'pending')
      .map((row) => {
        const requester = db.users.find((u) => u.id === row.follower_id);
        return requester ? { id: row.id, user: offlineConnectionSummary(db, requester, user.id), created_at: row.created_at } : null;
      })
      .filter(Boolean);
    const outgoing = db.follows
      .filter((row) => row.follower_id === user.id && row.status === 'pending')
      .map((row) => {
        const target = db.users.find((u) => u.id === row.following_id);
        return target ? { id: row.id, user: offlineConnectionSummary(db, target, user.id), created_at: row.created_at } : null;
      })
      .filter(Boolean);
    return { incoming, outgoing, incoming_count: incoming.length };
  }
  if (method === 'POST' && seg[1] === 'social' && seg[2] === 'follow-requests' && seg[3] && seg[4] === 'accept') {
    const row = db.follows.find((item) => item.id === Number(seg[3]) && item.following_id === user.id);
    if (!row) throw new ApiError(404, 'Follow request not found.');
    row.status = 'accepted';
    const myStats = followStats(db, user.id);
    return {
      accepted: true,
      request_id: row.id,
      requester_id: row.follower_id,
      follow_status: 'accepted',
      followers_count: myStats.followers_count,
      following_count: myStats.following_count,
      is_mutual: followStats(db, row.follower_id, user.id).is_mutual,
    };
  }
  if (method === 'POST' && seg[1] === 'social' && seg[2] === 'follow-requests' && seg[3] && seg[4] === 'decline') {
    const row = db.follows.find((item) => item.id === Number(seg[3]) && item.following_id === user.id);
    if (!row) throw new ApiError(404, 'Follow request not found.');
    db.follows = db.follows.filter((item) => item.id !== row.id);
    return { declined: true, request_id: row.id };
  }
  if (method === 'GET' && seg[1] === 'social' && seg[2] === 'profiles' && seg[3] && seg[4] === 'connections') {
    const target = db.users.find((row) => row.id === Number(seg[3]));
    if (!target) throw new ApiError(404, 'Profile not found.');
    const kind = q.get('kind') === 'following' ? 'following' : 'followers';
    const counts = followStats(db, target.id, user.id);
    const isSelf = target.id === user.id;
    if (!isSelf && !counts.is_mutual) {
      return {
        user_id: target.id,
        kind,
        allowed: false,
        reason: 'mutual_follow_required',
        message: 'Followers and Following lists can only be viewed when both users follow each other.',
        followers_count: counts.followers_count,
        following_count: counts.following_count,
        items: [],
      };
    }
    const memberIds =
      kind === 'followers'
        ? db.follows.filter((r) => r.following_id === target.id && isAcceptedFollow(r)).map((r) => r.follower_id)
        : db.follows.filter((r) => r.follower_id === target.id && isAcceptedFollow(r)).map((r) => r.following_id);
    const items = memberIds
      .map((id) => db.users.find((u) => u.id === id))
      .filter((u): u is OfflineUser => Boolean(u))
      .map((u) => offlineConnectionSummary(db, u, user.id));
    return {
      user_id: target.id,
      kind,
      allowed: true,
      followers_count: counts.followers_count,
      following_count: counts.following_count,
      items,
    };
  }
  if (method === 'GET' && seg[1] === 'social' && seg[2] === 'profiles' && seg[3]) {
    const target = db.users.find((row) => row.id === Number(seg[3]));
    if (!target) throw new ApiError(404, 'Profile not found.');
    if (target.id !== user.id) {
      const pref = ensureSetting(db, target.id);
      const follows = db.follows.some((row) => row.follower_id === user.id && row.following_id === target.id && isAcceptedFollow(row));
      if (!pref.profile_visible && !follows) throw new ApiError(404, 'This profile is not visible.');
    }
    return profileCard(db, target, user);
  }
  if (method === 'POST' && seg[1] === 'social' && seg[2] === 'profiles' && seg[3] && seg[4] === 'rate') {
    const targetId = Number(seg[3]);
    if (targetId === user.id) throw new ApiError(400, 'You cannot rate your own profile.');
    const stars = Number((body as { stars?: number }).stars ?? 5);
    return { user_id: targetId, rating_avg: stars, rating_count: 1, my_rating: stars };
  }

  // Messaging
  if (method === 'GET' && path === '/api/messages/unread-count') {
    const mine = new Set(db.conversations.filter((row) => row.user_a_id === user.id || row.user_b_id === user.id).map((row) => row.id));
    return { unread: db.messages.filter((row) => mine.has(row.conversation_id) && row.sender_id !== user.id && !row.read_at).length };
  }
  if (path === '/api/messages/conversations') {
    if (method === 'GET') {
      const items = db.conversations
        .filter((row) => row.user_a_id === user.id || row.user_b_id === user.id)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
        .map((row) => conversationOut(db, row, user));
      return { items, total: items.length, unread_total: sum(items.map((item) => item.unread_count)) };
    }
    if (method === 'POST') {
      const targetId = Number((body as { user_id?: number }).user_id);
      if (targetId === user.id) throw new ApiError(400, 'You cannot message your own account.');
      if (!db.users.some((row) => row.id === targetId)) throw new ApiError(404, 'Profile not found.');
      const low = Math.min(user.id, targetId);
      const high = Math.max(user.id, targetId);
      let row = db.conversations.find((item) => item.user_a_id === low && item.user_b_id === high);
      if (!row) {
        row = { id: nextId(db.conversations), user_a_id: low, user_b_id: high, created_at: nowIso(), updated_at: nowIso() };
        db.conversations.push(row);
      }
      return conversationOut(db, row, user);
    }
  }
  if (seg[1] === 'messages' && seg[2] === 'conversations' && seg[3]) {
    const row = db.conversations.find((item) => item.id === Number(seg[3]));
    if (!row) throw new ApiError(404, 'Conversation not found.');
    if (user.id !== row.user_a_id && user.id !== row.user_b_id) throw new ApiError(403, 'You are not part of this conversation.');
    if (method === 'GET' && seg[4] === 'messages' && seg.length === 5) {
      const afterId = Number(q.get('after_id') ?? 0);
      let rows = db.messages.filter((item) => item.conversation_id === row.id).sort((a, b) => a.id - b.id);
      if (afterId) rows = rows.filter((item) => item.id > afterId);
      for (const item of db.messages) {
        if (item.conversation_id === row.id && item.sender_id !== user.id && !item.read_at) item.read_at = nowIso();
      }
      return { items: rows.map((item) => ({ ...item })), conversation: conversationOut(db, row, user), has_more: false };
    }
    if (method === 'POST' && seg[4] === 'messages' && seg.length === 5) {
      const form = formObject(body);
      const text = field(form, 'body').trim();
      if (text.length > 4000) throw new ApiError(422, 'Message text is longer than 4000 characters.');
      let attachmentUrl = '';
      let attachmentName = '';
      let attachmentType = '';
      let attachmentSize = 0;
      const file = form.file;
      if (file instanceof File) {
        if (file.size > 80 * 1024 * 1024) throw new ApiError(400, 'File is larger than 80 MB.');
        if (!file.size) throw new ApiError(400, 'The attached file is empty.');
        attachmentUrl = await fileToDataUrl(file);
        attachmentName = file.name;
        attachmentType = messageAttachmentType(file.name);
        attachmentSize = file.size;
      }
      if (!text && !attachmentUrl) throw new ApiError(422, 'Type a message or attach a file.');
      const message: Message = {
        id: nextId(db.messages), conversation_id: row.id, sender_id: user.id, body: text,
        attachment_url: attachmentUrl, attachment_name: attachmentName, attachment_type: attachmentType, attachment_size: attachmentSize,
        created_at: nowIso(), read_at: null,
      };
      db.messages.push(message);
      row.updated_at = message.created_at;
      if (message.sender_id !== user.id) {
        const peerId = conversationPeerId(row, user.id);
        window.dispatchEvent(new CustomEvent('skillpulse:realtime', { detail: { type: 'message.new', conversation_id: row.id, message, sender_id: user.id, peer_id: peerId } }));
      }
      return { ...message };
    }
    if (method === 'POST' && seg[4] === 'read' && seg.length === 5) {
      for (const item of db.messages) {
        if (item.conversation_id === row.id && item.sender_id !== user.id && !item.read_at) item.read_at = nowIso();
      }
      window.dispatchEvent(new CustomEvent('skillpulse:realtime', { detail: { type: 'message.read', conversation_id: row.id, reader_id: user.id } }));
      return { read: true, conversation_id: row.id };
    }
  }

  // Account settings
  if (path === '/api/settings') {
    const row = ensureSetting(db, user.id);
    if (method === 'GET') return settingsOut(row);
    if (method === 'PATCH') {
      const data = body as Partial<UserSettings>;
      if (data.theme && ['light', 'dark', 'system'].includes(data.theme)) row.theme = data.theme;
      if (typeof data.email_notifications === 'boolean') row.email_notifications = data.email_notifications;
      if (typeof data.message_notifications === 'boolean') row.message_notifications = data.message_notifications;
      if (typeof data.message_sounds === 'boolean') row.message_sounds = data.message_sounds;
      if (typeof data.profile_visible === 'boolean') row.profile_visible = data.profile_visible;
      return settingsOut(row);
    }
  }
  if (method === 'POST' && path === '/api/settings/security-otp') {
    const data = body as { purpose?: 'password_change' | 'account_change'; current_password?: string; target_email?: string };
    if (data.current_password !== user.password) throw new ApiError(400, 'Current password is not correct.');
    const purpose = data.purpose === 'account_change' ? 'account_change' : 'password_change';
    let destEmail = user.email;
    if (purpose === 'account_change' && data.target_email !== undefined) {
      const target = String(data.target_email).trim().toLowerCase();
      if (!isGmailEmail(target)) throw new ApiError(422, 'Only Gmail accounts (@gmail.com) are allowed.');
      if (target !== user.email && db.users.some((row) => row.email === target && row.id !== user.id)) {
        throw new ApiError(409, 'Another account already uses this Gmail.');
      }
      destEmail = target;
    } else if (purpose === 'account_change' && !isGmailEmail(user.email)) {
      throw new ApiError(422, 'Only Gmail accounts (@gmail.com) are allowed for account changes. Enter a @gmail.com email.');
    }
    const key = `${user.id}:${purpose}`;
    const now = Date.now();
    const existing = offlineSecurityOtps.get(key);
    if (existing && now - existing.createdAt < 30_000) {
      throw new ApiError(429, `Please wait ${Math.ceil((30_000 - (now - existing.createdAt)) / 1000)} seconds before requesting a new code.`);
    }
    const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    offlineSecurityOtps.set(key, { code, createdAt: now, expiresAt: now + 10 * 60_000, targetEmail: destEmail });
    const phone = offlineNormalizePhone(user.phone);
    return {
      sent: true,
      purpose,
      channels: { email: false, sms: false },
      masked_email: offlineMaskEmail(destEmail),
      masked_phone: offlineMaskPhone(phone),
      expires_in: 600,
      resend_after: 30,
      dev_code: code,
      providers_configured: { email: false, sms: false },
      delivery_errors: [],
    };
  }
  if (method === 'POST' && path === '/api/settings/password') {
    const data = body as { current_password?: string; new_password?: string; otp_code?: string };
    if (data.current_password !== user.password) throw new ApiError(400, 'Current password is not correct.');
    if (data.current_password === data.new_password) throw new ApiError(400, 'New password must be different from the current password.');
    const pwCheck = checkPasswordStrength(String(data.new_password ?? ''), user.email);
    if (!pwCheck.valid) throw new ApiError(422, pwCheck.error);
    const key = `${user.id}:password_change`;
    const entry = offlineSecurityOtps.get(key);
    if (!entry) throw new ApiError(400, 'Request a new security code first.');
    if (Date.now() > entry.expiresAt) { offlineSecurityOtps.delete(key); throw new ApiError(400, 'This security code has expired.'); }
    if (entry.code !== String(data.otp_code ?? '').replace(/\D/g, '')) throw new ApiError(400, 'Incorrect security code.');
    offlineSecurityOtps.delete(key);
    user.password = data.new_password as string;
    return { changed: true, access_token: `offline:${user.id}`, message: 'Password updated. All other sessions were signed out.' };
  }
  if (method === 'PATCH' && path === '/api/settings/account') {
    const data = body as { name?: string; email?: string; phone?: string; current_password?: string; otp_code?: string };
    if (data.current_password !== user.password) throw new ApiError(400, 'Current password is not correct.');
    let nextEmail: string | undefined;
    if (typeof data.email === 'string') {
      nextEmail = data.email.trim().toLowerCase();
      if (!isGmailEmail(nextEmail)) throw new ApiError(422, 'Only Gmail accounts (@gmail.com) are allowed.');
      if (db.users.some((row) => row.email === nextEmail && row.id !== user.id)) throw new ApiError(409, 'Another account already uses this Gmail.');
    }
    const key = `${user.id}:account_change`;
    const entry = offlineSecurityOtps.get(key);
    if (!entry) throw new ApiError(400, 'Request a new security code first.');
    if (Date.now() > entry.expiresAt) { offlineSecurityOtps.delete(key); throw new ApiError(400, 'This security code has expired.'); }
    if (entry.code !== String(data.otp_code ?? '').replace(/\D/g, '')) throw new ApiError(400, 'Incorrect security code.');
    if (nextEmail && entry.targetEmail && entry.targetEmail !== nextEmail) throw new ApiError(400, 'Email changed after requesting code. Request a new code.');
    offlineSecurityOtps.delete(key);
    if (typeof data.name === 'string') {
      const name = data.name.trim();
      if (name.length < 2) throw new ApiError(422, 'Name must have at least 2 characters.');
      user.name = name;
    }
    if (nextEmail !== undefined) user.email = nextEmail;
    if (typeof data.phone === 'string') {
      const normalized = data.phone.trim() ? offlineNormalizePhone(data.phone) : '';
      if (normalized && db.users.some((row) => row.id !== user.id && offlineNormalizePhone(row.phone) === normalized)) {
        throw new ApiError(409, 'Another account already uses this mobile number.');
      }
      user.phone = normalized;
    }
    return { user: publicUser(user), access_token: `offline:${user.id}` };
  }
  if (method === 'GET' && path === '/api/settings/security') {
    return {
      is_gmail: isGmailEmail(user.email),
      gmail_required_for_changes: true,
      token_version: 1,
      active_sessions: [{ jti: `offline-${user.id}`, is_current: true, ip_address: 'local', user_agent: 'Offline demo browser', created_at: nowIso(), last_seen_at: nowIso(), expires_at: null }],
      audit_logs: [],
    };
  }
  if (method === 'DELETE' && seg[1] === 'settings' && seg[2] === 'sessions' && seg[3]) {
    return { revoked: true, jti: seg[3] };
  }
  if (method === 'POST' && path === '/api/settings/sessions/revoke-all') {
    return { revoked_count: 0, access_token: `offline:${user.id}` };
  }
  if (method === 'POST' && path === '/api/settings/totp/setup') {
    const data = body as { current_password?: string };
    if (data.current_password !== user.password) throw new ApiError(400, 'Current password is not correct.');
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
    return { secret, otpauth_url: `otpauth://totp/SkillPulse:${encodeURIComponent(user.email)}?secret=${secret}&issuer=SkillPulse`, issuer: 'SkillPulse' };
  }
  if (method === 'POST' && (path === '/api/settings/totp/enable' || path === '/api/settings/totp/disable')) {
    const data = body as { current_password?: string; code?: string };
    if (data.current_password !== user.password) throw new ApiError(400, 'Current password is not correct.');
    if (!/^\d{6}$/.test(String(data.code ?? ''))) throw new ApiError(400, 'Enter a valid 6-digit Authenticator code.');
    const enabled = path.endsWith('/enable');
    (user as unknown as { totp_enabled?: boolean }).totp_enabled = enabled;
    return { enabled, user: publicUser(user) };
  }
  if (method === 'POST' && path === '/api/settings/account/delete') {
    const data = body as { current_password?: string; confirmation?: string };
    if (String(data.confirmation ?? '').trim().toUpperCase() !== 'DELETE') throw new ApiError(422, 'Type DELETE to confirm.');
    if (data.current_password !== user.password) throw new ApiError(400, 'Current password is not correct.');
    const now = new Date();
    const deadline = new Date(now.getTime() + 24 * 3600 * 1000);
    return {
      scheduled: true,
      delete_requested_at: now.toISOString(),
      scheduled_delete_at: deadline.toISOString(),
      grace_hours: 24,
      message: 'Your SkillPulse profile is scheduled for permanent deletion in 24 hours (Google account untouched).',
    };
  }
  if (method === 'POST' && path === '/api/auth/account/recover') {
    const data = body as { identifier?: string; password?: string };
    const found = db.users.find((u) => u.email === String(data.identifier ?? '').trim().toLowerCase() && u.password === data.password);
    if (!found) throw new ApiError(401, 'Invalid credentials or recovery window expired.');
    return { recovered: true, access_token: `offline:${found.id}`, token_type: 'bearer', user: publicUser(found), message: 'Account restored.' };
  }

  // Directory
  if (method === 'GET' && path === '/api/directory') return directoryResponse(db, user, q);

  throw new ApiError(404, `Offline demo does not know how to handle ${method} ${path}.`);
}

// ---------------------------------------------------------------------------
// Derived views: ranker, analytics, public verify, directory
// ---------------------------------------------------------------------------

function domainRank(db: OfflineDB, user: OfflineUser): DomainRanker {
  const profile = user.seeker_profile;
  if (!profile) throw new ApiError(400, 'Seeker profile is missing for this user.');
  const acquired = new Set(normalizeSkills([
    ...profile.skills,
    ...extractSkills(profile.resume_text_preview),
    ...profile.certificates.flatMap((c) => [...c.mapped_skills, ...extractSkills(c.title)]),
    ...profile.showcase.flatMap((s) => [...s.skill_tags, ...extractSkills(`${s.title} ${s.notes}`)]),
  ]));
  const activeJobs = db.jobs.filter((j) => j.is_active);
  const rows: DomainRankRow[] = OFFLINE_DOMAINS.map((domain): DomainRankRow => {
    const skills = SKILL_ROWS.filter(([, skillDomain]) => skillDomain === domain).map(([name]) => name);
    const domainSet = new Set(skills);
    const overlap = skills.filter((skill) => acquired.has(skill)).sort();
    const skillSignal = Math.min(1, overlap.length / 3);
    const interestSignal = user.interests.includes(domain) ? 1 : 0;
    const pseudoJob: OfflineJob = {
      id: -1, provider_id: 0, title: `${domain} career track`, description: `${domain} projects and jobs using ${skills.join(', ')}`,
      domain_tag: domain, required_skills: skills, preferred_skills: [], experience_level: 'Entry level', location: 'Remote', employment_type: 'Full-time', is_active: true, created_at: '', updated_at: '',
    };
    const semanticSignal = semanticSimilarity(user, pseudoJob);
    const domainJobs = activeJobs.filter((j) => j.domain_tag === domain);
    const jobReq = new Set<string>();
    for (const j of domainJobs) for (const s of normalizeSkills(j.required_skills)) jobReq.add(s);
    const matchedSkills = Array.from(new Set([
      ...overlap,
      ...Array.from(jobReq).filter((s) => acquired.has(s)),
    ])).sort();
    const missingSkills = [
      ...Array.from(jobReq).filter((s) => !acquired.has(s)).sort(),
      ...skills.filter((s) => !jobReq.has(s) && !acquired.has(s)).sort(),
    ].slice(0, 6);
    const certWeights = profile.certificates
      .filter((c) => [...c.mapped_skills, ...extractSkills(c.title)].some((s) => domainSet.has(s)))
      .map((c) => (c.verified_status === 'verified' ? 1 : c.verified_status === 'pending_review' ? 0.55 : 0.3));
    const certSignal = certWeights.length ? Math.min(1, sum(certWeights) / 2) : 0;
    const coreTarget = Math.max(4, Math.min(6, skills.length));
    let covSignal = Math.min(1, overlap.length / coreTarget);
    if (matchedSkills.length > overlap.length) {
      covSignal = Math.min(1, covSignal + 0.08 * Math.min(1, (matchedSkills.length - overlap.length) / 3));
    }
    const benchmarkPct = 100 * (
      0.58 * covSignal
      + 0.22 * Math.min(1, semanticSignal * 1.45)
      + 0.12 * interestSignal
      + 0.08 * certSignal
    );
    let readinessPct = round(Math.min(99, Math.max(0, benchmarkPct)), 1);
    if (domainJobs.length) {
      const avgFit = sum(domainJobs.map((j) => computeMatch(db, user, j).total)) / domainJobs.length;
      readinessPct = round(Math.min(99, Math.max(0, 0.55 * benchmarkPct + 0.45 * avgFit)), 1);
    }
    return {
      domain,
      probability: 0,
      readiness_pct: readinessPct,
      raw_score: 0.55 * skillSignal + 0.25 * interestSignal + 0.2 * semanticSignal,
      skill_signal: round(skillSignal, 3),
      interest_signal: interestSignal,
      semantic_signal: round(semanticSignal, 3),
      evidence_skills: overlap,
      matched_skills: matchedSkills,
      missing_skills: missingSkills,
      jobs_in_field: domainJobs.length,
      cert_skills_count: overlap.length,
      benchmark_target_count: coreTarget,
      domain_skills: skills,
    };
  });
  const peak = Math.max(...rows.map((row) => row.raw_score));
  const exps = rows.map((row) => Math.exp(6 * (row.raw_score - peak)));
  const total = sum(exps) || 1;
  rows.forEach((row, index) => { row.probability = round((exps[index] / total) * 100, 1); row.raw_score = round(row.raw_score, 3); });
  rows.sort((a, b) => b.probability - a.probability || (b.readiness_pct ?? 0) - (a.readiness_pct ?? 0));
  const bestReady = rows.reduce((best, r) => ((r.readiness_pct ?? 0) > (best?.readiness_pct ?? -1) ? r : best), rows[0]);
  return {
    source: 'offline-lexical-cosine',
    interests: [...user.interests],
    acquired_skills: Array.from(acquired).sort(),
    ranking: rows,
    top_domain: rows[0]?.domain ?? null,
    top_readiness_domain: bestReady?.domain ?? null,
    top_readiness_pct: bestReady?.readiness_pct ?? 0,
    method: 'Per-field job readiness % (58% skill coverage, 22% semantic fit, 12% interest, 8% credentials, blended with live field roles) alongside softmax track probability.',
  };
}

function buildOfflineSkillAISummary(db: OfflineDB, user: OfflineUser) {
  const profile = user.seeker_profile;
  if (!profile) return undefined;
  const ranker = domainRank(db, user);
  const claimed = new Set(normalizeSkills(profile.claimed_skills ?? profile.skills));
  const resumeSkills = new Set(extractSkills(profile.resume_text_preview));
  const textSkills = new Set(extractSkills(`${user.headline} ${user.bio}`));
  const certCounts = new Map<string, number>();
  const verifiedSet = new Set<string>();
  for (const cert of profile.certificates) {
    for (const skill of new Set([...cert.mapped_skills, ...extractSkills(`${cert.title} ${cert.file_name}`)])) {
      certCounts.set(skill, (certCounts.get(skill) ?? 0) + 1);
      if (cert.verified_status === 'verified') verifiedSet.add(skill);
    }
  }
  const reelCounts = new Map<string, number>();
  for (const item of profile.showcase) {
    for (const skill of new Set([...item.skill_tags, ...extractSkills(`${item.title} ${item.notes}`)])) {
      reelCounts.set(skill, (reelCounts.get(skill) ?? 0) + 1);
    }
  }
  const allSkills = new Set([...claimed, ...resumeSkills, ...textSkills, ...certCounts.keys(), ...reelCounts.keys()]);
  const strongSkills = Array.from(allSkills)
    .sort()
    .map((skill) => {
      const dom = SKILL_ROWS.find(([name]) => name === skill)?.[1] ?? 'Full-Stack';
      if (dom === 'Core') return null;
      let score = 54;
      const sources: string[] = [];
      const cNum = certCounts.get(skill) ?? 0;
      const isVer = verifiedSet.has(skill);
      if (cNum > 0) {
        score += (isVer ? 26 : 22) + Math.min(10, (cNum - 1) * 5);
        sources.push(isVer ? 'Verified Certificate' : 'Certificate');
      }
      if (resumeSkills.has(skill)) {
        score += 14;
        sources.push('Resume');
      }
      const rNum = reelCounts.get(skill) ?? 0;
      if (rNum > 0) {
        score += Math.min(12, 8 + (rNum - 1) * 3);
        sources.push('Showcase Reel');
      }
      if ((claimed.has(skill) || textSkills.has(skill)) && sources.length === 0) sources.push('Profile');
      if (user.interests.includes(dom)) score += 3;
      return { skill, domain: dom, strength_pct: Math.min(99, Math.max(50, score)), sources, verified: isVer };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => b.strength_pct - a.strength_pct || Number(b.verified) - Number(a.verified) || a.skill.localeCompare(b.skill));

  const fields = ranker.ranking
    .map((r) => ({
      domain: r.domain,
      readiness_pct: r.readiness_pct ?? r.probability,
      probability: r.probability,
      matched_skills: r.matched_skills ?? r.evidence_skills,
      missing_skills: r.missing_skills ?? [],
      jobs_in_field: r.jobs_in_field ?? 0,
      cert_skills_count: r.cert_skills_count ?? r.evidence_skills.length,
    }))
    .sort((a, b) => b.readiness_pct - a.readiness_pct || b.probability - a.probability);

  return {
    top_field: fields[0]?.domain ?? null,
    top_field_pct: fields[0]?.readiness_pct ?? 0,
    posts_analyzed: profile.certificates.length + profile.showcase.length,
    certificates_count: profile.certificates.length,
    showcase_count: profile.showcase.length,
    resume_analyzed: Boolean(profile.resume_text_preview.trim()),
    total_skills: strongSkills.length,
    fields,
    strong_skills: strongSkills.slice(0, 20),
  };
}

function providerAnalytics(db: OfflineDB, providerId: number): ProviderAnalytics {
  const reels = db.reels.filter((reel) => reel.author_id === providerId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const jobs = db.jobs.filter((job) => job.provider_id === providerId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const perReel = reels.map((reel) => {
    const quickApplies = db.applications.filter((app) => app.source_reel_id === reel.id).length;
    const comments = db.interactions.filter((row) => row.reel_id === reel.id && row.comment_text).length;
    return { reel_id: reel.id, caption: reel.caption, domain_tag: reel.domain_tag, linked_job_id: reel.linked_job_id, views: reel.views_count, likes: reel.likes_count, comments, shares: reel.shares_count, quick_applies: quickApplies, conversion_pct: reel.views_count ? round((quickApplies / reel.views_count) * 100, 2) : 0, created_at: reel.created_at };
  });
  const funnel: Record<ApplicationStatus, number> = { quick_applied: 0, shortlisted: 0, interview: 0, offer: 0, rejected: 0 };
  const jobRows = jobs.map((job) => {
    const apps = db.applications.filter((app) => app.job_id === job.id);
    const stages: Record<ApplicationStatus, number> = { quick_applied: 0, shortlisted: 0, interview: 0, offer: 0, rejected: 0 };
    for (const app of apps) { stages[app.status] += 1; funnel[app.status] += 1; }
    return { job_id: job.id, title: job.title, domain_tag: job.domain_tag, is_active: job.is_active, applicants: apps.length, stages, avg_match_score: apps.length ? round(sum(apps.map((app) => app.match_score)) / apps.length, 1) : 0 };
  });
  const views = sum(reels.map((reel) => reel.views_count));
  const likes = sum(reels.map((reel) => reel.likes_count));
  const shares = sum(reels.map((reel) => reel.shares_count));
  const comments = sum(perReel.map((reel) => reel.comments));
  const quickApplies = sum(perReel.map((reel) => reel.quick_applies));
  const applicants = sum(jobRows.map((job) => job.applicants));
  return {
    totals: {
      reels: reels.length, jobs: jobs.length, open_jobs: jobs.filter((job) => job.is_active).length, views, likes, comments, shares, quick_applies: quickApplies,
      conversion_pct: views ? round((quickApplies / views) * 100, 2) : 0, applicants,
      avg_engagement_pct: views ? round(((likes + comments + shares) / views) * 100, 2) : 0,
    },
    funnel, reels: perReel, jobs: jobRows,
  };
}

function publicVerify(db: OfflineDB, hash: string): PublicVerification {
  for (const user of db.users) {
    const cert = user.seeker_profile?.certificates.find((row) => row.verification_hash === hash);
    if (cert) {
      return {
        hash: cert.verification_hash, hash_valid: true, title: cert.title, issuer: cert.issuer, holder: user.name,
        mapped_skills: cert.mapped_skills, verified_status: cert.verified_status, status_label: certStatusLabel(cert.verified_status),
        credential_id_last4: cert.credential_id.slice(-4), uploaded_at: cert.uploaded_at, verified_at: cert.verified_at, file_name: cert.file_name,
      };
    }
  }
  throw new ApiError(404, 'No credential matches this verification hash.');
}

function directoryResponse(db: OfflineDB, user: OfflineUser, q: URLSearchParams): DirectoryResponse {
  const needle = (q.get('q') ?? '').trim().toLowerCase();
  const domain = q.get('domain') ?? '';
  const highMatch = q.get('high_match') === 'true';
  const verified = q.get('verified') === 'true';
  const activeReels = q.get('active_reels') === 'true';
  const viewerIsSeeker = user.role === 'job_seeker';

  const companies: Company[] = [];
  for (const provider of db.users.filter((row) => row.role === 'job_provider')) {
    const summary = companySummary(db, provider.id);
    if (!summary) continue;
    const providerJobs = db.jobs.filter((job) => job.provider_id === provider.id && job.is_active);
    const providerReels = db.reels.filter((reel) => reel.author_id === provider.id);
    // Companies appear in the directory only after they share a role or a reel.
    if (!providerJobs.length && !providerReels.length) continue;
    const domains = Array.from(new Set([...providerJobs.map((job) => job.domain_tag), ...providerReels.map((reel) => reel.domain_tag)])).sort();
    if (domain && !domains.includes(domain)) continue;
    if (verified && !summary.is_verified) continue;
    if (activeReels && !providerReels.length) continue;
    const searchable = [summary.company_name, summary.industry, summary.location, ...providerJobs.map((job) => `${job.title} ${job.required_skills.join(' ')}`)].join(' ').toLowerCase();
    if (needle && !searchable.includes(needle)) continue;
    companies.push({ ...summary, open_roles: providerJobs.length, reels_count: providerReels.length, total_views: sum(providerReels.map((reel) => reel.views_count)), total_likes: sum(providerReels.map((reel) => reel.likes_count)), domains, top_domains: domains.slice(0, 3) });
  }
  companies.sort((a, b) => Number(b.is_verified) - Number(a.is_verified) || (b.open_roles ?? 0) - (a.open_roles ?? 0) || a.company_name.localeCompare(b.company_name));

  const jobs: Job[] = [];
  for (const job of db.jobs.filter((row) => row.is_active)) {
    const company = companySummary(db, job.provider_id);
    if (domain && job.domain_tag !== domain) continue;
    if (verified && !company?.is_verified) continue;
    const reelsCount = db.reels.filter((reel) => reel.linked_job_id === job.id).length;
    if (activeReels && !reelsCount) continue;
    if (needle) {
      const haystack = [job.title, job.description, job.domain_tag, job.location, job.required_skills.join(' '), job.preferred_skills.join(' '), company?.company_name ?? ''].join(' ').toLowerCase();
      if (!haystack.includes(needle)) continue;
    }
    const row = jobOut(db, job, viewerIsSeeker ? user : null);
    if (highMatch && viewerIsSeeker && (row.match_score ?? 0) < 75) continue;
    jobs.push(row);
  }
  if (viewerIsSeeker) jobs.sort((a, b) => (b.match_score ?? 0) - (a.match_score ?? 0));

  const candidates: SeekerCandidate[] = [];
  if (!viewerIsSeeker) {
    for (const seeker of db.users.filter((row) => row.role === 'job_seeker')) {
      const profile = seeker.seeker_profile;
      if (!profile) continue;
      const row = candidateOut(db, seeker);
      if (domain && !row.interests.includes(domain) && !row.skills.some((skill) => SKILL_DOMAIN[skill] === domain)) continue;
      if (needle) {
        const haystack = [row.name, row.headline, row.college, row.degree, row.skills.join(' '), row.interests.join(' ')].join(' ').toLowerCase();
        if (!haystack.includes(needle)) continue;
      }
      if (verified && row.verified_certificates_count === 0) continue;
      candidates.push(row);
    }
    candidates.sort((a, b) => b.verified_certificates_count - a.verified_certificates_count || b.skills.length - a.skills.length || a.name.localeCompare(b.name));
  }
  const profiles: ProfileCard[] = [];
  for (const account of db.users) {
    if (account.id === user.id) continue;
    const pref = ensureSetting(db, account.id);
    if (!pref.profile_visible) continue;
    const card = profileCard(db, account, user);
    if (domain) {
      if (account.role === 'job_provider') {
        const providerDomains = new Set([
          ...db.jobs.filter((job) => job.provider_id === account.id && job.is_active).map((job) => job.domain_tag),
          ...db.reels.filter((reel) => reel.author_id === account.id).map((reel) => reel.domain_tag),
        ]);
        if (!providerDomains.has(domain)) continue;
      } else {
        const interests = new Set(card.interests ?? []);
        const skillDomains = new Set((card.skills ?? []).map((skill) => SKILL_DOMAIN[skill]).filter(Boolean));
        if (!interests.has(domain) && !skillDomains.has(domain)) continue;
      }
    }
    if (activeReels && (card.reels_count ?? 0) === 0) continue;
    if (verified) {
      if (account.role === 'job_provider' && !card.is_verified) continue;
      if (account.role === 'job_seeker' && !(card.verified_certificates_count ?? 0)) continue;
    }
    if (needle) {
      const haystack = [
        card.name, card.headline, card.bio, card.company_name ?? '', card.industry ?? '', card.location ?? '',
        card.college ?? '', card.degree ?? '', (card.skills ?? []).join(' '), (card.interests ?? []).join(' '),
        account.role === 'job_provider' ? 'job provider company recruiter' : 'job seeker candidate student',
      ].join(' ').toLowerCase();
      if (!haystack.includes(needle)) continue;
    }
    profiles.push(card);
  }
  profiles.sort((a, b) => b.followers_count - a.followers_count || Number(b.role === 'job_provider') - Number(a.role === 'job_provider') || a.name.localeCompare(b.name));

  const applications: Application[] = [];
  if (viewerIsSeeker) {
    const rows = db.applications
      .filter((app) => app.seeker_id === user.id)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
    for (const app of rows) {
      const job = db.jobs.find((row) => row.id === app.job_id);
      if (!job) continue;
      if (domain && job.domain_tag !== domain) continue;
      if (needle) {
        const companyName = providerName(db, job.provider_id);
        const haystack = [job.title, job.domain_tag, job.location, companyName, app.status, 'application applied role job'].join(' ').toLowerCase();
        if (!haystack.includes(needle)) continue;
      }
      applications.push(appOut(db, app));
    }
  }

  return {
    jobs, companies, candidates, profiles: profiles.slice(0, 60), applications,
    candidate_privacy: 'Seeker profiles are visible to all signed-in users as public cards. Contact details and resumes stay private.',
    filters: { q: q.get('q') ?? '', domain, high_match: highMatch, verified, active_reels: activeReels, high_match_applies_to: viewerIsSeeker ? 'jobs_for_seekers' : 'not_applicable_for_providers' },
    generated_at: nowIso(),
  };
}

export async function offlineRequest(method: string, path: string, body: unknown, token: string | null): Promise<unknown> {
  const url = new URL(path, 'http://offline.local');
  const seg = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  const db = loadDb();
  // Work on a clone so a thrown error does not leave half-applied mutations in memory.
  const before = JSON.stringify(db);
  try {
    const result = await route(method, seg, url.searchParams, body, token);
    if (method !== 'GET') saveDb(db);
    return result;
  } catch (error) {
    if (method !== 'GET') {
      memoryDb = JSON.parse(before) as OfflineDB;
    }
    throw error;
  }
}

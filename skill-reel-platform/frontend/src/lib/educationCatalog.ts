export type EducationLevel = 'UG' | 'PG' | 'Diploma' | 'Doctorate' | 'Certification';

export const EDUCATION_LEVELS: Array<{ value: EducationLevel; label: string }> = [
  { value: 'UG', label: 'Undergraduate (UG)' },
  { value: 'PG', label: 'Postgraduate (PG)' },
  { value: 'Diploma', label: 'Diploma / Polytechnic' },
  { value: 'Doctorate', label: 'Doctorate (Ph.D.)' },
  { value: 'Certification', label: 'Bootcamp / Certification' },
];

export const DEGREES_BY_LEVEL: Record<EducationLevel, string[]> = {
  UG: ['B.E.', 'B.Tech', 'B.Sc.', 'BCA', 'BBA', 'B.Com', 'B.Des', 'B.A.', 'Integrated B.Tech + M.Tech', 'Other'],
  PG: ['M.Tech', 'M.E.', 'MCA', 'M.Sc.', 'MBA', 'PGDM', 'M.Des', 'M.A.', 'Other'],
  Diploma: ['Diploma in Engineering', 'Post Graduate Diploma', 'Advanced Diploma', 'Other'],
  Doctorate: ['Ph.D.', 'M.Phil', 'Other'],
  Certification: ['Full-Stack Bootcamp', 'Data & AI Fellowship', 'Cloud & DevOps Track', 'Cybersecurity Track', 'Other'],
};

const ENGINEERING_BRANCHES = [
  'Computer Science & Engineering (CSE)',
  'Information Science & Engineering (ISE)',
  'Information Technology (IT)',
  'Artificial Intelligence & Machine Learning (AIML)',
  'Data Science',
  'Cybersecurity',
  'Electronics & Communication (ECE)',
  'Electrical & Electronics (EEE)',
  'Mechanical Engineering',
  'Civil Engineering',
  'Cloud & DevOps',
  'Robotics & Automation',
  'Aerospace Engineering',
  'Biotechnology',
  'Other',
];

const COMPUTING_BRANCHES = [
  'Computer Applications',
  'Computer Science',
  'Data Science & Analytics',
  'Artificial Intelligence',
  'Information Technology',
  'Cybersecurity & Forensics',
  'Mathematics & Computing',
  'Statistics',
  'Physics',
  'Other',
];

const MANAGEMENT_BRANCHES = [
  'Business Analytics',
  'Product Management',
  'Finance & FinTech',
  'Marketing & Growth',
  'Operations & Supply Chain',
  'Human Resources',
  'Information Systems',
  'General Management',
  'Other',
];

const DESIGN_ARTS_BRANCHES = [
  'UI/UX & Product Design',
  'Interaction Design',
  'Communication Design',
  'Economics',
  'Psychology',
  'Other',
];

export function branchesForDegree(level: EducationLevel, degree: string): string[] {
  if (['B.E.', 'B.Tech', 'M.Tech', 'M.E.', 'Integrated B.Tech + M.Tech', 'Diploma in Engineering'].includes(degree)) {
    return ENGINEERING_BRANCHES;
  }
  if (['BCA', 'MCA', 'B.Sc.', 'M.Sc.'].includes(degree)) {
    return COMPUTING_BRANCHES;
  }
  if (['BBA', 'MBA', 'PGDM', 'B.Com', 'Post Graduate Diploma'].includes(degree)) {
    return MANAGEMENT_BRANCHES;
  }
  if (['B.Des', 'M.Des', 'B.A.', 'M.A.'].includes(degree)) {
    return DESIGN_ARTS_BRANCHES;
  }
  if (level === 'Certification') {
    return [
      'Full-Stack Development',
      'Data Analytics & BI',
      'AI / Machine Learning',
      'Cloud & DevOps',
      'Cybersecurity',
      'Other',
    ];
  }
  return ENGINEERING_BRANCHES;
}

// Country -> State -> City -> Colleges
export const LOCATION_COLLEGES: Record<string, Record<string, Record<string, string[]>>> = {
  India: {
    Karnataka: {
      Bengaluru: [
        'Rajarajeswari College of Engineering (RRCE)',
        'RV College of Engineering (RVCE)',
        'BMS College of Engineering (BMSCE)',
        'PES University',
        'MS Ramaiah Institute of Technology (MSRIT)',
        'Dayananda Sagar College of Engineering (DSCE)',
        'IIIT Bangalore',
        'IISc Bangalore',
        'BMS Institute of Technology and Management (BMSIT)',
        'Bangalore Institute of Technology (BIT)',
        'New Horizon College of Engineering',
        'Nitte Meenakshi Institute of Technology (NMIT)',
        'Sir M. Visvesvaraya Institute of Technology (Sir MVIT)',
        'CMR Institute of Technology (CMRIT)',
        'Acharya Institute of Technology',
        'Christ University',
        'Jain University',
        'Reva University',
        'Presidency University',
        'Cambridge Institute of Technology',
        'Don Bosco Institute of Technology',
        'Global Academy of Technology',
        'RNS Institute of Technology (RNSIT)',
        'BNM Institute of Technology',
        'MVJ College of Engineering',
      ],
      Surathkal: ['National Institute of Technology Karnataka (NITK Surathkal)'],
      Manipal: ['Manipal Institute of Technology (MIT Manipal)'],
      Mysuru: [
        'JSS Science and Technology University (SJCE)',
        'National Institute of Engineering (NIE Mysuru)',
        'Vidyavardhaka College of Engineering (VVCE)',
      ],
      Mangaluru: ['St Joseph Engineering College', 'Sahyadri College of Engineering & Management'],
      'Hubballi-Dharwad': ['IIT Dharwad', 'KLE Technological University (BVB)', 'SDM College of Engineering'],
      Belagavi: ['KLS Gogte Institute of Technology', 'Visvesvaraya Technological University (VTU)'],
      Tumakuru: ['Siddaganga Institute of Technology (SIT)'],
    },
    Maharashtra: {
      Mumbai: [
        'IIT Bombay',
        'Veermata Jijabai Technological Institute (VJTI)',
        'Sardar Patel Institute of Technology (SPIT)',
        'Dwarkadas J. Sanghvi College of Engineering (DJSCE)',
        'KJ Somaiya College of Engineering',
        'NMIMS Mukesh Patel School of Technology',
        'ICT Mumbai',
      ],
      Pune: [
        'COEP Technological University',
        'Pune Institute of Computer Technology (PICT)',
        'Vishwakarma Institute of Technology (VIT Pune)',
        'MIT World Peace University (MIT-WPU)',
        'Cummins College of Engineering for Women',
        'Symbiosis Institute of Technology',
        'Pimpri Chinchwad College of Engineering (PCCOE)',
      ],
      Nagpur: ['VNIT Nagpur', 'Ramdeobaba University (RCOEM)'],
    },
    'Tamil Nadu': {
      Chennai: [
        'IIT Madras',
        'College of Engineering, Guindy (Anna University)',
        'MIT Campus, Anna University',
        'SSN College of Engineering',
        'SRM Institute of Science and Technology',
        'Sathyabama Institute of Science and Technology',
        'Chennai Institute of Technology',
        'Loyola College',
      ],
      Vellore: ['Vellore Institute of Technology (VIT Vellore)'],
      Coimbatore: [
        'PSG College of Technology',
        'Amrita Vishwa Vidyapeetham',
        'Coimbatore Institute of Technology (CIT)',
        'Kumaraguru College of Technology',
      ],
      Tiruchirappalli: ['NIT Tiruchirappalli (NIT Trichy)'],
      Madurai: ['Thiagarajar College of Engineering (TCE)'],
    },
    Telangana: {
      Hyderabad: [
        'IIT Hyderabad',
        'IIIT Hyderabad',
        'BITS Pilani Hyderabad Campus',
        'JNTUH College of Engineering',
        'Osmania University College of Engineering',
        'Chaitanya Bharathi Institute of Technology (CBIT)',
        'VNR Vignana Jyothi Institute of Engineering and Technology',
        'Vasavi College of Engineering',
        'Gokaraju Rangaraju Institute (GRIET)',
      ],
      Warangal: ['NIT Warangal'],
    },
    'Delhi NCR': {
      'New Delhi': [
        'IIT Delhi',
        'Delhi Technological University (DTU)',
        'Netaji Subhas University of Technology (NSUT)',
        'IIIT Delhi',
        'Jamia Millia Islamia',
        'University of Delhi',
        'IGDTUW',
      ],
      Noida: ['Jaypee Institute of Information Technology (JIIT)', 'Amity University Noida'],
      Gurugram: ['The NorthCap University', 'BML Munjal University'],
    },
    'Andhra Pradesh': {
      Visakhapatnam: ['Andhra University College of Engineering', 'GITAM University'],
      Vijayawada: ['KL University', 'VR Siddhartha Engineering College', 'VIT-AP University'],
      Tirupati: ['IIT Tirupati', 'SV University College of Engineering'],
    },
    Kerala: {
      Kozhikode: ['NIT Calicut'],
      Kochi: ['CUSAT (Cochin University of Science and Technology)', 'Model Engineering College'],
      Thiruvananthapuram: ['College of Engineering Trivandrum (CET)', 'IIST Thiruvananthapuram'],
    },
    'West Bengal': {
      Kolkata: ['Jadavpur University', 'IIEST Shibpur', 'Heritage Institute of Technology', 'IEM Kolkata'],
      Kharagpur: ['IIT Kharagpur'],
      Durgapur: ['NIT Durgapur'],
    },
    Gujarat: {
      Gandhinagar: ['IIT Gandhinagar', 'DAIICT Gandhinagar'],
      Ahmedabad: ['Nirma University', 'LD College of Engineering', 'Ahmedabad University'],
      Surat: ['SVNIT Surat'],
    },
    'Uttar Pradesh': {
      Kanpur: ['IIT Kanpur', 'HBTU Kanpur'],
      Prayagraj: ['MNNIT Allahabad'],
      Varanasi: ['IIT (BHU) Varanasi'],
      Lucknow: ['IIIT Lucknow', 'IET Lucknow'],
    },
    Rajasthan: {
      Pilani: ['BITS Pilani'],
      Jaipur: ['MNIT Jaipur', 'LNMIIT Jaipur'],
      Jodhpur: ['IIT Jodhpur'],
    },
    Punjab: {
      Chandigarh: ['PEC Chandigarh', 'UIET Panjab University'],
      Patiala: ['Thapar Institute of Engineering and Technology'],
      Jalandhar: ['NIT Jalandhar'],
    },
  },
  'United States': {
    California: {
      'San Francisco Bay Area': ['Stanford University', 'UC Berkeley', 'San Jose State University', 'Santa Clara University'],
      'Los Angeles': ['UCLA', 'USC', 'Caltech'],
      'San Diego': ['UC San Diego', 'San Diego State University'],
    },
    Texas: {
      Austin: ['UT Austin'],
      'College Station': ['Texas A&M University'],
      Dallas: ['UT Dallas', 'SMU'],
    },
    Massachusetts: {
      Boston: ['MIT', 'Harvard University', 'Northeastern University', 'Boston University'],
    },
    'New York': {
      'New York City': ['Columbia University', 'NYU', 'Cornell Tech', 'City University of New York (CUNY)'],
    },
    Washington: {
      Seattle: ['University of Washington'],
    },
  },
  'United Kingdom': {
    England: {
      London: ['Imperial College London', 'UCL', "King's College London", 'LSE', 'Queen Mary University of London'],
      Oxford: ['University of Oxford'],
      Cambridge: ['University of Cambridge'],
      Manchester: ['University of Manchester'],
    },
    Scotland: {
      Edinburgh: ['University of Edinburgh'],
      Glasgow: ['University of Glasgow'],
    },
  },
  Canada: {
    Ontario: {
      Toronto: ['University of Toronto', 'Toronto Metropolitan University', 'York University'],
      Waterloo: ['University of Waterloo'],
    },
    'British Columbia': {
      Vancouver: ['University of British Columbia (UBC)', 'Simon Fraser University'],
    },
  },
  Australia: {
    'New South Wales': {
      Sydney: ['UNSW Sydney', 'University of Sydney', 'UTS'],
    },
    Victoria: {
      Melbourne: ['University of Melbourne', 'Monash University', 'RMIT University'],
    },
  },
  Singapore: {
    Singapore: {
      Singapore: ['National University of Singapore (NUS)', 'Nanyang Technological University (NTU)', 'SMU'],
    },
  },
  Germany: {
    Bavaria: {
      Munich: ['Technical University of Munich (TUM)', 'LMU Munich'],
    },
    Berlin: {
      Berlin: ['TU Berlin', 'Humboldt University of Berlin'],
    },
  },
};

export function formatDegreeValue(level: EducationLevel, degree: string, branch: string): string {
  const cleanDegree = degree.trim();
  const cleanBranch = branch.trim();
  const base = cleanBranch ? `${cleanDegree} in ${cleanBranch}` : cleanDegree;
  const full = `${base} (${level})`;
  return full.slice(0, 120);
}

export function formatCollegeValue(college: string, city: string, state: string, country: string): string {
  const parts = [college.trim(), city.trim(), state.trim(), country.trim()].filter(Boolean);
  // Deduplicate adjacent identical names (e.g. Singapore, Singapore)
  const deduped: string[] = [];
  for (const part of parts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }
  return deduped.join(', ').slice(0, 180);
}

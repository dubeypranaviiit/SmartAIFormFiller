// ============================================================
// Profile Types
// ============================================================

/** Represents a user profile containing form-fill data */
export interface Profile {
  id: string;
  name: string;
  icon: string; // emoji icon
  fields: Record<string, string>; // key-value pairs like { email: 'user@test.com' }
  createdAt: number;
  updatedAt: number;
}

// ============================================================
// Settings Types
// ============================================================

/** Extension-wide settings */
export interface ExtensionSettings {
  autoFillOnLoad: boolean;
  askBeforeFilling: boolean;
  fillOnlyEmpty: boolean;
  skipHidden: boolean;
  highlightFilled: boolean;
  darkMode: boolean;
  enableConfidenceThreshold: boolean;
  confidenceThreshold: number; // 0.0 to 1.0
  enableGroq: boolean;
  groqApiKey: string;
  groqModel: string;
  resumeText: string;
}

/** Default settings values */
export const DEFAULT_SETTINGS: ExtensionSettings = {
  autoFillOnLoad: false,
  askBeforeFilling: true,
  fillOnlyEmpty: true,
  skipHidden: true,
  highlightFilled: true,
  darkMode: true,
  enableConfidenceThreshold: true,
  confidenceThreshold: 0.7,
  enableGroq: false,
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  resumeText: '',
};

// ============================================================
// Domain Mapping Types
// ============================================================

/** A mapping from a CSS selector on a specific domain to a profile field key */
export interface DomainMapping {
  domain: string;
  selector: string;
  fieldAttribute: string; // the attribute used to build the selector (name, id, etc.)
  mapsTo: string; // profile field key, e.g. 'email', 'phone'
}

// ============================================================
// Field Matching Types
// ============================================================

/** Source that was used to match a field */
export type MatchSource = 'saved' | 'id' | 'name' | 'label' | 'placeholder' | 'aria' | 'heuristic' | 'ai';

/** Result of matching a form field to a profile key */
export interface FieldMatchResult {
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;
  selector: string;
  profileKey: string;
  value: string;
  confidence: number; // 0.0 to 1.0
  source: MatchSource;
}

// ============================================================
// Undo Types
// ============================================================

/** Stored previous value for undo functionality */
export interface UndoEntry {
  selector: string;
  previousValue: string;
  tagName: string;
}

// ============================================================
// Messaging Types
// ============================================================

/** All message types for communication between popup, background, and content scripts */
export type MessageType =
  | 'FILL_FORM'
  | 'UNDO_FILL'
  | 'START_TEACH_MODE'
  | 'STOP_TEACH_MODE'
  | 'SAVE_MAPPING'
  | 'GET_FORM_FIELDS'
  | 'FILL_RESULT'
  | 'TEACH_MODE_SELECTION'
  | 'AUTO_FILL_CHECK'
  | 'GENERATE_AI_VALUES';

/** Message format for chrome.runtime messaging */
export interface ExtensionMessage {
  type: MessageType;
  payload?: any;
}

// ============================================================
// Storage Keys
// ============================================================

export const STORAGE_KEYS = {
  PROFILES: 'profiles',
  ACTIVE_PROFILE_ID: 'activeProfileId',
  SETTINGS: 'settings',
  DOMAIN_MAPPINGS: 'domainMappings',
} as const;

// ============================================================
// Default Profiles
// ============================================================

export const DEFAULT_PROFILES: Profile[] = [
  {
    id: 'personal',
    name: 'Personal',
    icon: '👤',
    fields: {
      fullName: '',
      email: '',
      phone: '',
      dateOfBirth: '',
      address: '',
      city: '',
      state: '',
      zipCode: '',
      country: '',
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'professional',
    name: 'Professional',
    icon: '💼',
    fields: {
      company: '',
      jobTitle: '',
      linkedIn: '',
      github: '',
      portfolio: '',
      workEmail: '',
      workPhone: '',
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
];

// ============================================================
// Field keyword mappings for heuristics
// ============================================================

/** Maps common field keywords to profile field keys */
export const FIELD_KEYWORDS: Record<string, string[]> = {
  fullName: ['name', 'full name', 'full_name', 'fullname', 'your name', 'applicant name', 'candidate name', 'first name', 'fname', 'firstname', 'your full name'],
  lastName: ['last name', 'lname', 'lastname', 'surname', 'family name'],
  email: ['email', 'e-mail', 'email address', 'e-mail address', 'mail', 'your email', 'contact email', 'candidate_email', 'contact_email', 'user_email', 'email id', 'emailid', 'email_id'],
  phone: ['phone', 'telephone', 'tel', 'mobile', 'mobile number', 'phone number', 'contact number', 'cell', 'cell phone', 'whatsapp', 'whatsapp number', 'contact no', 'mobile no', 'phone no'],
  dateOfBirth: ['dob', 'date of birth', 'birth date', 'birthday', 'birthdate'],
  address: ['address', 'street', 'street address', 'address line', 'mailing address', 'residential address', 'current address', 'permanent address'],
  city: ['city', 'town', 'municipality'],
  state: ['state', 'province', 'region'],
  zipCode: ['zip', 'zip code', 'zipcode', 'postal', 'postal code', 'pincode', 'pin code', 'pin'],
  country: ['country', 'nation', 'nationality'],
  company: ['company', 'organization', 'organisation', 'employer', 'current company', 'company name', 'firm', 'current employer', 'current organization'],
  jobTitle: ['job title', 'title', 'position', 'role', 'designation', 'job role', 'current title', 'current role', 'current position', 'current designation'],
  linkedIn: ['linkedin', 'linkedin url', 'linkedin profile', 'linkedin link'],
  github: ['github', 'github url', 'github profile', 'github link', 'github username'],
  portfolio: ['portfolio', 'website', 'personal website', 'portfolio url', 'portfolio link', 'blog', 'personal site'],
  workEmail: ['work email', 'business email', 'corporate email', 'office email'],
  workPhone: ['work phone', 'business phone', 'office phone', 'work number'],
  university: ['university', 'college', 'institution', 'school', 'alma mater', 'college name', 'university name', 'institute', 'education', 'college/university', 'school name', 'institute name'],
  degree: ['degree', 'qualification', 'education level', 'course', 'program', 'programme', 'major', 'specialization', 'specialisation', 'field of study', 'branch', 'stream', 'department'],
  cgpa: ['cgpa', 'gpa', 'grade', 'percentage', 'marks', 'score', 'academic score', 'cumulative gpa', 'cpi', 'sgpa'],
  graduationYear: ['graduation year', 'year of graduation', 'passing year', 'year of passing', 'batch', 'class of', 'expected graduation', 'completion year', 'end year', 'grad year'],
  skills: ['skills', 'technical skills', 'key skills', 'core skills', 'competencies', 'technologies', 'tech stack', 'programming languages', 'frameworks', 'tools', 'expertise', 'proficiencies', 'skill set', 'skillset'],
  achievements: ['achievements', 'accomplishments', 'awards', 'honors', 'honours', 'certifications', 'certificates', 'recognition', 'notable achievements', 'key achievements'],
  experience: ['experience', 'work experience', 'professional experience', 'total experience', 'years of experience', 'past experience', 'employment history', 'work history'],
  summary: ['summary', 'profile summary', 'professional summary', 'about', 'about me', 'bio', 'biography', 'introduction', 'objective', 'career objective', 'self introduction', 'tell us about yourself', 'describe yourself'],
  coverLetter: ['cover letter', 'coverletter', 'motivation letter', 'application letter', 'why should we hire you', 'why do you want to join', 'why this role', 'why are you interested'],
  currentCTC: ['current ctc', 'current salary', 'current compensation', 'present salary', 'current package', 'ctc', 'annual salary'],
  expectedCTC: ['expected ctc', 'expected salary', 'expected compensation', 'desired salary', 'salary expectation', 'expected package'],
  noticePeriod: ['notice period', 'notice_period', 'noticeperiod', 'availability', 'joining date', 'earliest joining date', 'when can you join', 'available from'],
  yearsOfExperience: ['years of experience', 'total years', 'work experience years', 'professional experience years', 'experience in years', 'yoe'],
};

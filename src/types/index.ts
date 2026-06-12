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
export type MatchSource = 'saved' | 'id' | 'name' | 'label' | 'placeholder' | 'aria' | 'heuristic';

/** Result of matching a form field to a profile key */
export interface FieldMatchResult {
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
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
  | 'AUTO_FILL_CHECK';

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
  fullName: ['name', 'full name', 'full_name', 'fullname', 'your name', 'applicant name', 'candidate name', 'first name', 'fname', 'firstname'],
  lastName: ['last name', 'lname', 'lastname', 'surname', 'family name'],
  email: ['email', 'e-mail', 'email address', 'e-mail address', 'mail', 'your email', 'contact email', 'candidate_email', 'contact_email', 'user_email'],
  phone: ['phone', 'telephone', 'tel', 'mobile', 'mobile number', 'phone number', 'contact number', 'cell', 'cell phone'],
  dateOfBirth: ['dob', 'date of birth', 'birth date', 'birthday', 'birthdate'],
  address: ['address', 'street', 'street address', 'address line', 'mailing address', 'residential address'],
  city: ['city', 'town', 'municipality'],
  state: ['state', 'province', 'region'],
  zipCode: ['zip', 'zip code', 'zipcode', 'postal', 'postal code', 'pincode', 'pin code', 'pin'],
  country: ['country', 'nation'],
  company: ['company', 'organization', 'organisation', 'employer', 'current company', 'company name', 'firm'],
  jobTitle: ['job title', 'title', 'position', 'role', 'designation', 'job role', 'current title'],
  linkedIn: ['linkedin', 'linkedin url', 'linkedin profile', 'linkedin link'],
  github: ['github', 'github url', 'github profile', 'github link', 'github username'],
  portfolio: ['portfolio', 'website', 'personal website', 'portfolio url', 'portfolio link', 'blog', 'personal site'],
  workEmail: ['work email', 'business email', 'corporate email', 'office email'],
  workPhone: ['work phone', 'business phone', 'office phone', 'work number'],
};

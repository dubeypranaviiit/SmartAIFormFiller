import { create } from 'zustand';
import {
  type Profile,
  type ExtensionSettings,
  type DomainMapping,
  DEFAULT_SETTINGS,
  DEFAULT_PROFILES,
  STORAGE_KEYS,
} from '../types';

// Check if Chrome extension APIs are available
const isChromeExtension = typeof chrome !== 'undefined' && !!chrome?.storage?.local;

// Helper to load from storage
async function loadStorage<T>(key: string, fallback: T): Promise<T> {
  if (isChromeExtension) {
    const result = await chrome.storage.local.get(key);
    return (result[key] as T) ?? fallback;
  }
  const stored = localStorage.getItem(key);
  return stored ? JSON.parse(stored) : fallback;
}

// Helper to save to storage
async function saveStorage(key: string, value: any): Promise<void> {
  if (isChromeExtension) {
    await chrome.storage.local.set({ [key]: value });
  } else {
    localStorage.setItem(key, JSON.stringify(value));
  }
}

export interface ExtensionState {
  profiles: Profile[];
  activeProfileId: string;
  settings: ExtensionSettings;
  domainMappings: DomainMapping[];
  searchQuery: string;

  // Actions
  setProfiles: (profiles: Profile[]) => void;
  addProfile: (profile: Profile) => void;
  updateProfile: (id: string, updates: Partial<Profile>) => void;
  deleteProfile: (id: string) => void;
  setActiveProfileId: (id: string) => void;
  updateSettings: (settings: Partial<ExtensionSettings>) => void;
  setDomainMappings: (mappings: DomainMapping[]) => void;
  addDomainMapping: (mapping: DomainMapping) => void;
  removeDomainMapping: (domain: string, selector: string) => void;
  setSearchQuery: (query: string) => void;
  loadFromStorage: () => Promise<void>;
}

export const useExtensionStore = create<ExtensionState>((set, get) => ({
  profiles: DEFAULT_PROFILES,
  activeProfileId: DEFAULT_PROFILES[0].id,
  settings: DEFAULT_SETTINGS,
  domainMappings: [],
  searchQuery: '',

  setProfiles: (profiles) => {
    set({ profiles });
    saveStorage(STORAGE_KEYS.PROFILES, profiles);
  },

  addProfile: (profile) => {
    const profiles = [...get().profiles, profile];
    set({ profiles });
    saveStorage(STORAGE_KEYS.PROFILES, profiles);
  },

  updateProfile: (id, updates) => {
    const profiles = get().profiles.map((p) =>
      p.id === id ? { ...p, ...updates, updatedAt: Date.now() } : p
    );
    set({ profiles });
    saveStorage(STORAGE_KEYS.PROFILES, profiles);
  },

  deleteProfile: (id) => {
    const profiles = get().profiles.filter((p) => p.id !== id);
    const activeProfileId =
      get().activeProfileId === id
        ? profiles[0]?.id ?? ''
        : get().activeProfileId;
    set({ profiles, activeProfileId });
    saveStorage(STORAGE_KEYS.PROFILES, profiles);
    saveStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, activeProfileId);
  },

  setActiveProfileId: (activeProfileId) => {
    set({ activeProfileId });
    saveStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, activeProfileId);
  },

  updateSettings: (updates) => {
    const settings = { ...get().settings, ...updates };
    set({ settings });
    saveStorage(STORAGE_KEYS.SETTINGS, settings);
  },

  setDomainMappings: (domainMappings) => {
    set({ domainMappings });
    saveStorage(STORAGE_KEYS.DOMAIN_MAPPINGS, domainMappings);
  },

  addDomainMapping: (mapping) => {
    const mappings = [...get().domainMappings.filter(
      (m) => !(m.domain === mapping.domain && m.selector === mapping.selector)
    ), mapping];
    set({ domainMappings: mappings });
    saveStorage(STORAGE_KEYS.DOMAIN_MAPPINGS, mappings);
  },

  removeDomainMapping: (domain, selector) => {
    const domainMappings = get().domainMappings.filter(
      (m) => !(m.domain === domain && m.selector === selector)
    );
    set({ domainMappings });
    saveStorage(STORAGE_KEYS.DOMAIN_MAPPINGS, domainMappings);
  },

  setSearchQuery: (searchQuery) => set({ searchQuery }),

  loadFromStorage: async () => {
    const [profiles, activeProfileId, settings, domainMappings] = await Promise.all([
      loadStorage<Profile[]>(STORAGE_KEYS.PROFILES, DEFAULT_PROFILES),
      loadStorage<string>(STORAGE_KEYS.ACTIVE_PROFILE_ID, DEFAULT_PROFILES[0].id),
      loadStorage<ExtensionSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS),
      loadStorage<DomainMapping[]>(STORAGE_KEYS.DOMAIN_MAPPINGS, []),
    ]);
    set({ profiles, activeProfileId, settings, domainMappings });
  },
}));

// Listen for storage changes from other contexts (options page, popup, etc.)
if (isChromeExtension) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const state = useExtensionStore.getState();
    if (changes[STORAGE_KEYS.PROFILES]) {
      useExtensionStore.setState({ profiles: changes[STORAGE_KEYS.PROFILES].newValue ?? state.profiles });
    }
    if (changes[STORAGE_KEYS.ACTIVE_PROFILE_ID]) {
      useExtensionStore.setState({ activeProfileId: changes[STORAGE_KEYS.ACTIVE_PROFILE_ID].newValue ?? state.activeProfileId });
    }
    if (changes[STORAGE_KEYS.SETTINGS]) {
      useExtensionStore.setState({ settings: changes[STORAGE_KEYS.SETTINGS].newValue ?? state.settings });
    }
    if (changes[STORAGE_KEYS.DOMAIN_MAPPINGS]) {
      useExtensionStore.setState({ domainMappings: changes[STORAGE_KEYS.DOMAIN_MAPPINGS].newValue ?? state.domainMappings });
    }
  });
}

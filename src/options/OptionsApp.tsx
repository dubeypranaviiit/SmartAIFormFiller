import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useExtensionStore } from '../store/useExtensionStore';
import type { Profile, DomainMapping, ExtensionSettings } from '../types';
import {
  Users,
  Settings,
  Map as MapIcon,
  ArrowDownUp,
  Plus,
  Trash2,
  Download,
  Upload,
  Search,
  Edit3,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Shield,
  Zap,
  Eye,
  EyeOff,
  Star,
  Sparkles,
  FileJson,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  SlidersHorizontal,
  Globe,
  ArrowRight,
  Copy,
  ExternalLink,
  Brain,
  Key,
} from 'lucide-react';

/* ────────────────────────────────────────────
   Toggle Switch Component
   ──────────────────────────────────────────── */

const Toggle = ({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) => (
  <div className="flex items-center justify-between py-3">
    <div className="pr-4">
      <p className="text-sm font-medium text-white">{label}</p>
      {description && <p className="text-xs text-white/40 mt-0.5">{description}</p>}
    </div>
    <button
      onClick={() => onChange(!checked)}
      className={`relative flex-shrink-0 w-11 h-6 rounded-full transition-colors duration-200 ${
        checked ? 'bg-brand-500' : 'bg-white/10'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${
          checked ? 'translate-x-5' : ''
        }`}
      />
    </button>
  </div>
);

/* ────────────────────────────────────────────
   Toast Type
   ──────────────────────────────────────────── */

type ToastLevel = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  message: string;
  level: ToastLevel;
}

/* ────────────────────────────────────────────
   Tab definitions
   ──────────────────────────────────────────── */

type TabKey = 'profiles' | 'settings' | 'mappings' | 'importexport';

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'profiles', label: 'Profiles', icon: <Users className="w-4 h-4" /> },
  { key: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  { key: 'mappings', label: 'Mappings', icon: <MapIcon className="w-4 h-4" /> },
  { key: 'importexport', label: 'Import / Export', icon: <ArrowDownUp className="w-4 h-4" /> },
];

/* ────────────────────────────────────────────
   Emoji list for picker
   ──────────────────────────────────────────── */
const PROFILE_EMOJIS = ['👤', '💼', '🏠', '🎓', '🏢', '🛒', '🎮', '🏥', '📧', '🚀', '🌟', '🔑', '💳', '📋', '🧑‍💻', '🎨'];

/* ============================================================
   Main Component
   ============================================================ */

export default function OptionsApp() {
  const store = useExtensionStore();
  const {
    profiles,
    activeProfileId,
    settings,
    domainMappings,
    searchQuery,
    setProfiles,
    addProfile,
    updateProfile,
    deleteProfile,
    setActiveProfileId,
    updateSettings,
    setDomainMappings,
    removeDomainMapping,
    setSearchQuery,
    loadFromStorage,
  } = store;

  const [activeTab, setActiveTab] = useState<TabKey>('profiles');
  const [aiStatus, setAiStatus] = useState<string>('');
  const [aiError, setAiError] = useState<string>('');

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['lastAiStatus', 'lastAiError'], (res) => {
        setAiStatus(res.lastAiStatus || 'No AI calls made yet.');
        setAiError(res.lastAiError || '');
      });

      const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
        if (areaName === 'local') {
          if (changes.lastAiStatus) {
            setAiStatus(changes.lastAiStatus.newValue || 'No AI calls made yet.');
          }
          if (changes.lastAiError) {
            setAiError(changes.lastAiError.newValue || '');
          }
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
  }, []);

  const [expandedProfileId, setExpandedProfileId] = useState<string | null>(null);
  const [showNewProfile, setShowNewProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileIcon, setNewProfileIcon] = useState('👤');
  const [newFieldKeys, setNewFieldKeys] = useState<Record<string, string>>({});
  const [newFieldValues, setNewFieldValues] = useState<Record<string, string>>({});
  const [mappingSearch, setMappingSearch] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [importPreview, setImportPreview] = useState<{
    type: 'profiles' | 'mappings';
    data: any;
    count: number;
  } | null>(null);

  const fileInputProfilesRef = useRef<HTMLInputElement>(null);
  const fileInputMappingsRef = useRef<HTMLInputElement>(null);

  /* ── Toast helper ── */
  const showToast = useCallback((message: string, level: ToastLevel = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, level }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  /* ── Load from storage on mount ── */
  useEffect(() => {
    loadFromStorage();
  }, [loadFromStorage]);

  /* ── Filtered profiles ── */
  const filteredProfiles = useMemo(() => {
    if (!searchQuery.trim()) return profiles;
    const q = searchQuery.toLowerCase();
    return profiles.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        Object.keys(p.fields).some((k) => k.toLowerCase().includes(q)) ||
        Object.values(p.fields).some((v) => v.toLowerCase().includes(q))
    );
  }, [profiles, searchQuery]);

  /* ── Grouped domain mappings ── */
  const groupedMappings = useMemo(() => {
    const filtered = mappingSearch.trim()
      ? domainMappings.filter(
          (m) =>
            m.domain.toLowerCase().includes(mappingSearch.toLowerCase()) ||
            m.selector.toLowerCase().includes(mappingSearch.toLowerCase()) ||
            m.mapsTo.toLowerCase().includes(mappingSearch.toLowerCase())
        )
      : domainMappings;

    const map = new Map<string, DomainMapping[]>();
    filtered.forEach((m) => {
      const list = map.get(m.domain) || [];
      list.push(m);
      map.set(m.domain, list);
    });
    return map;
  }, [domainMappings, mappingSearch]);

  /* ── Profile handlers ── */
  const handleCreateProfile = () => {
    if (!newProfileName.trim()) {
      showToast('Profile name is required', 'error');
      return;
    }
    const profile: Profile = {
      id: crypto.randomUUID(),
      name: newProfileName.trim(),
      icon: newProfileIcon,
      fields: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    addProfile(profile);
    setNewProfileName('');
    setNewProfileIcon('👤');
    setShowNewProfile(false);
    showToast(`Profile "${profile.name}" created`, 'success');
  };

  const handleDeleteProfile = (profile: Profile) => {
    if (profiles.length <= 1) {
      showToast('Cannot delete the last profile', 'error');
      return;
    }
    if (window.confirm(`Delete profile "${profile.name}"? This cannot be undone.`)) {
      deleteProfile(profile.id);
      if (expandedProfileId === profile.id) setExpandedProfileId(null);
      showToast(`Profile "${profile.name}" deleted`, 'success');
    }
  };

  const handleUpdateField = (profileId: string, key: string, value: string) => {
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return;
    const fields = { ...profile.fields, [key]: value };
    updateProfile(profileId, { fields });
  };

  const handleDeleteField = (profileId: string, key: string) => {
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return;
    const fields = { ...profile.fields };
    delete fields[key];
    updateProfile(profileId, { fields });
    showToast(`Field "${key}" removed`, 'info');
  };

  const handleAddField = (profileId: string) => {
    const key = (newFieldKeys[profileId] || '').trim();
    const value = (newFieldValues[profileId] || '').trim();
    if (!key) {
      showToast('Field name is required', 'error');
      return;
    }
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return;
    if (key in profile.fields) {
      showToast(`Field "${key}" already exists`, 'error');
      return;
    }
    const fields = { ...profile.fields, [key]: value };
    updateProfile(profileId, { fields });
    setNewFieldKeys((prev) => ({ ...prev, [profileId]: '' }));
    setNewFieldValues((prev) => ({ ...prev, [profileId]: '' }));
    showToast(`Field "${key}" added`, 'success');
  };

  /* ── Import / Export ── */
  const exportData = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported to ${filename}`, 'success');
  };

  const handleImportFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'profiles' | 'mappings'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target?.result as string);
        if (type === 'profiles') {
          if (!Array.isArray(parsed)) throw new Error('Expected an array of profiles');
          const valid = parsed.every(
            (p: any) =>
              typeof p.id === 'string' &&
              typeof p.name === 'string' &&
              typeof p.icon === 'string' &&
              typeof p.fields === 'object'
          );
          if (!valid) throw new Error('Invalid profile structure');
          setImportPreview({ type: 'profiles', data: parsed, count: parsed.length });
        } else {
          if (!Array.isArray(parsed)) throw new Error('Expected an array of mappings');
          const valid = parsed.every(
            (m: any) =>
              typeof m.domain === 'string' &&
              typeof m.selector === 'string' &&
              typeof m.mapsTo === 'string'
          );
          if (!valid) throw new Error('Invalid mapping structure');
          setImportPreview({ type: 'mappings', data: parsed, count: parsed.length });
        }
      } catch (err: any) {
        showToast(err.message || 'Invalid JSON file', 'error');
      }
    };
    reader.readAsText(file);
    // Reset value so same file can be re-selected
    e.target.value = '';
  };

  const confirmImport = () => {
    if (!importPreview) return;
    if (importPreview.type === 'profiles') {
      setProfiles(importPreview.data);
      showToast(`Imported ${importPreview.count} profiles`, 'success');
    } else {
      setDomainMappings(importPreview.data);
      showToast(`Imported ${importPreview.count} mappings`, 'success');
    }
    setImportPreview(null);
  };

  const handleClearDomainMappings = (domain: string) => {
    if (window.confirm(`Remove all mappings for ${domain}?`)) {
      const remaining = domainMappings.filter((m) => m.domain !== domain);
      setDomainMappings(remaining);
      showToast(`Mappings for ${domain} cleared`, 'success');
    }
  };

  /* ============================================================
     RENDER
     ============================================================ */

  return (
    <div className="flex min-h-screen bg-dark-950 animate-fade-in">
      {/* ── Sidebar ── */}
      <aside className="w-[220px] flex-shrink-0 border-r border-white/5 flex flex-col p-4">
        {/* Logo */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-5 h-5 text-brand-400" />
            <h1 className="text-base font-bold bg-gradient-to-r from-brand-300 via-brand-400 to-brand-200 bg-clip-text text-transparent">
              Smart AI
            </h1>
          </div>
          <p className="text-xs text-white/30 pl-7">Form Filler</p>
        </div>

        {/* Nav Items */}
        <nav className="flex flex-col gap-1 flex-1">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 text-left ${
                  isActive
                    ? 'bg-brand-500/15 text-brand-400 border border-brand-500/20'
                    : 'text-white/50 hover:text-white/70 hover:bg-white/5 border border-transparent'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="mt-auto pt-4 border-t border-white/5">
          <div className="flex items-center gap-2 px-3">
            <Shield className="w-3.5 h-3.5 text-emerald-400/60" />
            <span className="text-[10px] text-white/30">100% Local · Private</span>
          </div>
          <p className="text-[10px] text-white/20 font-mono px-3 mt-2">v1.0.0</p>
        </div>
      </aside>

      {/* ── Main Content ── */}
      <main className="flex-1 overflow-y-auto p-8 max-w-4xl">
        {/* ──────── PROFILES TAB ──────── */}
        {activeTab === 'profiles' && (
          <div className="animate-slide-up">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-brand-400" />
                  Profiles
                </h2>
                <p className="text-sm text-white/40 mt-1">Manage your form-fill profiles and field data</p>
              </div>
              <button
                onClick={() => setShowNewProfile((v) => !v)}
                className="btn-primary text-sm flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                New Profile
              </button>
            </div>

            {/* Search */}
            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                placeholder="Search profiles, fields, values…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-field pl-9"
              />
            </div>

            {/* New Profile Form */}
            {showNewProfile && (
              <div className="glass-card p-4 mb-4 animate-scale-in">
                <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                  <Star className="w-4 h-4 text-brand-400" />
                  Create New Profile
                </h3>
                <div className="flex gap-3 mb-3">
                  <div className="flex-shrink-0">
                    <label className="section-title">Icon</label>
                    <div className="flex flex-wrap gap-1 max-w-[200px]">
                      {PROFILE_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => setNewProfileIcon(emoji)}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center text-lg transition-all duration-150 ${
                            newProfileIcon === emoji
                              ? 'bg-brand-500/20 border border-brand-500/40 scale-110'
                              : 'bg-white/5 border border-transparent hover:bg-white/10'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex-1">
                    <label className="section-title">Profile Name</label>
                    <input
                      type="text"
                      placeholder="e.g., Personal, Work, Shopping…"
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleCreateProfile()}
                      className="input-field"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShowNewProfile(false)} className="btn-secondary text-sm py-1.5 px-3 flex items-center gap-1">
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                  <button onClick={handleCreateProfile} className="btn-primary text-sm py-1.5 px-3 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Create
                  </button>
                </div>
              </div>
            )}

            {/* Profile Cards */}
            <div className="space-y-3">
              {filteredProfiles.length === 0 && (
                <div className="glass-card p-8 text-center">
                  <Users className="w-10 h-10 text-white/10 mx-auto mb-3" />
                  <p className="text-white/40 text-sm">
                    {searchQuery ? 'No profiles match your search' : 'No profiles yet. Create one above!'}
                  </p>
                </div>
              )}

              {filteredProfiles.map((profile) => {
                const isExpanded = expandedProfileId === profile.id;
                const isActive = profile.id === activeProfileId;
                const fieldEntries = Object.entries(profile.fields);

                return (
                  <div
                    key={profile.id}
                    className={`glass-card-hover overflow-hidden transition-all duration-300 ${
                      isActive ? 'border-brand-500/30' : ''
                    }`}
                  >
                    {/* Card Header */}
                    <button
                      onClick={() => setExpandedProfileId(isExpanded ? null : profile.id)}
                      className="w-full flex items-center gap-3 p-4 text-left"
                    >
                      <span className="text-2xl">{profile.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-white truncate">{profile.name}</p>
                          {isActive && <span className="badge-brand text-[10px]">Active</span>}
                        </div>
                        <p className="text-xs text-white/40 mt-0.5">
                          {fieldEntries.length} fields · Created{' '}
                          {new Date(profile.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <span className="badge-brand">{fieldEntries.length}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-white/30" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-white/30" />
                      )}
                    </button>

                    {/* Expanded Content */}
                    {isExpanded && (
                      <div className="border-t border-white/5 p-4 animate-slide-up space-y-4">
                        {/* Profile meta editing */}
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="section-title">Name</label>
                            <input
                              type="text"
                              value={profile.name}
                              onChange={(e) => updateProfile(profile.id, { name: e.target.value })}
                              className="input-field"
                            />
                          </div>
                          <div>
                            <label className="section-title">Icon</label>
                            <input
                              type="text"
                              value={profile.icon}
                              onChange={(e) => updateProfile(profile.id, { icon: e.target.value })}
                              className="input-field"
                              maxLength={2}
                            />
                          </div>
                        </div>

                        {/* Set Active */}
                        {!isActive && (
                          <button
                            onClick={() => {
                              setActiveProfileId(profile.id);
                              showToast(`"${profile.name}" set as active`, 'success');
                            }}
                            className="btn-success text-xs py-1.5 px-3 flex items-center gap-1"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            Set as Active Profile
                          </button>
                        )}

                        {/* Field List */}
                        <div>
                          <p className="section-title">Fields</p>
                          <div className="space-y-2">
                            {fieldEntries.map(([key, value]) => (
                              <div key={key} className="flex items-center gap-2">
                                <span className="text-xs text-white/50 w-28 truncate flex-shrink-0 font-mono bg-white/5 rounded px-2 py-2">
                                  {key}
                                </span>
                                <input
                                  type="text"
                                  value={value}
                                  onChange={(e) => handleUpdateField(profile.id, key, e.target.value)}
                                  placeholder={`Enter ${key}…`}
                                  className="input-field flex-1"
                                />
                                <button
                                  onClick={() => handleDeleteField(profile.id, key)}
                                  className="p-1.5 rounded-lg text-red-400/60 hover:text-red-400 hover:bg-red-500/10 transition-all duration-200 flex-shrink-0"
                                  title={`Delete ${key}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}

                            {fieldEntries.length === 0 && (
                              <p className="text-xs text-white/30 py-2">
                                No fields yet. Add your first field below.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Add Field */}
                        <div className="border-t border-white/5 pt-3">
                          <p className="section-title">Add New Field</p>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              placeholder="Field name (e.g., email)"
                              value={newFieldKeys[profile.id] || ''}
                              onChange={(e) =>
                                setNewFieldKeys((prev) => ({ ...prev, [profile.id]: e.target.value }))
                              }
                              onKeyDown={(e) => e.key === 'Enter' && handleAddField(profile.id)}
                              className="input-field flex-1"
                            />
                            <input
                              type="text"
                              placeholder="Value"
                              value={newFieldValues[profile.id] || ''}
                              onChange={(e) =>
                                setNewFieldValues((prev) => ({ ...prev, [profile.id]: e.target.value }))
                              }
                              onKeyDown={(e) => e.key === 'Enter' && handleAddField(profile.id)}
                              className="input-field flex-1"
                            />
                            <button
                              onClick={() => handleAddField(profile.id)}
                              className="btn-primary text-sm py-2 px-3 flex items-center gap-1 flex-shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add
                            </button>
                          </div>
                        </div>

                        {/* Delete Profile */}
                        <div className="border-t border-white/5 pt-3 flex justify-end">
                          <button
                            onClick={() => handleDeleteProfile(profile)}
                            className="btn-danger text-xs py-1.5 px-3 flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Profile
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ──────── SETTINGS TAB ──────── */}
        {activeTab === 'settings' && (
          <div className="animate-slide-up">
            <div className="mb-6">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-brand-400" />
                Settings
              </h2>
              <p className="text-sm text-white/40 mt-1">Configure how the extension behaves</p>
            </div>

            <div className="glass-card p-5 space-y-1 mb-6">
              <p className="section-title mb-3">Form Filling Behavior</p>

              <Toggle
                checked={settings.autoFillOnLoad}
                onChange={(v) => updateSettings({ autoFillOnLoad: v })}
                label="Auto Fill on Page Load"
                description="Automatically fill forms when a page loads"
              />
              <div className="border-t border-white/5" />

              <Toggle
                checked={settings.askBeforeFilling}
                onChange={(v) => updateSettings({ askBeforeFilling: v })}
                label="Ask Before Filling"
                description="Show confirmation before filling form fields"
              />
              <div className="border-t border-white/5" />

              <Toggle
                checked={settings.fillOnlyEmpty}
                onChange={(v) => updateSettings({ fillOnlyEmpty: v })}
                label="Fill Only Empty Fields"
                description="Skip fields that already have values"
              />
              <div className="border-t border-white/5" />

              <Toggle
                checked={settings.skipHidden}
                onChange={(v) => updateSettings({ skipHidden: v })}
                label="Skip Hidden Fields"
                description="Don't fill fields that are not visible on the page"
              />
              <div className="border-t border-white/5" />

              <Toggle
                checked={settings.highlightFilled}
                onChange={(v) => updateSettings({ highlightFilled: v })}
                label="Highlight Filled Fields"
                description="Add a visual highlight to fields that were auto-filled"
              />
            </div>

            <div className="glass-card p-5 space-y-1 mb-6">
              <p className="section-title mb-3">Appearance</p>

              <Toggle
                checked={settings.darkMode}
                onChange={(v) => updateSettings({ darkMode: v })}
                label="Dark Mode"
                description="Use dark theme throughout the extension"
              />
            </div>

            <div className="glass-card p-5 mb-6">
              <p className="section-title mb-3">Confidence Threshold</p>

              <Toggle
                checked={settings.enableConfidenceThreshold}
                onChange={(v) => updateSettings({ enableConfidenceThreshold: v })}
                label="Enable Confidence Threshold"
                description="Only fill fields whose match confidence is above the threshold"
              />

              {settings.enableConfidenceThreshold && (
                <div className="mt-4 pt-4 border-t border-white/5 animate-slide-up">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-white/60">Threshold</span>
                    <span className="text-sm font-bold text-brand-400">
                      {Math.round(settings.confidenceThreshold * 100)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-white/30">0%</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(settings.confidenceThreshold * 100)}
                      onChange={(e) =>
                        updateSettings({ confidenceThreshold: Number(e.target.value) / 100 })
                      }
                      className="flex-1 h-2 rounded-full appearance-none bg-white/10 accent-brand-500 cursor-pointer"
                    />
                    <span className="text-xs text-white/30">100%</span>
                  </div>
                  <div className="mt-3 flex items-center gap-2 text-xs text-white/30">
                    <Info className="w-3.5 h-3.5" />
                    <span>
                      Fields matched with less than {Math.round(settings.confidenceThreshold * 100)}%
                      confidence will be skipped
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* ── AI Form Filling (Groq Fallback) ── */}
            <div className="glass-card p-5 mb-6">
              <div className="flex items-center gap-2 mb-4">
                <Brain className="w-5 h-5 text-purple-400" />
                <p className="section-title mb-0">AI Form Filling (Groq Fallback)</p>
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto flex items-center gap-1 text-[11px] text-brand-400 hover:text-brand-300 transition-colors"
                >
                  Get API Key <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-purple-500/10 border border-purple-500/20 mb-4">
                <Info className="w-4 h-4 text-purple-400 flex-shrink-0" />
                <p className="text-xs text-purple-300/80">
                  When enabled, unmatched fields and essay questions are sent to Groq's API along with your resume to generate intelligent responses.
                </p>
              </div>

              <Toggle
                checked={settings.enableGroq}
                onChange={(v) => updateSettings({ enableGroq: v })}
                label="Enable AI Fallback"
                description="Use Groq LLM to fill fields that heuristics can't match"
              />

              {settings.enableGroq && (
                <div className="mt-4 pt-4 border-t border-white/5 space-y-4 animate-slide-up">
                  {/* API Key */}
                  <div>
                    <label className="section-title flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-white/40" />
                      Groq API Key
                    </label>
                    <input
                      type="password"
                      placeholder="gsk_xxxxxxxxxxxxxxxxxxxxxxxx"
                      value={settings.groqApiKey}
                      onChange={(e) => updateSettings({ groqApiKey: e.target.value })}
                      className="input-field font-mono text-xs"
                      autoComplete="off"
                    />
                    <p className="text-[10px] text-white/30 mt-1">
                      Stored locally only. Never sent to any server except Groq's API.
                    </p>
                  </div>

                  {/* Model Selection */}
                  <div>
                    <label className="section-title">Model</label>
                    <select
                      value={settings.groqModel}
                      onChange={(e) => updateSettings({ groqModel: e.target.value })}
                      className="input-field text-sm cursor-pointer"
                    >
                      <option value="llama-3.3-70b-versatile">Llama 3.3 70B Versatile</option>
                      <option value="llama-3.1-8b-instant">Llama 3.1 8B Instant</option>
                      <option value="mixtral-8x7b-32768">Mixtral 8x7B</option>
                    </select>
                  </div>

                  {/* Resume Text */}
                  <div>
                    <label className="section-title">Resume / Profile Text</label>
                    <textarea
                      placeholder={"Paste your full resume or profile text here...\n\nExample:\nJohn Doe\nSoftware Engineer at Google\njohn@email.com | (555) 123-4567\n\nExperience:\n- Senior SWE at Google (2020-Present)\n- SWE at Meta (2017-2020)\n\nEducation:\n- M.S. Computer Science, Stanford University\n- B.S. Computer Science, MIT"}
                      value={settings.resumeText}
                      onChange={(e) => updateSettings({ resumeText: e.target.value })}
                      rows={8}
                      className="input-field text-xs font-mono resize-y min-h-[120px]"
                    />
                    <div className="flex items-center justify-between mt-1">
                      <p className="text-[10px] text-white/30">
                        This text is sent to Groq when AI fallback is triggered.
                      </p>
                      <span className="text-[10px] text-white/20 font-mono">
                        {settings.resumeText.length} chars
                      </span>
                    </div>
                  </div>

                  {/* Status indicator */}
                  <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                    settings.groqApiKey && settings.resumeText
                      ? 'bg-emerald-500/10 border-emerald-500/20'
                      : 'bg-amber-500/10 border-amber-500/20'
                  }`}>
                    {settings.groqApiKey && settings.resumeText ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                        <p className="text-xs text-emerald-300/80">AI fallback is configured and ready.</p>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                        <p className="text-xs text-amber-300/80">
                          {!settings.groqApiKey && !settings.resumeText
                            ? 'API key and resume text are required.'
                            : !settings.groqApiKey
                            ? 'API key is required.'
                            : 'Resume text is required.'}
                        </p>
                      </>
                    )}
                  </div>

                  {/* AI Live Diagnostics Dashboard */}
                  {settings.enableGroq && aiStatus && (
                    <div className="mt-3 p-3 rounded-lg bg-purple-500/5 border border-purple-500/10 text-xs">
                      <div className="flex items-center gap-1.5 font-medium text-purple-300/90 mb-1">
                        <Brain className="w-3.5 h-3.5 text-purple-400 animate-pulse" />
                        <span>AI Fallback Diagnostics</span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-white/50 text-[11px]">
                          <span>Last Status:</span>
                          <span className="font-mono text-purple-200">{aiStatus}</span>
                        </div>
                        {aiError && (
                          <div className="text-[11px] text-red-400/90 bg-red-500/5 border border-red-500/10 p-2 rounded mt-1.5 font-mono break-all whitespace-pre-wrap">
                            Error: {aiError}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ──────── MAPPINGS TAB ──────── */}
        {activeTab === 'mappings' && (
          <div className="animate-slide-up">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <Globe className="w-5 h-5 text-brand-400" />
                  Domain Mappings
                </h2>
                <p className="text-sm text-white/40 mt-1">
                  Learned field mappings from Teach Mode
                </p>
              </div>
              <span className="badge-brand">{domainMappings.length} total</span>
            </div>

            {/* Search */}
            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                placeholder="Search domains, selectors, fields…"
                value={mappingSearch}
                onChange={(e) => setMappingSearch(e.target.value)}
                className="input-field pl-9"
              />
            </div>

            {/* Mappings List */}
            {groupedMappings.size === 0 ? (
              <div className="glass-card p-8 text-center">
                <MapIcon className="w-10 h-10 text-white/10 mx-auto mb-3" />
                <p className="text-white/40 text-sm">
                  {mappingSearch
                    ? 'No mappings match your search'
                    : 'No domain mappings yet. Use Teach Mode to create them!'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {Array.from(groupedMappings.entries()).map(([domain, mappings]) => (
                  <div key={domain} className="glass-card overflow-hidden">
                    {/* Domain Header */}
                    <div className="flex items-center justify-between px-4 py-3 bg-white/[0.02] border-b border-white/5">
                      <div className="flex items-center gap-2">
                        <Globe className="w-4 h-4 text-brand-400" />
                        <span className="text-sm font-semibold text-white">{domain}</span>
                        <span className="badge-brand text-[10px]">{mappings.length}</span>
                      </div>
                      <button
                        onClick={() => handleClearDomainMappings(domain)}
                        className="text-[11px] text-red-400/60 hover:text-red-400 transition-colors flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Clear All
                      </button>
                    </div>

                    {/* Mapping Items */}
                    <div className="divide-y divide-white/5">
                      {mappings.map((mapping, idx) => (
                        <div
                          key={`${mapping.selector}-${idx}`}
                          className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.02] transition-colors"
                        >
                          <code className="text-xs text-white/50 bg-white/5 rounded px-2 py-1 font-mono truncate max-w-[200px]">
                            {mapping.selector}
                          </code>
                          <ArrowRight className="w-3.5 h-3.5 text-white/20 flex-shrink-0" />
                          <span className="text-sm text-brand-300 font-medium">{mapping.mapsTo}</span>
                          <span className="text-[10px] text-white/20 flex-shrink-0">
                            via {mapping.fieldAttribute}
                          </span>
                          <div className="flex-1" />
                          <button
                            onClick={() => removeDomainMapping(mapping.domain, mapping.selector)}
                            className="p-1 rounded text-red-400/40 hover:text-red-400 hover:bg-red-500/10 transition-all duration-200"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ──────── IMPORT / EXPORT TAB ──────── */}
        {activeTab === 'importexport' && (
          <div className="animate-slide-up">
            <div className="mb-6">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <ArrowDownUp className="w-5 h-5 text-brand-400" />
                Import & Export
              </h2>
              <p className="text-sm text-white/40 mt-1">Backup and restore your data</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Export */}
              <div className="glass-card p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Download className="w-5 h-5 text-emerald-400" />
                  <h3 className="text-base font-semibold text-white">Export</h3>
                </div>
                <p className="text-xs text-white/40 mb-4">
                  Download your data as JSON files for backup or transfer.
                </p>
                <div className="space-y-3">
                  <button
                    onClick={() =>
                      exportData(
                        profiles,
                        `formfill-profiles-${new Date().toISOString().slice(0, 10)}.json`
                      )
                    }
                    className="btn-primary w-full text-sm py-2.5 flex items-center justify-center gap-2"
                  >
                    <Users className="w-4 h-4" />
                    Export Profiles
                    <span className="badge-brand text-[10px] ml-1">{profiles.length}</span>
                  </button>
                  <button
                    onClick={() =>
                      exportData(
                        domainMappings,
                        `formfill-mappings-${new Date().toISOString().slice(0, 10)}.json`
                      )
                    }
                    className="btn-secondary w-full text-sm py-2.5 flex items-center justify-center gap-2"
                  >
                    <MapIcon className="w-4 h-4" />
                    Export Mappings
                    <span className="badge-brand text-[10px] ml-1">{domainMappings.length}</span>
                  </button>
                </div>
              </div>

              {/* Import */}
              <div className="glass-card p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Upload className="w-5 h-5 text-brand-400" />
                  <h3 className="text-base font-semibold text-white">Import</h3>
                </div>
                <p className="text-xs text-white/40 mb-4">
                  Load data from a previously exported JSON file. Data is validated before import.
                </p>
                <div className="space-y-3">
                  <input
                    ref={fileInputProfilesRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => handleImportFile(e, 'profiles')}
                  />
                  <button
                    onClick={() => fileInputProfilesRef.current?.click()}
                    className="btn-secondary w-full text-sm py-2.5 flex items-center justify-center gap-2"
                  >
                    <Users className="w-4 h-4" />
                    Import Profiles
                  </button>

                  <input
                    ref={fileInputMappingsRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => handleImportFile(e, 'mappings')}
                  />
                  <button
                    onClick={() => fileInputMappingsRef.current?.click()}
                    className="btn-secondary w-full text-sm py-2.5 flex items-center justify-center gap-2"
                  >
                    <MapIcon className="w-4 h-4" />
                    Import Mappings
                  </button>
                </div>
              </div>
            </div>

            {/* Import Preview Modal */}
            {importPreview && (
              <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
                <div className="glass-card p-6 max-w-md w-full mx-4 animate-scale-in border-brand-500/20">
                  <div className="flex items-center gap-3 mb-4">
                    <FileJson className="w-6 h-6 text-brand-400" />
                    <div>
                      <h3 className="text-base font-semibold text-white">Confirm Import</h3>
                      <p className="text-xs text-white/40">Review before applying</p>
                    </div>
                  </div>

                  <div className="glass-card p-3 mb-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-white/60">Type</span>
                      <span className="text-sm font-medium text-white capitalize">
                        {importPreview.type}
                      </span>
                    </div>
                    <div className="border-t border-white/5 my-2" />
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-white/60">Items</span>
                      <span className="text-sm font-bold text-brand-400">{importPreview.count}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 mb-4">
                    <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                    <p className="text-xs text-amber-300/80">
                      This will replace all existing {importPreview.type}. This action cannot be undone.
                    </p>
                  </div>

                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={() => setImportPreview(null)}
                      className="btn-secondary text-sm py-2 px-4 flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                    <button
                      onClick={confirmImport}
                      className="btn-primary text-sm py-2 px-4 flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Import {importPreview.count} {importPreview.type}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* ── Toast Messages ── */}
      <div className="fixed bottom-4 right-4 flex flex-col gap-2 pointer-events-none z-50 max-w-sm">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`animate-scale-in pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium backdrop-blur-lg border shadow-xl ${
              toast.level === 'success'
                ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                : toast.level === 'error'
                ? 'bg-red-500/20 border-red-500/30 text-red-300'
                : 'bg-brand-500/20 border-brand-500/30 text-brand-300'
            }`}
          >
            {toast.level === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : toast.level === 'error' ? (
              <XCircle className="w-4 h-4 flex-shrink-0" />
            ) : (
              <Info className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

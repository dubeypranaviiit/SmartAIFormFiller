import { useState, useEffect, useCallback } from 'react';
import { useExtensionStore } from '../store/useExtensionStore';
import type { Profile } from '../types';
import {
  Wand2,
  Undo2,
  GraduationCap,
  Settings,
  Download,
  Upload,
  ExternalLink,
  Zap,
  Shield,
  MapPin,
  ChevronRight,
  Sparkles,
  CheckCircle2,
  XCircle,
  Info,
  Loader2,
} from 'lucide-react';

type ToastType = 'success' | 'error' | 'info';
interface Toast {
  message: string;
  type: ToastType;
  id: number;
}

export default function PopupApp() {
  const {
    profiles,
    activeProfileId,
    settings,
    domainMappings,
    setActiveProfileId,
    loadFromStorage,
  } = useExtensionStore();

  const [teachMode, setTeachMode] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [currentDomain, setCurrentDomain] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [fillingInProgress, setFillingInProgress] = useState(false);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0];
  const domainMappingsCount = domainMappings.filter((m) => m.domain === currentDomain).length;
  const fieldCount = activeProfile ? Object.keys(activeProfile.fields).length : 0;

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = Date.now();
    setToasts((prev) => [...prev, { message, type, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  useEffect(() => {
    const init = async () => {
      await loadFromStorage();
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tabs[0]?.url) {
          setCurrentDomain(new URL(tabs[0].url).hostname);
        }
      } catch {
        setCurrentDomain('localhost');
      }
      setIsLoading(false);
    };
    init();
  }, [loadFromStorage]);

  const sendMessageToTab = async (message: Record<string, unknown>) => {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id) {
        const response = await chrome.tabs.sendMessage(tabs[0].id, message);
        return response;
      }
    } catch (err) {
      console.warn('Chrome API not available or content script not injected:', err);
      throw err;
    }
  };

  const handleFillForm = async () => {
    if (!activeProfile) {
      showToast('No active profile selected', 'error');
      return;
    }

    const filledFields = Object.entries(activeProfile.fields).filter(([, v]) => v.trim() !== '');
    if (filledFields.length === 0) {
      showToast('Active profile has no filled fields', 'error');
      return;
    }

    setFillingInProgress(true);
    try {
      const response = await sendMessageToTab({
        type: 'FILL_FORM',
        payload: {
          profileFields: activeProfile.fields,
          domainMappings,
          domain: currentDomain,
          settings: {
            fillOnlyEmpty: settings.fillOnlyEmpty ?? true,
            skipHidden: settings.skipHidden ?? true,
            highlightFilled: settings.highlightFilled ?? true,
            confidenceThreshold: settings.confidenceThreshold ?? 0.6,
            enableConfidenceThreshold: settings.enableConfidenceThreshold ?? true,
          },
          ai: {
            enableGroq: settings.enableGroq ?? false,
            groqApiKey: settings.groqApiKey ?? '',
            groqModel: settings.groqModel ?? 'llama-3.3-70b-versatile',
            resumeText: settings.resumeText ?? '',
          },
        },
      });
      if (response?.success) {
        let msg = `Filled ${response.filledCount ?? 0} fields successfully!`;
        if (response.aiError) {
          msg += ` (AI failed: ${response.aiError})`;
          showToast(msg, 'error');
        } else if (response.aiSkippedReason && settings.enableGroq) {
          msg += ` (AI skipped: ${response.aiSkippedReason})`;
          showToast(msg, 'info');
        } else {
          showToast(msg, 'success');
        }
      } else {
        showToast(response?.error || 'Fill completed', 'info');
      }
    } catch {
      showToast('Could not connect to page. Refresh and try again.', 'error');
    } finally {
      setFillingInProgress(false);
    }
  };

  const handleUndoFill = async () => {
    try {
      const response = await sendMessageToTab({ type: 'UNDO_FILL' });
      if (response?.success) {
        showToast('Undo successful!', 'success');
      } else {
        showToast(response?.error || 'Nothing to undo', 'info');
      }
    } catch {
      showToast('Could not connect to page', 'error');
    }
  };

  const handleTeachMode = async () => {
    const newState = !teachMode;
    try {
      await sendMessageToTab({
        type: newState ? 'START_TEACH_MODE' : 'STOP_TEACH_MODE',
      });
      setTeachMode(newState);
      showToast(newState ? 'Teach mode activated — click form fields to map them' : 'Teach mode deactivated', 'info');
    } catch {
      showToast('Could not connect to page', 'error');
    }
  };

  const handleOpenOptions = () => {
    try {
      chrome.runtime.openOptionsPage();
    } catch {
      window.open(chrome.runtime.getURL('options.html'), '_blank');
    }
  };

  const handleExport = () => {
    const data = {
      profiles: useExtensionStore.getState().profiles,
      settings: useExtensionStore.getState().settings,
      domainMappings: useExtensionStore.getState().domainMappings,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `formfill-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported successfully!', 'success');
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target?.result as string);
          const store = useExtensionStore.getState();
          if (data.profiles && Array.isArray(data.profiles)) {
            store.setProfiles(data.profiles);
          }
          if (data.settings) {
            store.updateSettings(data.settings);
          }
          if (data.domainMappings && Array.isArray(data.domainMappings)) {
            store.setDomainMappings(data.domainMappings);
          }
          showToast('Data imported successfully!', 'success');
        } catch {
          showToast('Invalid JSON file', 'error');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[450px] w-[380px]">
        <Loader2 className="w-8 h-8 text-brand-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-[380px] min-h-[450px] max-h-[560px] overflow-y-auto flex flex-col animate-fade-in">
      {/* ── Header ── */}
      <header className="px-4 pt-4 pb-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold bg-gradient-to-r from-brand-300 via-brand-400 to-brand-200 bg-clip-text text-transparent leading-tight">
            Smart AI Form Filler
          </h1>
          <span className="badge-success text-[10px] mt-1 inline-flex gap-1">
            <Shield className="w-3 h-3" />
            Local Only
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Sparkles className="w-5 h-5 text-brand-400/60" />
        </div>
      </header>

      <div className="border-t border-white/5" />

      {/* ── Profile Selector ── */}
      <section className="px-4 pt-3 pb-2 animate-slide-up">
        <div className="flex items-center justify-between mb-2">
          <p className="section-title mb-0">Profile</p>
          <button
            onClick={handleOpenOptions}
            className="text-[11px] text-brand-400/70 hover:text-brand-300 transition-colors flex items-center gap-0.5"
          >
            Manage <ChevronRight className="w-3 h-3" />
          </button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
          {profiles.map((profile: Profile) => {
            const isActive = profile.id === activeProfileId;
            return (
              <button
                key={profile.id}
                onClick={() => setActiveProfileId(profile.id)}
                className={`flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-lg border transition-all duration-200 cursor-pointer ${
                  isActive
                    ? 'bg-brand-500/15 border-brand-500/40 shadow-md shadow-brand-500/10'
                    : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/15'
                }`}
              >
                <span className="text-lg">{profile.icon}</span>
                <span className={`text-sm font-medium whitespace-nowrap ${isActive ? 'text-brand-300' : 'text-white/70'}`}>
                  {profile.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="border-t border-white/5" />

      {/* ── Action Buttons ── */}
      <section className="px-4 py-3 space-y-2 animate-slide-up" style={{ animationDelay: '0.05s' }}>
        <button
          onClick={handleFillForm}
          disabled={fillingInProgress}
          className="btn-primary w-full py-3 text-sm font-semibold flex items-center justify-center gap-2 text-base"
        >
          {fillingInProgress ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Wand2 className="w-5 h-5" />
          )}
          {fillingInProgress ? 'Filling…' : 'Fill Form'}
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button onClick={handleUndoFill} className="btn-secondary text-sm py-2 flex items-center justify-center gap-1.5">
            <Undo2 className="w-4 h-4" />
            Undo Fill
          </button>
          <button
            onClick={handleTeachMode}
            className={`text-sm py-2 flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all duration-200 active:scale-[0.98] border ${
              teachMode
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 hover:bg-amber-500/30'
                : 'btn-secondary'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            {teachMode ? 'Stop Teach' : 'Teach Mode'}
          </button>
        </div>
      </section>

      <div className="border-t border-white/5" />

      {/* ── Quick Info ── */}
      <section className="px-4 py-3 animate-slide-up" style={{ animationDelay: '0.1s' }}>
        <div className="glass-card p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-lg">{activeProfile?.icon}</span>
              <div>
                <p className="text-sm font-medium text-white">{activeProfile?.name}</p>
                <p className="text-xs text-white/40">Active Profile</p>
              </div>
            </div>
            <span className="badge-brand">{fieldCount} fields</span>
          </div>

          {currentDomain && (
            <div className="flex items-center justify-between pt-2 border-t border-white/5">
              <div className="flex items-center gap-1.5 text-xs text-white/40">
                <MapPin className="w-3 h-3" />
                <span className="truncate max-w-[180px]">{currentDomain}</span>
              </div>
              {domainMappingsCount > 0 ? (
                <span className="badge-success text-[10px]">
                  <Zap className="w-3 h-3 mr-0.5" />
                  {domainMappingsCount} saved mappings
                </span>
              ) : (
                <span className="text-[10px] text-white/30">No saved mappings</span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ── Spacer ── */}
      <div className="flex-1" />

      <div className="border-t border-white/5" />

      {/* ── Footer ── */}
      <footer className="px-4 py-3 flex items-center justify-between animate-slide-up" style={{ animationDelay: '0.15s' }}>
        <button
          onClick={handleOpenOptions}
          className="p-2 rounded-lg text-white/40 hover:text-white/70 hover:bg-white/5 transition-all duration-200"
          title="Open Settings"
        >
          <Settings className="w-4 h-4" />
        </button>

        <span className="text-[10px] text-white/20 font-mono">v1.0.0</span>

        <div className="flex items-center gap-1">
          <button
            onClick={handleExport}
            className="p-2 rounded-lg text-white/40 hover:text-white/70 hover:bg-white/5 transition-all duration-200"
            title="Export Data"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            onClick={handleImport}
            className="p-2 rounded-lg text-white/40 hover:text-white/70 hover:bg-white/5 transition-all duration-200"
            title="Import Data"
          >
            <Upload className="w-4 h-4" />
          </button>
          <button
            onClick={handleOpenOptions}
            className="p-2 rounded-lg text-white/40 hover:text-white/70 hover:bg-white/5 transition-all duration-200"
            title="Open Full Dashboard"
          >
            <ExternalLink className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* ── Toast Messages ── */}
      <div className="fixed bottom-3 left-3 right-3 flex flex-col gap-2 pointer-events-none z-50">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`animate-scale-in pointer-events-auto flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium backdrop-blur-lg border shadow-xl ${
              toast.type === 'success'
                ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                : toast.type === 'error'
                ? 'bg-red-500/20 border-red-500/30 text-red-300'
                : 'bg-brand-500/20 border-brand-500/30 text-brand-300'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : toast.type === 'error' ? (
              <XCircle className="w-4 h-4 flex-shrink-0" />
            ) : (
              <Info className="w-4 h-4 flex-shrink-0" />
            )}
            <span className="truncate">{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

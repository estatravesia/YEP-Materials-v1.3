
import React, { useState, useEffect } from 'react';
import { Job, User, Language, Material } from './types';
import { translations } from './translations';
import { Calendar, CalendarViewMode } from './components/Calendar';
import { WorkerJobView } from './components/WorkerFlow';
import { AdminJobView } from './components/AdminFlow';
import { Login } from './components/Login';
import { LanguageToggle } from './components/LanguageToggle';
import { saveJobsToStorage, loadJobsFromStorage } from './services/storageService';
import { extractJobDataFromPdf } from './services/geminiService';
import { fetchJobberData } from './services/jobberService';
import { 
  ChevronLeft, 
  ChevronRight, 
  LogOut,
  Settings,
  X,
  Bell,
  Trash2,
  Check,
  ToggleLeft,
  ToggleRight
} from 'lucide-react';

export const LogoSVG = ({ className = "" }) => (
  <div className={`flex flex-col items-center justify-center text-center ${className}`}>
    <span className="text-[#C62828] font-black tracking-tighter leading-none text-6xl">YEP</span>
    <span className="text-black font-black uppercase tracking-[0.3em] leading-none mt-2 text-xs">materials</span>
  </div>
);

const formatLocalDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export interface NotificationSettings {
  materialsVerified: boolean;
  salespersonIssue: boolean;
  jobCompleted: boolean;
}

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('day');
  const [language, setLanguage] = useState<Language>('en');
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isJobberSyncing, setIsJobberSyncing] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(() => {
    const saved = localStorage.getItem('yep_notification_settings');
    return saved ? JSON.parse(saved) : {
      materialsVerified: true,
      salespersonIssue: true,
      jobCompleted: true
    };
  });

  useEffect(() => {
    const savedUser = localStorage.getItem('yep_user_session');
    if (savedUser) {
      const parsedUser = JSON.parse(savedUser);
      setUser(parsedUser);
      setViewMode('day');
      setSelectedDate(formatLocalDate(new Date()));
    }

    const savedLang = localStorage.getItem('yep_language');
    if (savedLang) setLanguage(savedLang as Language);

    const initJobs = async () => {
      const storedJobs = await loadJobsFromStorage();
      setJobs(storedJobs);
      setIsDataLoaded(true);
    };
    initJobs();

    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    if (isDataLoaded) {
      saveJobsToStorage(jobs);
    }
  }, [jobs, isDataLoaded]);

  useEffect(() => {
    localStorage.setItem('yep_language', language);
  }, [language]);

  useEffect(() => {
    localStorage.setItem('yep_notification_settings', JSON.stringify(notificationSettings));
  }, [notificationSettings]);

  const t = translations[language];

  const handleLogin = (newUser: User) => {
    setUser(newUser);
    localStorage.setItem('yep_user_session', JSON.stringify(newUser));
    setActiveJobId(null);
    if (newUser.role === 'worker' || newUser.role === 'crew_chief') {
      setLanguage('es');
      localStorage.setItem('yep_language', 'es');
    }
    setViewMode('day');
    setSelectedDate(formatLocalDate(new Date()));
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('yep_user_session');
    setSelectedDate(null);
    setActiveJobId(null);
  };

  /**
   * Synchronizes data across identical jobs (same name and address)
   */
  const updateJob = (jobId: string, updates: Partial<Job>) => {
    setJobs(prev => {
      const targetJob = prev.find(j => j.id === jobId);
      if (!targetJob) return prev;

      // Define fields that should be synchronized across identical jobs on different days
      const syncFields = [
        'materialsVerified', 
        'descriptionVerified', 
        'salespersonVerified',
        'jobDescription',
        'extraInstructions',
        'descriptionPhotoUrls',
        'materials',
        'materialsPhotoUrls',
        'vendorReports',
        'salespersonNotes',
        'salespersonPhotoUrls'
      ];

      // Check if any of the updates contain fields that need to be synced
      const keysToUpdate = Object.keys(updates);
      const hasSyncFields = keysToUpdate.some(key => syncFields.includes(key));

      if (hasSyncFields) {
        const updatePayload = keysToUpdate.reduce((acc, key) => {
          if (syncFields.includes(key)) {
            // Fix: Cast acc to any to resolve "Type 'any' is not assignable to type 'never'" error
            // during dynamic property assignment in a reduced partial object.
            (acc as any)[key] = updates[key as keyof Job];
          }
          return acc;
        }, {} as Partial<Job>);

        return prev.map(job => {
          // Update the specific job with all updates
          if (job.id === jobId) {
            return { ...job, ...updates };
          }
          // Update identical jobs with ONLY the sync fields
          // Note: Identity for cross-day sync is Name + Address
          if (job.name === targetJob.name && job.address === targetJob.address) {
            return { ...job, ...updatePayload };
          }
          return job;
        });
      }

      // Default behavior if no sync fields are involved
      return prev.map(job => job.id === jobId ? { ...job, ...updates } : job);
    });
  };

  const deleteJob = (jobId: string) => {
    if (activeJobId === jobId) setActiveJobId(null);
    setJobs(prev => prev.filter(job => job.id !== jobId));
  };

  const moveDate = (offset: number) => {
    const nextDate = new Date(currentDate);
    if (viewMode === 'month') { nextDate.setMonth(currentDate.getMonth() + offset); }
    else if (viewMode === 'week') { nextDate.setDate(currentDate.getDate() + (offset * 7)); }
    else { nextDate.setDate(currentDate.getDate() + offset); }
    setCurrentDate(nextDate);
    if (viewMode === 'day') {
      setSelectedDate(formatLocalDate(nextDate));
    }
  };

  const handleUnverifiedClick = () => {
    const today = new Date();
    setCurrentDate(today);
    setViewMode('day');
    setSelectedDate(formatLocalDate(today));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJobUpload = async (files: FileList) => {
    setIsProcessing(true);
    setUploadError(null);
    try {
      const dateStr = formatLocalDate(currentDate);
      const existingJobsOnDay = jobs.filter(j => j.date === dateStr);
      
      const fileArray = Array.from(files);
      const jobPromises = fileArray.map(async (file, index) => {
        if (file.type !== 'application/pdf') return null;
        
        const reader = new FileReader();
        const base64Data = await new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        const extracted = await extractJobDataFromPdf(base64Data);
        const name = extracted.jobName || 'New Job';
        const address = extracted.address || 'Address not found';
        const jobType = extracted.jobType || '';
        const salesman = extracted.salesman || '';
        const labor = extracted.labor || '';

        // Duplicate prevention for the same day: name, address, job type, salesman, labor must match
        const isDuplicate = existingJobsOnDay.some(j => 
          j.name === name && 
          j.address === address && 
          (j.jobType || '') === jobType &&
          (j.salesman || '') === salesman &&
          (j.labor || '') === labor
        );
        
        if (isDuplicate) return null;

        // Check for identical project identity on other days to pull verified state (Identity = Name + Address)
        const identicalJob = jobs.find(j => j.name === name && j.address === address);

        return {
          id: `manual-${Date.now()}-${index}`,
          name,
          address,
          date: dateStr,
          isVerified: identicalJob?.isVerified ?? false,
          materialsVerified: identicalJob?.materialsVerified ?? false,
          descriptionVerified: identicalJob?.descriptionVerified ?? false,
          salespersonVerified: identicalJob?.salespersonVerified ?? false,
          jobDescription: identicalJob?.jobDescription ?? extracted.jobDescription,
          extraInstructions: identicalJob?.extraInstructions ?? [],
          descriptionPhotoUrls: identicalJob?.descriptionPhotoUrls ?? [],
          materials: identicalJob?.materials ?? (extracted.materials || []).map((m: any) => ({
            id: Math.random().toString(36).substr(2, 9),
            name: m.name,
            expectedQuantity: m.quantity,
            vendor: m.vendor,
            status: 'pending' as const
          })),
          materialsPhotoUrls: identicalJob?.materialsPhotoUrls ?? [],
          vendorReports: identicalJob?.vendorReports ?? {},
          salespersonNotes: identicalJob?.salespersonNotes ?? '',
          salespersonPhotoUrls: identicalJob?.salespersonPhotoUrls ?? [],
          labor,
          salesman,
          jobType
        } as Job;
      });

      const newJobs = await Promise.all(jobPromises);
      const validNewJobs = newJobs.filter((j): j is Job => j !== null);
      
      if (validNewJobs.length > 0) {
        setJobs(prev => [...prev, ...validNewJobs]);
      }
    } catch (err) {
      setUploadError("Failed to process documents");
      console.error(err);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleJobberSync = async () => {
    setIsJobberSyncing(true);
    try {
      const dateStr = formatLocalDate(currentDate);
      const newJobsFromJobber = await fetchJobberData(dateStr);
      
      setJobs(prev => {
        // Build a set of existing keys for same-day duplication check using all 5 required fields
        const existingOnDayKeys = new Set(
          prev.filter(j => j.date === dateStr).map(j => 
            `${j.name}|${j.address}|${j.jobType || ''}|${j.salesman || ''}|${j.labor || ''}`
          )
        );
        
        const filteredAndSynced = newJobsFromJobber
          .filter(j => {
            const key = `${j.name}|${j.address}|${j.jobType || ''}|${j.salesman || ''}|${j.labor || ''}`;
            return !existingOnDayKeys.has(key);
          })
          .map(j => {
            // Project identity for syncing state across days remains Name + Address
            const identical = prev.find(p => p.name === j.name && p.address === j.address);
            if (identical) {
              return {
                ...j,
                materialsVerified: identical.materialsVerified,
                descriptionVerified: identical.descriptionVerified,
                salespersonVerified: identical.salespersonVerified,
                jobDescription: identical.jobDescription,
                extraInstructions: identical.extraInstructions,
                descriptionPhotoUrls: identical.descriptionPhotoUrls,
                materials: identical.materials,
                materialsPhotoUrls: identical.materialsPhotoUrls,
                vendorReports: identical.vendorReports,
                salespersonNotes: identical.salespersonNotes,
                salespersonPhotoUrls: identical.salespersonPhotoUrls
              };
            }
            return j;
          });

        return [...prev, ...filteredAndSynced];
      });
    } catch (err) {
      console.error("Jobber sync failed:", err);
    } finally {
      setIsJobberSyncing(false);
    }
  };

  if (!user) return <Login onLogin={handleLogin} language={language} onLanguageChange={setLanguage} />;

  const visibleJobs = jobs;
  const activeJob = jobs.find(j => j.id === activeJobId);

  const ToggleItem = ({ label, enabled, onToggle }: { label: string, enabled: boolean, onToggle: () => void }) => (
    <div 
      className={`flex items-center justify-between py-2 px-3 rounded-xl mb-1 last:mb-0 border transition-all ${
        enabled 
          ? 'bg-green-50 border-green-100 shadow-xs' 
          : 'bg-gray-100 border-gray-200'
      }`}
    >
      <span className={`text-[10px] font-black uppercase tracking-wide ${enabled ? 'text-green-700' : 'text-gray-400'}`}>
        {label}
      </span>
      <button onClick={onToggle} className="transition-all active:scale-90">
        {enabled ? (
          <ToggleRight className="text-green-600" size={24} strokeWidth={2.5} />
        ) : (
          <ToggleLeft className="text-gray-300" size={24} strokeWidth={2.5} />
        )}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FDFCFB] text-gray-900 pb-12 selection:bg-[#C62828] selection:text-white">
      {isSettingsOpen && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6 animate-in fade-in duration-200" onClick={() => setIsSettingsOpen(false)}>
          <div className="w-full max-w-[320px] bg-white rounded-[2.5rem] p-6 shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-gray-900">Preferences</h2>
              <button onClick={() => setIsSettingsOpen(false)} className="p-2 text-gray-300 hover:text-gray-600 transition-colors">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-6">
              <div>
                <div className="flex items-center gap-2 mb-2.5 px-1">
                  <Bell size={12} className="text-[#C62828]" />
                  <h3 className="text-[9px] font-black uppercase tracking-[0.2em] text-gray-400">Push Notifications</h3>
                </div>
                <div className="border border-gray-100 rounded-2xl p-1.5 bg-gray-50/30">
                  <div className="space-y-0.5">
                    <ToggleItem 
                      label="Materials Verified" 
                      enabled={notificationSettings.materialsVerified} 
                      onToggle={() => setNotificationSettings(prev => ({ ...prev, materialsVerified: !prev.materialsVerified }))} 
                    />
                    <ToggleItem 
                      label="Salesperson 'Yes'" 
                      enabled={notificationSettings.salespersonIssue} 
                      onToggle={() => setNotificationSettings(prev => ({ ...prev, salespersonIssue: !prev.salespersonIssue }))} 
                    />
                    <ToggleItem 
                      label="Job Completed" 
                      enabled={notificationSettings.jobCompleted} 
                      onToggle={() => setNotificationSettings(prev => ({ ...prev, jobCompleted: !prev.jobCompleted }))} 
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-10 text-center">
              <p className="text-[7px] text-gray-300 font-bold uppercase tracking-[0.4em]">Build v1.2.6</p>
            </div>
          </div>
        </div>
      )}

      <header className="bg-white border-b border-gray-100 sticky top-0 z-30 px-4 py-4 flex justify-between items-center shadow-sm">
        <div className="flex flex-col">
          <h1 className="text-xl font-black tracking-tighter text-[#C62828] leading-none">YEP</h1>
          <p className="text-[10px] font-black text-black uppercase leading-none mt-1 tracking-wider">materials</p>
        </div>
        <div className="flex items-center gap-2">
          <LanguageToggle language={language} onLanguageChange={setLanguage} />
          <button 
            onClick={() => setIsSettingsOpen(true)}
            className="p-2 bg-gray-50 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition-all active:scale-90"
          >
            <Settings size={18} />
          </button>
          <div className="flex items-center gap-3 ml-2">
            <div className="text-right hidden xs:block">
              <p className="text-xs font-black text-gray-900 leading-none">{user.name}</p>
              <p className="text-[9px] text-[#C62828] uppercase font-black tracking-widest mt-1">{user.role.replace('_', ' ')}</p>
            </div>
            <button onClick={handleLogout} className="p-2.5 bg-gray-50 hover:bg-red-50 hover:text-[#C62828] rounded-2xl text-gray-400 transition-all duration-300">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-sm mx-auto px-4 mt-4">
        {activeJobId && activeJob ? (
          <WorkerJobView 
            job={activeJob} 
            onBack={() => setActiveJobId(null)} 
            onUpdate={(updates) => updateJob(activeJob.id, updates)}
            onDelete={() => deleteJob(activeJob.id)}
            userRole={user.role}
            language={language}
            notificationSettings={notificationSettings}
          />
        ) : (
          <div className="space-y-6">
            <div className="px-1 space-y-4">
              <h2 className="text-xl font-black text-gray-900 tracking-tight">
                {currentDate.toLocaleDateString(language === 'en' ? 'en-US' : 'es-ES', { month: 'long', year: 'numeric' })}
              </h2>
              <div className="flex items-center justify-between">
                <div className="flex bg-gray-100 p-1 rounded-xl w-fit">
                  <button onClick={() => { setViewMode('day'); setSelectedDate(formatLocalDate(currentDate)); }} className={`px-4 py-2 text-[9px] font-black uppercase rounded-lg transition-all tracking-wider ${viewMode === 'day' ? 'bg-white text-[#C62828] shadow-sm' : 'text-gray-400'}`}>{t.today}</button>
                  <button onClick={() => setViewMode('week')} className={`px-4 py-2 text-[9px] font-black uppercase rounded-lg transition-all tracking-wider ${viewMode === 'week' ? 'bg-white text-[#C62828] shadow-sm' : 'text-gray-400'}`}>{t.week}</button>
                  <button onClick={() => setViewMode('month')} className={`px-4 py-2 text-[9px] font-black uppercase rounded-lg transition-all tracking-wider ${viewMode === 'month' ? 'bg-white text-[#C62828] shadow-sm' : 'text-gray-400'}`}>{t.month}</button>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => moveDate(-1)} className="p-2 bg-white border border-gray-100 shadow-sm rounded-xl text-gray-600 transition-colors"><ChevronLeft size={16} /></button>
                  <button onClick={() => moveDate(1)} className="p-2 bg-white border border-gray-100 shadow-sm rounded-xl text-gray-600 transition-colors"><ChevronRight size={16} /></button>
                </div>
              </div>
            </div>
            <Calendar 
              currentDate={currentDate} jobs={jobs} onJobClick={setActiveJobId} onUpdateJob={updateJob} onDeleteJob={deleteJob} viewMode={viewMode} onViewModeChange={setViewMode} language={language} userRole={user.role}
              onUploadJob={(user.role === 'admin') ? (files) => handleJobUpload(files) : undefined}
              onJobberSync={(user.role === 'admin' || user.role === 'crew_chief') ? handleJobberSync : undefined}
              isProcessing={isProcessing || isJobberSyncing} uploadError={uploadError}
              onDayClick={(dateStr) => { const [year, month, day] = dateStr.split('-').map(Number); const localDate = new Date(year, month - 1, day); setCurrentDate(localDate); setViewMode('day'); setSelectedDate(dateStr); }}
            />
            {(user.role === 'admin' || user.role === 'crew_chief') && selectedDate && viewMode === 'day' && (
              <div className="animate-in slide-in-from-bottom-4 duration-300">
                <AdminJobView 
                  onUpdateJob={updateJob} 
                  onDeleteJob={deleteJob} 
                  jobs={jobs.filter(j => j.date === selectedDate)} 
                  allJobs={jobs} 
                  language={language} 
                  onUnverifiedClick={handleUnverifiedClick} 
                  userRole={user.role}
                />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};

export default App;

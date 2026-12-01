import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen, BriefcaseBusiness, CalendarDays, Check, ChevronRight, ClipboardList, Copy,
  FileText, Handshake, Home, LogOut, Menu, Mic, Plus, Search, Share2, Users,
  Wallet, Bell, UserRound, X, Clock3, MapPin, CheckCircle2, AlertCircle,
  Download, Eye, Pencil, HardHat, Square, Volume2, Pause, Play
} from "lucide-react";
import type { DiaryEntry, EntryType, Role, WorkOpportunity } from "./types";
import { apiRequest } from "./api";

type Page = "Home" | "My Diary" | "Add Entry" | "Shared Records" | "Payments" | "Agreements" | "Work History" | "Find Work" | "Workers" | "Find Workers" | "Connections" | "Profile";
type Account = {
  name: string;
  email: string;
  password: string;
  role: Role;
  phone: string;
  skill: string;
  area: string;
  language: string;
  companyName?: string;
  workSites?: string;
  workerTypes?: string;
  availableForWork?: boolean;
};
type DemoWorkerProfile = {
  worker_id: string;
  name: string;
  preferred_language: string;
  created_at: string;
  skill: string;
  preferred_area: string;
  availability: string;
  available_for_work: boolean;
  discoverable: boolean;
};
type WorkerConnectionProfile = Pick<DemoWorkerProfile, "worker_id" | "name" | "preferred_language" | "created_at">;
type DiscoverableWorker = {
  worker_id: string;
  skill: string;
  preferred_area: string;
  preferred_language: string;
  availability: string;
  available_for_work: boolean;
  connection_status: "pending" | "accepted" | null;
};
type WorkerConnectionRequest = {
  id: number;
  worker_id: string;
  contractor_id: string;
  status: "pending" | "accepted";
  requested_at: string;
  responded_at: string | null;
};
type ConnectedDemoWorker = {
  name: string;
  preferred_language: string;
  connected_at: string;
};
type ContractorConnectionRequestReceipt = {
  id: number;
  contractor_id: string;
  status: "pending" | "accepted";
  requested_at: string;
  responded_at: string | null;
};
type BackendEntry = {
  id: number;
  date: string | null;
  type: string;
  recognized_text: string;
  site_name: string | null;
  hours: number | null;
  amount: number | null;
  expected_amount: number | null;
  responses?: ContractorResponse[];
  share?: {
    contractor_id: string;
    shared_at: string;
  };
};
type ContractorResponse = {
  id: number;
  response_type: "acknowledge" | "suggest_correction" | "disagree";
  suggested_values: Record<string, unknown>;
  response_timestamp: string;
};
type SharedBackendEntry = BackendEntry & {
  share: {
    contractor_id: string;
    shared_at: string;
  };
  responses: ContractorResponse[];
};
type AgreementPayBasis = "daily" | "hourly" | "task";
type WorkAgreement = {
  id: number;
  worker_id: string;
  work_description: string;
  pay_basis: AgreementPayBasis;
  pay_amount: number;
  expected_hours: number | null;
  overtime_terms: string | null;
  payment_frequency: string;
  work_site: string;
  agreement_date: string;
  created_at: string;
  share: { contractor_id: string; shared_at: string } | null;
  responses: ContractorResponse[];
  status: "draft" | "shared";
};
type EntryPreview = { recognizedText: string };
const DEMO_WORKER_ID_PATTERN = /^demo-worker-[a-f0-9]{12}$/;
const DEMO_WORKER_ID_HELP = "Use the generated Worker ID shown in your profile (demo-worker- followed by 12 lowercase hexadecimal characters). Contractors can request by this ID from Find Workers.";
const WORKER_EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const today = () => new Date().toISOString().slice(0, 10);
function load<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function money(value: number) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value); }
function formatDate(value: string) { return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); }
function mapBackendEntries(entries: BackendEntry[], role: Role): DiaryEntry[] {
  const typeMap: Record<string, EntryType> = {
    work_hours: "Work",
    overtime: "Overtime",
    advance: "Advance",
    payment: "Payment",
  };

  return entries.slice().reverse().map(entry => ({
    id: `API-${entry.id}`,
    date: entry.date || "",
    type: typeMap[entry.type] ?? "Work",
    title: entry.recognized_text,
    hours: entry.hours ?? undefined,
    amount: entry.amount ?? undefined,
    expectedAmount: entry.type === "work_hours" ? entry.expected_amount ?? undefined : undefined,
    site: entry.site_name || "Not specified",
    notes: "",
    ownerRole: role,
    shareStatus: role === "worker"
      ? "Private"
      : entry.responses?.[entry.responses.length - 1]?.response_type === "acknowledge"
        ? "Acknowledged"
        : entry.responses?.[entry.responses.length - 1]?.response_type === "disagree"
          ? "Disputed"
          : "Pending",
  }));
}
async function fetchWorkerEntries(): Promise<BackendEntry[]> {
  const response = await apiRequest<{ entries: BackendEntry[] }>(
    "/api/workers/worker-demo/entries"
  );
  return response.entries;
}
async function fetchSharedEntries(): Promise<SharedBackendEntry[]> {
  const response = await apiRequest<{ entries: SharedBackendEntry[] }>(
    "/api/contractors/contractor-demo/entries"
  );
  return response.entries;
}
async function fetchAgreements(role: Role): Promise<WorkAgreement[]> {
  const path = role === "worker"
    ? "/api/workers/worker-demo/agreements"
    : "/api/contractors/contractor-demo/agreements";
  const response = await apiRequest<{ agreements: WorkAgreement[] }>(path);
  return response.agreements;
}
async function registerDemoWorkerAccount(account: Account): Promise<DemoWorkerProfile> {
  const response = await apiRequest<{ worker: DemoWorkerProfile }>("/api/demo/workers", {
    method: "POST",
    body: JSON.stringify({
      email: account.email,
      name: account.name,
      preferred_language: account.language || "Hindi",
    }),
  });
  return response.worker;
}
function workerAccountSyncKey(account: Account) {
  return JSON.stringify([account.email.toLowerCase(), account.name, account.language || "Hindi"]);
}
function responseLabel(type: ContractorResponse["response_type"]) {
  return {
    acknowledge: "Acknowledged",
    suggest_correction: "Correction suggested",
    disagree: "Disagreed",
  }[type];
}
function formatTimestamp(value: string) {
  return new Date(value).toLocaleString("en-IN");
}
const workerMenu: { label: Page; icon: typeof Home }[] = [
  { label: "Home", icon: Home }, { label: "My Diary", icon: BookOpen }, { label: "Shared Records", icon: Share2 },
  { label: "Payments", icon: Wallet }, { label: "Find Work", icon: BriefcaseBusiness }, { label: "Work History", icon: ClipboardList },
  { label: "Agreements", icon: Handshake }, { label: "Connections", icon: Users }, { label: "Profile", icon: UserRound }
];
const contractorMenu: { label: Page; icon: typeof Home }[] = [
  { label: "Home", icon: Home }, { label: "Workers", icon: Users },
  { label: "Shared Records", icon: Share2 }, { label: "Find Workers", icon: Search },
  { label: "Agreements", icon: Handshake }, { label: "Profile", icon: UserRound }
];

export default function App() {
  const [session, setSession] = useState<Account | null>(() => load("ks-session", null));
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authRole, setAuthRole] = useState<Role>("worker");
  const [authError, setAuthError] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [page, setPage] = useState<Page>("Home");
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(Boolean(session?.email));
  const [entriesError, setEntriesError] = useState("");
  const [sharedEntries, setSharedEntries] = useState<SharedBackendEntry[]>([]);
  const [shareableEntries, setShareableEntries] = useState<DiaryEntry[]>([]);
  const [sharedEntriesLoading, setSharedEntriesLoading] = useState(false);
  const [sharedEntriesError, setSharedEntriesError] = useState("");
  const [sharedRecordsRefreshToken, setSharedRecordsRefreshToken] = useState(0);
  const [sharedEntryActionId, setSharedEntryActionId] = useState<number | null>(null);
  const [sharedEntrySuggestions, setSharedEntrySuggestions] = useState<Record<number, string>>({});
  const [sharingEntry, setSharingEntry] = useState(false);
  const [agreements, setAgreements] = useState<WorkAgreement[]>([]);
  const [agreementsLoading, setAgreementsLoading] = useState(false);
  const [agreementsError, setAgreementsError] = useState("");
  const [agreementRefreshToken, setAgreementRefreshToken] = useState(0);
  const [agreementDescription, setAgreementDescription] = useState("");
  const [agreementPayBasis, setAgreementPayBasis] = useState<AgreementPayBasis | "">("");
  const [agreementPayAmount, setAgreementPayAmount] = useState("");
  const [agreementExpectedHours, setAgreementExpectedHours] = useState("");
  const [agreementOvertimeTerms, setAgreementOvertimeTerms] = useState("");
  const [agreementPaymentFrequency, setAgreementPaymentFrequency] = useState("");
  const [agreementWorkSite, setAgreementWorkSite] = useState("");
  const [agreementDate, setAgreementDate] = useState(today());
  const [agreementSaving, setAgreementSaving] = useState(false);
  const [agreementActionId, setAgreementActionId] = useState<number | null>(null);
  const [agreementSuggestions, setAgreementSuggestions] = useState<Record<number, string>>({});
  const [demoProfileName, setDemoProfileName] = useState("");
  const [demoProfileLanguage, setDemoProfileLanguage] = useState("Hindi");
  const [workerProfileId, setWorkerProfileId] = useState("");
  const [loadedWorkerProfile, setLoadedWorkerProfile] = useState<DemoWorkerProfile | null>(null);
  const [workerConnectionRequests, setWorkerConnectionRequests] = useState<WorkerConnectionRequest[]>([]);
  const [workerConnectionLoading, setWorkerConnectionLoading] = useState(false);
  const [workerProfileSaving, setWorkerProfileSaving] = useState(false);
  const [workerProfileSyncing, setWorkerProfileSyncing] = useState(false);
  const [workerConnectionActionId, setWorkerConnectionActionId] = useState<number | null>(null);
  const [workerConnectionsError, setWorkerConnectionsError] = useState("");
  const [discoverySkill, setDiscoverySkill] = useState("");
  const [discoveryArea, setDiscoveryArea] = useState("");
  const [discoveryLanguage, setDiscoveryLanguage] = useState("Hindi");
  const [discoveryAvailability, setDiscoveryAvailability] = useState("");
  const [workerDiscoverable, setWorkerDiscoverable] = useState(false);
  const [availableForWork, setAvailableForWork] = useState(false);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityMessage, setAvailabilityMessage] = useState("");
  const [discoverableWorkers, setDiscoverableWorkers] = useState<DiscoverableWorker[]>([]);
  const [discoverableWorkersLoading, setDiscoverableWorkersLoading] = useState(false);
  const [discoverableWorkersError, setDiscoverableWorkersError] = useState("");
  const [workerSkillFilter, setWorkerSkillFilter] = useState("");
  const [workerAreaFilter, setWorkerAreaFilter] = useState("");
  const [discoveryRequestId, setDiscoveryRequestId] = useState("");
  const [discoveryRequestError, setDiscoveryRequestError] = useState("");
  const [discoveryRequestMessage, setDiscoveryRequestMessage] = useState("");
  const [contractorWorkerEmail, setContractorWorkerEmail] = useState("");
  const [contractorRequestSaving, setContractorRequestSaving] = useState(false);
  const [contractorRequestMessage, setContractorRequestMessage] = useState("");
  const [contractorRequestError, setContractorRequestError] = useState("");
  const [connectedWorkers, setConnectedWorkers] = useState<ConnectedDemoWorker[]>([]);
  const [connectedWorkersLoading, setConnectedWorkersLoading] = useState(false);
  const [connectedWorkersError, setConnectedWorkersError] = useState("");
  const [connectedWorkersRefreshToken, setConnectedWorkersRefreshToken] = useState(0);
  const [opportunities, setOpportunities] = useState<WorkOpportunity[]>(() => session?.email ? load(`ks-opportunities-${session.email.toLowerCase()}`, []) : []);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<DiaryEntry | null>(null);
  const [entryType, setEntryType] = useState<EntryType>("Work");
  const [entryDate, setEntryDate] = useState(today());
  const [entryTitle, setEntryTitle] = useState("");
  const [entryHours, setEntryHours] = useState("");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryExpectedAmount, setEntryExpectedAmount] = useState("");
  const [entrySite, setEntrySite] = useState("");
  const [entryNotes, setEntryNotes] = useState("");
  const [searchText, setSearchText] = useState("");
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileLanguage, setProfileLanguage] = useState("Hindi");
  const [profileCompanyName, setProfileCompanyName] = useState("");
  const [profileWorkSites, setProfileWorkSites] = useState("");
  const [profileWorkerTypes, setProfileWorkerTypes] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState("hi-IN");
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingTimerRef = useRef<number | null>(null);
  const [voiceText, setVoiceText] = useState("");
  const [entryPreview, setEntryPreview] = useState<EntryPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewMessage, setPreviewMessage] = useState("");
  const [voiceMessage, setVoiceMessage] = useState("Choose a language, then start recording.");
  const [audioUrl, setAudioUrl] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const workerProfileSyncKeyRef = useRef("");

  const userKey = session?.email.toLowerCase() ?? "";
  const role = session?.role ?? "worker";
  const menu = role === "worker" ? workerMenu : contractorMenu;
  const visibleEntries = useMemo(() => entries.filter(e => e.ownerRole === role), [entries, role]);
  const filteredEntries = visibleEntries.filter(e => `${e.title} ${e.type} ${e.site} ${e.notes}`.toLowerCase().includes(searchText.toLowerCase()));
  const filteredDiscoverableWorkers = discoverableWorkers.filter(worker =>
    worker.skill.toLowerCase().includes(workerSkillFilter.trim().toLowerCase())
    && worker.preferred_area.toLowerCase().includes(workerAreaFilter.trim().toLowerCase())
  );
  const paymentTotals = useMemo(() => {
    if (role !== "worker") {
      return { advances: 0, paymentsReceived: 0, workHours: 0, overtimeHours: 0, expectedPay: 0 };
    }

    return entries.reduce((totals, entry) => {
      if (entry.type === "Advance") totals.advances += entry.amount ?? 0;
      if (entry.type === "Payment") totals.paymentsReceived += entry.amount ?? 0;
      if (entry.type === "Work") {
        totals.workHours += entry.hours ?? 0;
        totals.expectedPay += entry.expectedAmount ?? 0;
      }
      if (entry.type === "Overtime") totals.overtimeHours += entry.hours ?? 0;
      return totals;
    }, { advances: 0, paymentsReceived: 0, workHours: 0, overtimeHours: 0, expectedPay: 0 });
  }, [entries, role]);
  const paymentEntries = visibleEntries.filter(entry => entry.type === "Advance" || entry.type === "Payment");

  useEffect(() => { if (session) localStorage.setItem("ks-session", JSON.stringify(session)); else localStorage.removeItem("ks-session"); }, [session]);

  useEffect(() => {
    if (!session || session.role !== "worker") return;
    const workerAccount = session;
    const syncKey = workerAccountSyncKey(workerAccount);
    if (workerProfileSyncKeyRef.current === syncKey) return;

    let cancelled = false;
    setWorkerProfileId("");
    setLoadedWorkerProfile(null);
    setWorkerConnectionRequests([]);
    setDiscoverySkill("");
    setDiscoveryArea("");
    setDiscoveryLanguage(workerAccount.language || "Hindi");
    setDiscoveryAvailability("");
    setAvailableForWork(false);
    setWorkerDiscoverable(false);
    setWorkerProfileSyncing(true);
    setWorkerConnectionsError("");
    setDemoProfileName(workerAccount.name);
    setDemoProfileLanguage(workerAccount.language || "Hindi");

    async function syncWorkerAccount() {
      try {
        const profile = await registerDemoWorkerAccount(workerAccount);
        if (cancelled) return;
        workerProfileSyncKeyRef.current = syncKey;
        setWorkerProfileId(profile.worker_id);
        setLoadedWorkerProfile(profile);
        setDiscoverySkill(profile.skill);
        setDiscoveryArea(profile.preferred_area);
        setDiscoveryLanguage(profile.preferred_language);
        setDiscoveryAvailability(profile.availability);
        setAvailableForWork(profile.available_for_work);
        setWorkerDiscoverable(profile.discoverable);
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "The backend request failed.";
        setWorkerConnectionsError(`Could not register this worker account with the backend: ${message}`);
        showNotice("Worker account registration did not reach the backend. Connection requests will not find this email until registration succeeds.");
      } finally {
        if (!cancelled) setWorkerProfileSyncing(false);
      }
    }

    syncWorkerAccount();

    return () => {
      cancelled = true;
    };
  }, [session?.email, session?.language, session?.name, session?.role]);
  
  useEffect(() => {
    if (!userKey) return;

    let cancelled = false;

    setOpportunities(load(`ks-opportunities-${userKey}`, []));
    setEntries([]);
    setEntriesLoading(true);
    setEntriesError("");

    setProfileName(session?.name ?? "");
    setProfilePhone(session?.phone ?? "");
    setProfileLanguage(session?.language ?? "Hindi");
    setProfileCompanyName(session?.companyName ?? "");
    setProfileWorkSites(session?.workSites ?? "");
    setProfileWorkerTypes(session?.workerTypes ?? "");
    setAvailableForWork(session?.availableForWork ?? false);

    async function loadBackendEntries() {
      try {
        const backendEntries = role === "worker"
          ? await fetchWorkerEntries()
          : await fetchSharedEntries();

        if (cancelled) return;

        setEntries(mapBackendEntries(backendEntries, role));
      } catch (error) {
        if (cancelled) return;

        setEntries([]);
        setEntriesError(error instanceof Error ? error.message : "The backend request failed.");
        showNotice("Could not load diary or payment data from the backend.");
      } finally {
        if (!cancelled) setEntriesLoading(false);
      }
    }

    loadBackendEntries();

    return () => {
      cancelled = true;
    };
  }, [userKey, role]);

  useEffect(() => {
    if (!userKey || page !== "Shared Records") return;

    let cancelled = false;
    setSharedEntries([]);
    setShareableEntries([]);
    setSharedEntriesLoading(true);
    setSharedEntriesError("");

    async function loadSharedEntries() {
      try {
        const workerEntriesRequest: Promise<BackendEntry[]> = role === "worker"
          ? fetchWorkerEntries()
          : Promise.resolve([]);
        const [shared, workerEntries] = await Promise.all([
          fetchSharedEntries(),
          workerEntriesRequest,
        ]);
        if (cancelled) return;

        const sharedEntryIds = new Set(shared.map(entry => entry.id));
        setSharedEntries(shared);
        setShareableEntries(
          role === "worker"
            ? mapBackendEntries(
                workerEntries.filter(entry => !sharedEntryIds.has(entry.id)),
                "worker"
              )
            : []
        );
      } catch (error) {
        if (cancelled) return;
        setSharedEntries([]);
        setShareableEntries([]);
        setSharedEntriesError(error instanceof Error ? error.message : "The backend request failed.");
      } finally {
        if (!cancelled) setSharedEntriesLoading(false);
      }
    }

    loadSharedEntries();

    return () => {
      cancelled = true;
    };
  }, [page, role, sharedRecordsRefreshToken, userKey]);

  useEffect(() => {
    if (!userKey || page !== "Agreements") return;

    let cancelled = false;
    setAgreements([]);
    setAgreementsLoading(true);
    setAgreementsError("");

    async function loadAgreements() {
      try {
        const records = await fetchAgreements(role);
        if (!cancelled) setAgreements(records);
      } catch (error) {
        if (cancelled) return;
        setAgreements([]);
        setAgreementsError(error instanceof Error ? error.message : "The backend request failed.");
      } finally {
        if (!cancelled) setAgreementsLoading(false);
      }
    }

    loadAgreements();

    return () => {
      cancelled = true;
    };
  }, [agreementRefreshToken, page, role, userKey]);

  useEffect(() => {
    if (!userKey || page !== "Workers" || role !== "contractor") return;

    let cancelled = false;
    setConnectedWorkers([]);
    setConnectedWorkersLoading(true);
    setConnectedWorkersError("");

    async function loadConnectedWorkers() {
      try {
        const response = await apiRequest<{ workers: ConnectedDemoWorker[] }>(
          "/api/contractors/contractor-demo/workers"
        );
        if (!cancelled) setConnectedWorkers(response.workers);
      } catch (error) {
        if (cancelled) return;
        setConnectedWorkers([]);
        setConnectedWorkersError(
          error instanceof Error ? error.message : "The backend request failed."
        );
      } finally {
        if (!cancelled) setConnectedWorkersLoading(false);
      }
    }

    loadConnectedWorkers();

    return () => {
      cancelled = true;
    };
  }, [connectedWorkersRefreshToken, page, role, userKey]);

  useEffect(() => {
    if (!userKey || page !== "Find Workers" || role !== "contractor") return;

    let cancelled = false;
    setDiscoverableWorkers([]);
    setDiscoverableWorkersLoading(true);
    setDiscoverableWorkersError("");
    setDiscoveryRequestError("");
    setDiscoveryRequestMessage("");

    async function loadDiscoverableWorkers() {
      try {
        const response = await apiRequest<{ workers: DiscoverableWorker[] }>(
          "/api/contractors/contractor-demo/discoverable-workers"
        );
        if (!cancelled) setDiscoverableWorkers(response.workers);
      } catch (error) {
        if (cancelled) return;
        setDiscoverableWorkers([]);
        setDiscoverableWorkersError(
          error instanceof Error ? error.message : "The backend request failed."
        );
      } finally {
        if (!cancelled) setDiscoverableWorkersLoading(false);
      }
    }

    loadDiscoverableWorkers();

    return () => {
      cancelled = true;
    };
  }, [page, role, userKey]);

  useEffect(() => { if (userKey) localStorage.setItem(`ks-opportunities-${userKey}`, JSON.stringify(opportunities)); }, [opportunities, userKey]);
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  function showNotice(message: string) { setNotice(message); window.setTimeout(() => setNotice(""), 3500); }
  async function authenticate() {
    setAuthError("");
    const email = authEmail.trim().toLowerCase();
    if (!email || !authPassword) { setAuthError("Enter your email and password to continue."); return; }
    const accounts = load<Account[]>("ks-accounts", []);
    let account: Account;
    if (authMode === "signup") {
      if (!authName.trim()) { setAuthError("Please enter your name."); return; }
      if (authPassword.length < 6) { setAuthError("Use a password with at least 6 characters."); return; }
      if (accounts.some(a => a.email.toLowerCase() === email)) { setAuthError("An account with this email already exists. Please log in."); return; }
      account = { name: authName.trim(), email, password: authPassword, role: authRole, phone: "", skill: "", area: "", language: "Hindi" };
    } else {
      const existingAccount = accounts.find(a => a.email.toLowerCase() === email && a.password === authPassword);
      if (!existingAccount) { setAuthError("Account not found or password is incorrect. Create an account if this is your first visit."); return; }
      account = existingAccount;
    }

    if (account.role === "worker") {
      setAuthSubmitting(true);
      try {
        const worker = await registerDemoWorkerAccount(account);
        workerProfileSyncKeyRef.current = workerAccountSyncKey(account);
        setWorkerProfileId(worker.worker_id);
        setLoadedWorkerProfile(worker);
        setDiscoverySkill(worker.skill);
        setDiscoveryArea(worker.preferred_area);
        setDiscoveryLanguage(worker.preferred_language);
        setDiscoveryAvailability(worker.availability);
        setAvailableForWork(worker.available_for_work);
        setWorkerDiscoverable(worker.discoverable);
        setDemoProfileName(account.name);
        setDemoProfileLanguage(account.language || "Hindi");
      } catch (error) {
        setAuthError(
          error instanceof Error
            ? `Could not register this worker account with the backend: ${error.message}`
            : "Could not register this worker account with the backend."
        );
        setAuthSubmitting(false);
        return;
      }
      setAuthSubmitting(false);
    }

    if (authMode === "signup") {
      localStorage.setItem("ks-accounts", JSON.stringify([...accounts, account]));
    }
    setSession(account);
    setPage("Home");
  }
  function logout() { stopRecording(); setSession(null); setPage("Home"); setAuthMode("login"); setAuthPassword(""); setSelectedEntry(null); }
  
  async function saveEntry() {
    if (role !== "worker") {
      showNotice("Workers record their own hours and payments. Here you can review entries they choose to share.");
      return;
    }

    if (!entryPreview || entryPreview.recognizedText !== voiceText.trim()) {
      showNotice("Preview the recognized sentence before confirming your entry.");
      return;
    }

    const backendType = {
      Work: "work_hours",
      Overtime: "overtime",
      Advance: "advance",
      Payment: "payment",
    }[entryType];

    const hours =
      entryType === "Work" || entryType === "Overtime"
        ? Number(entryHours)
        : null;

    const amount =
      entryType === "Advance" || entryType === "Payment"
        ? Number(entryAmount)
        : null;
    const expectedAmount =
      entryType === "Work" && entryExpectedAmount.trim()
        ? Number(entryExpectedAmount)
        : null;

    if (
      (hours !== null && (!Number.isFinite(hours) || hours <= 0)) ||
      (amount !== null && (!Number.isFinite(amount) || amount <= 0)) ||
      (expectedAmount !== null && (!Number.isFinite(expectedAmount) || expectedAmount < 0))
    ) {
      showNotice(
        expectedAmount !== null && (!Number.isFinite(expectedAmount) || expectedAmount < 0)
          ? "Please enter a valid non-negative expected pay amount."
          : entryType === "Work" || entryType === "Overtime"
            ? "Please enter valid positive hours."
            : "Please enter a valid positive amount."
      );
      return;
    }

    try {
      await apiRequest<BackendEntry>("/api/entries", {
        method: "POST",
        body: JSON.stringify({
          confirmed: true,
          type: backendType,
          recognized_text: entryPreview.recognizedText,
          date: entryDate,
          site_name: entrySite.trim() || null,
          hours,
          amount,
          ...(expectedAmount !== null ? { expected_amount: expectedAmount } : {}),
          visibility: "private",
        }),
      });
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not save entry: ${error.message}`
          : "Could not save entry. Please try again."
      );
      return;
    }

    setEntriesLoading(true);
    setEntriesError("");
    try {
      const backendEntries = await fetchWorkerEntries();
      setEntries(mapBackendEntries(backendEntries, role));
    } catch (error) {
      setEntries([]);
      setEntriesError(error instanceof Error ? error.message : "The backend request failed.");
      showNotice(
        error instanceof Error
          ? `Entry saved, but the diary could not be refreshed: ${error.message}`
          : "Entry saved, but the diary could not be refreshed. Please try again."
      );
      return;
    } finally {
      setEntriesLoading(false);
    }

    setEntryTitle("");
    setEntryHours("");
    setEntryAmount("");
    setEntryExpectedAmount("");
    setEntrySite("");
    setEntryNotes("");
    setVoiceText("");
    setEntryPreview(null);
    setPreviewMessage("");

    setPage("My Diary");
    showNotice("Your entry has been saved to the KaamSaathi backend.");
  }

  async function shareEntry(entryToShare: DiaryEntry | null = selectedEntry) {
    if (!entryToShare) return;
    if (role !== "worker") {
      showNotice("Only the worker can share this entry.");
      return;
    }

    const idMatch = /^API-(\d+)$/.exec(entryToShare.id);
    if (!idMatch) {
      showNotice("This entry does not have a valid backend ID and cannot be shared.");
      return;
    }

    setSharingEntry(true);
    try {
      await apiRequest<{ share: { id: number; entry_id: number } }>(
        `/api/workers/worker-demo/entries/${idMatch[1]}/shares`,
        {
          method: "POST",
          body: JSON.stringify({ contractor_id: "contractor-demo" }),
        }
      );
      const title = entryToShare.title;
      setSelectedEntry(null);
      setPage("Shared Records");
      setSharedRecordsRefreshToken(token => token + 1);
      showNotice(`Shared "${title}" with contractor-demo.`);
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not share entry: ${error.message}`
          : "Could not share entry. Please try again."
      );
    } finally {
      setSharingEntry(false);
    }
  }
  async function respondToSharedEntry(
    entryId: number,
    responseType: ContractorResponse["response_type"]
  ) {
    if (role !== "contractor") {
      showNotice("Only the contractor can respond to a shared entry.");
      return;
    }

    const suggestion = sharedEntrySuggestions[entryId]?.trim() ?? "";
    if (responseType === "suggest_correction" && !suggestion) {
      showNotice("Enter a suggested correction for this entry.");
      return;
    }

    setSharedEntryActionId(entryId);
    try {
      await apiRequest<{ response: ContractorResponse }>(
        `/api/contractors/contractor-demo/entries/${entryId}/responses`,
        {
          method: "POST",
          body: JSON.stringify({
            response_type: responseType,
            suggested_values: responseType === "suggest_correction" ? { note: suggestion } : {},
          }),
        }
      );
      setSharedEntrySuggestions(current => ({ ...current, [entryId]: "" }));
      setSharedRecordsRefreshToken(token => token + 1);
      showNotice("Response recorded for this diary entry.");
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not save response for this entry: ${error.message}`
          : "Could not save response for this entry. Please try again."
      );
    } finally {
      setSharedEntryActionId(null);
    }
  }
  async function saveAgreementDraft() {
    const payAmount = Number(agreementPayAmount);
    const expectedHours = agreementExpectedHours.trim()
      ? Number(agreementExpectedHours)
      : null;

    if (
      !agreementDescription.trim() ||
      !agreementPayBasis ||
      !agreementPaymentFrequency.trim() ||
      !agreementWorkSite.trim() ||
      !agreementDate
    ) {
      showNotice("Enter the work description, pay basis, payment frequency, work site, and date.");
      return;
    }
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      showNotice("Enter the pay amount agreed with the worker.");
      return;
    }
    if (expectedHours !== null && (!Number.isFinite(expectedHours) || expectedHours <= 0)) {
      showNotice("Expected hours must be a positive number, or left blank.");
      return;
    }

    setAgreementSaving(true);
    try {
      await apiRequest<WorkAgreement>("/api/workers/worker-demo/agreements", {
        method: "POST",
        body: JSON.stringify({
          work_description: agreementDescription.trim(),
          pay_basis: agreementPayBasis,
          pay_amount: payAmount,
          expected_hours: expectedHours,
          overtime_terms: agreementOvertimeTerms.trim() || null,
          payment_frequency: agreementPaymentFrequency.trim(),
          work_site: agreementWorkSite.trim(),
          agreement_date: agreementDate,
        }),
      });
      setAgreementDescription("");
      setAgreementPayBasis("");
      setAgreementPayAmount("");
      setAgreementExpectedHours("");
      setAgreementOvertimeTerms("");
      setAgreementPaymentFrequency("");
      setAgreementWorkSite("");
      setAgreementDate(today());
      setAgreementRefreshToken(token => token + 1);
      showNotice("Agreement saved as a draft. Review it and share it when ready.");
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not save agreement draft: ${error.message}`
          : "Could not save agreement draft. Please try again."
      );
    } finally {
      setAgreementSaving(false);
    }
  }
  async function shareAgreement(agreementId: number) {
    setAgreementActionId(agreementId);
    try {
      await apiRequest<{ share: { id: number; agreement_id: number } }>(
        `/api/workers/worker-demo/agreements/${agreementId}/shares`,
        {
          method: "POST",
          body: JSON.stringify({ contractor_id: "contractor-demo" }),
        }
      );
      setAgreementRefreshToken(token => token + 1);
      showNotice("Agreement shared with contractor-demo.");
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not share agreement: ${error.message}`
          : "Could not share agreement. Please try again."
      );
    } finally {
      setAgreementActionId(null);
    }
  }
  async function respondToAgreement(
    agreementId: number,
    responseType: ContractorResponse["response_type"]
  ) {
    const suggestion = agreementSuggestions[agreementId]?.trim() ?? "";
    if (responseType === "suggest_correction" && !suggestion) {
      showNotice("Enter the suggested correction before submitting it.");
      return;
    }

    setAgreementActionId(agreementId);
    try {
      await apiRequest<{ response: ContractorResponse }>(
        `/api/contractors/contractor-demo/agreements/${agreementId}/responses`,
        {
          method: "POST",
          body: JSON.stringify({
            response_type: responseType,
            suggested_values: responseType === "suggest_correction" ? { note: suggestion } : {},
          }),
        }
      );
      setAgreementSuggestions(current => ({ ...current, [agreementId]: "" }));
      setAgreementRefreshToken(token => token + 1);
      showNotice("Contractor response recorded separately from the agreement terms.");
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not save contractor response: ${error.message}`
          : "Could not save contractor response. Please try again."
      );
    } finally {
      setAgreementActionId(null);
    }
  }
  function saveProfile() {
    if (!session || !profileName.trim()) { showNotice("Please enter your name."); return; }
    if (role === "worker") {
      void saveWorkerAvailability(profileName.trim()).then(saved => {
        if (saved) {
          setProfileEditing(false);
          showNotice("Worker profile saved to the backend.");
        }
      });
      return;
    }

    const updated = {
      ...session,
      name: profileName.trim(),
      phone: profilePhone.trim(),
      language: profileLanguage,
      companyName: profileCompanyName.trim(),
      workSites: profileWorkSites.trim(),
      workerTypes: profileWorkerTypes.trim(),
    };
    try {
      const accounts = load<Account[]>("ks-accounts", []);
      const accountIndex = accounts.findIndex(account =>
        account.email.toLowerCase() === userKey && account.role === "contractor"
      );
      if (accountIndex < 0) {
        showNotice("Could not find this Contractor demo account in this browser. Sign in again before saving.");
        return;
      }
      localStorage.setItem("ks-accounts", JSON.stringify(accounts.map((account, index) =>
        index === accountIndex ? updated : account
      )));
      setSession(updated);
      setProfileEditing(false);
      showNotice("Contractor profile saved on this device. Contact details stay private to this demo account.");
    } catch (error) {
      showNotice(`Could not save Contractor profile on this device: ${error instanceof Error ? error.message : "browser storage is unavailable."}`);
    }
  }
  function cancelProfileEdit() {
    if (session) {
      setProfileName(session.name);
      setProfilePhone(session.phone);
      setProfileLanguage(session.language || "Hindi");
      setProfileCompanyName(session.companyName || "");
      setProfileWorkSites(session.workSites || "");
      setProfileWorkerTypes(session.workerTypes || "");
    }
    if (role === "worker") {
      setDiscoverySkill(loadedWorkerProfile?.skill ?? session?.skill ?? "");
      setDiscoveryArea(loadedWorkerProfile?.preferred_area ?? session?.area ?? "");
      setDiscoveryLanguage(loadedWorkerProfile?.preferred_language ?? session?.language ?? "Hindi");
      setDiscoveryAvailability(loadedWorkerProfile?.availability ?? "");
      setAvailableForWork(loadedWorkerProfile?.available_for_work ?? session?.availableForWork ?? false);
      setWorkerDiscoverable(loadedWorkerProfile?.discoverable ?? false);
    }
    setProfileEditing(false);
  }
  async function createDemoWorkerProfile() {
    if (role !== "worker") return;
    const workerEmail = session?.email.trim();
    if (!workerEmail || !WORKER_EMAIL_PATTERN.test(workerEmail)) {
      setWorkerConnectionsError("Sign in with a valid worker account email before creating the demo profile.");
      return;
    }
    if (!demoProfileName.trim()) {
      setWorkerConnectionsError("Enter a name for the demo worker profile.");
      return;
    }

    setWorkerProfileSaving(true);
    setWorkerConnectionsError("");
    try {
      const response = await apiRequest<{ worker: DemoWorkerProfile }>("/api/demo/workers", {
        method: "POST",
        body: JSON.stringify({
          email: workerEmail,
          name: demoProfileName.trim(),
          preferred_language: demoProfileLanguage,
        }),
      });
      if (session) workerProfileSyncKeyRef.current = workerAccountSyncKey(session);
      setWorkerProfileId(response.worker.worker_id);
      setLoadedWorkerProfile(response.worker);
      setDiscoverySkill(response.worker.skill);
      setDiscoveryArea(response.worker.preferred_area);
      setDiscoveryLanguage(response.worker.preferred_language);
      setDiscoveryAvailability(response.worker.availability);
      setAvailableForWork(response.worker.available_for_work);
      setWorkerDiscoverable(response.worker.discoverable);
      setWorkerConnectionRequests([]);
      setDemoProfileName("");
      showNotice("Demo profile saved. The contractor can request a connection using your account email; no password is shared.");
    } catch (error) {
      setWorkerConnectionsError(
        error instanceof Error ? error.message : "Could not save the demo worker profile."
      );
    } finally {
      setWorkerProfileSaving(false);
    }
  }
  async function saveWorkerAvailability(nameOverride?: string): Promise<boolean> {
    if (role !== "worker") return false;
    if (!session) {
      setAvailabilityError("Sign in as a worker before saving availability.");
      return false;
    }
    const workerEmail = session.email.trim();
    if (!workerEmail || !WORKER_EMAIL_PATTERN.test(workerEmail)) {
      setAvailabilityError("Sign in with a valid worker account email before saving availability.");
      return false;
    }

    const skill = discoverySkill.trim();
    const preferredArea = discoveryArea.trim();
    const availability = discoveryAvailability.trim();
    if (workerDiscoverable && (!skill || !preferredArea || !availability || !discoveryLanguage.trim())) {
      setAvailabilityError("Enter your skill, preferred work area, language, and availability before opting in.");
      setAvailabilityMessage("");
      return false;
    }

    const workerName = nameOverride?.trim() || loadedWorkerProfile?.name || session.name;
    setAvailabilitySaving(true);
    setAvailabilityError("");
    setAvailabilityMessage("");
    try {
      const response = await apiRequest<{ worker: DemoWorkerProfile }>("/api/demo/workers", {
        method: "POST",
        body: JSON.stringify({
          email: workerEmail,
          name: workerName,
          preferred_language: discoveryLanguage,
          skill,
          preferred_area: preferredArea,
          availability,
          available_for_work: availableForWork,
          discoverable: workerDiscoverable,
        }),
      });
      const updatedAccount = {
        ...session,
        name: response.worker.name,
        skill: response.worker.skill,
        area: response.worker.preferred_area,
        language: response.worker.preferred_language,
        availableForWork: response.worker.available_for_work,
      };
      setSession(updatedAccount);
      setProfileName(response.worker.name);
      setProfilePhone(updatedAccount.phone);
      setProfileLanguage(response.worker.preferred_language);
      setDemoProfileName(response.worker.name);
      setDemoProfileLanguage(response.worker.preferred_language);
      workerProfileSyncKeyRef.current = workerAccountSyncKey(updatedAccount);
      const accounts = load<Account[]>("ks-accounts", []);
      localStorage.setItem("ks-accounts", JSON.stringify(accounts.map(account =>
        account.email.toLowerCase() === userKey ? updatedAccount : account
      )));
      setWorkerProfileId(response.worker.worker_id);
      setLoadedWorkerProfile(response.worker);
      setDiscoverySkill(response.worker.skill);
      setDiscoveryArea(response.worker.preferred_area);
      setDiscoveryLanguage(response.worker.preferred_language);
      setDiscoveryAvailability(response.worker.availability);
      setAvailableForWork(response.worker.available_for_work);
      setWorkerDiscoverable(response.worker.discoverable);
      setAvailabilityMessage(response.worker.discoverable
        ? "Your limited profile is now visible in Find Workers."
        : "Your profile is opted out and hidden from Find Workers.");
      return true;
    } catch (error) {
      setAvailableForWork(loadedWorkerProfile?.available_for_work ?? false);
      setWorkerDiscoverable(loadedWorkerProfile?.discoverable ?? false);
      setAvailabilityError(error instanceof Error ? error.message : "Could not save availability settings.");
      return false;
    } finally {
      setAvailabilitySaving(false);
    }
  }
  async function copyWorkerId() {
    if (!workerProfileId) return;
    try {
      await navigator.clipboard.writeText(workerProfileId);
      showNotice("Worker ID copied.");
    } catch (error) {
      const detail = error instanceof Error ? ` ${error.message}` : "";
      showNotice(`Could not copy the Worker ID. Select and copy it manually.${detail}`);
    }
  }
  async function loadWorkerConnectionRequests(workerId = workerProfileId) {
    const normalizedWorkerId = workerId.trim();
    if (!DEMO_WORKER_ID_PATTERN.test(normalizedWorkerId)) {
      setWorkerConnectionsError(DEMO_WORKER_ID_HELP);
      return;
    }

    setWorkerConnectionLoading(true);
    setWorkerConnectionsError("");
    try {
      const response = await apiRequest<{
        worker: WorkerConnectionProfile;
        requests: WorkerConnectionRequest[];
      }>(`/api/demo/workers/${encodeURIComponent(normalizedWorkerId)}/connection-requests`);
      setWorkerProfileId(normalizedWorkerId);
      setLoadedWorkerProfile(current => ({
        ...response.worker,
        skill: current?.worker_id === normalizedWorkerId ? current.skill : "",
        preferred_area: current?.worker_id === normalizedWorkerId ? current.preferred_area : "",
        availability: current?.worker_id === normalizedWorkerId ? current.availability : "",
        available_for_work: current?.worker_id === normalizedWorkerId ? current.available_for_work : false,
        discoverable: current?.worker_id === normalizedWorkerId ? current.discoverable : false,
      }));
      setWorkerConnectionRequests(response.requests);
    } catch (error) {
      setLoadedWorkerProfile(null);
      setWorkerConnectionRequests([]);
      setWorkerConnectionsError(
        error instanceof Error ? error.message : "Could not load connection requests."
      );
    } finally {
      setWorkerConnectionLoading(false);
    }
  }
  async function acceptWorkerConnectionRequest(connectionRequest: WorkerConnectionRequest) {
    if (role !== "worker") return;
    setWorkerConnectionActionId(connectionRequest.id);
    setWorkerConnectionsError("");
    try {
      const response = await apiRequest<{ request: WorkerConnectionRequest }>(
        `/api/demo/workers/${encodeURIComponent(connectionRequest.worker_id)}/connection-requests/${connectionRequest.id}/accept`,
        { method: "POST", body: JSON.stringify({}) }
      );
      setWorkerConnectionRequests(current =>
        current.map(item => item.id === response.request.id ? response.request : item)
      );
      showNotice("Connection accepted. The contractor still cannot see diary entries unless you share them separately.");
    } catch (error) {
      setWorkerConnectionsError(
        error instanceof Error ? error.message : "Could not accept the connection request."
      );
    } finally {
      setWorkerConnectionActionId(null);
    }
  }
  async function sendWorkerConnectionRequest() {
    if (role !== "contractor") return;
    const workerEmail = contractorWorkerEmail.trim();
    if (!WORKER_EMAIL_PATTERN.test(workerEmail)) {
      setContractorRequestMessage("");
      setContractorRequestError("Enter a valid worker account email address.");
      return;
    }

    setContractorRequestSaving(true);
    setContractorRequestMessage("");
    setContractorRequestError("");
    try {
      await apiRequest<{ request: ContractorConnectionRequestReceipt }>(
        "/api/contractors/contractor-demo/connection-requests",
        {
          method: "POST",
          body: JSON.stringify({ email: workerEmail }),
        }
      );
      setContractorRequestMessage("Request sent. The worker must accept before appearing in this list.");
      setConnectedWorkersRefreshToken(token => token + 1);
    } catch (error) {
      setContractorRequestError(
        error instanceof Error ? error.message : "Could not send the connection request."
      );
    } finally {
      setContractorRequestSaving(false);
    }
  }
  async function sendDiscoveryConnectionRequest(worker: DiscoverableWorker) {
    if (role !== "contractor" || worker.connection_status) return;
    setDiscoveryRequestId(worker.worker_id);
    setDiscoveryRequestError("");
    setDiscoveryRequestMessage("");
    try {
      const response = await apiRequest<{ request: ContractorConnectionRequestReceipt }>(
        "/api/contractors/contractor-demo/connection-requests",
        {
          method: "POST",
          body: JSON.stringify({ worker_id: worker.worker_id }),
        }
      );
      setDiscoverableWorkers(current => current.map(item =>
        item.worker_id === worker.worker_id
          ? { ...item, connection_status: response.request.status }
          : item
      ));
      setDiscoveryRequestMessage(`Request sent to ${worker.worker_id}. The worker must accept before appearing in Connected Workers.`);
    } catch (error) {
      setDiscoveryRequestError(
        error instanceof Error ? error.message : "Could not send the connection request."
      );
    } finally {
      setDiscoveryRequestId("");
    }
  }
  async function startRecording() {
    setVoiceMessage("Requesting microphone permission…");
    setVoiceText("");
    setEntryPreview(null);
    setPreviewMessage("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      audioChunksRef.current = [];
      if (!("MediaRecorder" in window)) throw new Error("MediaRecorder is not supported by this browser.");
      const preferredMime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      setRecordingSeconds(0);
      recorder.ondataavailable = event => { if (event.data && event.data.size > 0) audioChunksRef.current.push(event.data); };
      recorder.onerror = () => setVoiceMessage("The browser reported a recording error. Please try again.");
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        if (blob.size > 0) {
          setAudioUrl(URL.createObjectURL(blob));
          setVoiceMessage("Recording saved in this screen. Review the transcript, then use this text to prepare your diary entry.");
        } else {
          setAudioUrl("");
          setVoiceMessage("No audio was captured. Check microphone permission and try again.");
        }
        stream.getTracks().forEach(track => track.stop()); streamRef.current = null;
      };
      recorder.start(250);
      setRecording(true);
      setVoiceMessage("Recording… Speak clearly, then press Stop.");
      if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = window.setInterval(() => setRecordingSeconds(seconds => seconds + 1), 1000);
      const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognitionCtor) {
        const recognition = new SpeechRecognitionCtor();
        recognition.lang = voiceLanguage;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = (event: any) => {
          let combined = "";
          for (let i = 0; i < event.results.length; i++) combined += `${event.results[i][0].transcript} `;
          setVoiceText(combined.trim());
        };
        recognition.onerror = (event: any) => setVoiceMessage(`Audio is recording. Speech recognition could not complete (${event.error}). You can type or edit the transcript, or connect the backend speech service.`);
        recognitionRef.current = recognition;
        try { recognition.start(); } catch { setVoiceMessage("Audio is recording. Speech recognition could not start; you can type the transcript manually."); }
      } else {
        setVoiceMessage("Audio recording is active. This browser does not support built-in speech recognition. You can type the transcript; connect the backend speech service for multilingual transcription.");
      }
    } catch (error) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      setVoiceMessage(error instanceof Error && error.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow microphone access in your browser, then try again."
        : error instanceof Error && error.name === "NotFoundError"
          ? "No microphone was found. Connect or select a microphone and try again."
          : error instanceof Error ? error.message : "Could not access the microphone. Check browser permission and microphone connection.");
      setRecording(false);
      if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }
  function stopRecording() {
    if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = null;
    try { recognitionRef.current?.stop(); } catch { /* recognition may already have stopped */ }
    recognitionRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
    setRecording(false);
  }
  function speakText() {
    if (!voiceText.trim() || !("speechSynthesis" in window)) { showNotice("No text to read aloud, or speech playback is not supported by this browser."); return; }
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(voiceText); utterance.lang = voiceLanguage; window.speechSynthesis.speak(utterance);
  }
  async function useTranscript() {
    if (!voiceText.trim()) { showNotice("Record or type your sentence first."); return; }
    const recognizedText = voiceText.trim();
    setEntryPreview(null);
    setEntryHours("");
    setEntryAmount("");
    setEntryExpectedAmount("");
    setPreviewLoading(true);
    setPreviewMessage("Checking the transcript with the backend…");
    setEntryTitle(recognizedText);
    setEntryNotes("Voice transcript: " + recognizedText);

    try {
      const preview = await apiRequest<{
        suggested_type: string | null;
        extracted_details: { hours?: number; amount?: number };
        needs_clarification: boolean;
        message: string | null;
      }>("/api/entries/preview", {
        method: "POST",
        body: JSON.stringify({ recognized_text: recognizedText }),
      });

      if (preview.needs_clarification || !preview.suggested_type) {
        setPreviewMessage(preview.message || "Please clarify the entry before saving.");
        return;
      }

      const typeMap: Record<string, EntryType> = {
        work_hours: "Work",
        overtime: "Overtime",
        advance: "Advance",
        payment: "Payment",
      };
      const suggestedType = typeMap[preview.suggested_type];
      if (!suggestedType) {
        throw new Error("The backend returned an unsupported entry type.");
      }

      const value = preview.extracted_details[
        suggestedType === "Work" || suggestedType === "Overtime" ? "hours" : "amount"
      ];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new Error("The backend did not return a valid amount for this entry.");
      }

      setEntryType(suggestedType);
      setEntryHours(suggestedType === "Work" || suggestedType === "Overtime" ? String(value) : "");
      setEntryAmount(suggestedType === "Advance" || suggestedType === "Payment" ? String(value) : "");
      setEntryPreview({ recognizedText });
      setPreviewMessage("Review the extracted details. Select “Confirm & save entry” only when they are correct.");
    } catch (error) {
      setPreviewMessage(
        error instanceof Error
          ? `Could not preview entry: ${error.message}`
          : "Could not preview entry. Please try again."
      );
    } finally {
      setPreviewLoading(false);
    }
  }
  function navigate(next: Page) { setPage(next); setMobileMenu(false); setSelectedEntry(null); }

  if (!session) return <AuthScreen mode={authMode} setMode={mode => { setAuthMode(mode); setAuthError(""); }} name={authName} setName={setAuthName} email={authEmail} setEmail={setAuthEmail} password={authPassword} setPassword={setAuthPassword} role={authRole} setRole={setAuthRole} error={authError} submitting={authSubmitting} onSubmit={authenticate} />;
  const title = session.name;
  const selectedEntryId = selectedEntry ? /^API-(\d+)$/.exec(selectedEntry.id) : null;
  const selectedEntryIsShared = selectedEntryId
    ? sharedEntries.some(entry => entry.id === Number(selectedEntryId[1]))
    : false;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><BookOpen size={23} /></div><div><strong>Kaamsathi</strong><small>Your work. Your records.</small></div><button className="icon-button close-menu" onClick={() => setMobileMenu(false)} aria-label="Close menu"><X /></button></div>
      <div className="role-switch"><span>Account type</span><div className="role-options"><span className="role-active role-static">{role === "worker" ? "Worker" : "Contractor"}</span></div></div>
      <p className="menu-label">MENU</p><nav className="nav-list">{menu.map(item => { const Icon = item.icon; return <button key={item.label} className={`nav-item ${page === item.label ? "nav-active" : ""}`} onClick={() => navigate(item.label)}><Icon size={19} /><span>{item.label}</span><ChevronRight className="nav-arrow" size={15} /></button>; })}</nav>
      <div className="sidebar-help"><AlertCircle size={18} /><span>Demo account · Diary saved to backend</span></div>
      <div className="sidebar-footer"><span className="avatar">{title.charAt(0).toUpperCase()}</span><div><strong>{title}</strong><small>{role === "worker" ? "Worker account" : "Contractor account"}</small></div><button type="button" className="sidebar-logout" onClick={logout}><LogOut size={16} /><span>Log out</span></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu /></button><div className="breadcrumb">Kaamsathi<ChevronRight size={14} /> <strong>{page}</strong></div><div className="top-actions"><button className="icon-button" aria-label="Notifications" onClick={() => showNotice("You are all caught up.")}><Bell /></button><span className="top-avatar">{title.charAt(0).toUpperCase()}</span></div></header>
      <div className="content">
        {page === "Home" && <Dashboard role={role} name={title} entries={visibleEntries} expectedPay={paymentTotals.expectedPay} paymentsReceived={paymentTotals.paymentsReceived} onNavigate={navigate} />}
        {page === "My Diary" && (role === "worker"
          ? <section><PageHeading title="My Diary" subtitle="Your daily work records, all in one place." action={<button className="primary-button" onClick={() => navigate("Add Entry")}><Plus size={18} /> Add an entry</button>} /><div className="toolbar"><div className="search-box"><Search size={18} /><input value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Search your records" /></div><span className="muted">{filteredEntries.length} records</span></div><div className="entry-list">{filteredEntries.map(entry => <EntryCard key={entry.id} entry={entry} onClick={() => setSelectedEntry(entry)} />)}</div>{filteredEntries.length === 0 && <EmptyState title="Your diary is empty" text="Add an entry manually or record your work using the microphone." />}</section>
          : <section><PageHeading title="Worker diary" subtitle="A worker's full diary is private." /><div className="info-banner" role="status"><AlertCircle size={18} /><span>Review only entries the worker chose to share in Shared Records.</span></div></section>)}
        {page === "Add Entry" && <section>{role === "worker" ? <><PageHeading title="Record your work" subtitle="Speak or type your work details, review them, and save your entry." /><div className="form-card"><div className="entry-method"><div className="method-icon"><Mic /></div><div><strong>Voice entry</strong><p>Record audio in your browser. Speech-to-text availability depends on browser support; you can always edit or type the transcript.</p></div></div>
          <div className="field"><label>Recognition language</label><select value={voiceLanguage} onChange={e => setVoiceLanguage(e.target.value)}><option value="hi-IN">हिन्दी — Hindi</option><option value="gu-IN">ગુજરાતી — Gujarati</option><option value="en-IN">English (India)</option></select></div>
          <div className="voice-panel"><div className={`voice-indicator ${recording ? "voice-active" : ""}`}><Mic size={26} /></div><div className="voice-controls">{!recording ? <button className="primary-button" onClick={startRecording}><Mic size={18} /> Start recording</button> : <button className="stop-button" onClick={stopRecording}><Square size={16} /> Stop recording</button>}{recording && <span className="recording-time">{String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:{String(recordingSeconds % 60).padStart(2, "0")}</span>}{audioUrl && <audio controls src={audioUrl} />}</div><p className="small-note">{voiceMessage}</p></div>
          <label>Recognized sentence / transcript</label><textarea rows={4} value={voiceText} onChange={e => { setVoiceText(e.target.value); setEntryTitle(e.target.value); setEntryPreview(null); setPreviewMessage(""); }} placeholder="Your recognized words will appear here. You can also type them manually." /><div className="voice-text-actions"><button className="secondary-button" onClick={speakText}><Volume2 size={17} /> Listen to text</button><button className="secondary-button" onClick={useTranscript} disabled={previewLoading}><Check size={17} /> {previewLoading ? "Checking…" : "Preview details"}</button></div>
          {previewMessage && <p className="small-note" role="status">{previewMessage}</p>}
          <label>Entry type</label><div className="choice-row">{(["Work", "Overtime", "Advance", "Payment"] as EntryType[]).map(t => <button key={t} className={`choice ${entryType === t ? "choice-selected" : ""}`} onClick={() => setEntryType(t)}>{t}</button>)}</div>
          <div className="form-grid"><div className="field"><label>Recognized entry</label><input value={entryPreview?.recognizedText || entryTitle} readOnly /></div><Field label="Date" type="date" value={entryDate} onChange={setEntryDate} /><Field label="Hours (if relevant)" value={entryHours} onChange={setEntryHours} placeholder="Enter hours" /><Field label="Amount in rupees (if relevant)" value={entryAmount} onChange={setEntryAmount} placeholder="Example: 500" />{entryType === "Work" && <Field label="Expected pay (optional)" type="number" value={entryExpectedAmount} onChange={setEntryExpectedAmount} placeholder="Only what you were told to expect" />}<Field label="Work site" value={entrySite} onChange={setEntrySite} placeholder="Example: Site A" /></div><label>Extra details (optional)</label><textarea value={entryNotes} onChange={e => setEntryNotes(e.target.value)} placeholder="Add any other details..." rows={3} /><div className="privacy-note"><Eye size={17} /><span>This entry will be <strong>private</strong> unless you choose to share it later.</span></div><div className="form-actions"><button className="secondary-button" onClick={() => navigate("My Diary")}>Cancel</button><button className="primary-button" onClick={saveEntry} disabled={!entryPreview || previewLoading}><Check size={18} /> Confirm & save entry</button></div></div></> : <><PageHeading title="Add Entry" subtitle="Contractors do not create worker diary entries." /><div className="info-banner" role="status"><AlertCircle size={18} /><span>Workers record their own hours and payments. Here you can review entries they choose to share.</span></div></>}</section>}
        {page === "Shared Records" && <section>
          <PageHeading
            title={role === "contractor" ? "Shared worker diary" : "Shared Records"}
            subtitle={role === "contractor"
              ? "Records of what the worker recorded happened—not planned agreement terms."
              : "Diary entries you chose to share; your original records remain unchanged."}
          />
          <div className="info-banner"><Share2 size={19} /><span>{role === "worker" ? "Choose an unshared entry below to share it with contractor-demo." : "Only entries the worker explicitly shared with contractor-demo appear here."}</span></div>
          {sharedEntriesLoading ? <div className="panel" role="status">Loading shared records from the backend…</div> : sharedEntriesError ? <div className="info-banner" role="alert">Could not load shared records: {sharedEntriesError}</div> : sharedEntries.length === 0 ? <EmptyState title="No shared records yet" text="Entries you explicitly share with contractor-demo will appear here." /> : <div className="entry-list">{sharedEntries.map(entry => {
          const latestResponse = entry.responses[entry.responses.length - 1];
          const statusClass = latestResponse?.response_type === "acknowledge"
            ? "acknowledged"
            : latestResponse?.response_type === "disagree"
              ? "disputed"
              : "pending";
          const typeLabel = {
            work_hours: "Work",
            overtime: "Overtime",
            advance: "Advance",
            payment: "Payment",
          }[entry.type] ?? entry.type;

          return <article className="panel" key={entry.id}>
            <div className="panel-heading"><div><small className="eyebrow">WORKER DIARY ENTRY</small><h3>{entry.recognized_text}</h3><p>Recorded {entry.date ? formatDate(entry.date) : "date not recorded"} · {typeLabel} · {entry.site_name || "site not specified"}</p></div><span className={`status-pill ${statusClass}`}>{latestResponse ? responseLabel(latestResponse.response_type) : "Shared · awaiting response"}</span></div>
            <div className="detail-grid"><span>Recorded hours<strong>{entry.hours ?? "—"}</strong></span><span>Recorded amount<strong>{entry.amount !== null ? money(entry.amount) : "—"}</strong></span><span>Expected amount recorded<strong>{entry.expected_amount !== null ? money(entry.expected_amount) : "—"}</strong></span><span>Sharing status<strong>Shared</strong></span><span>Shared with<strong>{entry.share.contractor_id}</strong></span><span>Shared at<strong>{formatTimestamp(entry.share.shared_at)}</strong></span></div>
            <div className="entry-response-history"><strong>Response to this entry</strong>{entry.responses.length === 0 ? <p className="small-note">No response to this entry yet.</p> : entry.responses.map(response => <div className="response-item" key={response.id}><p><strong>{responseLabel(response.response_type)}</strong><small>{formatTimestamp(response.response_timestamp)}</small></p>{Object.keys(response.suggested_values).length > 0 && <p>Suggested values: <code>{JSON.stringify(response.suggested_values)}</code></p>}</div>)}</div>
            {role === "contractor" && <div className="entry-response-form">
              <div className="field"><label htmlFor={`entry-response-suggestion-${entry.id}`}>Suggested correction</label><textarea id={`entry-response-suggestion-${entry.id}`} rows={2} value={sharedEntrySuggestions[entry.id] ?? ""} onChange={event => setSharedEntrySuggestions(current => ({ ...current, [entry.id]: event.target.value }))} placeholder="Describe a correction to this diary entry." /></div>
              <div className="inline-actions">
                <button className="primary-button small" onClick={() => respondToSharedEntry(entry.id, "acknowledge")} disabled={sharedEntryActionId === entry.id}>Acknowledge</button>
                <button className="secondary-button small" onClick={() => respondToSharedEntry(entry.id, "suggest_correction")} disabled={sharedEntryActionId === entry.id || !(sharedEntrySuggestions[entry.id] ?? "").trim()}>Suggest correction</button>
                <button className="secondary-button small" onClick={() => respondToSharedEntry(entry.id, "disagree")} disabled={sharedEntryActionId === entry.id}>Disagree</button>
              </div>
            </div>}
          </article>;
        })}</div>}
          {role === "worker" && <div className="panel"><div className="panel-heading"><div><h3>Entries you can share</h3><p>These entries remain private until you choose to share them.</p></div></div>{shareableEntries.length === 0 ? <p className="small-note">No unshared entries are available to share.</p> : <div className="entry-list">{shareableEntries.map(entry => <article className="panel" key={entry.id}><EntryCard entry={entry} onClick={() => setSelectedEntry(entry)} /><button className="primary-button small" onClick={() => shareEntry(entry)} disabled={sharingEntry}>{sharingEntry ? "Sharing…" : "Share with contractor-demo"}</button></article>)}</div>}</div>}
        </section>}
        {page === "Payments" && (role === "worker"
          ? <section><PageHeading title="Payments" subtitle="Recorded amounts and hours from your saved backend entries." action={<button className="secondary-button" onClick={() => navigate("Add Entry")}><Plus size={18} /> Add diary entry</button>} />{entriesLoading ? <div className="panel" role="status">Loading payments and work totals from the backend…</div> : entriesError ? <div className="info-banner" role="alert">Could not load payment data: {entriesError}</div> : <><div className="summary-grid"><SummaryCard label="Advances" value={money(paymentTotals.advances)} icon={<CalendarDays />} /><SummaryCard label="Payments received" value={money(paymentTotals.paymentsReceived)} icon={<CheckCircle2 />} /><SummaryCard label="Recorded work hours" value={`${paymentTotals.workHours} hrs`} icon={<Clock3 />} /><SummaryCard label="Recorded overtime hours" value={`${paymentTotals.overtimeHours} hrs`} icon={<Clock3 />} /><SummaryCard label="Expected pay recorded" value={money(paymentTotals.expectedPay)} icon={<Wallet />} /></div><div className="panel"><h3>Advance and payment entries</h3>{paymentEntries.length === 0 ? <EmptyState title="No advance or payment entries" text="Saved advance and payment entries will appear here." /> : paymentEntries.map(entry => <div className="payment-row" key={entry.id}><div><strong>{entry.title}</strong><small>{formatDate(entry.date)} · {entry.type}</small></div><div className="payment-amount">{money(entry.amount ?? 0)}<small>{entry.type === "Payment" ? "Received" : "Advance"}</small></div></div>)}</div><p className="small-note">Expected pay includes only amounts explicitly recorded on work entries. It is not estimated from hours or assumed rates.</p></>}</section>
          : <section><PageHeading title="Payments" subtitle="Worker-only private totals." /><div className="info-banner" role="status"><AlertCircle size={18} /><span>Private diary and payment totals are not available to contractors. View individual amounts only when they appear in Shared Records.</span></div></section>)}
        {page === "Agreements" && <section>
          <PageHeading title={role === "worker" ? "Work Agreements" : "Agreed job terms"} subtitle={role === "worker" ? "Record terms you and the contractor have explicitly discussed." : "Planned or agreed work terms—not a record of work completed or payment received."} />
          <div className="info-banner"><AlertCircle size={18} /><span>Fictional demo only. Agreements are not legally binding, and acknowledgement does not prove that work or payment happened.</span></div>
          {role === "worker" && <div className="panel agreement-panel">
            <div className="agreement-icon"><Handshake /></div>
            <div><h3>Start an agreement draft</h3><p>Enter only terms that have been discussed. Saving a draft does not share it.</p></div>
            <div className="form-grid">
              <Field label="Work type or description" value={agreementDescription} onChange={setAgreementDescription} placeholder="Example: Paint the front room" />
              <div className="field"><label>Pay basis</label><select value={agreementPayBasis} onChange={event => {
                const value = event.target.value;
                setAgreementPayBasis(value === "daily" || value === "hourly" || value === "task" ? value : "");
              }}><option value="">Choose a basis</option><option value="daily">Daily</option><option value="hourly">Hourly</option><option value="task">Per task</option></select></div>
              <Field label="Agreed pay amount (INR)" type="number" value={agreementPayAmount} onChange={setAgreementPayAmount} placeholder="Enter the agreed amount" />
              <Field label="Expected hours (optional)" type="number" value={agreementExpectedHours} onChange={setAgreementExpectedHours} placeholder="Only if agreed" />
              <Field label="Overtime terms (optional)" value={agreementOvertimeTerms} onChange={setAgreementOvertimeTerms} placeholder="Only if agreed" />
              <Field label="Payment frequency" value={agreementPaymentFrequency} onChange={setAgreementPaymentFrequency} placeholder="Example: Daily or weekly" />
              <Field label="Work site" value={agreementWorkSite} onChange={setAgreementWorkSite} placeholder="Enter the agreed location" />
              <Field label="Agreement date" type="date" value={agreementDate} onChange={setAgreementDate} />
            </div>
            <div className="form-actions"><button className="primary-button" onClick={saveAgreementDraft} disabled={agreementSaving}>{agreementSaving ? "Saving draft…" : "Save agreement draft"}</button></div>
          </div>}
          {agreementsLoading ? <div className="panel" role="status">Loading agreements from the backend…</div> : agreementsError ? <div className="info-banner" role="alert">Could not load agreements: {agreementsError}</div> : agreements.length === 0 ? <EmptyState title={role === "worker" ? "No agreement drafts yet" : "No agreements shared with the contractor"} text={role === "worker" ? "Save a draft above, then share it with contractor-demo when you are ready." : "Agreements shared by worker-demo will appear here."} /> : <div className="entry-list">{agreements.map(agreement => <AgreementCard key={agreement.id} agreement={agreement} role={role} pending={agreementActionId === agreement.id} suggestion={agreementSuggestions[agreement.id] ?? ""} onSuggestionChange={value => setAgreementSuggestions(current => ({ ...current, [agreement.id]: value }))} onShare={shareAgreement} onRespond={respondToAgreement} />)}</div>}
        </section>}
        {page === "Work History" && (role === "worker"
          ? <section><PageHeading title="My Work History" subtitle="Your personal record of previous work." action={<button className="secondary-button" onClick={() => showNotice("Export feature can be connected after backend integration.")}><Download size={17} /> Export</button>} /><div className="entry-list">{visibleEntries.map(e => <EntryCard key={e.id} entry={e} onClick={() => setSelectedEntry(e)} />)}</div>{visibleEntries.length === 0 && <EmptyState title="No work history yet" text="Your saved diary entries will build your work history." />}</section>
          : <section><PageHeading title="Work history" subtitle="A worker's full history is private." /><div className="info-banner" role="status"><AlertCircle size={18} /><span>Review only entries the worker chose to share in Shared Records.</span></div></section>)}
        {page === "Find Work" && (role === "worker"
          ? <section>
            <PageHeading title="Worker availability" subtitle="Choose whether to share a limited demo profile with contractors." />
            <div className="info-banner" role="status"><AlertCircle size={18} /><span>Prototype demo only, not secure real-world authentication. The opt-in board shares only your Worker ID, skill, preferred work area, language, and availability—not your name, email, phone, diary, or payments.</span></div>
            <div className="panel">
              <label className="availability-opt-in"><input type="checkbox" checked={availableForWork} onChange={event => { setAvailableForWork(event.target.checked); setAvailabilityError(""); setAvailabilityMessage(""); }} /><span>Available for work</span></label>
              <label className="availability-opt-in"><input type="checkbox" checked={workerDiscoverable} onChange={event => { setWorkerDiscoverable(event.target.checked); setAvailabilityError(""); setAvailabilityMessage(""); }} /><span>Show my limited profile in Contractor Find Workers</span></label>
              <div className="form-grid">
                <Field label="Skill / work category" value={discoverySkill} onChange={value => { setDiscoverySkill(value); setAvailabilityError(""); setAvailabilityMessage(""); }} placeholder="For example, carpentry" />
                <Field label="Preferred work area" value={discoveryArea} onChange={value => { setDiscoveryArea(value); setAvailabilityError(""); setAvailabilityMessage(""); }} placeholder="Your preferred area" />
                <div className="field"><label>Preferred language</label><select value={discoveryLanguage} onChange={event => { setDiscoveryLanguage(event.target.value); setAvailabilityError(""); setAvailabilityMessage(""); }}><option>Hindi</option><option>Gujarati</option><option>English</option></select></div>
                <Field label="Availability" value={discoveryAvailability} onChange={value => { setDiscoveryAvailability(value); setAvailabilityError(""); setAvailabilityMessage(""); }} placeholder="Days or times you choose to share" />
              </div>
              {availabilityError && <div className="info-banner" role="alert">{availabilityError}</div>}
              {availabilityMessage && <div className="info-banner" role="status">{availabilityMessage}</div>}
              <div className="form-actions"><button className="primary-button" onClick={() => void saveWorkerAvailability()} disabled={availabilitySaving || workerProfileSyncing}>{availabilitySaving ? "Saving..." : workerDiscoverable ? "Save and appear in Find Workers" : "Save and stay hidden"}</button></div>
            </div>
            <div className="panel worker-id-panel">
              <div><h3>Your Worker ID</h3><p className="small-note">Share this ID when asking a contractor to send a connection request. You must still accept the request.</p></div>
              {workerProfileId
                ? <div className="worker-id-copy"><code>{workerProfileId}</code><button className="secondary-button small" onClick={copyWorkerId}><Copy size={15} /> Copy ID</button></div>
                : <p role="status">No Worker ID is available yet. Save these settings or open Connections to register your profile.</p>}
            </div>
          </section>
          : <section><PageHeading title="Find Work" subtitle="This page is for workers." /><div className="info-banner" role="status">Contractors can review records shared with them in Shared Records.</div></section>)}
        {page === "Workers" && (role === "contractor"
          ? <section>
            <PageHeading title="Workers" subtitle="Only workers who accepted a connection request appear in this list." />
            <div className="info-banner" role="status"><AlertCircle size={18} /><span>Demo flow only, not secure authentication. A connection shares profile details only; diary entries remain private unless a worker separately shares them.</span></div>
            <div className="panel">
              <div className="panel-heading"><div><h3>Request a worker connection by email</h3><p>Use an email the worker shared with you. To browse workers, use Find Workers; only opted-in profiles appear there.</p></div></div>
              <div className="form-grid"><Field label="Worker account email" type="email" value={contractorWorkerEmail} onChange={setContractorWorkerEmail} placeholder="worker@example.com" /></div>
              <p className="small-note">The email is used privately to find the account and is not shown in the contractor's worker list. Do not ask for a password.</p>
              {contractorRequestError && <div className="info-banner" role="alert">{contractorRequestError}</div>}
              {contractorRequestMessage && <div className="info-banner" role="status">{contractorRequestMessage}</div>}
              <div className="form-actions"><button className="primary-button" onClick={sendWorkerConnectionRequest} disabled={contractorRequestSaving}>{contractorRequestSaving ? "Sending request..." : "Send connection request"}</button></div>
            </div>
            <div className="panel">
              <div className="panel-heading"><div><h3>Connected workers</h3><p>Only accepted connections are returned by the backend.</p></div></div>
              {connectedWorkersLoading ? <p role="status">Loading accepted worker connections...</p>
                : connectedWorkersError ? <div className="info-banner" role="alert">Could not load workers: {connectedWorkersError}</div>
                  : connectedWorkers.length === 0 ? <EmptyState title="No accepted connections" text="A worker appears here only after accepting your request." />
                    : <div className="entry-list">{connectedWorkers.map(worker => <article className="panel" key={worker.connected_at}>
                      <h3>{worker.name}</h3>
                      <p>Preferred language: {worker.preferred_language}</p>
                      <p className="small-note">Connection accepted {formatTimestamp(worker.connected_at)}. This connection does not include diary entries.</p>
                    </article>)}</div>}
            </div>
          </section>
          : <section><PageHeading title="Workers" subtitle="This page is for the demo contractor." /><div className="info-banner" role="status">Worker profiles and connection requests are managed in Connections.</div></section>)}
        {page === "Find Workers" && (role === "contractor"
          ? <section>
            <PageHeading title="Find Workers" subtitle="Browse only workers who opted in to share a limited demo profile." />
            <div className="info-banner" role="status"><AlertCircle size={18} /><span>Prototype demo, not secure real-world authentication. This is not a public directory: only opted-in profiles appear, with Worker ID, skill, preferred area, preferred language, and availability. Names, emails, phone numbers, diaries, and payments are not shown.</span></div>
            <div className="panel">
              <div className="panel-heading"><div><h3>Filter opted-in workers</h3><p>Search by skill or preferred work area.</p></div></div>
              <div className="form-grid">
                <Field label="Skill" value={workerSkillFilter} onChange={setWorkerSkillFilter} placeholder="Filter by skill" />
                <Field label="Preferred work area" value={workerAreaFilter} onChange={setWorkerAreaFilter} placeholder="Filter by area" />
              </div>
            </div>
            {discoveryRequestError && <div className="info-banner" role="alert">{discoveryRequestError}</div>}
            {discoveryRequestMessage && <div className="info-banner" role="status">{discoveryRequestMessage}</div>}
            {discoverableWorkersLoading ? <div className="panel" role="status">Loading opted-in worker profiles...</div>
              : discoverableWorkersError ? <div className="info-banner" role="alert">Could not load Find Workers: {discoverableWorkersError}</div>
                : discoverableWorkers.length === 0 ? <EmptyState title="No workers have opted in yet" text="Workers appear here only after choosing to share their limited profile." />
                  : filteredDiscoverableWorkers.length === 0 ? <EmptyState title="No matching workers" text="Try changing the skill or preferred work area filters." />
                    : <div className="entry-list">{filteredDiscoverableWorkers.map(worker => {
                      const statusLabel = worker.connection_status === "accepted"
                        ? "Connected"
                        : worker.connection_status === "pending" ? "Request pending" : "Not requested";
                      const statusClass = worker.connection_status === "accepted"
                        ? "acknowledged"
                        : worker.connection_status === "pending" ? "pending" : "private";
                      return <article className="panel discoverable-worker-card" key={worker.worker_id}>
                        <div className="panel-heading"><div><h3>{worker.skill}</h3><p>Preferred area: {worker.preferred_area}</p></div><span className={`status-pill ${statusClass}`}>{statusLabel}</span></div>
                        <div className="discoverable-worker-details">
                          <div><small>Worker ID</small><code>{worker.worker_id}</code></div>
                          <div><small>Preferred language</small><strong>{worker.preferred_language}</strong></div>
                          <div><small>Available for work</small><strong>{worker.available_for_work ? "Yes" : "No"}</strong></div>
                          <div><small>Availability</small><strong>{worker.availability}</strong></div>
                        </div>
                        <button className="secondary-button small" onClick={() => sendDiscoveryConnectionRequest(worker)} disabled={Boolean(worker.connection_status) || discoveryRequestId === worker.worker_id}>
                          {discoveryRequestId === worker.worker_id ? "Sending request..." : worker.connection_status === "accepted" ? "Already connected" : worker.connection_status === "pending" ? "Waiting for worker" : "Request connection"}
                        </button>
                      </article>;
                    })}</div>}
          </section>
          : <section><PageHeading title="Find Workers" subtitle="This page is for the demo contractor." /><div className="info-banner" role="status">Worker discovery is available only in Contractor mode.</div></section>)}
        {page === "Connections" && (role === "worker"
          ? <section>
            <PageHeading title="Demo Connections" subtitle="Create a demo worker profile and review requests from contractor-demo." />
            <div className="info-banner" role="status"><AlertCircle size={18} /><span>This is a demo flow, not secure real-world authentication. A connection does not share your diary; share individual entries separately in Shared Records.</span></div>
            <div className="panel">
              <div className="panel-heading"><div><h3>Register your demo worker profile</h3><p>Your signed-in account email is stored privately by the backend for contractor matching. No password is sent.</p></div></div>
              <div className="form-grid">
                <Field label="Worker name" value={demoProfileName} onChange={setDemoProfileName} placeholder="Enter a fictional demo name" />
                <div className="field"><label>Preferred language</label><select value={demoProfileLanguage} onChange={event => setDemoProfileLanguage(event.target.value)}><option>Hindi</option><option>Gujarati</option><option>English</option></select></div>
              </div>
              {workerProfileSyncing && <p role="status">Registering your worker account email with the backend...</p>}
              <div className="form-actions"><button className="primary-button" onClick={createDemoWorkerProfile} disabled={workerProfileSaving || workerProfileSyncing}>{workerProfileSaving ? "Saving profile..." : workerProfileSyncing ? "Registering account..." : "Create demo profile"}</button></div>
            </div>
            <div className="panel">
              <div className="panel-heading"><div><h3>Check connection requests</h3><p>The contractor can request by your Worker ID from Find Workers or by your registered email. The worker must accept before appearing in Connected Workers.</p></div></div>
              {loadedWorkerProfile && <div className="privacy-note"><Users size={17} /><span>Profile: <strong>{loadedWorkerProfile.name}</strong> · {loadedWorkerProfile.preferred_language} · Worker ID: <code>{loadedWorkerProfile.worker_id}</code></span><button className="secondary-button small" onClick={copyWorkerId}><Copy size={15} /> Copy ID</button></div>}
              <div className="form-grid"><Field label="Worker ID" value={workerProfileId} onChange={value => { setWorkerProfileId(value); setLoadedWorkerProfile(null); setWorkerConnectionRequests([]); }} placeholder="demo-worker-<12 hex characters>" /></div>
              <p className="small-note">{DEMO_WORKER_ID_HELP}</p>
              <div className="form-actions"><button className="secondary-button" onClick={() => loadWorkerConnectionRequests()} disabled={workerConnectionLoading}>{workerConnectionLoading ? "Checking..." : "Check requests"}</button></div>
              {workerConnectionsError && <div className="info-banner" role="alert">{workerConnectionsError}</div>}
              {workerConnectionLoading ? <p role="status">Loading connection requests...</p>
                : loadedWorkerProfile && workerConnectionRequests.length === 0 ? <EmptyState title="No connection requests" text="Requests from contractor-demo will appear here when they are sent to this worker ID." />
                  : workerConnectionRequests.length > 0 && <div className="entry-list">{workerConnectionRequests.map(connectionRequest => <article className="panel" key={connectionRequest.id}>
                    <div className="panel-heading"><div><h3>Request from {connectionRequest.contractor_id}</h3><p>Requested {formatTimestamp(connectionRequest.requested_at)}</p></div><span className={`status-pill ${connectionRequest.status}`}>{connectionRequest.status === "accepted" ? "Accepted" : "Pending"}</span></div>
                    {connectionRequest.status === "pending"
                      ? <button className="primary-button small" onClick={() => acceptWorkerConnectionRequest(connectionRequest)} disabled={workerConnectionActionId === connectionRequest.id}>{workerConnectionActionId === connectionRequest.id ? "Accepting..." : "Accept connection"}</button>
                      : <p className="small-note">Accepted {connectionRequest.responded_at ? formatTimestamp(connectionRequest.responded_at) : ""}. Diary access is not included.</p>}
                  </article>)}</div>}
            </div>
          </section>
          : <section><PageHeading title="Demo Connections" subtitle="This page is for the worker." /><div className="info-banner" role="status">Contractors can request a connection using the worker's registered demo account email.</div></section>)}
        {page === "Profile" && <section>
          <PageHeading title={role === "worker" ? "Worker Profile" : "Contractor Profile"} subtitle={role === "worker" ? "Your demo worker details and work availability." : "Your demo contractor details and operating preferences."} action={!profileEditing ? <button className="secondary-button" onClick={() => setProfileEditing(true)}><Pencil size={16} /> Edit profile</button> : undefined} />
          <div className="panel profile-panel">
            <span className="avatar profile-avatar">{profileName.charAt(0).toUpperCase()}</span>
            <div className="info-banner" role="status"><AlertCircle size={18} /><span>{role === "worker" ? "Prototype demo only—not secure real-world authentication. Worker profile details save to the backend." : "Prototype demo only—not secure real-world authentication. Contractor profile details are saved only in this browser and are not shared with workers."}</span></div>
            {profileEditing
              ? role === "worker"
                ? <>
                  <div className="form-grid">
                    <Field label="Name" value={profileName} onChange={setProfileName} />
                    <Field label="Skills" value={discoverySkill} onChange={setDiscoverySkill} placeholder="Your skills or work type" />
                    <Field label="Preferred work area" value={discoveryArea} onChange={setDiscoveryArea} placeholder="Your preferred area" />
                    <div className="field"><label>Preferred language</label><select value={discoveryLanguage} onChange={event => setDiscoveryLanguage(event.target.value)}><option>Hindi</option><option>Gujarati</option><option>English</option></select></div>
                    <Field label="Availability details" value={discoveryAvailability} onChange={setDiscoveryAvailability} placeholder="Days or times you choose to share" />
                  </div>
                  <label className="availability-opt-in"><input type="checkbox" checked={availableForWork} onChange={event => setAvailableForWork(event.target.checked)} /><span>Available for work</span></label>
                  <label className="availability-opt-in"><input type="checkbox" checked={workerDiscoverable} onChange={event => setWorkerDiscoverable(event.target.checked)} /><span>Show my limited profile in Find Workers (separate opt-in)</span></label>
                  <div className="worker-id-panel"><div><strong>Worker ID</strong></div>{workerProfileId ? <div className="worker-id-inline"><code>{workerProfileId}</code><button className="secondary-button small" onClick={copyWorkerId}><Copy size={15} /> Copy ID</button></div> : <strong>Not registered yet</strong>}</div>
                  {availabilityError && <div className="info-banner" role="alert">{availabilityError}</div>}
                  <div className="form-actions"><button className="secondary-button" onClick={cancelProfileEdit}>Cancel</button><button className="primary-button" onClick={saveProfile} disabled={availabilitySaving || workerProfileSyncing}><Check size={17} /> {availabilitySaving ? "Saving..." : "Save profile"}</button></div>
                </>
                : <>
                  <div className="form-grid">
                    <Field label="Name" value={profileName} onChange={setProfileName} />
                    <Field label="Contractor or company name" value={profileCompanyName} onChange={setProfileCompanyName} />
                    <Field label="Work sites or operating area" value={profileWorkSites} onChange={setProfileWorkSites} placeholder="Sites or area you operate in" />
                    <Field label="Types of workers sought" value={profileWorkerTypes} onChange={setProfileWorkerTypes} placeholder="Worker types you are looking for" />
                    <div className="field"><label>Preferred language</label><select value={profileLanguage} onChange={event => setProfileLanguage(event.target.value)}><option>Hindi</option><option>Gujarati</option><option>English</option></select></div>
                    <Field label="Optional contact number" value={profilePhone} onChange={setProfilePhone} />
                  </div>
                  <div className="profile-line"><span>Contractor ID</span><strong>contractor-demo</strong></div>
                  <div className="form-actions"><button className="secondary-button" onClick={cancelProfileEdit}>Cancel</button><button className="primary-button" onClick={saveProfile}><Check size={17} /> Save profile</button></div>
                </>
              : <>
                <h3>{profileName || session?.name}</h3>
                {role === "worker"
                  ? <>
                    <p>Worker · Worker profile stored by the backend</p>
                    <div className="profile-line"><span>Worker ID</span>{workerProfileId ? <span className="worker-id-inline"><code>{workerProfileId}</code><button className="secondary-button small" onClick={copyWorkerId}><Copy size={15} /> Copy ID</button></span> : <strong>Not registered yet</strong>}</div>
                    <div className="profile-line"><span>Skills</span><strong>{loadedWorkerProfile?.skill || "Not added"}</strong></div>
                    <div className="profile-line"><span>Preferred work area</span><strong>{loadedWorkerProfile?.preferred_area || "Not added"}</strong></div>
                    <div className="profile-line"><span>Preferred language</span><strong>{loadedWorkerProfile?.preferred_language || "Hindi"}</strong></div>
                    <div className="profile-line"><span>Availability details</span><strong>{loadedWorkerProfile?.availability || "Not added"}</strong></div>
                    <div className="profile-line"><span>Available for work</span><strong>{loadedWorkerProfile?.available_for_work ? "Yes" : "No"}</strong></div>
                    <div className="profile-line"><span>Find Workers listing</span><strong>{loadedWorkerProfile?.discoverable ? "Opted in" : "Opted out"}</strong></div>
                  </>
                  : <>
                    <p>Contractor · Browser-local demo profile</p>
                    <div className="profile-line"><span>Contractor or company name</span><strong>{session?.companyName || "Not added"}</strong></div>
                    <div className="profile-line"><span>Contractor ID</span><strong>contractor-demo</strong></div>
                    <div className="profile-line"><span>Work sites or operating area</span><strong>{session?.workSites || "Not added"}</strong></div>
                    <div className="profile-line"><span>Types of workers sought</span><strong>{session?.workerTypes || "Not added"}</strong></div>
                    <div className="profile-line"><span>Preferred language</span><strong>{session?.language || "Hindi"}</strong></div>
                    <div className="profile-line"><span>Optional contact number</span><strong>{session?.phone || "Not added"}</strong></div>
                  </>}
              </>}
          </div>
        </section>}
      </div>
    </main>
    {mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}
    {selectedEntry && <div className="modal-backdrop" onClick={() => setSelectedEntry(null)}><div className="modal" onClick={e => e.stopPropagation()}><div className="modal-head"><h2>Entry details</h2><button className="icon-button" onClick={() => setSelectedEntry(null)}><X /></button></div><p className="muted">{formatDate(selectedEntry.date)} · {selectedEntry.type}</p><h3>{selectedEntry.title}</h3><div className="detail-grid"><span>Hours <strong>{selectedEntry.hours ?? "—"}</strong></span><span>Amount <strong>{selectedEntry.amount !== undefined ? money(selectedEntry.amount) : "—"}</strong></span><span>Work site <strong>{selectedEntry.site}</strong></span><span>Sharing <strong>{selectedEntryIsShared ? "Shared with contractor-demo" : selectedEntry.shareStatus}</strong></span></div><p>{selectedEntry.notes || "No extra details."}</p>{role === "worker" && !selectedEntryIsShared && selectedEntry.shareStatus === "Private" && <><p className="small-note">Sharing sends this original record to contractor-demo without changing it.</p><button className="primary-button full" onClick={() => shareEntry()} disabled={sharingEntry}><Share2 size={17} /> {sharingEntry ? "Sharing…" : "Share with contractor-demo"}</button></>}</div></div>}
    {notice && <div className="toast"><CheckCircle2 size={18} />{notice}<button onClick={() => setNotice("")}><X size={16} /></button></div>}
  </div>;
}

function AuthScreen({ mode, setMode, name, setName, email, setEmail, password, setPassword, role, setRole, error, submitting, onSubmit }: {
  mode: "login" | "signup"; setMode: (mode: "login" | "signup") => void; name: string; setName: (v: string) => void;
  email: string; setEmail: (v: string) => void; password: string; setPassword: (v: string) => void;
  role: Role; setRole: (v: Role) => void; error: string; submitting: boolean; onSubmit: () => void;
}) {
  return <div className="auth-shell"><div className="auth-card"><div className="brand auth-brand"><div className="brand-mark"><BookOpen size={24} /></div><div><strong>Kaamsathi</strong><small>Your work. Your records.</small></div></div><span className="eyebrow">A SIMPLE WORK DIARY</span><h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1><p className="auth-subtitle">Keep your work records, hours and payments in one place.</p>{mode === "signup" && <><Field label="Your name" value={name} onChange={setName} placeholder="Enter your full name" /><div className="field"><label>I am joining as</label><div className="choice-row"><button className={`choice ${role === "worker" ? "choice-selected" : ""}`} onClick={() => setRole("worker")}>Worker</button><button className={`choice ${role === "contractor" ? "choice-selected" : ""}`} onClick={() => setRole("contractor")}>Contractor</button></div></div></>}<Field label="Email address" value={email} onChange={setEmail} placeholder="you@example.com" /><div className="field"><label>Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" onKeyDown={e => { if (e.key === "Enter" && !submitting) onSubmit(); }} /></div>{error && <p className="auth-error">{error}</p>}<button className="primary-button auth-submit" onClick={onSubmit} disabled={submitting}>{submitting ? role === "worker" ? "Registering worker..." : "Signing in..." : mode === "login" ? "Log in" : "Create account"} <ChevronRight size={18} /></button><p className="auth-switch">{mode === "login" ? "New to Kaamsathi?" : "Already have an account?"} <button onClick={() => !submitting && setMode(mode === "login" ? "signup" : "login")}>{mode === "login" ? "Create account" : "Log in"}</button></p><p className="auth-disclaimer">Prototype mode: local demo sign-in, account details, and work opportunities are browser-only; worker connection profiles, requests, and diary entries are saved by the backend. This is not secure production authentication.</p></div></div>;
}
function PageHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) { return <div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>; }
function Dashboard({ role, name, entries, expectedPay, paymentsReceived, onNavigate }: { role: Role; name: string; entries: DiaryEntry[]; expectedPay: number; paymentsReceived: number; onNavigate: (page: Page) => void }) {
  return <section>
    <PageHeading title={`Hello, ${name}!`} subtitle="What would you like to do today?" />
    {role === "contractor" && <div className="info-banner" role="status"><AlertCircle size={18} /><span>Workers record their own hours and payments. Here you can review entries they choose to share.</span></div>}
    <div className="hero-card">
      <div className="hero-copy">
        <span className="eyebrow">{role === "worker" ? "YOUR PERSONAL WORK DIARY" : "WORKER-SHARED RECORDS"}</span>
        <h2>{role === "worker" ? "Keep your work records simple." : "Review worker-shared records."}</h2>
        <p>{role === "worker" ? "Record your work, check your payments and share only what you choose." : "Review entries workers choose to share with you."}</p>
        {role === "worker" && <button className="primary-button" onClick={() => onNavigate("Add Entry")}><Mic size={18} /> Record your work</button>}
      </div>
      <div className="hero-illustration"><BookOpen size={82} strokeWidth={1.2} /></div>
    </div>
    {role === "worker"
      ? <div className="summary-grid">
          <SummaryCard label="Saved records" value={`${entries.length}`} icon={<CalendarDays />} />
          <SummaryCard label="Expected pay recorded" value={money(expectedPay)} icon={<Wallet />} />
          <SummaryCard label="Payments received" value={money(paymentsReceived)} icon={<CheckCircle2 />} />
        </div>
      : <div className="summary-grid"><SummaryCard label="Shared records" value={`${entries.length}`} icon={<Share2 />} /></div>}
    {role === "worker" && <div className="quick-grid">
      <button className="quick-card" onClick={() => onNavigate("Add Entry")}><span className="quick-icon"><Plus /></span><strong>Add an entry</strong><small>Enter or record work details</small><ChevronRight /></button>
      <button className="quick-card" onClick={() => onNavigate("My Diary")}><span className="quick-icon"><BookOpen /></span><strong>My Diary</strong><small>See your records</small><ChevronRight /></button>
      <button className="quick-card" onClick={() => onNavigate("Payments")}><span className="quick-icon"><Wallet /></span><strong>My Payments</strong><small>Check your money</small><ChevronRight /></button>
    </div>}
    <div className="panel">
      <div className="panel-heading"><div><h3>{role === "worker" ? "Recent work" : "Recent shared records"}</h3><p>{role === "worker" ? "Your latest diary entries" : "Entries workers chose to share"}</p></div><button className="text-button" onClick={() => onNavigate(role === "worker" ? "My Diary" : "Shared Records")}>See all</button></div>
      {entries.slice(0, 3).map(entry => <EntryCard key={entry.id} entry={entry} onClick={() => onNavigate(role === "worker" ? "My Diary" : "Shared Records")} />)}
      {entries.length === 0 && <EmptyState title={role === "worker" ? "Start your diary" : "No shared records yet"} text={role === "worker" ? "Your saved entries will appear here." : "Entries workers choose to share will appear in Shared Records."} />}
    </div>
    {role === "worker" && <div className="tip-banner"><HardHat size={22} /><div><strong>Looking for your next job?</strong><p>Set your availability so contractors can find you.</p></div><button className="secondary-button small" onClick={() => onNavigate("Find Work")}>Find work</button></div>}
  </section>;
}
function SummaryCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="summary-card"><span className="summary-icon">{icon}</span><span className="summary-label">{label}</span><strong>{value}</strong></div>; }
function AgreementCard({ agreement, role, pending, suggestion, onSuggestionChange, onShare, onRespond }: {
  agreement: WorkAgreement;
  role: Role;
  pending: boolean;
  suggestion: string;
  onSuggestionChange: (value: string) => void;
  onShare: (id: number) => void;
  onRespond: (id: number, responseType: ContractorResponse["response_type"]) => void;
}) {
  const latestResponse = agreement.responses[agreement.responses.length - 1];
  const statusLabel = latestResponse
    ? responseLabel(latestResponse.response_type)
    : agreement.share ? "Shared · awaiting response" : "Draft";
  const statusClass = latestResponse?.response_type === "acknowledge"
    ? "acknowledged"
    : latestResponse?.response_type === "disagree"
      ? "disputed"
      : agreement.share ? "pending" : "private";
  const payBasisLabel = {
    daily: "Daily",
    hourly: "Hourly",
    task: "Per task",
  }[agreement.pay_basis];

  return <article className="panel agreement-card">
    <div className="panel-heading"><div><small className="eyebrow">PLANNED / AGREED TERMS</small><h3>{agreement.work_description}</h3><p>Agreement date: {formatDate(agreement.agreement_date)} · Saved: {formatTimestamp(agreement.created_at)}</p></div><span className={`status-pill ${statusClass}`}>{statusLabel}</span></div>
    <div className="detail-grid">
      <span>Agreed pay terms<strong>{money(agreement.pay_amount)} · {payBasisLabel}</strong></span>
      <span>Expected hours (agreed)<strong>{agreement.expected_hours ?? "Not specified"}</strong></span>
      <span>Overtime terms (agreed)<strong>{agreement.overtime_terms || "Not specified"}</strong></span>
      <span>Payment frequency<strong>{agreement.payment_frequency}</strong></span>
      <span>Work site<strong>{agreement.work_site}</strong></span>
      <span>Shared at<strong>{agreement.share ? formatTimestamp(agreement.share.shared_at) : "Not shared"}</strong></span>
    </div>
    <div className="agreement-responses">
      <strong>Responses to this agreement</strong>
      {agreement.responses.length === 0
        ? <p className="small-note">{agreement.share ? "No response recorded yet." : "This draft has not been shared."}</p>
        : agreement.responses.map(response => <div className="response-item" key={response.id}>
          <p><strong>{responseLabel(response.response_type)}</strong><small>{formatTimestamp(response.response_timestamp)}</small></p>
          {Object.keys(response.suggested_values).length > 0 && <p>Suggested values: <code>{JSON.stringify(response.suggested_values)}</code></p>}
        </div>)}
    </div>
    {role === "worker" && !agreement.share && <div className="form-actions"><button className="primary-button" onClick={() => onShare(agreement.id)} disabled={pending}>{pending ? "Sharing…" : "Share with contractor-demo"}</button></div>}
    {role === "contractor" && agreement.share && <div className="agreement-response-form">
      <div className="field"><label htmlFor={`agreement-suggestion-${agreement.id}`}>Suggested correction (optional unless submitting a correction)</label><textarea id={`agreement-suggestion-${agreement.id}`} rows={2} value={suggestion} onChange={event => onSuggestionChange(event.target.value)} placeholder="Describe the change you suggest. It will not edit the worker's terms." /></div>
      <div className="inline-actions">
        <button className="primary-button small" onClick={() => onRespond(agreement.id, "acknowledge")} disabled={pending}>Acknowledge</button>
        <button className="secondary-button small" onClick={() => onRespond(agreement.id, "suggest_correction")} disabled={pending || !suggestion.trim()}>Suggest correction</button>
        <button className="secondary-button small" onClick={() => onRespond(agreement.id, "disagree")} disabled={pending}>Disagree</button>
      </div>
    </div>}
  </article>;
}
function EntryCard({ entry, onClick }: { entry: DiaryEntry; onClick: () => void }) { return <button className="entry-card" onClick={onClick}><span className="entry-symbol"><FileText size={20} /></span><span className="entry-main"><strong>{entry.title}</strong><small>{formatDate(entry.date)} · {entry.type} · {entry.site}</small></span><span className="entry-value">{entry.hours ? `${entry.hours} hrs` : entry.amount ? money(entry.amount) : ""}</span><span className={`status-pill ${entry.shareStatus.toLowerCase()}`}>{entry.shareStatus}</span><ChevronRight className="entry-chevron" size={17} /></button>; }
function Field({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: string }) { return <div className="field"><label>{label}</label><input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} /></div>; }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty-state"><BookOpen size={32} /><strong>{title}</strong><p>{text}</p></div>; }

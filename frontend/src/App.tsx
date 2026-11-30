import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen, BriefcaseBusiness, CalendarDays, Check, ChevronRight, ClipboardList,
  FileText, Handshake, Home, LogOut, Menu, Mic, Plus, Search, Share2, Users,
  Wallet, Bell, UserRound, X, Clock3, MapPin, CheckCircle2, AlertCircle,
  Download, Eye, Pencil, HardHat, Square, Volume2, Pause, Play
} from "lucide-react";
import type { DiaryEntry, EntryType, PaymentItem, Role, ShareStatus, WorkOpportunity } from "./types";
import { apiRequest } from "./api";

type Page = "Home" | "My Diary" | "Add Entry" | "Shared Records" | "Payments" | "Agreements" | "Work History" | "Find Work" | "Workers" | "Find Workers" | "Profile";
type Account = { name: string; email: string; password: string; role: Role; phone: string; skill: string; area: string; language: string };
const today = () => new Date().toISOString().slice(0, 10);
function load<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function money(value: number) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value); }
function formatDate(value: string) { return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); }
const workerMenu: { label: Page; icon: typeof Home }[] = [
  { label: "Home", icon: Home }, { label: "My Diary", icon: BookOpen }, { label: "Shared Records", icon: Share2 },
  { label: "Payments", icon: Wallet }, { label: "Find Work", icon: BriefcaseBusiness }, { label: "Work History", icon: ClipboardList },
  { label: "Agreements", icon: Handshake }, { label: "Profile", icon: UserRound }
];
const contractorMenu: { label: Page; icon: typeof Home }[] = [
  { label: "Home", icon: Home }, { label: "My Diary", icon: BookOpen }, { label: "Workers", icon: Users },
  { label: "Shared Records", icon: Share2 }, { label: "Payments", icon: Wallet }, { label: "Find Workers", icon: Search },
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
  const [page, setPage] = useState<Page>("Home");
  const [entries, setEntries] = useState<DiaryEntry[]>(() => session?.email ? load(`ks-entries-${session.email.toLowerCase()}`, []) : []);
  const [payments, setPayments] = useState<PaymentItem[]>(() => session?.email ? load(`ks-payments-${session.email.toLowerCase()}`, []) : []);
  const [opportunities, setOpportunities] = useState<WorkOpportunity[]>(() => session?.email ? load(`ks-opportunities-${session.email.toLowerCase()}`, []) : []);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<DiaryEntry | null>(null);
  const [entryType, setEntryType] = useState<EntryType>("Work");
  const [entryDate, setEntryDate] = useState(today());
  const [entryTitle, setEntryTitle] = useState("");
  const [entryHours, setEntryHours] = useState("8");
  const [entryAmount, setEntryAmount] = useState("");
  const [entrySite, setEntrySite] = useState("");
  const [entryNotes, setEntryNotes] = useState("");
  const [searchText, setSearchText] = useState("");
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileSkill, setProfileSkill] = useState("");
  const [profileArea, setProfileArea] = useState("");
  const [profileLanguage, setProfileLanguage] = useState("Hindi");
  const [voiceLanguage, setVoiceLanguage] = useState("hi-IN");
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingTimerRef = useRef<number | null>(null);
  const [voiceText, setVoiceText] = useState("");
  const [voiceMessage, setVoiceMessage] = useState("Choose a language, then start recording.");
  const [audioUrl, setAudioUrl] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const userKey = session?.email.toLowerCase() ?? "";
  const [dataOwner, setDataOwner] = useState(userKey);
  const role = session?.role ?? "worker";
  const menu = role === "worker" ? workerMenu : contractorMenu;
  const visibleEntries = useMemo(() => entries.filter(e => e.ownerRole === role), [entries, role]);
  const filteredEntries = visibleEntries.filter(e => `${e.title} ${e.type} ${e.site} ${e.notes}`.toLowerCase().includes(searchText.toLowerCase()));
  const earnings = payments.filter(p => p.kind === "Earning").reduce((sum, p) => sum + p.amount, 0);
  const advances = payments.filter(p => p.kind === "Advance").reduce((sum, p) => sum + p.amount, 0);
  const received = payments.filter(p => p.kind === "Payment received").reduce((sum, p) => sum + p.amount, 0);
  const balance = Math.max(0, earnings - advances - received);

  useEffect(() => { if (session) localStorage.setItem("ks-session", JSON.stringify(session)); else localStorage.removeItem("ks-session"); }, [session]);
  
  useEffect(() => {
    if (!userKey) return;

    let cancelled = false;

    setPayments(load(`ks-payments-${userKey}`, []));
    setOpportunities(load(`ks-opportunities-${userKey}`, []));
    setDataOwner(userKey);

    setProfileName(session?.name ?? "");
    setProfilePhone(session?.phone ?? "");
    setProfileSkill(session?.skill ?? "");
    setProfileArea(session?.area ?? "");
    setProfileLanguage(session?.language ?? "Hindi");

    async function loadBackendEntries() {
      try {
        const response = await apiRequest<{
          entries: Array<{
            id: number;
            date: string | null;
            type: string;
            recognized_text: string;
            site_name: string | null;
            hours: number | null;
            amount: number | null;
          }>;
        }>("/api/entries");

        if (cancelled) return;

        const typeMap: Record<string, EntryType> = {
          work_hours: "Work",
          overtime: "Overtime",
          advance: "Advance",
          payment: "Payment",
        };

        const backendEntries: DiaryEntry[] = response.entries
          .slice()
          .reverse()
          .map(entry => ({
            id: `API-${entry.id}`,
            date: entry.date || "",
            type: typeMap[entry.type] ?? "Work",
            title: entry.recognized_text,
            hours: entry.hours ?? undefined,
            amount: entry.amount ?? undefined,
            site: entry.site_name || "Not specified",
            notes: "",
            ownerRole: role,
            shareStatus: "Private",
          }));

        setEntries(backendEntries);
      } catch (error) {
        if (cancelled) return;

        showNotice("Could not load diary from the backend. Showing saved browser entries.");
        setEntries(load(`ks-entries-${userKey}`, []));
      }
    }

    loadBackendEntries();

    return () => {
      cancelled = true;
    };
  }, [userKey]);

  useEffect(() => { if (userKey && dataOwner === userKey) localStorage.setItem(`ks-entries-${userKey}`, JSON.stringify(entries)); }, [entries, userKey]);
  useEffect(() => { if (userKey && dataOwner === userKey) localStorage.setItem(`ks-payments-${userKey}`, JSON.stringify(payments)); }, [payments, userKey]);
  useEffect(() => { if (userKey && dataOwner === userKey) localStorage.setItem(`ks-opportunities-${userKey}`, JSON.stringify(opportunities)); }, [opportunities, userKey]);
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (recordingTimerRef.current !== null) window.clearInterval(recordingTimerRef.current);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  function showNotice(message: string) { setNotice(message); window.setTimeout(() => setNotice(""), 3500); }
  function authenticate() {
    setAuthError("");
    const email = authEmail.trim().toLowerCase();
    if (!email || !authPassword) { setAuthError("Enter your email and password to continue."); return; }
    const accounts = load<Account[]>("ks-accounts", []);
    if (authMode === "signup") {
      if (!authName.trim()) { setAuthError("Please enter your name."); return; }
      if (authPassword.length < 6) { setAuthError("Use a password with at least 6 characters."); return; }
      if (accounts.some(a => a.email.toLowerCase() === email)) { setAuthError("An account with this email already exists. Please log in."); return; }
      const account: Account = { name: authName.trim(), email, password: authPassword, role: authRole, phone: "", skill: "", area: "", language: "Hindi" };
      localStorage.setItem("ks-accounts", JSON.stringify([...accounts, account]));
      setSession(account); setPage("Home");
    } else {
      const account = accounts.find(a => a.email.toLowerCase() === email && a.password === authPassword);
      if (!account) { setAuthError("Account not found or password is incorrect. Create an account if this is your first visit."); return; }
      setSession(account); setPage("Home");
    }
  }
  function logout() { stopRecording(); setSession(null); setPage("Home"); setAuthMode("login"); setAuthPassword(""); setSelectedEntry(null); }
  
  async function saveEntry() {
    if (!entryTitle.trim()) {
      showNotice("Please add a short description before saving.");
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

    if (
      (hours !== null && (!Number.isFinite(hours) || hours <= 0)) ||
      (amount !== null && (!Number.isFinite(amount) || amount <= 0))
    ) {
      showNotice(
        entryType === "Work" || entryType === "Overtime"
          ? "Please enter valid positive hours."
          : "Please enter a valid positive amount."
      );
      return;
    }

    const recognizedText = [entryTitle.trim(), entryNotes.trim()]
      .filter(Boolean)
      .join(" — ");

    try {
      const saved = await apiRequest<{
        id: number;
        date: string | null;
        type: string;
        recognized_text: string;
        site_name: string | null;
        hours: number | null;
        amount: number | null;
      }>("/api/entries", {
        method: "POST",
        body: JSON.stringify({
          confirmed: true,
          type: backendType,
          recognized_text: recognizedText,
          date: entryDate,
          site_name: entrySite.trim() || null,
          hours,
          amount,
          visibility: "private",
        }),
      });

      const newEntry: DiaryEntry = {
        id: `API-${saved.id}`,
        date: saved.date || entryDate,
        type: entryType,
        title: saved.recognized_text,
        hours: saved.hours ?? undefined,
        amount: saved.amount ?? undefined,
        site: saved.site_name || "Not specified",
        notes: "",
        ownerRole: role,
        shareStatus: "Private",
      };

      setEntries(current => [newEntry, ...current]);

      setEntryTitle("");
      setEntryHours("8");
      setEntryAmount("");
      setEntrySite("");
      setEntryNotes("");
      setVoiceText("");

      setPage("My Diary");
      showNotice("Your entry has been saved to the KaamSaathi backend.");
    } catch (error) {
      showNotice(
        error instanceof Error
          ? `Could not save entry: ${error.message}`
          : "Could not save entry. Please try again."
      );
    }
  }

  function shareEntry() {
    if (!selectedEntry) return;
    const name = window.prompt("Enter the connected contractor's name or unique ID:");
    if (!name?.trim()) return;
    setEntries(current => current.map(e => e.id === selectedEntry.id ? { ...e, shareStatus: "Pending", sharedWith: name.trim() } : e));
    setSelectedEntry(null); showNotice("Only this selected entry has been marked for sharing in this demo.");
  }
  function updateEntryStatus(id: string, status: ShareStatus) { setEntries(current => current.map(e => e.id === id ? { ...e, shareStatus: status } : e)); showNotice(status === "Acknowledged" ? "Record acknowledged." : "Record marked for review."); }
  function saveProfile() {
    if (!session || !profileName.trim()) { showNotice("Please enter your name."); return; }
    const updated = { ...session, name: profileName.trim(), phone: profilePhone.trim(), skill: profileSkill.trim(), area: profileArea.trim(), language: profileLanguage };
    setSession(updated);
    const accounts = load<Account[]>("ks-accounts", []);
    localStorage.setItem("ks-accounts", JSON.stringify(accounts.map(a => a.email.toLowerCase() === userKey ? updated : a)));
    setProfileEditing(false); showNotice("Your profile has been saved on this device.");
  }
  async function startRecording() {
    setVoiceMessage("Requesting microphone permission…");
    setVoiceText("");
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
  function useTranscript() {
    if (!voiceText.trim()) { showNotice("Record or type your sentence first."); return; }
    setEntryTitle(voiceText.trim()); setEntryNotes("Voice transcript: " + voiceText.trim()); showNotice("Transcript added to the entry form. Check the details and save.");
  }
  function recordPayment() {
    const amountText = window.prompt("Enter payment amount in rupees:", "500");
    const amount = Number(amountText);
    if (!amountText || !Number.isFinite(amount) || amount <= 0) return;
    const item: PaymentItem = { id: `P-${Date.now()}`, date: today(), description: role === "worker" ? "Payment received (demo)" : "Payment made (demo)", amount, kind: role === "worker" ? "Payment received" : "Payment made", confirmation: "Awaiting confirmation" };
    setPayments(current => [item, ...current]); showNotice("Payment entry saved locally. It is not a real money transfer.");
  }
  function navigate(next: Page) { setPage(next); setMobileMenu(false); setSelectedEntry(null); }

  if (!session) return <AuthScreen mode={authMode} setMode={mode => { setAuthMode(mode); setAuthError(""); }} name={authName} setName={setAuthName} email={authEmail} setEmail={setAuthEmail} password={authPassword} setPassword={setAuthPassword} role={authRole} setRole={setAuthRole} error={authError} onSubmit={authenticate} />;
  const title = session.name;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><BookOpen size={23} /></div><div><strong>Kaamsathi</strong><small>Your work. Your records.</small></div><button className="icon-button close-menu" onClick={() => setMobileMenu(false)} aria-label="Close menu"><X /></button></div>
      <div className="role-switch"><span>Account type</span><div className="role-options"><span className="role-active role-static">{role === "worker" ? "Worker" : "Contractor"}</span></div></div>
      <p className="menu-label">MENU</p><nav className="nav-list">{menu.map(item => { const Icon = item.icon; return <button key={item.label} className={`nav-item ${page === item.label ? "nav-active" : ""}`} onClick={() => navigate(item.label)}><Icon size={19} /><span>{item.label}</span><ChevronRight className="nav-arrow" size={15} /></button>; })}</nav>
      <div className="sidebar-help"><AlertCircle size={18} /><span>Demo mode · Data saved on this device</span></div>
      <div className="sidebar-footer"><span className="avatar">{title.charAt(0).toUpperCase()}</span><div><strong>{title}</strong><small>{role === "worker" ? "Worker account" : "Contractor account"}</small></div><button className="icon-button" onClick={logout} aria-label="Log out"><LogOut size={17} /></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu /></button><div className="breadcrumb">Kaamsathi<ChevronRight size={14} /> <strong>{page}</strong></div><div className="top-actions"><button className="icon-button" aria-label="Notifications" onClick={() => showNotice("You are all caught up.")}><Bell /></button><span className="top-avatar">{title.charAt(0).toUpperCase()}</span></div></header>
      <div className="content">
        {page === "Home" && <Dashboard role={role} name={title} entries={visibleEntries} earnings={earnings} balance={balance} onNavigate={navigate} />}
        {page === "My Diary" && <section><PageHeading title="My Diary" subtitle="Your daily work records, all in one place." action={<button className="primary-button" onClick={() => navigate("Add Entry")}><Plus size={18} /> Add an entry</button>} /><div className="toolbar"><div className="search-box"><Search size={18} /><input value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Search your records" /></div><span className="muted">{filteredEntries.length} records</span></div><div className="entry-list">{filteredEntries.map(entry => <EntryCard key={entry.id} entry={entry} onClick={() => setSelectedEntry(entry)} />)}</div>{filteredEntries.length === 0 && <EmptyState title="Your diary is empty" text="Add an entry manually or record your work using the microphone." />}</section>}
        {page === "Add Entry" && <section><PageHeading title="Record your work" subtitle="Speak or type your work details, review them, and save your entry." /><div className="form-card"><div className="entry-method"><div className="method-icon"><Mic /></div><div><strong>Voice entry</strong><p>Record audio in your browser. Speech-to-text availability depends on browser support; you can always edit or type the transcript.</p></div></div>
          <div className="field"><label>Recognition language</label><select value={voiceLanguage} onChange={e => setVoiceLanguage(e.target.value)}><option value="hi-IN">हिन्दी — Hindi</option><option value="gu-IN">ગુજરાતી — Gujarati</option><option value="en-IN">English (India)</option></select></div>
          <div className="voice-panel"><div className={`voice-indicator ${recording ? "voice-active" : ""}`}><Mic size={26} /></div><div className="voice-controls">{!recording ? <button className="primary-button" onClick={startRecording}><Mic size={18} /> Start recording</button> : <button className="stop-button" onClick={stopRecording}><Square size={16} /> Stop recording</button>}{recording && <span className="recording-time">{String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:{String(recordingSeconds % 60).padStart(2, "0")}</span>}{audioUrl && <audio controls src={audioUrl} />}</div><p className="small-note">{voiceMessage}</p></div>
          <label>Recognized sentence / transcript</label><textarea rows={4} value={voiceText} onChange={e => setVoiceText(e.target.value)} placeholder="Your recognized words will appear here. You can also type them manually." /><div className="voice-text-actions"><button className="secondary-button" onClick={speakText}><Volume2 size={17} /> Listen to text</button><button className="secondary-button" onClick={useTranscript}><Check size={17} /> Use this text</button></div>
          <label>Entry type</label><div className="choice-row">{(["Work", "Overtime", "Advance", "Payment"] as EntryType[]).map(t => <button key={t} className={`choice ${entryType === t ? "choice-selected" : ""}`} onClick={() => setEntryType(t)}>{t}</button>)}</div>
          <div className="form-grid"><Field label="Short description" value={entryTitle} onChange={setEntryTitle} placeholder="Example: Masonry work" /><Field label="Date" type="date" value={entryDate} onChange={setEntryDate} /><Field label="Hours (if relevant)" value={entryHours} onChange={setEntryHours} placeholder="8" /><Field label="Amount in rupees (if relevant)" value={entryAmount} onChange={setEntryAmount} placeholder="Example: 500" /><Field label="Work site" value={entrySite} onChange={setEntrySite} placeholder="Example: Site A" /></div><label>Extra details (optional)</label><textarea value={entryNotes} onChange={e => setEntryNotes(e.target.value)} placeholder="Add any other details..." rows={3} /><div className="privacy-note"><Eye size={17} /><span>This entry will be <strong>private</strong> unless you choose to share it later.</span></div><div className="form-actions"><button className="secondary-button" onClick={() => navigate("My Diary")}>Cancel</button><button className="primary-button" onClick={saveEntry}><Check size={18} /> Save my entry</button></div></div></section>}
        {page === "Shared Records" && <section><PageHeading title="Shared Records" subtitle="Only records marked for sharing appear here." /><div className="info-banner"><Share2 size={19} /><span>This is a local demo. Cross-account sharing requires the backend.</span></div><div className="entry-list">{entries.filter(e => e.shareStatus !== "Private").map(entry => <div className="record-row" key={entry.id}><EntryCard entry={entry} onClick={() => setSelectedEntry(entry)} />{role === "contractor" && entry.shareStatus === "Pending" && <div className="inline-actions"><button className="primary-button small" onClick={() => updateEntryStatus(entry.id, "Acknowledged")}>Confirm record</button><button className="secondary-button small" onClick={() => updateEntryStatus(entry.id, "Disputed")}>Something is wrong</button></div>}</div>)}</div>{entries.every(e => e.shareStatus === "Private") && <EmptyState title="No shared records yet" text="Records shared through the backend will appear here." />}</section>}
        {page === "Payments" && <section><PageHeading title="Payments" subtitle="Keep track of earnings, advances and payments." action={<button className="primary-button" onClick={recordPayment}><Plus size={18} /> Add payment record</button>} /><div className="summary-grid"><SummaryCard label="Total earnings" value={money(earnings)} icon={<Wallet />} /><SummaryCard label="Advances" value={money(advances)} icon={<CalendarDays />} /><SummaryCard label="Payments received" value={money(received)} icon={<CheckCircle2 />} /><SummaryCard label="Remaining balance" value={money(balance)} icon={<Clock3 />} /></div><div className="panel"><h3>Payment records</h3>{payments.length === 0 ? <EmptyState title="No payment records" text="Payment records you add will appear here." /> : payments.map(p => <div className="payment-row" key={p.id}><div><strong>{p.description}</strong><small>{formatDate(p.date)} · {p.kind}</small></div><div className="payment-amount">{money(p.amount)}<small>{p.confirmation}</small></div></div>)}</div><p className="small-note">Demo records only. This app does not transfer money or confirm a real payment.</p></section>}
        {page === "Agreements" && <section><PageHeading title="Work Agreements" subtitle="Keep the agreed work terms clear for both people." /><div className="panel agreement-panel"><div className="agreement-icon"><Handshake /></div><div><h3>Work agreement</h3><p>Review daily wage, working hours, overtime rate, payment frequency and work location together.</p></div><div className="agreement-fields"><span>Worker <strong>To be connected</strong></span><span>Contractor <strong>To be connected</strong></span><span>Payment terms <strong>To be agreed</strong></span></div><div className="status-line"><AlertCircle size={17} /> Backend connection required for shared acknowledgement</div></div><p className="small-note">A digital acknowledgement in this prototype is not a guarantee of legal enforceability.</p></section>}
        {page === "Work History" && <section><PageHeading title="My Work History" subtitle="Your personal record of previous work." action={<button className="secondary-button" onClick={() => showNotice("Export feature can be connected after backend integration.")}><Download size={17} /> Export</button>} /><div className="entry-list">{visibleEntries.map(e => <EntryCard key={e.id} entry={e} onClick={() => setSelectedEntry(e)} />)}</div>{visibleEntries.length === 0 && <EmptyState title="No work history yet" text="Your saved diary entries will build your work history." />}</section>}
        {page === "Find Work" && <section><PageHeading title="Find Work" subtitle="Set your availability for work opportunities." /><div className="panel availability-panel"><p>Update your skill and preferred area in your profile. Worker discovery will be enabled after backend integration.</p><button className="secondary-button" onClick={() => navigate("Profile")}>Update my profile</button></div></section>}
        {page === "Workers" && <section><PageHeading title="Workers" subtitle="Your connected workers will appear here after backend integration." /><EmptyState title="No connected workers" text="Worker connections require the backend." /></section>}
        {page === "Find Workers" && <section><PageHeading title="Find Workers" subtitle="Discover workers who have opted in to work opportunities." /><EmptyState title="Worker discovery is not connected" text="This feature requires backend support and worker consent." /></section>}
        {page === "Profile" && <section><PageHeading title="My Profile" subtitle="Edit your personal and work details." action={!profileEditing ? <button className="secondary-button" onClick={() => setProfileEditing(true)}><Pencil size={16} /> Edit profile</button> : undefined} /><div className="panel profile-panel"><span className="avatar profile-avatar">{profileName.charAt(0).toUpperCase()}</span>{profileEditing ? <><div className="form-grid"><Field label="Full name" value={profileName} onChange={setProfileName} /><Field label="Phone number" value={profilePhone} onChange={setProfilePhone} /><Field label="Skill / work category" value={profileSkill} onChange={setProfileSkill} /><Field label="Preferred area" value={profileArea} onChange={setProfileArea} /><div className="field"><label>Preferred language</label><select value={profileLanguage} onChange={e => setProfileLanguage(e.target.value)}><option>Hindi</option><option>Gujarati</option><option>English</option></select></div></div><div className="form-actions"><button className="secondary-button" onClick={() => setProfileEditing(false)}>Cancel</button><button className="primary-button" onClick={saveProfile}><Check size={17} /> Save profile</button></div></> : <><h3>{session.name}</h3><p>{role === "worker" ? "Worker" : "Contractor"} · {session.email}</p><div className="profile-line">Phone number <strong>{session.phone || "Not added"}</strong></div><div className="profile-line">Skill <strong>{session.skill || "Not added"}</strong></div><div className="profile-line">Preferred area <strong>{session.area || "Not added"}</strong></div><div className="profile-line">Language <strong>{session.language || "Hindi"}</strong></div><div className="profile-line">Privacy <strong>Private by default</strong></div></>}</div></section>}
      </div>
    </main>
    {mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}
    {selectedEntry && <div className="modal-backdrop" onClick={() => setSelectedEntry(null)}><div className="modal" onClick={e => e.stopPropagation()}><div className="modal-head"><h2>Entry details</h2><button className="icon-button" onClick={() => setSelectedEntry(null)}><X /></button></div><p className="muted">{formatDate(selectedEntry.date)} · {selectedEntry.type}</p><h3>{selectedEntry.title}</h3><div className="detail-grid"><span>Hours <strong>{selectedEntry.hours ?? "—"}</strong></span><span>Amount <strong>{selectedEntry.amount ? money(selectedEntry.amount) : "—"}</strong></span><span>Work site <strong>{selectedEntry.site}</strong></span><span>Sharing <strong>{selectedEntry.shareStatus}</strong></span></div><p>{selectedEntry.notes || "No extra details."}</p>{selectedEntry.shareStatus === "Private" && <><p className="small-note">Only this selected entry can be shared. Cross-account delivery is not active in this frontend-only demo.</p><button className="primary-button full" onClick={shareEntry}><Share2 size={17} /> Prepare to share selected entry</button></>}</div></div>}
    {notice && <div className="toast"><CheckCircle2 size={18} />{notice}<button onClick={() => setNotice("")}><X size={16} /></button></div>}
  </div>;
}

function AuthScreen({ mode, setMode, name, setName, email, setEmail, password, setPassword, role, setRole, error, onSubmit }: {
  mode: "login" | "signup"; setMode: (mode: "login" | "signup") => void; name: string; setName: (v: string) => void;
  email: string; setEmail: (v: string) => void; password: string; setPassword: (v: string) => void;
  role: Role; setRole: (v: Role) => void; error: string; onSubmit: () => void;
}) {
  return <div className="auth-shell"><div className="auth-card"><div className="brand auth-brand"><div className="brand-mark"><BookOpen size={24} /></div><div><strong>Kaamsathi</strong><small>Your work. Your records.</small></div></div><span className="eyebrow">A SIMPLE WORK DIARY</span><h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1><p className="auth-subtitle">Keep your work records, hours and payments in one place.</p>{mode === "signup" && <><Field label="Your name" value={name} onChange={setName} placeholder="Enter your full name" /><div className="field"><label>I am joining as</label><div className="choice-row"><button className={`choice ${role === "worker" ? "choice-selected" : ""}`} onClick={() => setRole("worker")}>Worker</button><button className={`choice ${role === "contractor" ? "choice-selected" : ""}`} onClick={() => setRole("contractor")}>Contractor</button></div></div></>}<Field label="Email address" value={email} onChange={setEmail} placeholder="you@example.com" /><div className="field"><label>Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" onKeyDown={e => { if (e.key === "Enter") onSubmit(); }} /></div>{error && <p className="auth-error">{error}</p>}<button className="primary-button auth-submit" onClick={onSubmit}>{mode === "login" ? "Log in" : "Create account"} <ChevronRight size={18} /></button><p className="auth-switch">{mode === "login" ? "New to Kaamsathi?" : "Already have an account?"} <button onClick={() => setMode(mode === "login" ? "signup" : "login")}>{mode === "login" ? "Create account" : "Log in"}</button></p><p className="auth-disclaimer">Prototype mode: accounts and data are stored only in this browser on this device. This is not secure production authentication. Connect the backend before using real personal information.</p></div></div>;
}
function PageHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) { return <div className="page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>; }
function Dashboard({ role, name, entries, earnings, balance, onNavigate }: { role: Role; name: string; entries: DiaryEntry[]; earnings: number; balance: number; onNavigate: (page: Page) => void }) {
  return <section><PageHeading title={`Hello, ${name}!`} subtitle="What would you like to do today?" /><div className="hero-card"><div className="hero-copy"><span className="eyebrow">YOUR PERSONAL WORK DIARY</span><h2>Keep your work records simple.</h2><p>Record your work, check your payments and share only what you choose.</p><button className="primary-button" onClick={() => onNavigate("Add Entry")}><Mic size={18} /> Record your work</button></div><div className="hero-illustration"><BookOpen size={82} strokeWidth={1.2} /></div></div><div className="summary-grid"><SummaryCard label="Saved records" value={`${entries.length}`} icon={<CalendarDays />} /><SummaryCard label="Total earnings" value={money(earnings)} icon={<Wallet />} /><SummaryCard label="Remaining balance" value={money(balance)} icon={<Clock3 />} /></div><div className="quick-grid"><button className="quick-card" onClick={() => onNavigate("Add Entry")}><span className="quick-icon"><Plus /></span><strong>Add an entry</strong><small>Enter or record work details</small><ChevronRight /></button><button className="quick-card" onClick={() => onNavigate("My Diary")}><span className="quick-icon"><BookOpen /></span><strong>My Diary</strong><small>See your records</small><ChevronRight /></button><button className="quick-card" onClick={() => onNavigate("Payments")}><span className="quick-icon"><Wallet /></span><strong>My Payments</strong><small>Check your money</small><ChevronRight /></button></div><div className="panel"><div className="panel-heading"><div><h3>Recent work</h3><p>Your latest diary entries</p></div><button className="text-button" onClick={() => onNavigate("My Diary")}>See all</button></div>{entries.slice(0, 3).map(e => <EntryCard key={e.id} entry={e} onClick={() => onNavigate("My Diary")} />)}{entries.length === 0 && <EmptyState title="Start your diary" text="Your saved entries will appear here." />}</div>{role === "worker" && <div className="tip-banner"><HardHat size={22} /><div><strong>Looking for your next job?</strong><p>Set your availability so contractors can find you.</p></div><button className="secondary-button small" onClick={() => onNavigate("Find Work")}>Find work</button></div>}</section>;
}
function SummaryCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="summary-card"><span className="summary-icon">{icon}</span><span className="summary-label">{label}</span><strong>{value}</strong></div>; }
function EntryCard({ entry, onClick }: { entry: DiaryEntry; onClick: () => void }) { return <button className="entry-card" onClick={onClick}><span className="entry-symbol"><FileText size={20} /></span><span className="entry-main"><strong>{entry.title}</strong><small>{formatDate(entry.date)} · {entry.type} · {entry.site}</small></span><span className="entry-value">{entry.hours ? `${entry.hours} hrs` : entry.amount ? money(entry.amount) : ""}</span><span className={`status-pill ${entry.shareStatus.toLowerCase()}`}>{entry.shareStatus}</span><ChevronRight className="entry-chevron" size={17} /></button>; }
function Field({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: string }) { return <div className="field"><label>{label}</label><input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} /></div>; }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty-state"><BookOpen size={32} /><strong>{title}</strong><p>{text}</p></div>; }

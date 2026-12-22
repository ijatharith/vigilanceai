import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {createScene} from "./scene";
import {actionSound, createSound, draftReady} from "./sound";
import {caseEvents, createNotifier, dueReminders, shouldNotify, tabTitle, toastText} from "./alerts";
import {mitreName, ruleInfo, ruleSummary} from "./rules";
import {attackActivity} from "./activity";
import {createAmbience} from "./ambience";
import "./siege.css";

const sound = createSound();
const notifier = createNotifier();
const ambience = createAmbience();

async function api(path, data) {
  const res = await fetch("/api/siege" + path, data === undefined ? {} : {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(typeof body.detail === "string" ? body.detail : "Request could not be completed."), {status: res.status});
  return body;
}

const clock = (value) => value ? new Date(value).toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"}) : "";
const shortId = (value) => value.slice(0, 8);
const INVITE_HOURS = [[1, "1 hour"], [4, "4 hours"], [24, "24 hours"], [72, "3 days"], [168, "7 days"]];
const inviteCode = (value) => (value.includes("#") ? value.slice(value.lastIndexOf("#") + 1) : value).trim();
const eventDetailText = (d = {}) => {
  const parts = [d.member, d.role, d.username && "@" + d.username, d.recovery_for && "recovery for " + d.recovery_for, d.hours && d.hours + "h",
    d.machine && d.machine + " (" + d.address + ")", d.url, d.status && [d.endpoint, d.ip, d.account].filter(Boolean).join(" / "), d.cases_returned && d.cases_returned + " case(s) back to queue",
    d.reason && "\u201c" + d.reason + "\u201d"].filter(Boolean);
  return parts.join(" · ");
};
const eventCategory = (action) => {
  if (action === "Case deleted" || action === "Member deleted") return "deletions";
  if (["Joined", "Invite created", "Invite revoked", "Member revoked", "Credentials set", "Wazuh link updated", "Known machine added", "Known machine removed"].includes(action)) return "team";
  return "auth";
};
const eventBadgeClass = (action) => {
  if (["Case deleted", "Member deleted", "Member revoked", "Sign-in failed", "Invite rejected"].includes(action)) return "badge critical";
  if (["Joined", "Invite created", "Invite revoked", "Credentials set", "Wazuh link updated", "Known machine added"].includes(action)) return "badge outcome";
  return "badge neutral";
};
const slug = (value) => String(value || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const statusBadgeClass = (value) => "badge status status-" + slug(value);
const fortressState = (list) => {
  if (!list.length) return {cls: "clear", label: "No active cases"};
  const active = list.filter(c => c.status === "New");
  if (active.some(c => c.priority === "Critical")) return {cls: "critical", label: "Critical threat active"};
  if (active.some(c => c.priority === "High")) return {cls: "high", label: "High threat active"};
  return {cls: "contained", label: "Contained - under review or investigation"};
};
const timelineLabel = (a) => ({
  claim: "Case claimed",
  save: "Draft saved",
  submit: "Submitted for review",
  review: a.detail?.decision === "approve" ? "Draft approved" : a.detail?.decision === "revise" ? "Changes requested" : "Reviewed",
  resolve: "Case resolved",
  comment: "Comment added",
})[a.action] || a.action;

const DISPOSITIONS = [
  {id: "suspected_attempt", label: "Suspected attack attempt", help: "Evidence suggests an attempt, without establishing compromise."},
  {id: "possible_compromise", label: "Possible compromise - escalate", help: "Evidence warrants further investigation; compromise is not confirmed."},
  {id: "benign_activity", label: "Authorised / benign activity", help: "Analyst has a documented legitimate explanation."},
  {id: "false_positive", label: "False positive", help: "The detection does not represent malicious activity (not merely a failed attempt)."},
  {id: "insufficient_evidence", label: "Insufficient evidence", help: "Available information cannot support a stronger conclusion."},
];

const COVERAGE_LABELS = {
  not_checked: "Not checked",
  checking: "Checking context…",
  indexed_window: "Indexed window checked",
  partial: "Partial coverage",
  unavailable: "Source unavailable",
  identity_missing: "Identity missing",
  fixture: "Synthetic fixture",
};

const QUEUE_PAGE_SIZE = 25;
const DEFAULT_FILTERS = {priority: "", status: "", endpoint: "", ownership: "", sort: "recent"};
const coverageLabel = (value) => COVERAGE_LABELS[value] || String(value || "Not checked").replaceAll("_", " ");
const shortCoverageLabel = (value) => ({
  not_checked: "Not checked",
  checking: "Checking…",
  indexed_window: "Checked",
  partial: "Partial",
  unavailable: "Unavailable",
  identity_missing: "No identity",
  fixture: "Fixture",
})[value] || "Not checked";
const isIncompleteCoverage = (state) => ["not_checked", "partial", "unavailable", "identity_missing"].includes(state);

function Icon({name, size = 16, className}) {
  const props = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    className: className ? "svg-icon " + className : "svg-icon",
  };
  switch (name) {
    case "brand":
      return <svg {...props}><path d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5L12 2.5Z"/><path d="M12 7.5v9"/><path d="m8 10.5 4 3 4-3"/></svg>;
    case "play":
      return <svg {...props}><polygon points="7 5 19 12 7 19 7 5"/></svg>;
    case "pause":
      return <svg {...props}><line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/></svg>;
    case "moon":
      return <svg {...props}><path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7Z"/></svg>;
    case "sun":
      return <svg {...props}><circle cx="12" cy="12" r="4.2"/><line x1="12" y1="2.5" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="21.5"/><line x1="4.9" y1="4.9" x2="6.7" y2="6.7"/><line x1="17.3" y1="17.3" x2="19.1" y2="19.1"/><line x1="2.5" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="21.5" y2="12"/><line x1="4.9" y1="19.1" x2="6.7" y2="17.3"/><line x1="17.3" y1="6.7" x2="19.1" y2="4.9"/></svg>;
    case "reset":
      return <svg {...props}><path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7"/><polyline points="4 3.5 4 8.7 9.2 8.7"/></svg>;
    case "close":
      return <svg {...props}><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>;
    case "copy":
      return <svg {...props}><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>;
    case "check":
      return <svg {...props}><polyline points="4.5 12.5 9.5 17.5 19.5 6.5"/></svg>;
    case "sound":
      return <svg {...props}><polygon points="4 9.5 8 9.5 13 5 13 19 8 14.5 4 14.5 4 9.5"/><path d="M16.2 9a4.2 4.2 0 0 1 0 6"/><path d="M18.8 6.4a8 8 0 0 1 0 11.2"/></svg>;
    case "ambience":
      return <svg {...props}><path d="M3 9c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/><path d="M3 14c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/><path d="M3 19c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/></svg>;
    case "ambience-off":
      return <svg {...props}><path d="M3 9c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/><path d="M3 14c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/><line x1="4" y1="3.5" x2="20" y2="20.5"/></svg>;
    case "bell":
      return <svg {...props}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>;
    case "bell-off":
      return <svg {...props}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/><line x1="4" y1="3.5" x2="20" y2="20.5"/></svg>;
    case "mute":
      return <svg {...props}><polygon points="4 9.5 8 9.5 13 5 13 19 8 14.5 4 14.5 4 9.5"/><line x1="16.5" y1="9.5" x2="21.5" y2="14.5"/><line x1="21.5" y1="9.5" x2="16.5" y2="14.5"/></svg>;
    case "info":
      return <svg {...props}><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="7.5" r=".6" fill="currentColor" stroke="none"/></svg>;
    case "external":
      return <svg {...props}><path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M18 13v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>;
    default:
      return null;
  }
}

async function writeClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    helper.style.pointerEvents = "none";
    document.body.appendChild(helper);
    helper.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(helper);
    return ok;
  } catch {
    return false;
  }
}

function AutoTextarea({value, className, ...props}) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.overflowY = "hidden";
    el.style.height = "auto";
    const full = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    const cap = 320;
    el.style.height = Math.min(full, cap) + "px";
    el.style.overflowY = full > cap ? "auto" : "hidden";
  }, [value]);
  return <textarea ref={ref} rows={1} value={value} className={className ? "auto-grow " + className : "auto-grow"} {...props}/>;
}

function App() {
  const [session, setSession] = useState(undefined);
  const [snapshot, setSnapshot] = useState({endpoints:[], cases:[]});
  const [removed, setRemoved] = useState([]);
  const [status, setStatus] = useState("waiting");
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState(null);
  const [mode, setMode] = useState("active");
  const [queueFilters, setQueueFilters] = useState(DEFAULT_FILTERS);
  const [queueData, setQueueData] = useState({cases:[], total:0, offset:0, next_offset:null, endpoints:[]});
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState("");
  const [tab, setTab] = useState("Overview");
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [theme, setTheme] = useState("night");
  const [muted, setMutedState] = useState(() => sound.muted());
  const [ambienceOn, setAmbienceOn] = useState(() => ambience.enabled());
  const ambienceState = useRef({theme: "night", muted: false});
  const sessionRef = useRef(null), lastCases = useRef(null), draftWaiting = useRef(null);
  const [toasts, setToasts] = useState([]);
  const [notifyUi, setNotifyUi] = useState(() => ({enabled: notifier.enabled(), permission: notifier.permission()}));
  const reminderSeen = useRef(new Map()), reminderBaseline = useRef(true), toastId = useRef(0), announceRef = useRef(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(null);
  const [copied, setCopied] = useState(false);
  const [agents, setAgents] = useState([]);
  const [edited, setEdited] = useState(null);
  const [editingItems, setEditingItems] = useState(false);
  const [reason, setReason] = useState("");
  const [evidenceId, setEvidenceId] = useState(null);
  const [joinToken, setJoinToken] = useState(() => location.hash.slice(1));
  const [authMode, setAuthMode] = useState(() => location.hash.length > 1 ? "join" : "signin");
  const [inviteInfo, setInviteInfo] = useState(null);
  const [inviteHours, setInviteHours] = useState(24);
  const [pending, setPending] = useState([]);
  const [events, setEvents] = useState([]);
  const [activityFilter, setActivityFilter] = useState("all");
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [confirmBox, setConfirmBox] = useState(null);
  const [teamError, setTeamError] = useState("");
  const [aiUndo, setAiUndo] = useState(null);
  const editedRef = useRef(null), confirmRef = useRef(null), viewRef = useRef(null), dialogRef = useRef(null), openerRef = useRef(null);
  editedRef.current = edited;
  confirmRef.current = confirmBox;
  viewRef.current = view;
  const [openInfoId, setOpenInfoId] = useState(null);
  const [copiedDocId, setCopiedDocId] = useState(null);
  const [wazuhUrl, setWazuhUrl] = useState("");
  const [wazuhNote, setWazuhNote] = useState("");
  const [wazuhSaved, setWazuhSaved] = useState("");
  const [known, setKnown] = useState([]);
  const scene = useRef(null), canvas = useRef(null), labels = useRef(null);
  const frame = useRef({castles:[], cases:[]});
  const detailRequest = useRef(0), listRequest = useRef(0), queueRequest = useRef(0);
  const selectedId = useRef(null);
  const copyTimer = useRef(null);

  useEffect(() => {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    api("/me").then(setSession).catch(e => {setSession(null); if (e.status !== 401) setError(e.message);});
    const instance = createScene(canvas.current, (castles,cases) => {
      frame.current = {castles,cases};
      for (const item of castles) {
        const label = labels.current?.children.namedItem("fortress-" + item.id);
        if (!label) continue;
        const pos = `translate3d(${item.x.toFixed(1)}px,${item.y.toFixed(1)}px,0) translateX(-50%)`;
        if (label.dataset.pos !== pos) {
          label.dataset.pos = pos;
          label.style.transform = pos;
        }
      }
    });
    scene.current = instance;
    return () => {
      instance.stop();
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);
  useEffect(() => { if (joinToken) checkInvite(joinToken); }, []);
  useEffect(() => { scene.current.update(snapshot.endpoints, [...snapshot.cases, ...removed]); }, [snapshot, removed]);
  useEffect(() => { scene.current.theme(theme); }, [theme]);
  useEffect(() => {
    ambienceState.current = {theme, muted};
    ambience.update({theme, muted, hidden: document.hidden});
  }, [theme, muted]);
  useEffect(() => {
    // Browsers only allow sound after a click or key press, and there's no point playing to a hidden tab.
    const sync = () => ambience.update({...ambienceState.current, hidden: document.hidden});
    addEventListener("pointerdown", sync, {passive: true});
    addEventListener("keydown", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {removeEventListener("pointerdown", sync); removeEventListener("keydown", sync); document.removeEventListener("visibilitychange", sync);};
  }, []);
  useEffect(() => { scene.current.pause(paused); }, [paused]);

  const refresh = useCallback(async () => {
    const id = ++listRequest.current;
    try {
      const [next, health] = await Promise.all([api("/cases"), api("/health")]);
      if (listRequest.current === id) {setSnapshot(next); setStatus(health.monitor);
        const me = sessionRef.current, cases = next.cases || [], byKind = new Map();
        for (const event of caseEvents(lastCases.current, cases, me)) if (!byKind.has(event.sound)) byKind.set(event.sound, event.case);
        for (const [kind, item] of byKind) announceRef.current?.(kind, {case: item}, {notify: true, openId: item.id});
        lastCases.current = cases;
        const due = dueReminders(cases, Date.now(), me, reminderSeen.current, {baseline: reminderBaseline.current});
        reminderBaseline.current = false;
        if (due.length === 1) announceRef.current?.("reminder", {case: due[0].case, minutes: due[0].minutes}, {notify: true, openId: due[0].case.id});
        else if (due.length > 1) announceRef.current?.("reminder", {cases: due.map(d => d.case)}, {notify: true});}
    } catch(e) {
      if (listRequest.current !== id) return;
      if(e.status === 401) {setSession(null); setSnapshot({endpoints:[],cases:[]}); setRemoved([]); setSelected(null); setView(null);}
      setStatus("offline");
    }
  }, []);
  const loadCase = useCallback(async(id) => {
    const token = ++detailRequest.current;
    try {
      const data = await api("/cases/"+id);
      if(token === detailRequest.current) setSelected(data);
      return data;
    } catch(e) {if(token === detailRequest.current) setError(e.message);}
  }, []);
  useEffect(() => { sessionRef.current = session; lastCases.current = null; reminderSeen.current = new Map(); reminderBaseline.current = true; setToasts([]); }, [session]);
  useEffect(() => { document.title = session ? tabTitle(snapshot.cases, session) : "Vigilance Fortress"; }, [snapshot, session]);
  function announce(kind, detail = {}, {notify = false, openId} = {}) {
    const involved = detail.cases || (detail.case ? [detail.case] : []);
    sound.play(kind === "reminder" ? (involved.some(c => c.priority === "Critical") ? "dragon" : "horn") : kind);
    const text = toastText(kind, detail);
    if (!text) return;
    const id = ++toastId.current;
    setToasts(list => [...list, {id, text}].slice(-3));
    setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), 4000);
    if (notify && shouldNotify({enabled: notifier.enabled(), permission: notifier.permission(), hidden: document.hidden, focused: document.hasFocus()}))
      notifier.notify("Vigilance Fortress", text, openId ? () => openCase(openId) : undefined);
  }
  announceRef.current = announce;
  async function toggleNotify() {
    let permission = notifier.permission();
    if (permission === "default") { permission = await notifier.request(); if (permission === "granted") notifier.setEnabled(true); }
    else if (permission === "granted") notifier.setEnabled(!notifier.enabled());
    setNotifyUi({enabled: notifier.enabled(), permission: notifier.permission()});
  }
  useEffect(() => {
    if (draftReady(draftWaiting.current, selected)) {draftWaiting.current = null; announce("chime", {case: selected}, {notify: true, openId: selected.id});}
  }, [selected]);
  useEffect(() => {
    if(!session) return;
    refresh();
    const timer = setInterval(() => {if(!document.hidden) refresh();}, 1500);
    const onVis = () => {if(!document.hidden) refresh();};
    document.addEventListener("visibilitychange", onVis);
    return () => {clearInterval(timer); document.removeEventListener("visibilitychange", onVis);};
  }, [session,refresh]);
  useEffect(() => {
    if(!selected?.id || !session) return;
    const timer = setInterval(() => {if(!document.hidden && edited === null && !busy) loadCase(selected.id);}, selected.draft_pending ? 850 : 1500);
    const onVis = () => {if(!document.hidden && edited === null && !busy) loadCase(selected.id);};
    document.addEventListener("visibilitychange", onVis);
    return () => {clearInterval(timer); document.removeEventListener("visibilitychange", onVis);};
  }, [selected?.id,selected?.draft_pending,edited,busy,session,loadCase]);
  useEffect(() => {
    const escape = (event) => {
      if(event.key !== "Escape") return;
      if(confirmRef.current) setConfirmBox(null);
      else if(viewRef.current) setView(null);
      else if(selectedId.current) closeCase();
    };
    addEventListener("keydown",escape);
    return () => removeEventListener("keydown",escape);
  }, []);
  useEffect(() => {
    if(!view) {openerRef.current?.focus?.(); openerRef.current = null; return;}
    openerRef.current = document.activeElement;
    dialogRef.current?.focus();
    const trap = (event) => {
      if(event.key !== "Tab" || confirmRef.current || !dialogRef.current) return;
      const items = [...dialogRef.current.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')];
      if(!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if(event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {event.preventDefault(); last.focus();}
      else if(!event.shiftKey && document.activeElement === last) {event.preventDefault(); first.focus();}
    };
    addEventListener("keydown", trap);
    return () => removeEventListener("keydown", trap);
  }, [view]);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const changed = (event) => setPaused(event.matches);
    query.addEventListener("change",changed);
    return () => query.removeEventListener("change",changed);
  }, []);
  useEffect(() => {
    if (tab === "Evidence" && evidenceId) document.getElementById("evidence-"+evidenceId)?.scrollIntoView({block:"nearest"});
  }, [tab,evidenceId,selected?.id]);

  function openRuleGuide(rule) {
    const guide = document.getElementById("rule-guide-" + rule);
    if (!guide) return;
    guide.open = true;
    guide.scrollIntoView({block: "nearest", behavior: "smooth"});
  }
  function guardUnsaved(next) {
    if (editedRef.current !== null) {
      setConfirmBox({
        title: "Discard unsaved draft changes?",
        body: "You have edits that have not been saved yet. Leaving now will discard them.",
        confirmLabel: "Discard changes",
        danger: true,
        onConfirm: next,
      });
    } else next();
  }
  function forceCloseCase() {
    detailRequest.current++; selectedId.current = null;
    setSelected(null); setEdited(null); setEditingItems(false); setAiUndo(null); setReason(""); setDeleteReason(""); setOpenInfoId(null); setCopiedDocId(null); setError(""); scene.current?.focus(null);
  }
  function closeCase() {
    guardUnsaved(forceCloseCase);
  }
  async function loadAndOpenCase(id) {
    selectedId.current = id;
    setView(null); setSelected(null); setTab("Overview"); setEvidenceId(null); setEdited(null); setEditingItems(false); setAiUndo(null); setReason(""); setDeleteReason(""); setOpenInfoId(null); setCopiedDocId(null); setError("");
    const data = await loadCase(id); if(data && selectedId.current===id) scene.current.focus(id);
  }
  function openCase(id) {
    if (selectedId.current && selectedId.current !== id && editedRef.current !== null) {
      guardUnsaved(() => loadAndOpenCase(id));
      return;
    }
    loadAndOpenCase(id);
  }
  async function copyDocId(id, doc) {
    const ok = await writeClipboard(doc);
    if (!ok) {
      setError("Could not copy automatically. Select the document ID and copy it manually.");
      return;
    }
    setCopiedDocId(id);
    setTimeout(() => setCopiedDocId(prev => (prev === id ? null : prev)), 2000);
  }
  async function perform(action, payload={}) {
    setBusy(true); setError("");
    const id=selected.id, previous=selected.version;
    detailRequest.current++;
    try {
      const result = await api(`/cases/${id}/${action}`, {version:previous,...payload});
      const effect = actionSound(action, payload); if (effect) announce(effect, {action, case: selected});
      if (action === "investigate") draftWaiting.current = id;
      if (action === "resolve") {
        setRemoved(list=>[...list,result]); setTimeout(()=>setRemoved(list=>list.filter(c=>c.id!==id)),1400);
        setSnapshot(s=>({...s,cases:s.cases.filter(c=>c.id!==id)}));
        if(selectedId.current===id) forceCloseCase();
      } else if (result.id && selectedId.current===id) {setSelected(result); setEdited(null); setEditingItems(false); setAiUndo(null); setReason("");}
      else if (selectedId.current===id) await loadCase(id);
      await refresh();
    } catch(e) {sound.play("buzz"); setError(e.message); if(e.status===409&&selectedId.current===id) await loadCase(id);}
    finally {setBusy(false);}
  }
  const loadQueue = useCallback(async (targetMode, filters, offset = 0) => {
    const token = ++queueRequest.current;
    setQueueLoading(true);
    setQueueError("");
    const params = new URLSearchParams({limit: String(QUEUE_PAGE_SIZE), offset: String(offset), sort: filters.sort || "recent"});
    if (targetMode === "history") params.set("history", "true");
    else if (targetMode === "review") params.set("status", "Awaiting Review");
    else if (filters.status) params.set("status", filters.status);
    if (filters.priority) params.set("priority", filters.priority);
    if (filters.endpoint) params.set("endpoint", filters.endpoint);
    if (filters.ownership) params.set("ownership", filters.ownership);
    try {
      const result = await api("/cases?" + params.toString());
      if (queueRequest.current === token) setQueueData(result);
    } catch (e) {
      if (queueRequest.current === token) setQueueError(e.message);
    } finally {
      if (queueRequest.current === token) setQueueLoading(false);
    }
  }, []);
  async function showList(kind) {
    setMode(kind);
    setView("cases");
    setError("");
    await loadQueue(kind, queueFilters, 0);
  }
  function updateQueueFilter(key, value) {
    const next = {...queueFilters, [key]: value};
    setQueueFilters(next);
    loadQueue(mode, next, 0);
  }
  function resetQueueFilters() {
    setQueueFilters(DEFAULT_FILTERS);
    loadQueue(mode, DEFAULT_FILTERS, 0);
  }
  async function loadTeam() {
    const names = ["Team members", "Pending invitations", "Admin activity", "Known machines"];
    const results = await Promise.allSettled([api("/team"), api("/invites"), api("/audit"), api("/known")]);
    const [m, p, ev, k] = results;
    if (m.status === "fulfilled") setMembers(m.value);
    if (p.status === "fulfilled") setPending(p.value);
    if (ev.status === "fulfilled") setEvents(ev.value);
    if (k.status === "fulfilled") setKnown(k.value);
    const failed = results.map((r, i) => (r.status === "rejected" ? names[i] : null)).filter(Boolean);
    setTeamError(failed.length ? "Could not load: " + failed.join(", ") + "." : "");
  }
  async function team() {
    setView("team"); setInvite(null); setCopied(false); setActivityFilter("all"); setShowAllActivity(false); setTeamError("");
    setWazuhUrl(snapshot.wazuh?.url || ""); setWazuhNote(snapshot.wazuh?.note || ""); setWazuhSaved(""); setError("");
    if (copyTimer.current) clearTimeout(copyTimer.current);
    const [a] = await Promise.allSettled([api("/agents"), loadTeam()]);
    if (a.status==="fulfilled") setAgents(a.value);
    else setError(a.reason.message);
  }
  const [members,setMembers] = useState([]);
  async function adminAction(path,data) {
    setBusy(true); setError("");
    try {
      const res=await api(path,data);
      if(res.token) {
        setInvite(res);
        setCopied(false);
        if (copyTimer.current) clearTimeout(copyTimer.current);
      }
      if(path.startsWith("/team/")||path.startsWith("/invites")||path.startsWith("/known")) await loadTeam();
      await refresh();
    }
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function addKnown(event) {
    event.preventDefault(); setBusy(true); setError("");
    const form=event.currentTarget, info=new FormData(form);
    try {
      await api("/known",{address:String(info.get("address")),name:String(info.get("name")),note:String(info.get("note")||"")});
      form.reset(); await Promise.all([loadTeam(), refresh()]);
    } catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  function removeKnown(k) {
    setConfirmBox({
      title: "Remove known machine?",
      body: `Remove ${k.name} (${k.address}) from known machines?`,
      confirmLabel: "Remove",
      danger: true,
      onConfirm: () => adminAction("/known/" + k.id + "/delete", {}),
    });
  }
  function revokeInvite(i) {
    setConfirmBox({
      title: "Revoke invitation?",
      body: `Revoke this pending ${i.recovery_for ? "recovery invitation for " + i.recovery_for : i.role + " invitation"}? The link will stop working.`,
      confirmLabel: "Revoke invite",
      danger: true,
      onConfirm: () => adminAction("/invites/" + i.id + "/revoke", {}),
    });
  }
  function revokeMember(m) {
    setConfirmBox({
      title: "Revoke team member?",
      body: `Revoke ${m.name}'s access? They will be signed out immediately until recovered with a new invitation.`,
      confirmLabel: "Revoke access",
      danger: true,
      onConfirm: () => adminAction("/team/" + m.id + "/revoke", {}),
    });
  }
  async function saveWazuhLink(url, note) {
    setBusy(true); setError(""); setWazuhSaved("");
    try {
      const res = await api("/wazuh-link", {url, note});
      setWazuhUrl(res.url || "");
      setWazuhNote(res.note || "");
      setWazuhSaved(res.url ? "Saved." : "Link cleared.");
      await Promise.all([refresh(), loadTeam()]);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function copyInvite(url) {
    const ok = await writeClipboard(url);
    if (!ok) {
      setError("Could not copy automatically. Select the invitation link and copy it manually.");
      return;
    }
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2200);
  }
  async function fixture(scenario) {
    setBusy(true); setError("");
    try {const c=await api("/demo",{scenario});await refresh();await loadAndOpenCase(c.id);}
    catch(e){sound.play("buzz"); setError(e.message);}
    finally{setBusy(false);}
  }
  async function deleteDemoCase(id) {
    setBusy(true); setError("");
    try {
      await api("/demo/" + id + "/delete", {});
      setQueueData(q => ({...q, cases: q.cases.filter(c => c.id !== id), total: Math.max(0, q.total - 1)}));
      setRemoved(list => list.filter(c => c.id !== id));
      if (selectedId.current === id) forceCloseCase();
      await refresh();
    } catch (e) { sound.play("buzz"); setError(e.message); }
    finally { setBusy(false); }
  }
  function deleteCase() {
    const id = selected.id, version = selected.version, reasonText = deleteReason;
    setConfirmBox({
      title: "Delete case permanently?",
      body: "This removes the case, its evidence links, and its timeline for everyone. This can't be undone.",
      confirmLabel: "Delete permanently",
      danger: true,
      onConfirm: async () => {
        setBusy(true); setError("");
        try {
          await api("/cases/" + id + "/delete", {version, reason: reasonText});
          setQueueData(q => ({...q, cases: q.cases.filter(c => c.id !== id), total: Math.max(0, q.total - 1)}));
          setRemoved(list => list.filter(c => c.id !== id));
          forceCloseCase();
          await refresh();
        } catch (e) { sound.play("buzz"); setError(e.message); }
        finally { setBusy(false); }
      },
    });
  }
  function deleteMember(m) {
    setConfirmBox({
      title: "Delete account permanently?",
      body: `Delete ${m.name}'s account? They can't sign in again, and their unfinished cases go back to the queue. This can't be undone.`,
      confirmLabel: "Delete account",
      danger: true,
      onConfirm: () => adminAction("/team/" + m.id + "/delete", {}),
    });
  }
  function clearDemoCases() {
    setConfirmBox({
      title: "Clear all demo cases?",
      body: "Removes every synthetic demo case and its demo fortress from the map.",
      confirmLabel: "Clear demos",
      danger: true,
      onConfirm: async () => {
        setBusy(true); setError("");
        try {
          await api("/demo/clear", {});
          setQueueData(q => ({...q, cases: q.cases.filter(c => !c.synthetic)}));
          setRemoved(list => list.filter(c => !c.synthetic));
          if (selected?.synthetic) forceCloseCase();
          await refresh();
          if (view === "cases") await loadQueue(mode, queueFilters, 0);
        } catch (e) { sound.play("buzz"); setError(e.message); }
        finally { setBusy(false); }
      },
    });
  }
  async function checkInvite(token) {
    setBusy(true); setError(""); setInviteInfo(null);
    try {setInviteInfo(await api("/invite/check",{token:inviteCode(token)}));}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  function readPassword(info) {
    const password=String(info.get("password"));
    if (password!==String(info.get("confirm"))) {setError("The passwords do not match."); return null;}
    return password;
  }
  async function join(event) {
    event.preventDefault(); setBusy(true); setError("");
    const info=new FormData(event.currentTarget), password=readPassword(info);
    if (password===null) {setBusy(false); return;}
    const body={token:inviteCode(joinToken),password};
    for (const field of ["name","username"]) if (info.has(field)) body[field]=String(info.get(field));
    try {setSession(await api("/join",body));setJoinToken("");setInviteInfo(null);}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function signIn(event) {
    event.preventDefault(); setBusy(true); setError("");
    const info=new FormData(event.currentTarget);
    try {setSession(await api("/login",{username:String(info.get("username")),password:String(info.get("password"))}));}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function saveCredentials(event) {
    event.preventDefault(); setBusy(true); setError("");
    const info=new FormData(event.currentTarget), password=readPassword(info);
    if (password===null) {setBusy(false); return;}
    try {setSession(await api("/account/credentials",{username:String(info.get("username")),password}));}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function logout() {
    try {
      await api("/logout",{}); listRequest.current++; queueRequest.current++; forceCloseCase(); setSession(null); setView(null); setInvite(null); setCopied(false); setAgents([]); setMembers([]);
      setPending([]); setEvents([]); setKnown([]); setTeamError(""); setAuthMode("signin");
      setQueueData({cases:[],total:0,offset:0,next_offset:null,endpoints:[]}); setQueueFilters(DEFAULT_FILTERS); setQueueError("");
      setRemoved([]); setSnapshot({endpoints:[],cases:[]});
      if (copyTimer.current) clearTimeout(copyTimer.current);
    } catch(e){setError(e.message);}
  }
  const reviews=snapshot.cases.filter(c=>c.status==="Awaiting Review");
  const owner=selected?.owner_id===session?.id;
  const canEdit=owner&&["In Investigation","Needs Revision"].includes(selected?.status);
  const canReview=session&&["admin","reviewer"].includes(session.role)&&!owner;
  const draft=["Awaiting Review","Approved","Resolved"].includes(selected?.status)?selected?.submitted:selected?.draft;
  const dispValue=edited?.disposition??draft?.disposition??"";
  const dispReason=edited?.disposition_reason??draft?.disposition_reason??"";
  const dispHandoff=edited?.handoff_note??draft?.handoff_note??"";
  const dispHelp=DISPOSITIONS.find(d=>d.id===dispValue)?.help||"";
  const liveness=selected&&selected.status!=="Resolved"?attackActivity(selected):null;
  const showOutcome=Boolean(selected&&["Awaiting Review","Approved","Resolved"].includes(selected.status));
  const queueEndpoints=snapshot.endpoints.length?snapshot.endpoints:queueData.endpoints;
  const queueStart=queueData.total===0?0:queueData.offset+1;
  const queueEnd=Math.min(queueData.total,queueData.offset+queueData.cases.length);
  const editField=(field,index,value)=>{
    const values=edited?.[field]||draft[field].map(item=>item.text??item);
    setEdited({...edited,[field]:values.map((item,i)=>i===index?value:item)});
  };
  const cite=(ids)=><span className="cites">{ids.map(id=><button key={id} className="mono" onClick={()=>{setEvidenceId(id);setTab("Evidence");}} aria-label={"Evidence "+shortId(id)}>{shortId(id)}</button>)}</span>;
  function draftItems(field) {
    return draft[field].map((item,i)=>{
      const text=edited?.[field]?.[i]??(item.text??item);
      return <div key={i} className="draft-item">
        {canEdit&&editingItems?<AutoTextarea aria-label={field+" "+(i+1)} value={text} maxLength={1200} onChange={e=>editField(field,i,e.target.value)}/>:<p className="draft-bullet">{text}</p>}
        {item.citations&&cite(item.citations)}
      </div>;
    });
  }
  const inviteUrl = invite ? location.origin + location.pathname + "#" + invite.token : "";
  const switchAuth = (next) => {setAuthMode(next); setInviteInfo(null); setError("");};
  const passwordFields = <>
    <label>Password<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>
    <label>Confirm password<input name="confirm" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>
    <p className="hint">At least 12 characters. A short phrase works well.</p>
  </>;
  const usernameField = <label>Username<input name="username" minLength={3} maxLength={32} required pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
    title="3-32 letters, numbers, dots, dashes or underscores" autoComplete="username" autoCapitalize="none" spellCheck={false}/></label>;
  return <>
    <canvas ref={canvas} aria-label="Fortress map. Use Cases for a keyboard-accessible list." onClick={e=>{
      if(!session)return;
      const hit=frame.current.cases.find(item=>Math.hypot(e.clientX-item.x,e.clientY-item.y)<49);
      if(hit)openCase(hit.id);
    }}/>
    <div className="world-labels" ref={labels}>{snapshot.endpoints.map(e=>{
      const epCases=snapshot.cases.filter(c=>c.endpoint===e.id);
      const st=fortressState(epCases);
      const pick=epCases.find(c=>c.status==="New"&&c.priority==="Critical")||epCases.find(c=>c.status==="New"&&c.priority==="High")||epCases[0];
      return <button key={e.id} id={"fortress-"+e.id} className={"fortress-label state-"+st.cls}
        title={`${e.name} - ${st.label} (${epCases.length})`}
        aria-label={`${e.name}, ${epCases.length} ${epCases.length===1?"case":"cases"}, ${st.label}`}
        onClick={()=>{if(pick)openCase(pick.id);else showList("active");}}>
        <i aria-hidden="true"/> <span>{e.name}</span> <b className="mono">{epCases.length}</b>
      </button>;
    })}</div>
    <header className="hud"><div className="brand"><span className="brand-mark"><Icon name="brand" size={18}/></span> Vigilance <small>Fortress</small></div>
      {session&&<><span className={"connection "+status} role="status"><i/>{({connected:"Wazuh connected",unavailable:"Wazuh unavailable",offline:"Connection lost - retrying",no_endpoints:"Select endpoints",waiting:"Waiting for Wazuh"})[status]||"Wazuh pending"}</span>
      {snapshot.wazuh?.url?<a className="wazuh-link" href={snapshot.wazuh.url} target="_blank" rel="noopener noreferrer" title={snapshot.wazuh.note||"Open Wazuh Dashboard"}>Wazuh <Icon name="external" size={13}/></a>:session.role==="admin"&&<button type="button" className="wazuh-link-btn" onClick={team}>+ Wazuh link</button>}
      <nav aria-label="Fortress controls">
        <button onClick={()=>showList("review")}>Review queue <b className="mono">{reviews.length}</b></button>
        <button onClick={()=>showList("active")}>Cases <b className="mono">{snapshot.cases.length}</b></button>
        {session.role==="admin"&&<button onClick={team}>Team &amp; setup</button>}
        <button className="icon" aria-label={paused?"Resume motion":"Pause motion"} title={paused?"Resume motion":"Pause motion"} aria-pressed={paused} onClick={()=>setPaused(!paused)}><Icon name={paused?"play":"pause"} size={16}/></button>
        <button className="icon" aria-label="Change lighting" title={theme==="night"?"Switch to dusk lighting":"Switch to night lighting"} onClick={()=>setTheme(theme==="night"?"dusk":"night")}><Icon name={theme==="night"?"moon":"sun"} size={16}/></button>
        <button className="icon" aria-label={muted?"Turn sound on":"Mute sound"} title={muted?"Turn sound on":"Mute sound"} aria-pressed={muted} onClick={()=>{sound.setMuted(!muted); setMutedState(!muted);}}><Icon name={muted?"mute":"sound"} size={16}/></button>
        <button className="icon" aria-label={ambienceOn?"Turn background sound off":"Turn background sound on"} aria-pressed={ambienceOn} disabled={muted}
          title={muted?"Sound is muted":theme==="night"?"Background sound: crickets and torches":"Background sound: birds and wind"}
          onClick={()=>{const next=!ambienceOn; ambience.setEnabled(next,{theme,muted,hidden:document.hidden}); setAmbienceOn(next);}}><Icon name={ambienceOn?"ambience":"ambience-off"} size={16}/></button>
        {notifier.supported()&&(()=>{const on=notifyUi.enabled&&notifyUi.permission==="granted", blocked=notifyUi.permission==="denied";
          return <button className="icon" aria-label={on?"Turn off notifications":"Turn on notifications"} aria-pressed={on} disabled={blocked} title={blocked?"Blocked in browser settings":on?"Turn off notifications":"Turn on notifications"} onClick={toggleNotify}><Icon name={on?"bell":"bell-off"} size={16}/></button>;})()}
        <button className="icon" aria-label="Reset camera" title="Reset camera" onClick={()=>scene.current.reset()}><Icon name="reset" size={16}/></button>
        <button onClick={logout} title={session.name+" · "+session.role}>Sign out</button>
      </nav></>}
    </header>
    <main>
    {session===undefined&&<section className="center glass" role="status"><p className="muted">Loading workspace...</p></section>}
    {session===null&&<section className="center glass auth" aria-labelledby="auth-title">
      {authMode==="signin"?<>
        <h1 id="auth-title">Sign in to Vigilance</h1><p className="muted">Use the username and password you chose when you joined.</p>
        <form onSubmit={signIn}>
          <label>Username<input name="username" maxLength={64} required autoComplete="username" autoCapitalize="none" spellCheck={false}/></label>
          <label>Password<input name="password" type="password" maxLength={128} required autoComplete="current-password"/></label>
          <button className="primary" disabled={busy}>{busy?"Signing in...":"Sign in"}</button></form>
        <button type="button" className="link" onClick={()=>switchAuth("join")}>I have an invitation</button>
      </>:<>
        <h1 id="auth-title">Join Vigilance</h1>
        {!inviteInfo?<>
          <p className="muted">Paste the invitation link your admin sent you.</p>
          <form onSubmit={e=>{e.preventDefault();checkInvite(joinToken);}}>
            <label>Invitation<input type="password" required value={joinToken} onChange={e=>setJoinToken(e.target.value)} autoComplete="off"/></label>
            <button className="primary" disabled={busy}>{busy?"Checking...":"Check invitation"}</button></form>
        </>:<>
          <dl className="invite-details" aria-label="Invitation details">
            <div><dt>Role</dt><dd className="badge-group"><span className={"badge role role-"+slug(inviteInfo.role)}>{inviteInfo.role}</span></dd></div>
            <div><dt>Invited by</dt><dd>{inviteInfo.invited_by||"First-time setup"}</dd></div>
            {inviteInfo.expires&&<div><dt>Expires</dt><dd>{clock(inviteInfo.expires)}</dd></div>}
          </dl>
          <p className="muted">{inviteInfo.recovery?<>Welcome back, {inviteInfo.name}. Choose a new password{inviteInfo.username&&<> for <b className="mono">{inviteInfo.username}</b></>}.</>:"Choose the username and password you will sign in with from now on."}</p>
          <form onSubmit={join}>
            {!inviteInfo.recovery&&<label>Name<input name="name" maxLength={80} required autoComplete="name"/></label>}
            {!inviteInfo.username&&usernameField}
            {passwordFields}
            <button className="primary" disabled={busy}>{busy?"Joining...":"Join workspace"}</button></form>
          <button type="button" className="link" onClick={()=>{setInviteInfo(null);setError("");}}>Use a different invitation</button>
        </>}
        <button type="button" className="link" onClick={()=>switchAuth("signin")}>I already have an account</button>
      </>}
      {error&&<p className="error" role="alert">{error}</p>}
    </section>}
    {session?.needs_credentials&&<section className="center glass auth" aria-labelledby="credentials-title">
      <h1 id="credentials-title">Set your sign-in details</h1>
      <p className="muted">Fortress now signs in with a username and password. Choose them now so you can get back in after this session ends.</p>
      <form onSubmit={saveCredentials}>{usernameField}{passwordFields}<button className="primary" disabled={busy}>{busy?"Saving...":"Save sign-in details"}</button></form>
      {error&&<p className="error" role="alert">{error}</p>}
    </section>}
    {session&&snapshot.endpoints.length===0&&!selected&&<section className="empty glass"><strong>No fortresses selected</strong><p className="muted">{session.role==="admin"?"Choose a monitored endpoint in Team & setup.":"Ask an admin to select monitored endpoints."}</p></section>}
    {session&&error&&!selected&&!view&&<p className="floating-error glass" role="alert">{error}</p>}
    {session&&selected&&<aside className="panel glass" aria-label="Case investigation">
      <div className="panel-head"><div className="panel-head-info"><div className="badge-group"><span className={"badge "+selected.priority.toLowerCase()}>{selected.priority}</span><span className={statusBadgeClass(selected.status)}>{selected.status}</span>{selected.synthetic&&<span className="badge demo">Demo</span>}{isIncompleteCoverage(selected.context_state)&&<span className="badge warning">{selected.context_state==="checking"?"Checking context…":"Incomplete coverage"}</span>}{selected.context_state==="checking"&&!isIncompleteCoverage(selected.context_state)&&<span className="badge status status-new">Checking context…</span>}{selected.draft_stale&&<span className="badge warning">Draft stale</span>}{liveness&&<span className={"badge activity activity-"+liveness.state}>{liveness.label}</span>}{selected.known_source&&<span className="badge known" title={selected.known_source.address}>Known: {selected.known_source.name}</span>}</div>
        <h1>{selected.endpoint_name}</h1><p className="meta-line">SSH brute force · <span className="mono">{shortId(selected.id)}</span></p></div>
        <button className="icon" aria-label="Close case panel" onClick={closeCase}><Icon name="close" size={16}/></button></div>
      <div className="tabs" aria-label="Case sections">{["Overview","Evidence","Timeline"].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
      <div className="panel-body">
        {error&&<p className="error" role="alert">{error}</p>}
        {tab==="Overview"&&<>
          {selected.draft_stale&&<p className="notice warning" role="status"><strong>Draft outdated:</strong> New evidence or coverage arrived after this draft was generated. {canEdit?"Regenerate with Investigate with AI before submitting.":canReview&&selected.status==="Awaiting Review"?"Request changes so the analyst submits an updated draft.":"An updated draft is required before approval."}</p>}
          {(liveness||selected.source_ip)&&<section className="card attack-status" aria-labelledby="attack-status-title"><h2 id="attack-status-title">Is it still happening?</h2>
            {liveness?<>
              <p className={"activity-line activity-"+liveness.state}><i aria-hidden="true"/><strong>{liveness.label}</strong> <span>{liveness.detail}</span></p>
              <p className="meta-line">{liveness.checked}{liveness.stale&&(canEdit?". Press Refresh evidence to check Wazuh again.":". Newer attempts may not show until Wazuh is checked again.")}</p>
            </>:<p className="muted">No login attempts recorded for this case yet.</p>}
            <h3>Who is it?</h3>
            {selected.known_source?<div className="known-match">
              <p><strong>Known machine: {selected.known_source.name}</strong> <span className="mono">({selected.known_source.address})</span></p>
              {selected.known_source.note&&<p>{selected.known_source.note}</p>}
              <p className="meta-line">Added by {selected.known_source.added_by}. If this activity was expected, the outcome is probably Authorised / benign activity. Still confirm with whoever uses it, and name them in the justification.</p>
            </div>:<p className="muted">{selected.source_ip?<><span className="mono">{selected.source_ip}</span> is not on the known machines list. Treat it as unknown until you find out who it is.</>:"No source IP recorded."}</p>}
          </section>}
          <section className="card"><h2>Why this case opened</h2><p>{selected.priority_reason}.</p>
            <dl>
              <div><dt>Wazuh severity</dt><dd>{selected.wazuh_severity} · <span className="mono">L{selected.level}</span></dd></div>
              <div><dt>Fortress priority</dt><dd>{selected.priority}</dd></div>
              <div><dt>Source / account</dt><dd><span className="mono">{selected.source_ip||"Unknown"}</span> / {selected.account||"Unknown"}</dd></div>
              <div><dt>Owner</dt><dd>{selected.owner||"Unassigned"}</dd></div>
              <div className="span-2"><dt>Observed window</dt><dd className="mono">{clock(selected.first)} → {clock(selected.last)}</dd></div>
              <div><dt>Correlation alerts</dt><dd className="mono">{selected.detections}</dd></div>
              <div><dt>Auth context</dt><dd>{["not_checked","identity_missing"].includes(selected.coverage)?coverageLabel(selected.coverage):<span className="mono">{selected.failures} failed · {selected.successes} succeeded</span>}</dd></div>
              <div><dt>Coverage</dt><dd>{coverageLabel(selected.context_state)}</dd></div>
              <div><dt>Post-login activity</dt><dd>Not checked</dd></div>
              <div><dt>Last context check</dt><dd className="mono">{selected.context_checked?clock(selected.context_checked):"Not checked"}</dd></div>
              {selected.context_attempted&&selected.context_attempted!==selected.context_checked&&<div><dt>Last check attempt</dt><dd className="mono">{clock(selected.context_attempted)}</dd></div>}
            </dl>
            <p className="meta-line">Counts reflect returned indexed coverage only, not total network activity.</p>
          </section>
          {selected.status==="New"&&session.role!=="reviewer"&&<button className="primary full-btn" disabled={busy} onClick={()=>perform("claim")}>Claim case</button>}
          {canEdit&&<><div className="actions"><button className="primary" disabled={busy||selected.draft_pending||edited!==null} title={edited!==null?"Save or discard draft edits first":undefined} onClick={()=>perform("investigate")}>{selected.draft_pending?"Drafting…":"Investigate with AI"}</button><button disabled={busy||selected.draft_pending||edited!==null} title={edited!==null?"Save or discard draft edits first":undefined} onClick={()=>perform("refresh")}>Refresh evidence</button></div><p className="meta-line">AI uses sanitized counts and rules only - no IPs, usernames, or raw logs.</p></>}
          {!draft&&selected.preliminary&&<section className="card"><h2>{selected.preliminary.assessment}</h2><small className="meta-line">Preliminary assessment · Offline playbook · <span className="mono">v{selected.preliminary.playbook_version}</span> · Read-only</small>
            <p>{selected.preliminary.summary}</p>
            <h3>Observations</h3>{selected.preliminary.observations.map((item,i)=><div key={i} className="draft-item"><p>{item.text}</p>{item.citations?.length>0&&cite(item.citations)}</div>)}
            <h3>Recommended next step</h3>{selected.preliminary.recommendations.map((item,i)=><div key={i} className="draft-item"><p>{item.text}</p>{item.citations?.length>0&&cite(item.citations)}</div>)}
            <h3>Limits</h3>{selected.preliminary.limitations.map((item,i)=><div key={i} className="draft-item"><p>{item}</p></div>)}
          </section>}
          {showOutcome&&<section className="card outcome-card"><h2>Investigation outcome</h2>
            <div className="badge-group"><span className={"badge outcome"+(selected.disposition?"":" demo")}>{selected.disposition_label||"Not recorded (legacy case)"}</span></div>
            {selected.disposition_reason&&<p>{selected.disposition_reason}</p>}
            {selected.handoff_note&&<p className="meta-line"><strong>Hand-off note:</strong> {selected.handoff_note}</p>}
            {selected.disposition==="possible_compromise"&&<p className="notice warning" role="note">Resolution records completed review only; it does not confirm containment or remediation.</p>}
            <p className="meta-line">Analyst: {selected.owner||"Unknown"} · Reviewer: {selected.reviewer||"Pending"}</p>
          </section>}
          {draft&&<section className="card"><h2>{draft.assessment}</h2><small className="meta-line">{draft.source==="nemotron"?"Nemotron assisted":"Offline playbook"} · <span className="mono">v{draft.playbook_version}</span></small>
            {draft.source!=="nemotron"&&draft.ai_note&&<p className="meta-line">{draft.ai_note}</p>}
            {canEdit?<label>Draft summary<AutoTextarea value={edited?.summary??draft.summary} maxLength={1000} onChange={e=>setEdited({...edited,summary:e.target.value})}/></label>:<p>{draft.summary}</p>}
            {draft.ai_summary&&<div className="ai-suggest" role="note">
              <div className="ai-suggest-head"><strong>AI wording</strong><span className="meta-line">Advisory only</span></div>
              <p>{draft.ai_summary}</p>
              {canEdit&&<div className="ai-actions">
                <button type="button" className="info-copy" onClick={()=>{setAiUndo({kind:"summary",prev:edited?.summary??draft.summary});setEdited({...edited,summary:draft.ai_summary});}}>Use AI wording</button>
                {aiUndo?.kind==="summary"&&<button type="button" className="info-copy" onClick={()=>{setEdited({...edited,summary:aiUndo.prev});setAiUndo(null);}}>Undo</button>}
              </div>}
            </div>}
            <div className="draft-items-head"><h3>Observations</h3>{canEdit&&<button type="button" className="info-copy" onClick={()=>setEditingItems(v=>!v)}>{editingItems?"Done editing":"Edit items"}</button>}</div>{draftItems("observations")}
            <h3>Recommended next step</h3>{draftItems("recommendations")}
            <h3>Limits</h3>{draftItems("limitations")}
            {canEdit&&<div className="disposition-box">
              <h3>Case disposition</h3>
              {draft.ai_suggestion?.justification&&<div className="ai-suggest" role="note">
                <div className="ai-suggest-head"><strong>AI draft suggestion</strong><span className="meta-line">Advisory only · Choose disposition below</span></div>
                <p>{draft.ai_suggestion.justification}</p>
                {draft.ai_suggestion.handoff&&<p className="meta-line"><strong>Suggested hand-off:</strong> {draft.ai_suggestion.handoff}</p>}
                <div className="ai-actions">
                  <button type="button" className="info-copy" onClick={()=>{setAiUndo({kind:"disposition",prevReason:dispReason,prevHandoff:dispHandoff});setEdited({...edited,disposition_reason:draft.ai_suggestion.justification,...(draft.ai_suggestion.handoff?{handoff_note:draft.ai_suggestion.handoff}:{})});}}>Apply AI suggestion</button>
                  {aiUndo?.kind==="disposition"&&<button type="button" className="info-copy" onClick={()=>{setEdited({...edited,disposition_reason:aiUndo.prevReason,handoff_note:aiUndo.prevHandoff});setAiUndo(null);}}>Undo</button>}
                </div>
              </div>}
              <div className="field-group">
                <label htmlFor="case-disposition">Disposition</label>
                <select id="case-disposition" value={dispValue} onChange={e=>setEdited({...edited,disposition:e.target.value})}>
                  <option value="">Select disposition…</option>
                  {DISPOSITIONS.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </div>
              {dispHelp&&<p className="meta-line">{dispHelp}</p>}
              <label>Disposition justification<AutoTextarea value={dispReason} maxLength={1200} placeholder="Cite observed evidence supporting this conclusion…" onChange={e=>setEdited({...edited,disposition_reason:e.target.value})}/></label>
              {dispValue==="possible_compromise"&&<>
                <p className="notice warning" role="note">Closing a case in Fortress does not contain or remediate the host. Record who owns follow-up escalation.</p>
                <label>Escalation hand-off note<AutoTextarea value={dispHandoff} maxLength={1200} placeholder="Escalation owner, ticket, or next verification step…" onChange={e=>setEdited({...edited,handoff_note:e.target.value})}/></label>
              </>}
              <div className="actions"><button disabled={busy||edited===null} onClick={()=>perform("save",{summary:draft.summary,...edited})}>Save draft</button>{edited!==null&&<button type="button" disabled={busy} onClick={()=>{setEdited(null);setEditingItems(false);setAiUndo(null);}}>Discard</button>}<button className="primary" disabled={busy||edited!==null||selected.draft_pending} onClick={()=>perform("submit")}>Submit for review</button></div>
              {edited!==null&&<p className="meta-line">Save draft changes before submitting for review.</p>}
            </div>}
          </section>}
          {canReview&&["Awaiting Review","Approved"].includes(selected.status)&&<section className="card"><h2>Reviewer decision</h2>
            <label>Reason<AutoTextarea value={reason} maxLength={1200} placeholder="Record review rationale citing observed evidence..." onChange={e=>setReason(e.target.value)}/></label>
            {!reason.trim()&&<p className="meta-line">Enter a reason to enable the decision buttons.</p>}
            <div className="actions">{selected.status==="Approved"?<button className="primary" disabled={busy||!reason.trim()} onClick={()=>perform("resolve",{reason})}>Close &amp; resolve</button>:<>
            <button className="primary" disabled={busy||!reason.trim()} onClick={()=>perform("review",{reason,decision:"approve"})}>Approve draft</button>
            <button disabled={busy||!reason.trim()} onClick={()=>perform("review",{reason,decision:"revise"})}>Request changes</button></>}</div>
          </section>}
          {session.role==="admin"&&(selected.synthetic?<div className="actions"><button className="danger" disabled={busy} onClick={()=>deleteDemoCase(selected.id)}>Delete demo case</button></div>:
          <section className="card danger-zone"><h2>Delete case</h2>
            <p className="meta-line">Removes this case, its evidence links and its timeline for everyone. The same Wazuh alerts won't reopen it. This can't be undone.</p>
            <label>Reason for deleting<AutoTextarea value={deleteReason} maxLength={1200} onChange={e=>setDeleteReason(e.target.value)}/></label>
            <div className="actions"><button className="danger" disabled={busy||!deleteReason.trim()} onClick={deleteCase}>Delete case permanently</button></div>
          </section>)}
        </>}
        {tab==="Evidence"&&<><p className="muted">Coverage: {coverageLabel(selected.context_state)}. Source records remain in Wazuh.</p>
          {selected.evidence.length>0&&<section className="card rule-guide" aria-labelledby="rule-guide-title"><h2 id="rule-guide-title">What these rules mean</h2>
            {ruleSummary(selected.evidence).map(({rule,count,info})=><details key={rule} id={"rule-guide-"+rule} className={"rule-"+info.kind}>
              <summary><span className="mono rule-count">{count}×</span> <b className="mono">{rule}</b> {info.title}</summary>
              <div className="rule-body">
                <p>{info.meaning}</p>
                {info.example&&<><p className="meta-line">{info.kind==="alarm"?"How Wazuh raises it":"Example SSH log line"}</p><code className="mono rule-example">{info.example}</code></>}
                {info.check&&<p><strong>What to check:</strong> {info.check}</p>}
                {!info.unknown&&<p className="meta-line">Wazuh: “{info.wazuh}” · Level {info.level} ({info.levelMeaning}){info.mitre.length>0&&<> · MITRE ATT&amp;CK: {info.mitre.map(m=>m+" "+mitreName(m)).join(", ")}</>}</p>}
              </div>
            </details>)}
          </section>}
          {selected.evidence.map(e=>{const info=ruleInfo(e.rule);return <article id={"evidence-"+e.id} key={e.id} className={"card "+(evidenceId===e.id?"highlight":"")}><h3>{e.kind} · <span className="mono">{shortId(e.id)}</span></h3><p className="meta-line"><span className="mono">{clock(e.at)}</span> · <button type="button" className="rule-link" onClick={()=>openRuleGuide(e.rule)} title="What does this rule mean?">Rule <span className="mono">{e.rule}</span> · {info.title}</button> · <span className="mono">L{e.level}</span></p><div className="evidence-ref-row"><small className="mono evidence-path">{e.index} / {e.document}</small><button type="button" className={"info-btn"+(openInfoId===e.id?" open":"")} aria-label="What is this Wazuh reference?" aria-expanded={openInfoId===e.id} title="What is this Wazuh reference?" onClick={()=>setOpenInfoId(openInfoId===e.id?null:e.id)}><Icon name="info" size={14}/></button></div>{openInfoId===e.id&&<div className="info-inline" role="note"><strong>Wazuh source reference (index / _id)</strong><p>Daily Wazuh index and unique document <span className="mono">_id</span>. Search this ID in Wazuh Dashboard to inspect the original raw alert.</p>{snapshot.wazuh?.note&&<p className="meta-line">{snapshot.wazuh.note}</p>}<div className="info-actions"><button type="button" className="info-copy" onClick={()=>copyDocId(e.id,e.document)}>{copiedDocId===e.id?"Copied _id":"Copy _id"}</button>{snapshot.wazuh?.url&&<a className="info-copy" href={snapshot.wazuh.url} target="_blank" rel="noopener noreferrer">Open Wazuh <Icon name="external" size={12}/></a>}</div></div>}</article>;})}</>}
        {tab==="Timeline"&&<>{selected.activity.map((a,i)=><article className="card" key={i}><h3>{timelineLabel(a)}</h3><p className="meta-line">{a.actor} · <span className="mono">{clock(a.at)}</span></p>{a.detail.reason&&<p>{a.detail.reason}</p>}{a.detail.revision&&<p>{a.detail.revision.summary}</p>}</article>)}
          {selected.status!=="Resolved"&&<form onSubmit={e=>{e.preventDefault();perform("comment",{reason});}}><label>Comment<AutoTextarea value={reason} maxLength={1200} onChange={e=>setReason(e.target.value)} required/></label><button disabled={busy||!reason.trim()}>Add comment</button></form>}</>}
      </div>
    </aside>}
    </main>
    {session&&view&&<div className="dialog-back" onClick={e=>{if(e.target===e.currentTarget)setView(null);}}><section ref={dialogRef} tabIndex={-1} className="dialog glass" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <div className="dialog-head"><h1 id="dialog-title">{view==="cases"?"Cases":"Team & setup"}</h1><button className="icon" aria-label="Close list" title="Close" onClick={()=>setView(null)}><Icon name="close" size={16}/></button></div>
      <div className="dialog-body">
      {error&&<p className="error" role="alert">{error}</p>}
      {view==="team"&&teamError&&<div className="error" role="alert">{teamError} <button type="button" onClick={loadTeam}>Retry</button></div>}
      {view==="cases"?<><div className="tabs">{[["active","Active cases"],["review","Awaiting review"],["history","Case history"]].map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>showList(key)}>{label}</button>)}</div>
      <div className="queue-controls" aria-label="Filter and sort cases">
        <div className="queue-field"><label htmlFor="q-priority">Priority</label><select id="q-priority" value={queueFilters.priority} onChange={e=>updateQueueFilter("priority",e.target.value)}><option value="">All</option><option value="Critical">Critical</option><option value="High">High</option></select></div>
        {mode==="active"&&<div className="queue-field"><label htmlFor="q-status">Status</label><select id="q-status" value={queueFilters.status} onChange={e=>updateQueueFilter("status",e.target.value)}><option value="">All active</option>{["New","In Investigation","Awaiting Review","Approved","Needs Revision"].map(s=><option key={s} value={s}>{s}</option>)}</select></div>}
        <div className="queue-field"><label htmlFor="q-endpoint">Endpoint</label><select id="q-endpoint" value={queueFilters.endpoint} onChange={e=>updateQueueFilter("endpoint",e.target.value)}><option value="">All</option>{queueEndpoints.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></div>
        <div className="queue-field"><label htmlFor="q-owner">Owner</label><select id="q-owner" value={queueFilters.ownership} onChange={e=>updateQueueFilter("ownership",e.target.value)}><option value="">All</option><option value="unassigned">Unassigned</option><option value="assigned">Assigned</option><option value="mine">Mine</option></select></div>
        <div className="queue-field"><label htmlFor="q-sort">Sort</label><select id="q-sort" value={queueFilters.sort} onChange={e=>updateQueueFilter("sort",e.target.value)}><option value="recent">Most recent</option><option value="priority">Highest priority</option></select></div>
        <button type="button" className="queue-reset" onClick={resetQueueFilters}>Reset</button>
      </div>
      {queueError&&<div className="error" role="alert">{queueError} <button type="button" onClick={()=>loadQueue(mode,queueFilters,queueData.offset)}>Retry</button></div>}
      <div className="case-list" aria-busy={queueLoading}>
        {queueLoading&&queueData.cases.length===0&&<p className="muted empty-list">Loading cases…</p>}
        {!queueLoading&&!queueError&&queueData.cases.length===0&&<p className="muted empty-list">No cases match these filters.</p>}
        {queueData.cases.map(c=><button className="case-row" key={c.id} onClick={()=>openCase(c.id)}>
          <span className="case-row-main"><strong>{c.endpoint_name}</strong><small><span className="mono">{shortId(c.id)}</span> · {c.owner||"Unassigned"}</small></span>
          <span className="badge-group">{c.synthetic&&<span className="badge demo">Demo</span>}<span className={"badge "+c.priority.toLowerCase()}>{c.priority}</span><span className={statusBadgeClass(c.status)}>{c.status}</span><span className={"badge "+(isIncompleteCoverage(c.context_state)?"warning":"neutral")}>{shortCoverageLabel(c.context_state)}</span>{mode!=="history"&&(a=>a&&<span className={"badge activity activity-"+a.state}>{a.label}</span>)(attackActivity(c))}{c.known_source&&<span className="badge known">Known: {c.known_source.name}</span>}{mode==="history"&&<span className={"badge outcome"+(c.disposition?"":" demo")}>{c.disposition_label||"Not recorded (legacy case)"}</span>}</span>
          <small className="case-time mono">{clock(c.last)}</small>
        </button>)}
      </div>
      <div className="queue-footer">
        <span className="meta-line mono">{queueData.total===0?"0 cases":`${queueStart}–${queueEnd} of ${queueData.total}`}</span>
        <div className="actions">
          <button type="button" disabled={queueLoading||queueData.offset===0} onClick={()=>loadQueue(mode,queueFilters,Math.max(0,queueData.offset-QUEUE_PAGE_SIZE))}>Previous</button>
          <button type="button" disabled={queueLoading||queueData.next_offset===null} onClick={()=>loadQueue(mode,queueFilters,queueData.next_offset)}>Next</button>
        </div>
      </div></>:<>
      <section className="setup-section">
        <h2>Invitations</h2>
        <div className="field-group"><label htmlFor="invite-hours">Link valid for</label>
          <select id="invite-hours" value={inviteHours} onChange={e=>setInviteHours(Number(e.target.value))}>{INVITE_HOURS.map(([h,label])=><option key={h} value={h}>{label}</option>)}</select></div>
        <div className="actions">{["admin","analyst","reviewer"].map(role=><button key={role} disabled={busy} onClick={()=>adminAction("/invites",{role,hours:inviteHours})}>Invite {role}</button>)}</div>
        {invite&&<div className="field-group">
          <label htmlFor="invite-link-input">One-time invitation link</label>
          <div className="copy-row">
            <input id="invite-link-input" className="mono" readOnly onFocus={e=>e.currentTarget.select()} value={inviteUrl}/>
            <button type="button" className={"copy-btn"+(copied?" copied":"")} onClick={()=>copyInvite(inviteUrl)}>
              <Icon name={copied?"check":"copy"} size={15}/>
              <span>{copied?"Copied":"Copy link"}</span>
            </button>
          </div>
          <p className="hint">Single use. Expires {clock(invite.expires)}.</p>
        </div>}
        <h3>Pending invitations</h3>
        {pending.length===0?<p className="muted">No pending invitations.</p>:<div className="member-list">
          {pending.map(i=><div className="member-row" key={i.id}>
            <div className="member-info">
              <strong>{i.recovery_for?"Recovery for "+i.recovery_for:"New "+i.role}</strong>
              <span className="meta-line">{i.created_by?"From "+i.created_by+" · ":""}expires {clock(i.expires)}</span>
            </div>
            <div className="member-action"><button disabled={busy} onClick={()=>revokeInvite(i)}>Revoke</button></div>
          </div>)}
        </div>}
      </section>
      <section className="setup-section">
        <h2>Team members</h2>
        {members.length===0&&<p className="muted">No team members found.</p>}
        <div className="member-list">
          {members.map(m=><div className="member-row" key={m.id}>
            <div className="member-info">
              <strong>{m.name}</strong>
              <span className="meta-line mono">{m.username?"@"+m.username:"No password set yet"}</span>
              <span className="badge-group">
                <span className={"badge role role-"+slug(m.role)}>{m.role}</span>
                <span className={"badge status "+(m.active?"status-active":"status-revoked")}>{m.active?"Active":"Revoked"}</span>
              </span>
            </div>
            <div className="member-action">{m.id===session.id?<span className="muted">You</span>:<>
              {m.active?<button disabled={busy} onClick={()=>revokeMember(m)}>Revoke</button>:<button disabled={busy} onClick={()=>adminAction("/invites",{role:m.role,member_id:m.id,hours:inviteHours})}>Invite to recover</button>}
              <button className="danger" disabled={busy} onClick={()=>deleteMember(m)} aria-label={"Delete "+m.name}>Delete</button></>}</div>
          </div>)}
        </div>
      </section>
      <section className="setup-section">
        {(() => {
          const filteredEvents = activityFilter === "all" ? events : events.filter(e => eventCategory(e.action) === activityFilter);
          const visibleEvents = showAllActivity ? filteredEvents.slice(0, 50) : filteredEvents.slice(0, 6);
          const cap = Math.min(filteredEvents.length, 50);
          return <>
            <div className="activity-head">
              <h2>Admin activity</h2>
              <div className="activity-filters" role="group" aria-label="Filter admin activity">
                {[["all","All"],["deletions","Deletions"],["team","Team"],["auth","Sign-ins"]].map(([k,l])=><button key={k} type="button" aria-pressed={activityFilter===k} onClick={()=>{setActivityFilter(k);setShowAllActivity(false);}}>{l}</button>)}
              </div>
            </div>
            {filteredEvents.length===0?<p className="muted">No matching activity recorded.</p>:<>
              <ul className={"activity-log"+(showAllActivity?" expanded":"")}>
                {visibleEvents.map((e,i)=>{const detail=eventDetailText(e.detail);return <li className="activity-item" key={i}>
                  <div className="activity-top">
                    <span className="activity-left"><span className={eventBadgeClass(e.action)}>{e.action}</span><strong>{e.actor}</strong></span>
                    <span className="mono activity-time">{clock(e.at)}</span>
                  </div>
                  {detail&&<p className="activity-detail">{detail}</p>}
                </li>;})}
              </ul>
              {filteredEvents.length>6&&<button type="button" className="activity-more" onClick={()=>setShowAllActivity(!showAllActivity)}>{showAllActivity?"Show less":`Show all (${cap})`}</button>}
            </>}
          </>;
        })()}
      </section>
      <section className="setup-section">
        <h2>Monitored endpoints</h2>
        <div className="member-list">
          {agents.filter(a=>a.status==="active"||snapshot.endpoints.some(e=>e.id===a.id)).map(a=>{
            const active=snapshot.endpoints.some(e=>e.id===a.id);
            return <div className="member-row" key={a.id}>
              <div className="member-info">
                <strong>{a.name}</strong>
                <span className="badge-group">
                  <span className={"badge status "+(slug(a.status)==="active"?"status-active":"status-resolved")}>{a.status}</span>
                </span>
              </div>
              <div className="member-action"><button disabled={busy} onClick={()=>adminAction("/endpoints",{id:a.id,active:!active})}>{active?"Stop monitoring":"Monitor"}</button></div>
            </div>;
          })}
        </div>
      </section>
      <section className="setup-section">
        <h2>Known machines</h2>
        <p className="muted">Machines you already know, such as the Kali lab VM or a vulnerability scanner. Cases from these addresses show the name, so analysts know who it is.</p>
        <form className="known-form" onSubmit={addKnown}>
          <label>IP address or range<input name="address" required maxLength={64} className="mono" placeholder="100.64.0.5 or 10.0.0.0/24" autoComplete="off" spellCheck={false}/></label>
          <label>Name<input name="name" required maxLength={80} placeholder="Kali lab VM" autoComplete="off"/></label>
          <label>Note (optional)<input name="note" maxLength={200} placeholder="Authorised pentest box, used by Izzat" autoComplete="off"/></label>
          <div className="actions"><button className="primary" disabled={busy}>{busy?"Adding...":"Add machine"}</button></div>
        </form>
        {known.length===0?<p className="muted">No known machines yet.</p>:<div className="member-list">
          {known.map(k=><div className="member-row" key={k.id}>
            <div className="member-info">
              <strong>{k.name}</strong>
              <span className="meta-line mono">{k.address}</span>
              {k.note&&<span className="meta-line">{k.note}</span>}
              <span className="meta-line">Added by {k.added_by} · {clock(k.added)}</span>
            </div>
            <div className="member-action"><button disabled={busy} onClick={()=>removeKnown(k)} aria-label={"Remove "+k.name}>Remove</button></div>
          </div>)}
        </div>}
      </section>
      <section className="setup-section">
        <h2>Wazuh Dashboard</h2>
        <p className="muted">Shortcut button beside Wazuh status for signed-in members.</p>
        <form onSubmit={e=>{e.preventDefault();saveWazuhLink(wazuhUrl,wazuhNote);}}>
          <label>Dashboard URL<input type="url" maxLength={255} placeholder="https://100.x.x.x/" value={wazuhUrl} onChange={e=>setWazuhUrl(e.target.value)}/></label>
          <label>Access note (optional)<input type="text" maxLength={280} placeholder="Requires Tailscale · Accept lab TLS cert" value={wazuhNote} onChange={e=>setWazuhNote(e.target.value)}/></label>
          <p className="hint">Do not store passwords or credentials here - use your browser password manager.</p>
          <div className="actions"><button className="primary" disabled={busy}>Save link</button>{snapshot.wazuh?.url&&<button type="button" disabled={busy} onClick={()=>saveWazuhLink("","")}>Clear</button>}{wazuhSaved&&<span className="meta-line">{wazuhSaved}</span>}</div>
        </form>
      </section>
      <section className="setup-section">
        <h2>Demo fixtures</h2>
        <p className="muted">Creates a case from synthetic evidence.</p>
        <div className="actions"><button disabled={busy} onClick={()=>fixture("failed_only")}>Add High demo case</button><button disabled={busy} onClick={()=>fixture("possible_access")}>Add Critical demo case</button><button className="danger" disabled={busy} onClick={clearDemoCases}>Clear demo cases</button></div>
      </section>
      </>}
      </div>
    </section></div>}
    {confirmBox&&<div className="dialog-back confirm-back" onClick={e=>{if(e.target===e.currentTarget)setConfirmBox(null);}}>
      <section className="dialog glass confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{confirmBox.title}</h2>
        <p className="muted">{confirmBox.body}</p>
        <div className="actions">
          <button type="button" autoFocus onClick={()=>setConfirmBox(null)}>Cancel</button>
          <button type="button" className={confirmBox.danger?"danger":"primary"} onClick={()=>{const fn=confirmBox.onConfirm;setConfirmBox(null);fn();}}>{confirmBox.confirmLabel}</button>
        </div>
      </section>
    </div>}
    <div className={"toasts"+(selected||view?" beside-panel":"")} role="status" aria-live="polite">{toasts.map(t=>{const at=t.text.indexOf(" - ");
      return <p key={t.id} className="toast glass">{at>0?<><strong>{t.text.slice(0,at)}</strong> - {t.text.slice(at+3)}</>:t.text}</p>;})}</div>
  </>;
}

createRoot(document.getElementById("root")).render(<App/>);

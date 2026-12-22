import React, {useCallback, useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {createScene} from "./scene";
import "./siege.css";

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
const slug = (value) => String(value || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const statusBadgeClass = (value) => "badge status status-" + slug(value);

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

function App() {
  const [session, setSession] = useState(undefined);
  const [snapshot, setSnapshot] = useState({endpoints:[], cases:[]});
  const [removed, setRemoved] = useState([]);
  const [status, setStatus] = useState("waiting");
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState(null);
  const [mode, setMode] = useState("active");
  const [tab, setTab] = useState("Overview");
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [theme, setTheme] = useState("night");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);
  const [agents, setAgents] = useState([]);
  const [edited, setEdited] = useState(null);
  const [reason, setReason] = useState("");
  const [evidenceId, setEvidenceId] = useState(null);
  const [joinToken, setJoinToken] = useState(() => location.hash.slice(1));
  const scene = useRef(null), canvas = useRef(null), labels = useRef(null);
  const frame = useRef({castles:[], cases:[]});
  const detailRequest = useRef(0), listRequest = useRef(0);
  const selectedId = useRef(null);
  const copyTimer = useRef(null);

  useEffect(() => {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    api("/me").then(setSession).catch(e => {setSession(null); if (e.status !== 401) setError(e.message);});
    const instance = createScene(canvas.current, (castles,cases) => {
      frame.current = {castles,cases};
      for (const item of castles) {
        const label = labels.current?.children.namedItem("fortress-" + item.id);
        if (label) label.style.transform = `translate(${item.x}px,${item.y}px) translateX(-50%)`;
      }
    });
    scene.current = instance;
    return () => {
      instance.stop();
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);
  useEffect(() => { scene.current.update(snapshot.endpoints, [...snapshot.cases, ...removed]); }, [snapshot, removed]);
  useEffect(() => { scene.current.theme(theme); }, [theme]);
  useEffect(() => { scene.current.pause(paused); }, [paused]);

  const refresh = useCallback(async () => {
    const id = ++listRequest.current;
    try {
      const [next, health] = await Promise.all([api("/cases"), api("/health")]);
      if (listRequest.current === id) {setSnapshot(next); setStatus(health.monitor);}
    } catch(e) {
      if (listRequest.current !== id) return;
      if(e.status === 401) {setSession(null); setSnapshot({endpoints:[],cases:[]}); setRemoved([]); setSelected(null); setView(null);}
      setStatus("unavailable");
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
  useEffect(() => {
    if(!session) return;
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [session,refresh]);
  useEffect(() => {
    if(!selected?.id || !session) return;
    const timer = setInterval(() => {if(edited === null && !busy) loadCase(selected.id);}, selected.draft_pending ? 850 : 5000);
    return () => clearInterval(timer);
  }, [selected?.id,selected?.draft_pending,edited,busy,session,loadCase]);
  useEffect(() => {
    const escape = (event) => {if(event.key === "Escape") {setView(null);closeCase();}};
    addEventListener("keydown",escape);
    return () => removeEventListener("keydown",escape);
  }, []);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const changed = (event) => setPaused(event.matches);
    query.addEventListener("change",changed);
    return () => query.removeEventListener("change",changed);
  }, []);
  useEffect(() => {
    if (tab === "Evidence" && evidenceId) document.getElementById("evidence-"+evidenceId)?.scrollIntoView({block:"nearest"});
  }, [tab,evidenceId,selected?.id]);

  function closeCase() {
    detailRequest.current++; selectedId.current = null;
    setSelected(null); setEdited(null); setReason(""); setError(""); scene.current?.focus(null);
  }
  async function openCase(id) {
    selectedId.current = id;
    setView(null); setSelected(null); setTab("Overview"); setEvidenceId(null); setEdited(null); setReason(""); setError("");
    const data = await loadCase(id); if(data && selectedId.current===id) scene.current.focus(id);
  }
  async function perform(action, payload={}) {
    setBusy(true); setError("");
    const id=selected.id, previous=selected.version;
    detailRequest.current++;
    try {
      const result = await api(`/cases/${id}/${action}`, {version:previous,...payload});
      if (action === "resolve") {
        setRemoved(list=>[...list,result]); setTimeout(()=>setRemoved(list=>list.filter(c=>c.id!==id)),1400);
        setSnapshot(s=>({...s,cases:s.cases.filter(c=>c.id!==id)}));
        if(selectedId.current===id) closeCase();
      } else if (result.id && selectedId.current===id) {setSelected(result); setEdited(null); setReason("");}
      else if (selectedId.current===id) await loadCase(id);
      await refresh();
    } catch(e) {setError(e.message); if(e.status===409&&selectedId.current===id) await loadCase(id);}
    finally {setBusy(false);}
  }
  async function showList(kind) {
    setMode(kind);setView("cases");setError("");
    if(kind==="history") {
      try {setArchive((await api("/cases?history=true")).cases);} catch(e){setError(e.message);}
    }
  }
  const [archive,setArchive] = useState([]);
  async function team() {
    setView("team"); setInvite(""); setCopied(false); setError("");
    if (copyTimer.current) clearTimeout(copyTimer.current);
    const [a, m] = await Promise.allSettled([api("/agents"),api("/team")]);
    setAgents(a.status==="fulfilled"?a.value:[]);
    setMembers(m.status==="fulfilled"?m.value:[]);
    if (a.status==="rejected") setError(a.reason.message);
  }
  const [members,setMembers] = useState([]);
  async function adminAction(path,data) {
    setError("");
    try {
      const res=await api(path,data);
      if(res.token) {
        setInvite(res.token);
        setCopied(false);
        if (copyTimer.current) clearTimeout(copyTimer.current);
      }
      if(path.startsWith("/team/")) setMembers(await api("/team"));
      await refresh();
    }
    catch(e){setError(e.message);}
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
    setError("");
    try {const c=await api("/demo",{scenario});await refresh();await openCase(c.id);}
    catch(e){setError(e.message);}
  }
  async function deleteDemoCase(id) {
    setBusy(true); setError("");
    try {
      await api("/demo/" + id + "/delete", {});
      setArchive(list => list.filter(c => c.id !== id));
      setRemoved(list => list.filter(c => c.id !== id));
      if (selectedId.current === id) closeCase();
      await refresh();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function clearDemoCases() {
    setBusy(true); setError("");
    try {
      await api("/demo/clear", {});
      setArchive(list => list.filter(c => !c.synthetic));
      setRemoved(list => list.filter(c => !c.synthetic));
      if (selected?.synthetic) closeCase();
      await refresh();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function login(event) {
    event.preventDefault();setError("");
    try {const info=new FormData(event.currentTarget); setSession(await api("/join",{token:joinToken.trim(),name:String(info.get("name"))}));setJoinToken("");}
    catch(e){setError(e.message);}
  }
  async function logout() {
    try {
      await api("/logout",{}); listRequest.current++; closeCase(); setSession(null); setView(null); setInvite(""); setCopied(false); setAgents([]); setMembers([]);
      setArchive([]); setRemoved([]); setSnapshot({endpoints:[],cases:[]});
      if (copyTimer.current) clearTimeout(copyTimer.current);
    } catch(e){setError(e.message);}
  }
  const reviews=snapshot.cases.filter(c=>c.status==="Awaiting Review");
  const list=mode==="history"?archive:mode==="review"?reviews:snapshot.cases;
  const owner=selected?.owner_id===session?.id;
  const canEdit=owner&&["In Investigation","Needs Revision"].includes(selected?.status);
  const canReview=session&&["admin","reviewer"].includes(session.role)&&!owner;
  const draft=["Awaiting Review","Approved","Resolved"].includes(selected?.status)?selected?.submitted:selected?.draft;
  const editField=(field,index,value)=>{
    const values=edited?.[field]||draft[field].map(item=>item.text??item);
    setEdited({...edited,[field]:values.map((item,i)=>i===index?value:item)});
  };
  const cite=(ids)=><span className="cites">{ids.map(id=><button key={id} className="mono" onClick={()=>{setEvidenceId(id);setTab("Evidence");}} aria-label={"Evidence "+shortId(id)}>{shortId(id)}</button>)}</span>;
  function draftItems(field) {
    return draft[field].map((item,i)=><div key={i} className="draft-item">
      {canEdit?<textarea aria-label={field+" "+(i+1)} value={edited?.[field]?.[i]??(item.text??item)} maxLength={1200} onChange={e=>editField(field,i,e.target.value)}/>:<p>{item.text??item}</p>}
      {item.citations&&cite(item.citations)}
    </div>);
  }
  const inviteUrl = invite ? location.origin + location.pathname + "#" + invite : "";
  return <>
    <canvas ref={canvas} aria-label="Fortress map. Use Cases for a keyboard-accessible list." onClick={e=>{
      if(!session)return;
      const hit=frame.current.cases.find(item=>Math.hypot(e.clientX-item.x,e.clientY-item.y)<49);
      if(hit)openCase(hit.id);
    }}/>
    <div className="world-labels" ref={labels}>{snapshot.endpoints.map(e=><button key={e.id} id={"fortress-"+e.id} className="fortress-label"
      onClick={()=>{const first=snapshot.cases.find(c=>c.endpoint===e.id);if(first)openCase(first.id);else showList("active");}}>
      <i/> <span>{e.name}</span> <b className="mono">{snapshot.cases.filter(c=>c.endpoint===e.id).length}</b>
    </button>)}</div>
    <header className="hud"><div className="brand"><span className="brand-mark"><Icon name="brand" size={18}/></span> Vigilance <small>Fortress</small></div>
      {session&&<><span className={"connection "+status} role="status"><i/>{({connected:"Wazuh connected",unavailable:"Wazuh unavailable",no_endpoints:"Select endpoints",waiting:"Waiting for Wazuh"})[status]||"Wazuh pending"}</span>
      <nav aria-label="Fortress controls">
        <button onClick={()=>showList("review")}>Review queue <b className="mono">{reviews.length}</b></button>
        <button onClick={()=>showList("active")}>Cases <b className="mono">{snapshot.cases.length}</b></button>
        {session.role==="admin"&&<button onClick={team}>Team &amp; setup</button>}
        <button className="icon" aria-label={paused?"Resume motion":"Pause motion"} aria-pressed={paused} onClick={()=>setPaused(!paused)}><Icon name={paused?"play":"pause"} size={16}/></button>
        <button className="icon" aria-label="Change lighting" onClick={()=>setTheme(theme==="night"?"dusk":"night")}><Icon name={theme==="night"?"moon":"sun"} size={16}/></button>
        <button className="icon" aria-label="Reset camera" onClick={()=>scene.current.reset()}><Icon name="reset" size={16}/></button>
        <button onClick={logout} title={session.name+" · "+session.role}>Sign out</button>
      </nav></>}
    </header>
    {session===null&&<section className="center glass" aria-labelledby="join-title">
      <h1 id="join-title">Join Vigilance</h1><p className="muted">Enter your invitation to access the fortress and review queue.</p>
      <form onSubmit={login}><label>Name<input name="name" maxLength={80} required autoComplete="name"/></label>
      <label>Invitation<input type="password" required value={joinToken} onChange={e=>setJoinToken(e.target.value)} autoComplete="off"/></label>
      <button className="primary">Join workspace</button></form>
      {error&&<p className="error" role="alert">{error}</p>}
    </section>}
    {session&&snapshot.endpoints.length===0&&!selected&&<section className="empty glass"><strong>No fortresses selected</strong><p className="muted">Choose a monitored endpoint in Team &amp; setup.</p></section>}
    {session&&error&&!selected&&!view&&<p className="floating-error glass" role="alert">{error}</p>}
    {session&&selected&&<aside className="panel glass" aria-label="Case investigation">
      <div className="panel-head"><div className="panel-head-info"><div className="badge-group"><span className={"badge "+selected.priority.toLowerCase()}>{selected.priority}</span><span className={statusBadgeClass(selected.status)}>{selected.status}</span>{selected.synthetic&&<span className="badge demo">Demo</span>}</div>
        <h1>{selected.endpoint_name}</h1><p className="meta-line">SSH brute force · <span className="mono">{shortId(selected.id)}</span></p></div>
        <button className="icon" aria-label="Close case panel" onClick={closeCase}><Icon name="close" size={16}/></button></div>
      <div className="tabs" aria-label="Case sections">{["Overview","Evidence","Timeline"].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
      <div className="panel-body">
        {error&&<p className="error" role="alert">{error}</p>}
        {tab==="Overview"&&<>
          <section className="card"><h2>Why this case opened</h2><p>Wazuh correlated SSH brute-force activity on this endpoint.</p>
            <dl>
              <div><dt>Wazuh severity</dt><dd>{selected.wazuh_severity} · <span className="mono">L{selected.level}</span></dd></div>
              <div><dt>Source / account</dt><dd><span className="mono">{selected.source_ip||"Unknown"}</span> / {selected.account||"Unknown"}</dd></div>
              <div><dt>Failure records</dt><dd className="mono">{selected.failures}</dd></div>
              <div><dt>Correlation alerts</dt><dd className="mono">{selected.detections}</dd></div>
            </dl>
            <p className="meta-line">Owner: {selected.owner||"Unassigned"} · <span className="mono">{clock(selected.last)}</span></p>
          </section>
          {selected.status==="New"&&session.role!=="reviewer"&&<button className="primary full-btn" disabled={busy} onClick={()=>perform("claim")}>Claim case</button>}
          {canEdit&&<div className="actions"><button className="primary" disabled={busy||selected.draft_pending||edited!==null} onClick={()=>perform("investigate")}>{selected.draft_pending?"Drafting…":"Investigate with AI"}</button><button disabled={busy||selected.draft_pending||edited!==null} onClick={()=>perform("refresh")}>Refresh evidence</button></div>}
          {draft&&<section className="card"><h2>{draft.assessment}</h2><small className="meta-line">{draft.source==="nemotron"?"Nemotron assisted":"Offline playbook"} · <span className="mono">v{draft.playbook_version}</span></small>
            {canEdit?<label>Draft summary<textarea value={edited?.summary??draft.summary} maxLength={1000} onChange={e=>setEdited({...edited,summary:e.target.value})}/></label>:<p>{draft.summary}</p>}
            {draft.ai_summary&&<p className="muted">AI wording: {draft.ai_summary}</p>}
            <h3>Observations</h3>{draftItems("observations")}
            <h3>Recommended next step</h3>{draftItems("recommendations")}
            <h3>Limits</h3>{draftItems("limitations")}
            {canEdit&&<div className="actions"><button disabled={busy||edited===null} onClick={()=>perform("save",{summary:draft.summary,...edited})}>Save draft</button><button className="primary" disabled={busy||edited!==null||selected.draft_pending} onClick={()=>perform("submit")}>Submit for review</button></div>}
          </section>}
          {canReview&&["Awaiting Review","Approved"].includes(selected.status)&&<section className="card"><h2>Reviewer decision</h2>
            <label>Reason<textarea value={reason} maxLength={1200} onChange={e=>setReason(e.target.value)}/></label>
            <div className="actions">{selected.status==="Approved"?<button className="primary" disabled={busy||!reason.trim()} onClick={()=>perform("resolve",{reason})}>Close &amp; resolve</button>:<>
            <button className="primary" disabled={busy||!reason.trim()} onClick={()=>perform("review",{reason,decision:"approve"})}>Approve draft</button>
            <button disabled={busy||!reason.trim()} onClick={()=>perform("review",{reason,decision:"revise"})}>Request changes</button></>}</div>
          </section>}
          {session.role==="admin"&&selected.synthetic&&<div className="actions"><button className="danger" disabled={busy} onClick={()=>deleteDemoCase(selected.id)}>Delete demo case</button></div>}
        </>}
        {tab==="Evidence"&&<><p className="muted">Coverage: {selected.coverage.replaceAll("_"," ")}. Source records remain in Wazuh.</p>{selected.evidence.map(e=><article id={"evidence-"+e.id} key={e.id} className={"card "+(evidenceId===e.id?"highlight":"")}><h3>{e.kind} · <span className="mono">{shortId(e.id)}</span></h3><p className="meta-line"><span className="mono">{clock(e.at)}</span> · Rule <span className="mono">{e.rule}</span> · <span className="mono">L{e.level}</span></p><small className="mono evidence-path">{e.index} / {e.document}</small></article>)}</>}
        {tab==="Timeline"&&<>{selected.activity.map((a,i)=><article className="card" key={i}><h3>{a.action}</h3><p className="meta-line">{a.actor} · <span className="mono">{clock(a.at)}</span></p>{a.detail.reason&&<p>{a.detail.reason}</p>}{a.detail.revision&&<p>{a.detail.revision.summary}</p>}</article>)}
          {selected.status!=="Resolved"&&<form onSubmit={e=>{e.preventDefault();perform("comment",{reason});}}><label>Comment<textarea value={reason} maxLength={1200} onChange={e=>setReason(e.target.value)} required/></label><button disabled={busy||!reason.trim()}>Add comment</button></form>}</>}
      </div>
    </aside>}
    {session&&view&&<div className="dialog-back"><section className="dialog glass" aria-label={view==="cases"?"Case list":"Team and setup"}>
      <div className="dialog-head"><h1>{view==="cases"?"Cases":"Team & setup"}</h1><button className="icon" aria-label="Close list" onClick={()=>setView(null)}><Icon name="close" size={16}/></button></div>
      {error&&<p className="error" role="alert">{error}</p>}
      {view==="cases"?<><div className="tabs">{[["active","Active cases"],["review","Awaiting review"],["history","Case history"]].map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>showList(key)}>{label}</button>)}</div>
      <div className="case-list">
        {list.length===0&&<p className="muted empty-list">No cases in this list.</p>}
        {list.map(c=><button className="case-row" key={c.id} onClick={()=>openCase(c.id)}>
          <span className="case-row-main"><strong>{c.endpoint_name}</strong><small className="mono">{shortId(c.id)}</small></span>
          <span className="badge-group">{c.synthetic&&<span className="badge demo">Demo</span>}<span className={"badge "+c.priority.toLowerCase()}>{c.priority}</span><span className={statusBadgeClass(c.status)}>{c.status}</span></span>
          <small className="case-time mono">{clock(c.last)}</small>
        </button>)}
      </div></>:<>
      <section className="setup-section">
        <h2>Invitations</h2>
        <div className="actions"><button onClick={()=>adminAction("/invites",{role:"admin"})}>Invite admin</button><button onClick={()=>adminAction("/invites",{role:"analyst"})}>Invite analyst</button><button onClick={()=>adminAction("/invites",{role:"reviewer"})}>Invite reviewer</button></div>
        {invite&&<div className="field-group">
          <label htmlFor="invite-link-input">One-time invitation link</label>
          <div className="copy-row">
            <input id="invite-link-input" className="mono" readOnly onFocus={e=>e.currentTarget.select()} value={inviteUrl}/>
            <button type="button" className={"copy-btn"+(copied?" copied":"")} onClick={()=>copyInvite(inviteUrl)}>
              <Icon name={copied?"check":"copy"} size={15}/>
              <span>{copied?"Copied":"Copy link"}</span>
            </button>
          </div>
        </div>}
      </section>
      <section className="setup-section">
        <h2>Team members</h2>
        {members.length===0&&<p className="muted">No team members found.</p>}
        <div className="member-list">
          {members.map(m=><div className="member-row" key={m.id}>
            <div className="member-info">
              <strong>{m.name}</strong>
              <span className="badge-group">
                <span className={"badge role role-"+slug(m.role)}>{m.role}</span>
                <span className={"badge status "+(m.active?"status-active":"status-revoked")}>{m.active?"Active":"Revoked"}</span>
              </span>
            </div>
            {m.role==="admin"?null:<div className="member-action">{m.active?<button onClick={()=>adminAction("/team/"+m.id+"/revoke",{})}>Revoke</button>:<button onClick={()=>adminAction("/invites",{role:m.role,member_id:m.id})}>Invite to recover</button>}</div>}
          </div>)}
        </div>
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
              <div className="member-action"><button onClick={()=>adminAction("/endpoints",{id:a.id,active:!active})}>{active?"Stop monitoring":"Monitor"}</button></div>
            </div>;
          })}
        </div>
      </section>
      <section className="setup-section">
        <h2>Demo fixtures</h2>
        <p className="muted">Creates a case from synthetic evidence.</p>
        <div className="actions"><button onClick={()=>fixture("failed_only")}>Add High demo case</button><button onClick={()=>fixture("possible_access")}>Add Critical demo case</button><button className="danger" disabled={busy} onClick={clearDemoCases}>Clear demo cases</button></div>
      </section>
      </>}
    </section></div>}
  </>;
}

createRoot(document.getElementById("root")).render(<App/>);

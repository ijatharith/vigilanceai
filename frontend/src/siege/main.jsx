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
  const [agents, setAgents] = useState([]);
  const [edited, setEdited] = useState(null);
  const [reason, setReason] = useState("");
  const [evidenceId, setEvidenceId] = useState(null);
  const [joinToken, setJoinToken] = useState(() => location.hash.slice(1));
  const scene = useRef(null), canvas = useRef(null), labels = useRef(null);
  const frame = useRef({castles:[], cases:[]});
  const detailRequest = useRef(0), listRequest = useRef(0);
  const selectedId = useRef(null);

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
    return () => instance.stop();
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
    setView("team"); setInvite(""); setError("");
    const [a, m] = await Promise.allSettled([api("/agents"),api("/team")]);
    setAgents(a.status==="fulfilled"?a.value:[]);
    setMembers(m.status==="fulfilled"?m.value:[]);
    if (a.status==="rejected") setError(a.reason.message);
  }
  const [members,setMembers] = useState([]);
  async function adminAction(path,data) {
    setError("");
    try { const res=await api(path,data); if(res.token) setInvite(res.token); if(path.startsWith("/team/")) setMembers(await api("/team")); await refresh(); }
    catch(e){setError(e.message);}
  }
  async function fixture(scenario) {
    setError("");
    try {const c=await api("/demo",{scenario});await refresh();await openCase(c.id);}
    catch(e){setError(e.message);}
  }
  async function login(event) {
    event.preventDefault();setError("");
    try {const info=new FormData(event.currentTarget); setSession(await api("/join",{token:joinToken.trim(),name:String(info.get("name"))}));setJoinToken("");}
    catch(e){setError(e.message);}
  }
  async function logout() {
    try {
      await api("/logout",{}); listRequest.current++; closeCase(); setSession(null); setView(null); setInvite(""); setAgents([]); setMembers([]);
      setArchive([]); setRemoved([]); setSnapshot({endpoints:[],cases:[]});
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
  const cite=(ids)=><span className="cites">{ids.map(id=><button key={id} onClick={()=>{setEvidenceId(id);setTab("Evidence");}} aria-label={"Evidence "+shortId(id)}>{shortId(id)}</button>)}</span>;
  function draftItems(field) {
    return draft[field].map((item,i)=><div key={i}>
      {canEdit?<textarea aria-label={field+" "+(i+1)} value={edited?.[field]?.[i]??(item.text??item)} maxLength={1200} onChange={e=>editField(field,i,e.target.value)}/>:<p>{item.text??item}</p>}
      {item.citations&&cite(item.citations)}
    </div>);
  }
  return <>
    <canvas ref={canvas} aria-label="Fortress map. Use Cases for a keyboard-accessible list." onClick={e=>{
      if(!session)return;
      const hit=frame.current.cases.find(item=>Math.hypot(e.clientX-item.x,e.clientY-item.y)<49);
      if(hit)openCase(hit.id);
    }}/>
    <div className="world-labels" ref={labels}>{snapshot.endpoints.map(e=><button key={e.id} id={"fortress-"+e.id} className="fortress-label"
      onClick={()=>{const first=snapshot.cases.find(c=>c.endpoint===e.id);if(first)openCase(first.id);else showList("active");}}>
      <i/> {e.name} <b>{snapshot.cases.filter(c=>c.endpoint===e.id).length}</b>
    </button>)}</div>
    <header className="hud"><div className="brand"><span aria-hidden="true">⬡</span> Vigilance <small>Fortress</small></div>
      {session&&<><span className={"connection "+status} role="status"><i/>{({connected:"Wazuh connected",unavailable:"Wazuh unavailable",no_endpoints:"Select endpoints",waiting:"Waiting for Wazuh"})[status]||"Wazuh pending"}</span>
      <nav aria-label="Fortress controls">
        <button onClick={()=>showList("review")}>Review queue <b>{reviews.length}</b></button>
        <button onClick={()=>showList("active")}>Cases <b>{snapshot.cases.length}</b></button>
        {session.role==="admin"&&<button onClick={team}>Team &amp; setup</button>}
        <button className="icon" aria-label={paused?"Resume motion":"Pause motion"} aria-pressed={paused} onClick={()=>setPaused(!paused)}>{paused?"▶":"Ⅱ"}</button>
        <button className="icon" aria-label="Change lighting" onClick={()=>setTheme(theme==="night"?"dusk":"night")}>{theme==="night"?"☾":"☀"}</button>
        <button className="icon" aria-label="Reset camera" onClick={()=>scene.current.reset()}>↺</button>
        <button onClick={logout} title={session.name+" · "+session.role}>Sign out</button>
      </nav></>}
    </header>
    {session===null&&<section className="center glass" aria-labelledby="join-title">
      <h1 id="join-title">Join Vigilance</h1><p>Enter your invitation to access the fortress and review queue.</p>
      <form onSubmit={login}><label>Name<input name="name" maxLength={80} required autoComplete="name"/></label>
      <label>Invitation<input type="password" required value={joinToken} onChange={e=>setJoinToken(e.target.value)} autoComplete="off"/></label>
      <button className="primary">Join workspace</button></form>
      {error&&<p className="error" role="alert">{error}</p>}
    </section>}
    {session&&snapshot.endpoints.length===0&&!selected&&<section className="empty glass"><strong>No fortresses selected</strong><p>Choose a monitored endpoint in Team &amp; setup.</p></section>}
    {session&&error&&!selected&&!view&&<p className="floating-error glass" role="alert">{error}</p>}
    {session&&selected&&<aside className="panel glass" aria-label="Case investigation">
      <div className="panel-head"><div><span className={"badge "+selected.priority.toLowerCase()}>{selected.priority}</span> <span>{selected.status}</span>{selected.synthetic&&<span className="badge">Demo</span>}
        <h1>{selected.endpoint_name}</h1><p>SSH brute force · {shortId(selected.id)}</p></div>
        <button className="icon" aria-label="Close case panel" onClick={closeCase}>×</button></div>
      <div className="tabs" aria-label="Case sections">{["Overview","Evidence","Timeline"].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
      <div className="panel-body">
        {error&&<p className="error" role="alert">{error}</p>}
        {tab==="Overview"&&<>
          <section className="card"><h2>Why this case opened</h2><p>Wazuh correlated SSH brute-force activity on this endpoint.</p>
            <dl><div><dt>Wazuh severity</dt><dd>{selected.wazuh_severity} · L{selected.level}</dd></div><div><dt>Source / account</dt><dd>{selected.source_ip||"Unknown"} / {selected.account||"Unknown"}</dd></div>
            <div><dt>Failure records</dt><dd>{selected.failures}</dd></div><div><dt>Correlation alerts</dt><dd>{selected.detections}</dd></div></dl>
            <p>Owner: {selected.owner||"Unassigned"} · {clock(selected.last)}</p>
          </section>
          {selected.status==="New"&&session.role!=="reviewer"&&<button className="primary" disabled={busy} onClick={()=>perform("claim")}>Claim case</button>}
          {canEdit&&<div className="actions"><button className="primary" disabled={busy||selected.draft_pending||edited!==null} onClick={()=>perform("investigate")}>{selected.draft_pending?"Drafting…":"Investigate with AI"}</button><button disabled={busy||selected.draft_pending||edited!==null} onClick={()=>perform("refresh")}>Refresh evidence</button></div>}
          {draft&&<section className="card"><h2>{draft.assessment}</h2><small>{draft.source==="nemotron"?"Nemotron assisted":"Offline playbook"} · v{draft.playbook_version}</small>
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
        </>}
        {tab==="Evidence"&&<><p className="muted">Coverage: {selected.coverage.replaceAll("_"," ")}. Source records remain in Wazuh.</p>{selected.evidence.map(e=><article id={"evidence-"+e.id} key={e.id} className={"card "+(evidenceId===e.id?"highlight":"")}><h3>{e.kind} · {shortId(e.id)}</h3><p>{clock(e.at)} · Rule {e.rule} · L{e.level}</p><small>{e.index} / {e.document}</small></article>)}</>}
        {tab==="Timeline"&&<>{selected.activity.map((a,i)=><article className="card" key={i}><h3>{a.action}</h3><p>{a.actor} · {clock(a.at)}</p>{a.detail.reason&&<p>{a.detail.reason}</p>}{a.detail.revision&&<p>{a.detail.revision.summary}</p>}</article>)}
          {selected.status!=="Resolved"&&<form onSubmit={e=>{e.preventDefault();perform("comment",{reason});}}><label>Comment<textarea value={reason} maxLength={1200} onChange={e=>setReason(e.target.value)} required/></label><button disabled={busy||!reason.trim()}>Add comment</button></form>}</>}
      </div>
    </aside>}
    {session&&view&&<div className="dialog-back"><section className="dialog glass" aria-label={view==="cases"?"Case list":"Team and setup"}>
      <div className="dialog-head"><h1>{view==="cases"?"Cases":"Team & setup"}</h1><button className="icon" aria-label="Close list" onClick={()=>setView(null)}>×</button></div>
      {error&&<p className="error" role="alert">{error}</p>}
      {view==="cases"?<><div className="tabs">{[["active","Active cases"],["review","Awaiting review"],["history","Case history"]].map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>showList(key)}>{label}</button>)}</div>
      {list.length===0&&<p>No cases in this list.</p>}{list.map(c=><button className="case-row" key={c.id} onClick={()=>openCase(c.id)}><strong>{c.endpoint_name}</strong><span>{c.synthetic?"Demo · ":""}{c.priority} · {c.status}</span><small>{clock(c.last)}</small></button>)}</>:<>
      <h2>Invitations</h2><div className="actions"><button onClick={()=>adminAction("/invites",{role:"analyst"})}>Invite analyst</button><button onClick={()=>adminAction("/invites",{role:"reviewer"})}>Invite reviewer</button></div>
      {invite&&<label>One-time invitation link<input readOnly onFocus={e=>e.currentTarget.select()} value={location.origin+location.pathname+"#"+invite}/></label>}
      {members.map(m=><p key={m.id}>{m.name} · {m.role} {m.role==="admin"?null:m.active?<button onClick={()=>adminAction("/team/"+m.id+"/revoke",{})}>Revoke</button>:<button onClick={()=>adminAction("/invites",{role:m.role,member_id:m.id})}>Invite to recover</button>}</p>)}
      <h2>Monitored endpoints</h2>{agents.filter(a=>a.status==="active"||snapshot.endpoints.some(e=>e.id===a.id)).map(a=>{
        const active=snapshot.endpoints.some(e=>e.id===a.id);
        return <div className="case-row" key={a.id}><strong>{a.name}</strong><span>{a.status}</span><button onClick={()=>adminAction("/endpoints",{id:a.id,active:!active})}>{active?"Stop monitoring":"Monitor"}</button></div>;
      })}
      <h2>Demo fixtures</h2><p>Creates a case from synthetic evidence.</p>
      <div className="actions"><button onClick={()=>fixture("failed_only")}>Add High demo case</button><button onClick={()=>fixture("possible_access")}>Add Critical demo case</button></div>
      </>}
    </section></div>}
  </>;
}

createRoot(document.getElementById("root")).render(<App/>);

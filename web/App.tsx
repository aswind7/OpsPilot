import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { readSSE, type WebEvent } from "../src/web-events.js";
import "./style.css";

type Call = { id: string; name: string; args: unknown; result?: unknown; error?: boolean };
type Run = { id: number; question: string; text: string; turns: number; tools: Call[]; status: "running" | "done" | "error" | "cancelled"; duration?: number };
const titles: Record<string,string> = { get_pod_status:"Pod 状态", get_container_logs:"容器日志", get_kubernetes_events:"Kubernetes Events", get_deployment_history:"Argo CD 部署记录" };
const examples = [
  { env:"PROD", title:"生产服务启动失败", text:"排查 prod 环境 Backstage 启动失败的原因", kind:"incident", desc:"CrashLoopBackOff · 故障诊断" },
  { env:"QA", title:"测试环境健康检查", text:"检查 qa 环境 Backstage 是否健康", kind:"healthy", desc:"查看 Pod 运行状态" },
  { env:"DEV", title:"开发环境发布记录", text:"查询 dev 环境 Backstage 发布记录", kind:"healthy", desc:"查看 Argo CD 同步信息" },
];
function Icon({name,size=18}:{name:string;size?:number}){
 const paths: Record<string,React.ReactNode> = { logo:<><path d="M4 18 12 3l8 15-8-3z"/><path d="M12 15v7"/></>, plus:<path d="M12 5v14M5 12h14"/>, arrow:<path d="M12 19V5m-6 6 6-6 6 6"/>, stop:<rect x="6" y="6" width="12" height="12" rx="2"/>, check:<path d="m5 12 4 4L19 6"/>, alert:<><path d="M12 8v5m0 3v1"/><path d="M10 4 2.5 18a2 2 0 0 0 2 3h15a2 2 0 0 0 2-3L14 4a2.3 2.3 0 0 0-4 0Z"/></>, box:<><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 9h16m-11 0v11"/></>, history:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/></>, terminal:<><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/></> };
 return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.box}</svg>;
}
function App() {
 const [runs,setRuns]=useState<Run[]>([]), [input,setInput]=useState(""), [selected,setSelected]=useState<number|null>(null);
 const controller=useRef<AbortController|null>(null), nextId=useRef(1), bottom=useRef<HTMLDivElement>(null);
 const active=runs.find(r=>r.id===selected)??runs[runs.length-1], running=runs.some(r=>r.status==="running");
 useEffect(()=>{bottom.current?.scrollIntoView({block:"end",behavior:"smooth"});},[runs.length,active?.text,active?.status]);
 const update=(id:number, fn:(r:Run)=>Run)=>setRuns(old=>old.map(r=>r.id===id?fn(r):r));
 async function submit(question:string){
   const clean=question.trim(); if(!clean||running||controller.current)return;
   const id=nextId.current++; const ac=new AbortController(); controller.current=ac;
   setInput("");setSelected(id);setRuns(old=>[...old,{id,question:clean,text:"",turns:0,tools:[],status:"running"}]);
   let complete=false;
   try{
     const res=await fetch("/api/diagnose",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:clean}),signal:ac.signal});
     if(!res.ok||!res.body)throw Error("请求失败（"+res.status+"）");
     for await (const e of readSSE(res.body)){
       if(e.type==="turn")update(id,r=>({...r,turns:e.number}));
       if(e.type==="tool_start")update(id,r=>({...r,tools:[...r.tools,{id:e.id,name:e.name,args:e.args}]}));
       if(e.type==="tool_end")update(id,r=>({...r,tools:r.tools.map(t=>t.id===e.id?{...t,result:e.result,error:e.error}:t)}));
       if(e.type==="delta")update(id,r=>({...r,text:r.text+e.text}));
       if(e.type==="result"){complete=true;update(id,r=>({...r,text:e.text,turns:e.turns,status:"done",duration:e.durationMs}));}
       if(e.type==="error")throw Error(e.message);
     }
     if(!complete)throw Error("事件流提前结束");
   }catch(e){update(id,r=>({...r,status:ac.signal.aborted?"cancelled":"error",text:ac.signal.aborted?"诊断已取消。":e instanceof Error?e.message:"诊断失败"}));}
   finally{controller.current=null;}
 }
 function reset(){controller.current?.abort();setRuns([]);setSelected(null);setInput("");}
 return <div className="shell">
   <aside className="sidebar">
     <a className="brand" href="/"><span className="brand-icon"><Icon name="logo" size={24}/></span><span><strong>OpsPilot</strong><small>运维诊断工作台</small></span></a>
     <button className="new" onClick={reset}><Icon name="plus"/> 新建诊断</button>
     <div className="side-label">模拟环境</div>
     <div className="environments">{examples.map(e=><div key={e.env}><span className={"dot "+e.kind}/><span>{e.env}<small>Backstage</small></span><em>{e.kind==="incident"?"故障":"健康"}</em></div>)}</div>
     <div className="side-label">诊断记录</div>
     <div className="history">{runs.length? [...runs].reverse().map(r=><button key={r.id} className={r.id===active?.id?"current":""} onClick={()=>setSelected(r.id)}><Icon name="history" size={15}/><span>{r.question}</span></button>):<p>尚无诊断记录</p>}</div>
     <div className="side-footer"><span className="dot healthy"/> Pi Agent Core <span>v0.73.1</span><div>只读 · 本地模拟 · 无 API Key</div></div>
   </aside>
   <main className="main">
     <header className="topbar"><div><b>诊断助手</b><span> / Backstage</span></div><span className="mode"><span className="dot healthy"/> DeepSeek · 实际调用</span></header>
     <div className="conversation">
       {!runs.length?<div className="welcome">
         <div className="hero-mark"><Icon name="logo" size={34}/></div>
         <h1>今天要排查什么？</h1>
         <p>输入运维问题，观察 Pi Agent 如何查询 Kubernetes 状态、<br className="desktop"/> 日志和部署历史，并根据真实工具结果形成诊断。</p>
         <div className="examples">{examples.map(e=><button key={e.env} onClick={()=>void submit(e.text)}><div className="example-top"><span className={"env-tag "+e.kind}>{e.env}</span><Icon name={e.kind==="incident"?"alert":"box"}/></div><strong>{e.title}</strong><small>{e.desc}</small><span className="example-arrow">→</span></button>)}</div>
         <div className="flow-preview"><span>输入问题</span><i>→</i><span>模型决策</span><i>→</i><span>工具调用</span><i>↻</i><span>证据与结论</span></div>
       </div>:runs.map(r=><section className="run" key={r.id} onClick={()=>setSelected(r.id)}>
         <div className="user-message"><span>{r.question}</span><div className="user-avatar">你</div></div>
         <div className="agent-message"><span className="agent-avatar"><Icon name="logo" size={19}/></span><div className="answer"><div className="answer-title">OpsPilot <span className="subtle">· DeepSeek</span></div>{r.status==="running"&&!r.text?<div className="working"><span className="spinner"/> 第 {r.turns||1} 轮 · 正在诊断</div>:<div className={"answer-body "+r.status}>{r.text.split("\n").map((line,i)=><p key={i}>{line}</p>)}</div>}{r.status==="done"&&<div className="run-summary"><Icon name="check" size={15}/> {r.turns} 轮 Agent Loop · {r.tools.length} 次工具调用 · {((r.duration??0)/1000).toFixed(1)}s</div>}</div></div>
       </section>)}
       <div ref={bottom}/>
     </div>
     <div className="composer-wrap"><form className="composer" onSubmit={e=>{e.preventDefault();void submit(input);}}><textarea aria-label="诊断问题" placeholder="例如：排查 prod 环境 Backstage 启动失败…" value={input} maxLength={2000} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void submit(input);}}}/><div className="compose-bottom"><span><Icon name="terminal" size={15}/> Pi Agent · 只读工具</span>{running?<button type="button" className="send" aria-label="停止诊断" onClick={()=>controller.current?.abort()}><Icon name="stop"/></button>:<button className="send" disabled={!input.trim()} aria-label="发送问题"><Icon name="arrow" size={21}/></button>}</div></form><p className="disclaimer">使用 DeepSeek 模型，问题与模拟工具数据会发送至 DeepSeek；Kubernetes 数据为模拟。</p></div>
   </main>
   <aside className="trace"><div className="trace-header"><div><h2>Agent 执行轨迹</h2><p>实时观察 Pi Agent Loop</p></div><Icon name="terminal" size={22}/></div>
     <div className="metrics"><div><span>轮次</span><b>{active?.turns??0}</b></div><div><span>工具调用</span><b>{active?.tools.length??0}</b></div><div><span>状态</span><b className="metric-state">{active?.status==="running"?"执行中":active?.status==="done"?"完成":active?.status==="error"?"失败":active?.status==="cancelled"?"取消":"就绪"}</b></div></div>
     <div className="trace-body">{active?.tools.length? <div className="timeline">{active.tools.map((t,i)=><details key={t.id} open={t.result===undefined||t.error===true?true:undefined}><summary><span className={"timeline-icon "+(t.error?"bad":t.result!==undefined?"ok":"pending")}><Icon name={t.error?"alert":t.result!==undefined?"check":"terminal"} size={15}/></span><span className="tool-title"><strong>{titles[t.name]??t.name}</strong><small>{t.name}</small></span><span className="call-order">{i+1}</span></summary><div className="tool-data"><label>参数</label><pre>{JSON.stringify(t.args,null,2)}</pre>{t.result!==undefined&&<><label>返回结果 {t.error?"· ERROR":"· MOCK"}</label><pre>{JSON.stringify(t.result,null,2)}</pre></>}</div></details>)}</div>:<div className="trace-empty"><Icon name="terminal" size={32}/><b>{active?"暂无工具调用":"等待诊断任务"}</b><span>{active?"模型正在处理问题或需要补充环境。":"发送问题后，工具调用会显示在这里。"}</span></div>}</div>
     <div className="trace-footer"><span className="dot healthy"/> 工具结果来自实际 Pi Agent 事件<br/>不展示或模拟隐藏推理过程</div>
   </aside>
 </div>;
}
createRoot(document.getElementById("root")!).render(<App/>);

import {t,callTool} from './i18n.mjs';
import {waitForFlow} from './flow-wait.mjs';
import officialIcons from './vendor/openai-icons.json';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '@openai/apps-sdk-ui/components/Button';
import '../node_modules/@openai/apps-sdk-ui/dist/es/styles/variables-primitive.css';
import '../node_modules/@openai/apps-sdk-ui/dist/es/styles/variables-semantic.css';
import '../node_modules/@openai/apps-sdk-ui/dist/es/styles/variables-components.css';
import {parseFlow} from './flow-document.mjs';
import {validateRationales} from './rationale-document.mjs';
import {fitFlowScale} from './flow-layout.mjs';
import {diffFlow} from './flow-diff.mjs';
import {mermaidFlow} from './mermaid-flow.mjs';
import {defaultFlowInstruction,flowRequestText} from './flow-request.mjs';
const $=id=>document.getElementById(id);
function FlowIcon({name}){const data=officialIcons[name];return <svg className="official-icon" viewBox={data.viewBox} aria-hidden="true">{data.paths.map((path,i)=><path key={i} d={path.d} fillRule={path['fill-rule']} clipRule={path['clip-rule']}/>)}</svg>;}
function MeasureFlow({width,height,onResize}){
  React.useLayoutEffect(()=>{const canvas=document.getElementById('flow-canvas');onResize();const observer=new ResizeObserver(onResize);observer.observe(canvas);return()=>observer.disconnect();},[width,height,onResize]);return null;
}
function Diagram({side,diff,onSelect,name,title,theme,onSize}) {
  const id=React.useId().replaceAll(':',''),host=React.useRef(null),[status,setStatus]=React.useState(t('正在绘制…'));
  React.useEffect(()=>{
    let cancelled=false;const target=host.current;target.replaceChildren();setStatus(t('正在绘制…'));
    const css=getComputedStyle(document.documentElement),color=name=>css.getPropertyValue(name).trim();
    const change=name==='before'?'red':'green';
    const {source,nodes}=mermaidFlow(side,diff,{fill:color('--'+change+(theme==='dark'?'-900':'-50')),stroke:color('--'+change+(theme==='dark'?'-300':'-500')),text:color('--ink')});
    const blue=color(theme==='dark'?'--blue-300':'--blue-500'),background=color(theme==='dark'?'--blue-900':'--blue-50');
    window.mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'base',themeVariables:{darkMode:theme==='dark',primaryColor:background,primaryBorderColor:blue,primaryTextColor:color('--ink'),secondaryColor:background,tertiaryColor:background,lineColor:blue,edgeLabelBackground:color('--surface'),fontSize:'14px'},htmlLabels:false,fontFamily:'-apple-system, BlinkMacSystemFont, sans-serif',fontSize:14,flowchart:{htmlLabels:false,useMaxWidth:false,curve:'basis',nodeSpacing:32,rankSpacing:42,padding:14}});
    window.mermaid.render('flow-mermaid-'+id,source).then(({svg})=>{
      if(cancelled)return;target.innerHTML=svg;
      const image=target.querySelector('svg'),box=image.viewBox.baseVal;
      image.setAttribute('width',String(box.width));image.setAttribute('height',String(box.height));
      image.setAttribute('aria-label',title||t('流程图'));
      for(const element of target.querySelectorAll('g.node')){
        const node=nodes.get(/(?:^|-)flowchart-(n\d+)-\d+$/.exec(element.id)?.[1]);if(!node)continue;
        element.setAttribute('aria-label',node.label);
        const tooltip=document.createElementNS('http://www.w3.org/2000/svg','title');tooltip.textContent=(diff.nodes.has(node.id)?t('未变化'):name==='before'?t('删除或修改'):t('新增或修改'))+'\n'+node.path+(node.line?':'+node.line+(node.endLine?'-'+node.endLine:''):'');element.append(tooltip);
        if(!onSelect)continue;
        element.setAttribute('role','button');element.setAttribute('tabindex','0');
        const select=()=>onSelect(node.path,name==='before'?'old':'new',node.line,node.endLine);
        element.addEventListener('click',select);element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select();}});
      }
      setStatus('');onSize(name,side,theme,{width:box.width,height:box.height});
    }).catch(error=>{if(!cancelled){target.replaceChildren();setStatus(t('无法绘制流程图：')+error.message);}});
    return()=>{cancelled=true;};
  },[side,theme,diff,onSelect]);
  return <section className="flow-side">{title&&<h3>{title}</h3>}{status&&<div role="status" className="flow-render-status">{status}</div>}<div ref={host} className="flow-diagram"/></section>;
}
export function createFlowView({app,onSnapshot,onSelect,onReasons,onGeneration}) {
  const root=createRoot($('flow-document'));
  let graph,serial=0,controller,request,instruction='',edited=false,flowWidth=0,flowHeight=0;
  let flowZoom=1,autoFit=true;const diagramSizes=new Map(),flowDiffs=new WeakMap();
  function measured(name,side,theme,size){diagramSizes.set(name,{side,theme,size});paint();}
  function fit(){const canvas=$('flow-canvas');if(!canvas?.clientWidth||!canvas.clientHeight||!flowWidth)return;const content=canvas.querySelector('.flow-comparison');if(!content?.offsetWidth||!content.offsetHeight)return;const next=fitFlowScale({width:content.offsetWidth,height:content.offsetHeight},{width:canvas.clientWidth,height:canvas.clientHeight});canvas.scrollTo(0,0);if(Math.abs(next-flowZoom)>.001){flowZoom=next;paint();}}
  function resized(){if(autoFit)fit();}
  function zoomBy(factor){autoFit=false;flowZoom=Math.max(.1,Math.min(2,flowZoom*factor));paint();}
  const initialState=()=>({busy:false,error:'',document:null,prompt:'',raw:'',message:'',selected:0,showBefore:true,stale:false});
  let state=initialState();
  const locale=()=>app.getHostContext()?.locale||navigator.language||'en';
  function toggleMenu(){const menu=$('flow-document-menu'),trigger=$('flow-document-trigger');if(menu.matches(':popover-open')){menu.hidePopover();return;}menu.showPopover();const r=trigger.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(r.left,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(r.bottom+4,innerHeight-menu.offsetHeight-8))+'px';menu.querySelector('[aria-checked=true]')?.focus({preventScroll:true});}
  function paint(){
    if(!edited)instruction=defaultFlowInstruction(locale());
    const theme=(document.documentElement.dataset.theme|| (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))==='dark'?'dark':'default';
    const flow=state.document?.flows[state.selected],both=!!flow?.before.nodes.length&&!!flow?.after.nodes.length&&state.showBefore;
    let diff=flow&&flowDiffs.get(flow);if(flow&&!diff){diff=diffFlow(flow.before,flow.after);flowDiffs.set(flow,diff);}
    const shown=flow?[...(flow.before.nodes.length&&(state.showBefore||!flow.after.nodes.length)?[{name:'before',side:flow.before}]:[]),...(flow.after.nodes.length?[{name:'after',side:flow.after}]:[])].map(item=>{const measured=diagramSizes.get(item.name);return {...item,diff:diff[item.name],theme,layout:measured?.side===item.side&&measured.theme===theme?measured.size:{width:240,height:100}};}):[];
    flowWidth=shown.reduce((sum,item)=>sum+item.layout.width,0)+Math.max(0,shown.length-1)*16;flowHeight=shown.reduce((max,item)=>Math.max(max,item.layout.height),0)+(both?28:0);
    root.render(<div className="flow-panel">
      <div className="flow-toolbar"><span className="flow-model" title={t("使用当前对话的模型与推理设置")}>{t("模型与推理：跟随对话")}</span>{state.stale&&<span className="flow-model" title={t("差异已变化，请重新生成流程图")}>{t("已过期")}</span>}{flow&&<div className="flow-controls"><button id="flow-document-trigger" type="button" className="pill" aria-haspopup="menu" onClick={toggleMenu}><span className="target-label">{flow.title}</span><svg className="chevron official-icon" viewBox={officialIcons.down.viewBox} aria-hidden="true">{officialIcons.down.paths.map((path,i)=><path key={i} d={path.d} fillRule={path['fill-rule']} clipRule={path['clip-rule']}/>)}</svg></button><div id="flow-document-menu" popover="auto" className="picker-menu flow-picker" role="menu" aria-label={t("流程图列表")} onKeyDown={event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();const buttons=[...event.currentTarget.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);buttons[(i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();}if(event.key==='Escape')$('flow-document-trigger').focus();}}>{state.document.flows.map((item,i)=><button key={i} type="button" role="menuitemradio" aria-checked={i===state.selected} className="menu-item" onClick={()=>{$('flow-document-menu').hidePopover();state.selected=i;autoFit=true;paint();}}><span className="target-label">{item.title}</span><span className="check">{i===state.selected?'✓':''}</span></button>)}</div>{!!flow.before.nodes.length&&!!flow.after.nodes.length&&<Button color="secondary" variant="ghost" size="sm" onClick={()=>{state.showBefore=!state.showBefore;autoFit=true;paint();}}>{state.showBefore?t('隐藏改动前'):t('显示改动前')}</Button>}</div>}<div className="flow-actions">{flow&&<div className="flow-zoom" role="group" aria-label={t("流程图缩放")}><button type="button" aria-label={t("缩小流程图")} title={t("缩小")} onClick={()=>zoomBy(1/1.2)}><FlowIcon name="minus"/></button><output aria-label={t("流程图缩放比例")}>{Math.round(flowZoom*100)}%</output><button type="button" aria-label={t("放大流程图")} title={t("放大")} onClick={()=>zoomBy(1.2)}><FlowIcon name="plus"/></button><button type="button" aria-label={t("流程图适应窗口")} title={t("适应窗口")} onClick={()=>{autoFit=true;fit();}}><FlowIcon name="fit"/></button></div>}</div></div>
      {!flow&&!state.busy&&<p className="empty">{t("从顶栏生成评审材料后，可在这里查看流程图。")}</p>}
      {flow&&<>
      <div id="flow-canvas" className="flow-canvas"><div className="flow-size" style={{width:flowWidth*flowZoom,height:flowHeight*flowZoom}}><div className="flow-comparison" style={{width:flowWidth,height:flowHeight,transform:`scale(${flowZoom})`}}>{shown.map(item=><Diagram key={item.name} {...item} onSize={measured} title={both?(item.name==='before'?t('改动前'):t('改动后')):''} onSelect={state.stale?null:onSelect}/>)}</div></div><MeasureFlow width={flowWidth} height={flowHeight} onResize={resized}/></div></>}
      <details className="flow-debug"><summary>{t("发送内容与原始回答")}</summary><textarea aria-label={t("生成提示词")} value={instruction} maxLength={4000} disabled={state.busy} onChange={event=>{instruction=event.target.value;edited=true;paint();}}/>{state.prompt&&<pre>{state.prompt}</pre>}{state.raw&&<pre>{state.raw}</pre>}</details>
    </div>);
  }
  function update() {
    paint();
    onGeneration({
      busy:state.busy, message:state.error||state.message,
      canResume:!state.busy && Boolean(request?.id && request.parts.some(part=>!request.completed.has(part))),
    });
  }

  function cancel() {
    serial++;
    controller?.abort();
    state.busy=false;
    state.error='';
    state.message=t('已停止等待。');
    update();
  }

  async function tool(name,args,signal) {
    const result=await callTool(app,{name,arguments:args},{signal});
    if(result.isError)throw Error(result.content?.find(c=>c.type==='text')?.text||t('请求失败'));
    return result.structuredContent;
  }

  function showChart(document) {
    autoFit=true;
    state.document=document;
    state.selected=0;
    state.stale=false;
    state.raw=JSON.stringify(document,null,2);
  }

  async function receive(active,signal) {
    const current=request;
    const snapshot=graph;
    const parts=current.parts.filter(part=>!current.completed.has(part));
    const results=await Promise.allSettled(parts.map(async part=>{
      let warning='';
      const result=await waitForFlow(async()=>{
        const reply=await tool(part==='flow'?'get_flow':'get_reasons',{requestId:current.id},signal);
        warning=reply.warning||'';
        return reply;
      },{signal});
      if(active!==serial||!result)return;
      if(part==='flow') showChart(parseFlow(JSON.stringify(result),snapshot));
      else onReasons(validateRationales(result,snapshot),{open:true,prompt:current.prompt});
      current.completed.add(part);
      if(warning)current.warnings.add(warning);
      update();
    }));
    if(active!==serial)return;
    const errors=results.flatMap((result,index)=>result.status==='rejected'
      ? [`${t(parts[index]==='flow'?'流程图':'改动理由')} · ${result.reason.message}`] : []);
    state.error=errors.join(' · ');
    state.message=[t(current.parts.length===2?'评审材料已生成':current.parts[0]==='flow'?'流程图已生成':'改动理由已生成'),...current.warnings].join(' · ');
  }

  async function resume() {
    if(state.busy||!request?.id)return;
    controller=new AbortController();
    const active=++serial;
    state.busy=true;
    state.error='';
    state.message=t('正在读取结果…');
    update();
    try{await receive(active,controller.signal);}
    finally{if(active===serial){state.busy=false;update();}}
  }

  async function generate(mode='both') {
    if(state.busy||!graph?.nodes.length)return;
    if(!app.getHostCapabilities()?.message){
      state.error=t('当前宿主不支持发送对话消息。');update();return;
    }
    if(mode!=='reasons'&&!instruction.trim()){
      state.error=t('提示词不能为空。');update();return;
    }
    const requestedInstruction=mode==='reasons'?'':instruction;
    const requestedLocale=locale();
    controller=new AbortController();
    const signal=controller.signal,active=++serial;
    request=undefined;
    state.busy=true;
    state.error='';
    state.message=t('正在准备…');
    update();
    try {
      const prepared=await tool('prepare_flow',{root:graph.root,scope:graph.scope,locale:requestedLocale,instruction:requestedInstruction,mode},signal);
      if(active!==serial)return;
      if(prepared.graph.snapshotId!==graph.snapshotId){
        graph=prepared.graph;
        onSnapshot(graph);
        state={...initialState(),busy:true};
        onReasons(null);
      }
      const prompt=flowRequestText(requestedInstruction,prepared.requestId,mode,requestedLocale);
      request={id:prepared.requestId,prompt,parts:mode==='both'?['flow','reasons']:[mode],completed:new Set(),warnings:new Set()};
      if(mode!=='reasons')state.prompt=prompt;
      state.message=t('正在生成…');
      update();
      const sent=await app.sendMessage({role:'user',content:[{type:'text',text:prompt}]},{signal});
      if(active!==serial)return;
      if(sent.isError){request=undefined;throw Error(t('宿主拒绝发送请求。'));}
      await receive(active,signal);
    } catch(error) {
      if(active===serial)state.error=error.message;
    } finally {
      if(active===serial){state.busy=false;update();}
    }
  }

  async function restore(snapshot,active) {
    const args={root:snapshot.root,scope:snapshot.scope,snapshotId:snapshot.snapshotId};
    await Promise.allSettled([
      tool('get_cached_flow',args).then(({entry})=>{
        if(active!==serial||!entry)return;
        showChart(entry.document);
        state.prompt=entry.prompt;
        state.stale=entry.stale;
        if(!edited&&entry.instruction){instruction=entry.instruction;edited=true;}
        paint();
      }),
      tool('get_cached_reasons',args).then(({entry,stale})=>{
        if(active!==serial)return;
        if(entry)onReasons(validateRationales(entry.document,snapshot),{prompt:entry.prompt});
        else if(stale)onReasons(null,{message:t('差异已更新，请重新生成改动理由。')});
      }),
    ]);
  }

  return {
    setGraph(value){
      flowZoom=1;autoFit=true;serial++;controller?.abort();
      graph=value;request=undefined;state=initialState();
      onReasons(null);
      update();
      if(graph?.nodes.length)restore(graph,serial);
    },
    generate,cancel,resume,refresh:paint,
  };
}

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
        element.setAttribute('role','button');element.setAttribute('tabindex','0');element.setAttribute('aria-label',node.label);
        const tooltip=document.createElementNS('http://www.w3.org/2000/svg','title');tooltip.textContent=(diff.nodes.has(node.id)?t('未变化'):name==='before'?t('删除或修改'):t('新增或修改'))+'\n'+node.path+(node.line?':'+node.line+(node.endLine?'-'+node.endLine:''):'');element.append(tooltip);
        const select=()=>onSelect(node.path,name==='before'?'old':'new',node.line,node.endLine);
        element.addEventListener('click',select);element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select();}});
      }
      setStatus('');onSize(name,side,theme,{width:box.width,height:box.height});
    }).catch(error=>{if(!cancelled){target.replaceChildren();setStatus(t('无法绘制流程图：')+error.message);}});
    return()=>{cancelled=true;};
  },[side,theme,diff]);
  return <section className="flow-side">{title&&<h3>{title}</h3>}{status&&<div role="status" className="flow-render-status">{status}</div>}<div ref={host} className="flow-diagram"/></section>;
}
export function createFlowView({app,onSnapshot,onSelect}) {
  const root=createRoot($('flow-document'));
  let graph,serial=0,controller,instruction='',edited=false,flowWidth=0,flowHeight=0;
  let flowZoom=1,autoFit=true;const diagramSizes=new Map(),flowDiffs=new WeakMap();
  function measured(name,side,theme,size){diagramSizes.set(name,{side,theme,size});paint();}
  function fit(){const canvas=$('flow-canvas');if(!canvas?.clientWidth||!canvas.clientHeight||!flowWidth)return;const content=canvas.querySelector('.flow-comparison');if(!content?.offsetWidth||!content.offsetHeight)return;const next=fitFlowScale({width:content.offsetWidth,height:content.offsetHeight},{width:canvas.clientWidth,height:canvas.clientHeight});canvas.scrollTo(0,0);if(Math.abs(next-flowZoom)>.001){flowZoom=next;paint();}}
  function resized(){if(autoFit)fit();}
  function zoomBy(factor){autoFit=false;flowZoom=Math.max(.1,Math.min(2,flowZoom*factor));paint();}
  let state={busy:false,error:'',document:null,prompt:'',raw:'',message:'',selected:0,showBefore:true,requestId:''};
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
      <div className="flow-toolbar"><span className="flow-model" title={t("使用当前对话的模型与推理设置")}>{t("模型与推理：跟随对话")}</span>{state.stale&&<span className="flow-model" title={t("HEAD 已变化，可点击重新生成")}>{t("已过期")}</span>}{flow&&<div className="flow-controls"><button id="flow-document-trigger" type="button" className="pill" aria-haspopup="menu" onClick={toggleMenu}><span className="target-label">{flow.title}</span><svg className="chevron official-icon" viewBox={officialIcons.down.viewBox} aria-hidden="true">{officialIcons.down.paths.map((path,i)=><path key={i} d={path.d} fillRule={path['fill-rule']} clipRule={path['clip-rule']}/>)}</svg></button><div id="flow-document-menu" popover="auto" className="picker-menu flow-picker" role="menu" aria-label={t("流程图列表")} onKeyDown={event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();const buttons=[...event.currentTarget.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);buttons[(i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();}if(event.key==='Escape')$('flow-document-trigger').focus();}}>{state.document.flows.map((item,i)=><button key={i} type="button" role="menuitemradio" aria-checked={i===state.selected} className="menu-item" onClick={()=>{$('flow-document-menu').hidePopover();state.selected=i;autoFit=true;paint();}}><span className="target-label">{item.title}</span><span className="check">{i===state.selected?'✓':''}</span></button>)}</div>{!!flow.before.nodes.length&&!!flow.after.nodes.length&&<Button color="secondary" variant="ghost" size="sm" onClick={()=>{state.showBefore=!state.showBefore;autoFit=true;paint();}}>{state.showBefore?t('隐藏改动前'):t('显示改动前')}</Button>}</div>}<div className="flow-actions">{flow&&<div className="flow-zoom" role="group" aria-label={t("流程图缩放")}><button type="button" aria-label={t("缩小流程图")} title={t("缩小")} onClick={()=>zoomBy(1/1.2)}><FlowIcon name="minus"/></button><output aria-label={t("流程图缩放比例")}>{Math.round(flowZoom*100)}%</output><button type="button" aria-label={t("放大流程图")} title={t("放大")} onClick={()=>zoomBy(1.2)}><FlowIcon name="plus"/></button><button type="button" aria-label={t("流程图适应窗口")} title={t("适应窗口")} onClick={()=>{autoFit=true;fit();}}><FlowIcon name="fit"/></button></div>}<Button className="flow-generate" color="info" variant="solid" size="sm" loading={state.busy} disabled={!graph?.nodes.length} onClick={generate}><FlowIcon name="spark"/>{state.document?t('重新生成'):t('生成流程图')}</Button>{!state.busy&&state.requestId&&!state.document&&<Button color="secondary" variant="ghost" size="sm" onClick={resume}>{t("读取结果")}</Button>}{state.busy&&<Button color="secondary" variant="ghost" size="sm" onClick={cancel}>{t("取消等待")}</Button>}</div></div>
      {(state.error||state.message)&&<p role="status" className={state.error?'flow-error':''}>{state.error||state.message}</p>}
      {flow&&<>
      <div id="flow-canvas" className="flow-canvas"><div className="flow-size" style={{width:flowWidth*flowZoom,height:flowHeight*flowZoom}}><div className="flow-comparison" style={{width:flowWidth,height:flowHeight,transform:`scale(${flowZoom})`}}>{shown.map(item=><Diagram key={item.name} {...item} onSize={measured} title={both?(item.name==='before'?t('改动前'):t('改动后')):''} onSelect={onSelect}/>)}</div></div><MeasureFlow width={flowWidth} height={flowHeight} onResize={resized}/></div></>}
      <details className="flow-debug"><summary>{t("发送内容与原始回答")}</summary><textarea aria-label={t("生成提示词")} value={instruction} maxLength={4000} disabled={state.busy} onChange={event=>{instruction=event.target.value;edited=true;paint();}}/>{state.prompt&&<pre>{state.prompt}</pre>}{state.raw&&<pre>{state.raw}</pre>}</details>
    </div>);
  }
  function cancel(){serial++;controller?.abort();state.busy=false;state.message=t('已停止等待。');paint();}
  async function tool(name,args){const result=await callTool(app,{name,arguments:args},{signal:controller.signal});if(result.isError)throw Error(result.content?.find(c=>c.type==='text')?.text||t('请求失败'));return result.structuredContent;}
  async function receive(requestId,snapshot,active){
    let warning='';
    const document=await waitForFlow(async()=>{const result=await tool('get_flow',{requestId});warning=result.warning||'';return result;},{signal:controller.signal});
    if(active!==serial||!document)return;
    autoFit=true;state.document=parseFlow(JSON.stringify(document),snapshot);state.stale=false;state.raw=JSON.stringify(document,null,2);state.message=warning;
  }
  async function resume(){
    const requestId=state.requestId;if(!requestId)return;
    controller?.abort();controller=new AbortController();const active=++serial;
    state.busy=true;state.error='';state.message=t('正在读取结果…');paint();
    try{await receive(requestId,graph,active);}catch(error){if(active===serial)state.error=t(error.message);}
    finally{if(active===serial){state.busy=false;paint();}}
  }
  async function generate(){
    if(!app.getHostCapabilities()?.message){state.error=t('当前宿主不支持发送对话消息。');paint();return;}
    if(!instruction.trim()){state.error=t('提示词不能为空。');paint();return;}
    const requestedInstruction=instruction,requestedLocale=locale();
    controller?.abort();controller=new AbortController();const preparing=++serial;state={...state,busy:true,error:'',document:null,raw:'',prompt:'',message:t('正在准备…'),selected:0,requestId:''};paint();let active=preparing;
    try{
      const prepared=await tool('prepare_flow',{root:graph.root,scope:graph.scope,locale:requestedLocale,instruction:requestedInstruction});if(preparing!==serial)return;
      onSnapshot(prepared.graph);active=serial;controller=new AbortController();
      const prompt=flowRequestText(requestedInstruction,prepared.requestId);state={...state,busy:true,prompt,requestId:prepared.requestId,message:t('正在生成…')};paint();
      const sent=await app.sendMessage({role:'user',content:[{type:'text',text:prompt}]},{signal:controller.signal});if(sent.isError)throw Error(t('宿主拒绝发送请求。'));
      await receive(prepared.requestId,prepared.graph,active);
    }catch(error){if(active===serial)state.error=error.message;}finally{if(active===serial){state.busy=false;paint();}}
  }
  async function restore(snapshot,active){
    try{const result=await callTool(app,{name:'get_cached_flow',arguments:{root:snapshot.root,scope:snapshot.scope}});
      if(active!==serial||state.busy||state.requestId)return;
      if(result.isError)throw Error(result.content?.find(c=>c.type==='text')?.text||t('无法读取缓存'));
      const entry=result.structuredContent?.entry;if(!entry)return;
      autoFit=true;state={...state,document:entry.document,raw:JSON.stringify(entry.document,null,2),prompt:entry.prompt,stale:entry.stale};
      if(!edited&&entry.instruction){instruction=entry.instruction;edited=true;}paint();
    }catch(error){if(active===serial&&!state.busy){state.error=error.message;paint();}}
  }
  return{setGraph(value){flowZoom=1;autoFit=true;serial++;controller?.abort();graph=value;state={busy:false,error:'',document:null,prompt:'',raw:'',message:'',selected:0,showBefore:true,requestId:'',stale:false};paint();if(graph)restore(graph,serial);},refresh:paint};
}

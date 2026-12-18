import {callTool,t} from './i18n.mjs';

export function bindPrSync(app,getTarget) {
  const $=id=>document.getElementById(id);
  const dialog=$('pr-sync-dialog'),status=$('pr-sync-status'),target=$('pr-sync-target');
  const preview=$('pr-sync-preview'),confirm=$('pr-sync-confirm'),close=$('pr-sync-close'),open=$('pr-sync-open');
  const button=$('sync-pr');
  const labels={new:'同步评审材料',update:'更新评审材料',synced:'已同步'};
  let attempt=0,check=0,draftId,commentUrl,sending=false,syncState='new',targetAtOpen,checkAtOpen;

  function paint(){
    button.textContent=t(labels[syncState]);
    button.dataset.syncState=syncState;
    button.title=syncState==='synced'?t('查看已同步的 PR 评论'):'';
  }

  function setState(value){
    syncState=Object.hasOwn(labels,value)?value:'new';
    paint();
  }

  function isCurrent(args){
    const current=getTarget();
    return current?.prUrl===args.prUrl&&current.snapshotId===args.snapshotId;
  }

  async function tool(name,args) {
    const response=await callTool(app,{name,arguments:args});
    if(response.isError)throw Error(response.content?.find(item=>item.type==='text')?.text||t('请求失败'));
    return response.structuredContent;
  }

  async function refresh(){
    const args=getTarget(),active=++check;
    if(!args)return;
    try{
      const result=await tool('prepare_pr_materials',{...args,statusOnly:true});
      if(active===check&&isCurrent(args))setState(result.syncState);
    }catch{if(active===check&&isCurrent(args))setState('new');}
  }

  button.onclick=async ()=>{
    const args=getTarget();
    if(!args)return;
    const active=++attempt;
    targetAtOpen=args;
    checkAtOpen=++check;
    draftId=commentUrl=undefined;
    preview.hidden=open.hidden=true;
    preview.textContent='';
    confirm.hidden=false;
    confirm.disabled=true;
    target.textContent=args.prUrl;
    status.textContent=t('正在准备同步预览…');
    dialog.showModal();
    try{
      const result=await tool('prepare_pr_materials',args);
      if(active!==attempt)return;
      draftId=result.draftId;
      target.textContent=`#${result.pr.number} · ${result.pr.title}\n${result.pr.url}`;
      preview.textContent=result.parts.join('\n\n---\n\n');
      preview.hidden=false;
      if(check===checkAtOpen&&isCurrent(args))setState(result.syncState);
      if(result.syncState==='synced'){
        commentUrl=result.url;
        status.textContent=t('评审材料与 PR 评论一致。');
        confirm.hidden=true;
        open.hidden=false;
      }else{
        status.textContent=t(result.syncState==='update'
          ?'PR 上已有评审材料。确认后将更新有变化的评论。':`将同步 ${result.parts.length} 条 PR 评论。`);
        confirm.textContent=t(result.syncState==='update'?'确认更新 PR 评论':'确认同步到 PR');
        confirm.disabled=false;
      }
    }catch(error){if(active===attempt)status.textContent=error.message;}
  };

  confirm.onclick=async ()=>{
    if(!draftId||sending)return;
    sending=confirm.disabled=close.disabled=true;
    status.textContent=t('正在同步到 PR…');
    try{
      const result=await tool('publish_pr_materials',{draftId});
      commentUrl=result.url;
      draftId=undefined;
      status.textContent=t('已同步到 PR。');
      confirm.hidden=true;
      open.hidden=false;
      open.focus();
      if(isCurrent(targetAtOpen)){
        if(check===checkAtOpen)setState('synced');
        else refresh();
      }
    }catch(error){status.textContent=error.message;}
    finally{sending=close.disabled=false;confirm.disabled=!draftId;}
  };
  close.onclick=()=>dialog.close();
  dialog.onclose=()=>{attempt++;};
  dialog.oncancel=event=>{if(sending)event.preventDefault();};
  open.onclick=async ()=>{
    if(!commentUrl)return;
    try{if(!(await app.openLink({url:commentUrl})).isError)return;}
    catch { /* The comment is already published. */ }
    status.textContent=commentUrl;
  };
  return {refresh,paint,reset(){check++;setState('new');}};
}

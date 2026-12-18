import {callTool,t} from './i18n.mjs';

export function bindPrSync(app,getTarget) {
  const $=id=>document.getElementById(id);
  const dialog=$('pr-sync-dialog'),status=$('pr-sync-status'),target=$('pr-sync-target');
  const preview=$('pr-sync-preview'),confirm=$('pr-sync-confirm'),close=$('pr-sync-close'),open=$('pr-sync-open');
  let attempt=0,draftId,commentUrl,sending=false;

  async function tool(name,args) {
    const response=await callTool(app,{name,arguments:args});
    if(response.isError)throw Error(response.content?.find(item=>item.type==='text')?.text||t('请求失败'));
    return response.structuredContent;
  }

  $('sync-pr').onclick=async ()=>{
    const args=getTarget();
    if(!args)return;
    const active=++attempt;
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
      status.textContent=t(`将同步 ${result.parts.length} 条 PR 评论。`);
      confirm.disabled=false;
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
}

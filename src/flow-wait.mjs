import {t} from './i18n.mjs';
// Request expiry belongs to the server; a reasoning turn can exceed five minutes.
export async function waitForFlow(read,{signal,pause=()=>new Promise(resolve=>setTimeout(resolve,1500))}={}) {
  while(!signal?.aborted){
    const result=await read();
    if(signal?.aborted)return null;
    if(result?.status==='ready')return result.document;
    if(result?.status!=='pending')throw Error(t('无法识别流程结果状态。'));
    await pause();
  }
  return null;
}

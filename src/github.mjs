import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const marker = '<!-- codex-review-graph:materials:';

async function gh(root,args,{lines=false}={}) {
  const env={...process.env,GH_REPO:'',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'};
  if(process.platform==='darwin')env.PATH=[env.PATH,'/opt/homebrew/bin','/usr/local/bin'].filter(Boolean).join(delimiter);
  const {stdout}=await run('gh',args,{cwd:root,env,timeout:15000,maxBuffer:2*1024*1024});
  return lines?stdout.split('\n').filter(Boolean).map(line=>JSON.parse(line)):JSON.parse(stdout);
}

export async function lookupPullRequest(root,{details=false}={}) {
  try {
    const fields=details?'number,url,title,state,baseRefOid,headRefOid':'number,url,title';
    const result=await gh(root,['pr','view','--json',fields]);
    const {number,url,title}=result,link=new URL(url);
    if(!Number.isSafeInteger(number)||number<1||typeof title!=='string'||link.protocol!=='https:'||
        link.username||link.password||link.search||link.hash||!/^\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(link.pathname)||
        !link.pathname.endsWith(`/pull/${number}`))return null;
    return details?{...result,url:link.href}:{number,url:link.href,title};
  } catch {return null;}
}

export async function syncPullRequestComments(root,pr,parts,supersededLabel) {
  const url=new URL(pr.url),[,owner,repo]=url.pathname.split('/');
  const api=`repos/${owner}/${repo}/issues`;
  const list=`${api}/${pr.number}/comments`;
  const call=(...args)=>gh(root,['api','--hostname',url.hostname,...args]);
  const user=await call('user','--jq','.id');
  if(!Number.isSafeInteger(user)||user<1)throw Error('无法确认 GitHub 评论发布账号。');
  const filter=`.[] | select(.user.id == ${user} and ((.body // "") | startswith("${marker}"))) | {id,body} | @json`;
  const comments=await gh(root,['api','--hostname',url.hostname,`${list}?per_page=100`,'--paginate','--jq',filter],{lines:true});
  const existing=new Map();
  for(const comment of comments){
    const index=Number(/^<!-- codex-review-graph:materials:(\d+) -->\n/.exec(comment.body)?.[1]);
    if(Number.isSafeInteger(index)&&Number.isSafeInteger(comment.id)&&!existing.has(index))existing.set(index,comment);
  }
  const dir=await mkdtemp(join(tmpdir(),'review-graph-pr-'));
  try {
    const file=join(dir,'comment.json');
    async function update(index,content){
      const body=`${marker}${index} -->\n${content}`,previous=existing.get(index);
      if(previous?.body===body)return previous.id;
      await writeFile(file,JSON.stringify({body}),{mode:0o600});
      const id=await call(previous?`${api}/comments/${previous.id}`:list,
        '--method',previous?'PATCH':'POST','--input',file,'--jq','.id');
      if(!Number.isSafeInteger(id)||id<1)throw Error('GitHub 未返回评论编号。');
      return id;
    }
    let first;
    for(const [index,body] of parts.entries()){
      const id=await update(index,body);
      first??=`${pr.url}#issuecomment-${id}`;
    }
    for(const index of existing.keys()){
      if(index>=parts.length)await update(index,`[${supersededLabel}](${first})`);
    }
    return first;
  } finally {await rm(dir,{recursive:true,force:true});}
}

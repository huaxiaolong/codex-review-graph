import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,readdir,stat,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {flowSchema} from './flow-document.mjs';
const key=(root,scope)=>createHash('sha256').update(root+'\0'+scope).digest('hex');
export function createFlowCache(dir,{schema=flowSchema,revisionField='head',maxBytes=200000}={}){
  return{
    async read(root,scope,head){
      try{
        const path=join(dir,key(root,scope)+'.json');
        if((await stat(path)).size>maxBytes)return null;
        const entry=JSON.parse(await readFile(path,'utf8'));
        if(entry.root!==root||entry.scope!==scope||typeof entry[revisionField]!=='string'||typeof entry.instruction!=='string'||typeof entry.prompt!=='string'||!Number.isFinite(entry.generatedAt))return null;
        return {...entry,document:schema.parse(entry.document),stale:entry[revisionField]!==head};
      }catch{return null;}
    },
    async write(entry){
      let temp;
      try{
        await mkdir(dir,{recursive:true,mode:0o700});
        const path=join(dir,key(entry.root,entry.scope)+'.json');temp=path+'.'+randomUUID()+'.tmp';
        await writeFile(temp,JSON.stringify(entry),{mode:0o600,flag:'wx'});await rename(temp,path);
        const files=await Promise.all((await readdir(dir)).filter(n=>/^[a-f0-9]{64}\.json$/.test(n)).map(async name=>({name,time:(await stat(join(dir,name))).mtimeMs})));
        files.sort((a,b)=>b.time-a.time);
        await Promise.all(files.slice(20).map(f=>rm(join(dir,f.name),{force:true})));
        return true;
      }catch{return false;}
      finally{if(temp)await rm(temp,{force:true}).catch(()=>{});}
    },
  };
}

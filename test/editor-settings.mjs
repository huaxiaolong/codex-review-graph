import assert from 'node:assert/strict';
import {editorCommand} from '../src/editor-settings.mjs';
const file='/repo/space name.swift';
const config='[desktop.open-in-target-preferences]\nglobal="xcode"\n[desktop.open-in-target-preferences.perPath]\n"/repo"="cursor"\n';
assert.deepEqual(editorCommand(config,'/other',file),{target:'xcode',label:'Xcode',command:'/usr/bin/open',args:['-a','Xcode',file]});
assert.equal(editorCommand(config,'/repo',file).label,'Cursor');
assert.equal(editorCommand(config,'/repo-other',file).label,'Xcode');
const custom='[desktop.open-in-target-preferences]\nglobal="custom:company.editor"\n[desktop.custom_file_handlers."company.editor"]\nlabel="Company"\ncommand="/opt/editor"\nargs=["--view"]\n';
assert.deepEqual(editorCommand(custom,'/repo',file).args,['--view',file]);
const argument=editorCommand(custom+'input="json_argument"\n','/repo',file);
assert.deepEqual(JSON.parse(argument.args[1]),{target:'custom:company.editor',path:file,appPath:null,location:null});
const stdin=editorCommand(custom+'input="json_stdin"\n','/repo',file);
assert.deepEqual(stdin.args,['--view']);assert.equal(JSON.parse(stdin.stdin).path,file);
assert.equal(JSON.parse(stdin.stdin).hostConfig,null);
for(const bad of ['', '[broken', '[desktop.open-in-target-preferences]\nglobal="unknown-app"',custom+'input="unknown"\n',custom.replace('["--view"]','[1]'),custom.replace('command="/opt/editor"','command=""')])assert.throws(()=>editorCommand(bad,'/repo',file));
assert.throws(()=>editorCommand(config.replace('global="xcode"','global="__proto__"'),'/other',file));
console.log('PASS editor preferences: project/global precedence, no prefix collision, custom path/JSON/stdin and invalid configuration');

const {launchEditor}=await import('../src/editor-settings.mjs');
const {mkdtemp,writeFile,readFile,rm}=await import('node:fs/promises');
const {tmpdir}=await import('node:os');const {join}=await import('node:path');
const root=await mkdtemp(join(tmpdir(),'editor-settings-'));
try {
  const script=join(root,'capture.mjs');
  await writeFile(script,"import{writeFile}from'node:fs/promises';let body='';for await(const chunk of process.stdin)body+=chunk;await writeFile(process.argv[2],JSON.stringify({args:process.argv.slice(3),body}));");
  for(const input of ['path','json_argument','json_stdin']) {
    const output=join(root,input+'.json');
    const toml=`[desktop.open-in-target-preferences]\nglobal="custom:capture"\n[desktop.custom_file_handlers.capture]\nlabel="Capture"\ncommand=${JSON.stringify(process.execPath)}\nargs=[${JSON.stringify(script)},${JSON.stringify(output)}]\ninput=${JSON.stringify(input)}\n`;
    await launchEditor(editorCommand(toml,'/repo',file));
    let data;
    for(let i=0;i<100&&!data;i++) {try{data=JSON.parse(await readFile(output,'utf8'));}catch{await new Promise(resolve=>setTimeout(resolve,10));}}
    assert.ok(data,'custom handler must receive the input');
    if(input==='path')assert.deepEqual(data.args,[file]);
    else assert.equal(JSON.parse(input==='json_stdin'?data.body:data.args[0]).path,file);
  }
  await assert.rejects(launchEditor({target:'custom:missing',command:join(root,'missing'),args:[]}),/ENOENT/);
  console.log('PASS custom editor subprocess delivery for path, JSON argument, stdin and missing executable');
}finally{await rm(root,{recursive:true,force:true});}

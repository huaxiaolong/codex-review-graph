import {parse} from 'smol-toml';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
const apps={xcode:'Xcode',vscode:'Visual Studio Code','vscode-insiders':'Visual Studio Code - Insiders',cursor:'Cursor',windsurf:'Windsurf',zed:'Zed',sublime:'Sublime Text','sublime-text':'Sublime Text',bbedit:'BBEdit',textmate:'TextMate',nova:'Nova',pycharm:'PyCharm',webstorm:'WebStorm',goland:'GoLand',rider:'Rider','intellij-idea':'IntelliJ IDEA','android-studio':'Android Studio',textedit:'TextEdit'};
export function editorCommand(text,root,path) {
  let config;
  try {config=parse(text);}catch {throw new Error('Codex 编辑器配置无法解析。');}
  const desktop=config.desktop||{},preferences=desktop['open-in-target-preferences']||{};
  const target=preferences.perPath?.[root]??preferences.global;
  if(typeof target!=='string'||!target)throw new Error('Codex 尚未配置默认打开方式，请在设置中选择编辑器。');
  if(Object.hasOwn(apps,target))return {target,label:apps[target],command:'/usr/bin/open',args:['-a',apps[target],path]};
  if(!target.startsWith('custom:'))throw new Error(`尚未识别 Codex 配置的打开方式：${target}。`);
  const handler=desktop.custom_file_handlers?.[target.slice(7)];
  if(!handler||typeof handler.command!=='string'||!handler.command||handler.command.includes('\0')||typeof handler.label!=='string'||!handler.label)throw new Error('Codex 自定义编辑器配置不完整。');
  const args=handler.args??[],input=handler.input??'path';
  if(!Array.isArray(args)||args.some(arg=>typeof arg!=='string'||arg.includes('\0'))||!['path','json_argument','json_stdin'].includes(input))throw new Error('Codex 自定义编辑器参数无效。');
  const plan={target,label:handler.label,command:handler.command,args:[...args]};
  const context={target,path,appPath:null,location:null};
  if(input==='path')plan.args.push(path);
  else if(input==='json_argument')plan.args.push(JSON.stringify(context));
  else plan.stdin=JSON.stringify({...context,hostConfig:null,remoteWorkspaceRoot:null,remotePath:null});
  return plan;
}
export async function launchEditor(plan) {
  if(!plan.target.startsWith('custom:')) {await promisify(execFile)(plan.command,plan.args,{timeout:10000});return;}
  // Custom launchers may stay open; do not kill an editor on a timer.
  await new Promise((resolve,reject)=>{
    const child=spawn(plan.command,plan.args,{detached:true,stdio:[plan.stdin===undefined?'ignore':'pipe','ignore','ignore']});
    child.once('error',reject);
    child.once('spawn',()=>{
      const done=()=>{child.unref();resolve();};
      if(plan.stdin===undefined)done();
      else {child.stdin.once('error',reject);child.stdin.end(plan.stdin,done);}
    });
  });
}

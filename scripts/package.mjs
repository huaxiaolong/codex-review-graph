import {mkdtemp,mkdir,copyFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {inspectSubmission} from './submission.mjs';
const draft=process.argv.includes('--draft'),github=process.argv.includes('--github'),report=await inspectSubmission();
if(report.errors.length||(!draft&&!github&&report.blockers.length)){console.error(JSON.stringify(report,null,2));process.exit(1);}
const files=[...(github?['.agents/plugins/marketplace.json']:[]),'.codex-plugin/plugin.json','.mcp.json','dist/server.mjs','skills/review-graph/SKILL.md','assets/logo.svg','assets/composer.svg','assets/composer-dark.svg','LICENSE','THIRD_PARTY_NOTICES.md','README.md','README.zh-CN.md','docs/DEVELOPMENT.md','assets/screenshots/relationships.png','assets/screenshots/flowchart-diff.png','assets/screenshots/relationships.zh-CN.png','assets/screenshots/flowchart-diff.zh-CN.png','docs/PRIVACY.md','docs/TERMS.md','docs/SUPPORT.md'];
const temporary=await mkdtemp(join(tmpdir(),'review-graph-package-'));
try{
  for(const file of files){await mkdir(join(temporary,file,'..'),{recursive:true});await copyFile(resolve(file),join(temporary,file));}
  const name=`codex-review-graph-${report.version}${github?'-github':draft?'-draft':''}.zip`,output=resolve('artifacts',name);
  await mkdir('artifacts',{recursive:true});
  execFileSync('zip',['-q','-r','-X',join(temporary,name),...files],{cwd:temporary});
  await copyFile(join(temporary,name),output);await writeFile(resolve('artifacts/submission-readiness.json'),JSON.stringify(report,null,2)+'\n');
  console.log(`${github?'GitHub distribution package':draft?'Draft package':'Release package'}: ${output}`);console.log(JSON.stringify(github?{version:report.version,distribution:'GitHub marketplace',ready:true,officialDirectoryReady:report.ready}:report,null,2));
}finally{await rm(temporary,{recursive:true,force:true});}

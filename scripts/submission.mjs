import {readFile,lstat,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
export function submissionFindings(manifest,mcp){
  const errors=[],blockers=[],ui=manifest.interface||{},review=manifest.extensions?.['com.openai']?.review||{};
  for(const [field,limit]of Object.entries({displayName:30,shortDescription:30,longDescription:4000,developerName:80})){
    if(typeof ui[field]!=='string'||!ui[field].trim()||ui[field].length>limit)errors.push(`interface.${field} must contain 1–${limit} characters.`);
  }
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.name||'')||manifest.name.length>64)errors.push('Invalid stable plugin name.');
  if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(manifest.version||''))errors.push('Use a semantic package version.');
  for(const field of ['logo','composerIcon'])if(!ui[field]?.startsWith('./'))errors.push(`interface.${field} must reference a packaged ./ path.`);
  const checkURL=(value,field)=>{
    if(!value){blockers.push(`${field} is missing.`);return;}
    try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||/^(localhost|example\.(com|org|net))$/.test(url.hostname)||value.length>1024)throw Error();}
    catch{errors.push(`${field} must be a real HTTPS URL without credentials.`);}
  };
  for(const field of ['websiteURL','supportURL','privacyPolicyURL','termsOfServiceURL'])checkURL(ui[field],`interface.${field}`);
  checkURL(review.demo_recording_url,'review.demo_recording_url');
  for(const [kind,count]of [['positive',5],['negative',3]]){
    const cases=review.test_cases?.[kind];
    if(!Array.isArray(cases)||cases.length!==count)errors.push(`review.test_cases.${kind} requires exactly ${count} cases.`);
    for(const item of cases||[])for(const field of kind==='positive'?['description','prompt','tools_triggered','expected_behavior']:['description','prompt'])if(typeof item[field]!=='string'||!item[field].trim())errors.push(`A ${kind} case is missing ${field}.`);
  }
  const servers=Object.values(mcp.mcpServers||{});
  if(servers.length!==1)errors.push('The included plugin-level cases require exactly one MCP server.');
  if(servers.some(server=>server.command))blockers.push('Local stdio MCP: public directory acceptance must be confirmed; no hosted MCP URL/domain verification is configured.');
  return{errors,blockers};
}
export async function inspectSubmission(root=process.cwd()){
  const manifest=JSON.parse(await readFile(resolve(root,'.codex-plugin/plugin.json'),'utf8')),mcp=JSON.parse(await readFile(resolve(root,'.mcp.json'),'utf8'));
  const result=submissionFindings(manifest,mcp),base=await realpath(root);
  for(const field of ['logo','composerIcon','composerIconDark','logoDark']){
    const path=manifest.interface?.[field];if(!path)continue;
    try{
      const absolute=resolve(root,path),rel=relative(base,absolute),info=await lstat(absolute);
      if(!path.startsWith('./')||isAbsolute(rel)||rel==='..'||rel.startsWith('../')||info.isSymbolicLink()||!info.isFile()||info.size>5*1024*1024||!['.svg','.png','.jpg','.jpeg','.webp'].includes(extname(path).toLowerCase()))throw Error('invalid icon path or file');
      if(extname(path)==='.svg'){
        const svg=await readFile(absolute,'utf8'),box=/viewBox="\s*0\s+0\s+(\d+)\s+(\d+)\s*"/.exec(svg);
        if(!box||+box[1]!==+box[2]||+box[1]<48||/<script|<foreignObject|(?:href|src)\s*=/i.test(svg))throw Error('SVG must be square, at least 48×48, and self-contained');
      }
    }catch(error){result.errors.push(`${field}: ${error.message}`);}
  }
  return{...result,version:manifest.version,ready:!result.errors.length&&!result.blockers.length,notChecked:['Public URL reachability and ownership','Developer identity verification','Native desktop review cases and demo recording','Official submission acceptance']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const result=await inspectSubmission();console.log(JSON.stringify(result,null,2));if(!result.ready)process.exitCode=1;}

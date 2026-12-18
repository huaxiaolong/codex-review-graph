import { t } from './i18n.mjs';
import { mermaidFlow } from './mermaid-flow.mjs';

const commentBudget=59000;
const plain=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/@/g,'&#64;').replace(/[\\`*_\[\]~#|]/g,'\\$&');
const heading=value=>plain(value).replace(/\s+/g,' ').trim();

export function pullRequestMaterials({pr,flow,reasons,locale}) {
  const local=label=>t(label,locale);
  const blocks=[];
  if(flow){
    blocks.push(`## ${local('流程图')}${flow.summary?'\n\n'+plain(flow.summary):''}`);
    for(const chart of flow.flows){
      for(const side of ['before','after']){
        if(!chart[side].nodes.length)continue;
        const title=heading(chart.title),phase=local(side==='before'?'改动前':'改动后');
        blocks.push(`### ${title} · ${phase}\n\n`+'```mermaid\n'+mermaidFlow(chart[side]).source+'\n```');
      }
    }
    if(flow.risks.length)blocks.push(`### ${local('风险')}\n\n`+flow.risks.map(risk=>`- ${plain(risk)}`).join('\n'));
  }
  if(reasons){
    blocks.push(`## ${local('改动理由')}`);
    if(!reasons.decisions.length)blocks.push(local('这段改动暂无可核实的理由。'));
    for(const decision of reasons.decisions){
      const provenance=local(decision.provenance==='recorded'?'有记录':'推断');
      const lines=[`### ${heading(decision.title)} · ${provenance}`];
      if(decision.requirement)lines.push(`**${local('对应需求')}**\n\n${plain(decision.requirement)}`);
      lines.push(`**${local('为什么改')}**\n\n${plain(decision.problem)}`,`**${local('为什么这么改')}**\n\n${plain(decision.choice)}`);
      if(decision.evidence)lines.push(`${heading(decision.evidence.label)}\n\n${plain(decision.evidence.excerpt)}`);
      lines.push(decision.refs.map(ref=>{
        const phase=local(ref.side==='old'?'改动前':'改动后');
        const range=`${heading(ref.path)}:${ref.line}${ref.endLine?`–${ref.endLine}`:''}`;
        return `- ${heading(ref.label)} · ${phase} · ${range}`;
      }).join('\n'));
      blocks.push(lines.join('\n\n'));
    }
  }
  const groups=[];
  let current='',size=0;
  for(const block of blocks){
    const bytes=Buffer.byteLength(block)+2;
    if(bytes>commentBudget)throw Error(local('一项评审材料超过单条评论的大小上限。'));
    if(size+bytes>commentBudget){groups.push(current);current='';size=0;}
    current+=(current?'\n\n':'')+block;
    size+=bytes;
  }
  if(current)groups.push(current);
  return groups.map((part,index)=>{
    const progress=groups.length>1?` (${index+1}/${groups.length})`:'';
    return `# ${local('评审材料')}${progress}\n\n${local('提交')} \`${pr.headRefOid}\` · [${local('文件差异')}](${pr.url}/files)\n\n${part}`;
  });
}

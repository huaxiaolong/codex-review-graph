import {t} from './i18n.mjs';
import {z} from 'zod';
import {parsePatch} from './navigation.mjs';
const text=z.string().trim().min(1).max(2000);
const node=z.object({id:z.string().min(1).max(80),label:text,kind:z.enum(['step','decision']).default('step'),path:z.string().min(1).max(1000),line:z.number().int().positive().optional(),endLine:z.number().int().positive().optional(),detail:z.string().max(4000).default(''),confidence:z.enum(['high','low']).default('low')}).refine(n=>!n.endLine||(n.line&&n.endLine>=n.line),{message:t('结束行必须不小于起始行。')});
const side=z.object({nodes:z.array(node).max(60),edges:z.array(z.object({from:z.string(),to:z.string(),label:z.string().max(200).default('')})).max(100)});
export const flowSchema=z.object({summary:z.string().max(2000).default(''),flows:z.array(z.object({title:text,before:side,after:side})).min(1).max(8),risks:z.array(text).max(20).default([])});
export function parseFlow(raw,graph) {
  if(typeof raw!=='string'||raw.length>160000)throw Error(t('模型结果为空或超过大小上限。'));
  const fenced=/```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  let value;try{value=flowSchema.parse(JSON.parse((fenced?.[1]||raw).trim()));}catch{throw Error(t('模型未返回有效的流程 JSON。'));}
  const files=new Map(graph.nodes.map(n=>[n.id,parsePatch(graph.patches[n.id]?.text||'')]));
  for(const flow of value.flows) {
    if(!flow.before.nodes.length&&!flow.after.nodes.length)throw Error(t('流程没有步骤。'));
    for(const [name,side]of [['before',flow.before],['after',flow.after]]) {
      const ids=new Set();
      for(const node of side.nodes) {
        if(ids.has(node.id))throw Error(t('流程步骤 ID 重复。'));ids.add(node.id);
        if(!files.has(node.path))throw Error(t('流程引用了变更范围之外的文件。'));
        if([node.line,node.endLine].filter(Boolean).some(line=>!files.get(node.path).some(row=>row[name==='before'?'old':'new']===line)))throw Error(t('流程行号不在当前代码快照中。'));
      }
      if(side.edges.some(e=>!ids.has(e.from)||!ids.has(e.to)))throw Error(t('流程连接了不存在的步骤。'));
    }
  }
  return value;
}

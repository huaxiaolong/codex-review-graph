const text=value=>(value||'').trim().replace(/\s+/g,' ');
const key=node=>JSON.stringify([node.path,node.kind||'step',text(node.label)]);
function groups(side){
  const result=new Map();
  for(const node of side.nodes){const signature=key(node);if(!result.has(signature))result.set(signature,[]);result.get(signature).push(node);}
  return result;
}
function neighbors(side,node){
  const nodes=new Map(side.nodes.map(n=>[n.id,n]));
  return JSON.stringify(side.edges.flatMap(edge=>[
    ...(edge.from===node.id?[['out',key(nodes.get(edge.to)),text(edge.label)]]:[]),
    ...(edge.to===node.id?[['in',key(nodes.get(edge.from)),text(edge.label)]]:[]),
  ]).map(value=>JSON.stringify(value)).sort());
}
export function diffFlow(before,after){
  const result={before:{nodes:new Set(),edges:new Set()},after:{nodes:new Set(),edges:new Set()}},mapping=new Map(),oldGroups=groups(before),newGroups=groups(after);
  const pair=(old,next)=>{mapping.set(old.id,next.id);result.before.nodes.add(old.id);result.after.nodes.add(next.id);};
  for(const [signature,old]of oldGroups){
    const next=newGroups.get(signature)||[];
    if(old.length===1&&next.length===1){pair(old[0],next[0]);continue;}
    // shortcut: duplicate steps use one-hop neighborhoods; use explicit AI correspondence if semantic matching is required.
    const available=new Map();
    for(const node of next){const context=neighbors(after,node);if(!available.has(context))available.set(context,[]);available.get(context).push(node);}
    for(const node of old){const match=available.get(neighbors(before,node))?.shift();if(match)pair(node,match);}
  }
  const edgeKey=(from,to,label)=>JSON.stringify([from,to,text(label)]),available=new Map();
  after.edges.forEach((edge,i)=>{const signature=edgeKey(edge.from,edge.to,edge.label);if(!available.has(signature))available.set(signature,[]);available.get(signature).push(i);});
  before.edges.forEach((edge,i)=>{
    if(!mapping.has(edge.from)||!mapping.has(edge.to))return;
    const match=available.get(edgeKey(mapping.get(edge.from),mapping.get(edge.to),edge.label))?.shift();
    if(match!==undefined){result.before.edges.add(i);result.after.edges.add(match);}
  });
  return result;
}

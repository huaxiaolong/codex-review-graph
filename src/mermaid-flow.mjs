// Labels are data, never Mermaid directives, links or executable callbacks.
const label=text=>String(text).replace(/[\r\n]+/g,' ').replace(/["#&<>%$`|]/g,c=>'#'+c.codePointAt(0)+';');
export function mermaidFlow(side,diff,palette){
  const ids=new Map(side.nodes.map((node,i)=>[node.id,'n'+i])),nodes=new Map(side.nodes.map((node,i)=>['n'+i,node]));
  const lines=['flowchart TB'];
  for(const [id,node]of nodes){const text='"'+label(node.label)+'"';lines.push(id+(node.kind==='decision'?'{'+text+'}':'['+text+']'));}
  for(const edge of side.edges){if(!ids.has(edge.from)||!ids.has(edge.to))throw Error('流程连接了不存在的步骤。');lines.push(`${ids.get(edge.from)} -->${edge.label?'|"'+label(edge.label)+'"|':''} ${ids.get(edge.to)}`);}
  if(diff&&palette){
    const changed=[...nodes].filter(([,node])=>!diff.nodes.has(node.id)).map(([id])=>id);
    if(changed.length){lines.push('classDef changed fill:'+palette.fill+',stroke:'+palette.stroke+',color:'+palette.text);lines.push('class '+changed.join(',')+' changed');}
    const edges=side.edges.map((_,i)=>i).filter(i=>!diff.edges.has(i));
    if(edges.length)lines.push('linkStyle '+edges.join(',')+' stroke:'+palette.stroke+',color:'+palette.stroke+',stroke-width:2px');
  }
  return{source:lines.join('\n'),nodes};
}

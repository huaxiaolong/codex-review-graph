export const GRAPH_OVERVIEW_EDGE_LIMIT = 600;

export function graphView({nodes,edges}, focusedPath) {
  if (!focusedPath) return {nodes, edges:edges.slice(0, GRAPH_OVERVIEW_EDGE_LIMIT)};
  const directEdges = edges.filter(({from,to}) => from === focusedPath || to === focusedPath);
  const paths = new Set([focusedPath]);
  for (const {from,to} of directEdges) {
    paths.add(from);
    paths.add(to);
  }
  return {nodes:nodes.filter(node => paths.has(node.id)), edges:directEdges};
}

export function graphMetrics(width) {
  if (width<270) return {columns:1,inset:24,stride:96,nodeWidth:162};
  if (width<552) return {columns:1,inset:40,stride:96,nodeWidth:224};
  return {columns:width<832?2:3,inset:24,stride:140,nodeWidth:224};
}

export function connectorPath(a,b,{nodeWidth,inset,stride}) {
  const y1=a.y+37, y2=b.y+37;
  const side=b.x>a.x || (b.x===a.x && b.y>a.y) ? 1 : -1;
  const x1=a.x+(side>0?nodeWidth:0), x2=b.x+(side<0?nodeWidth:0);
  if (a.x===b.x) {
    const distance=Math.abs(y2-y1);
    if (distance===stride) {
      return `M${a.x+nodeWidth/2},${y1+side*37} V${y2-side*37}`;
    }
    const lane=x1+side*Math.min(inset-5,22+(distance/stride-2)*10);
    return `M${x1},${y1} Q${lane},${y1} ${lane},${y1+side*10} V${y2-side*10} Q${lane},${y2} ${x1},${y2}`;
  }
  // Route across a row gap when a third file lies between the endpoints.
  if (Math.abs(a.x-b.x)>280) {
    const gap=y1+(y2<y1?-60:60);
    return `M${x1},${y1} h${side*24} V${gap} H${x2-side*24} V${y2} H${x2}`;
  }
  return `M${x1},${y1} C${x1+side*40},${y1} ${x2-side*40},${y2} ${x2},${y2}`;
}

export function layoutGraph(nodes, availableWidth=Infinity, focusedPath) {
  const {columns,inset,stride,nodeWidth}=graphMetrics(availableWidth);
  const groups=new Map(),positions=new Map();
  for(const node of nodes) {
    const key=focusedPath || (node.component??node.id);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(node);
  }
  let y=24,width=0,height=0;
  for(const group of groups.values()) {
    group.sort((a,b)=>{
      const focusOrder = Number(b.id === focusedPath) - Number(a.id === focusedPath);
      return focusOrder || b.degree-a.degree || a.id.localeCompare(b.id);
    });
    group.forEach((node,i)=>{
      const point={x:inset+i%columns*280,y:y+Math.floor(i/columns)*stride};positions.set(node.id,point);
      width=Math.max(width,point.x+nodeWidth+inset);height=Math.max(height,point.y+74+24);
    });
    y+=Math.ceil(group.length/columns)*stride+(columns===1?6:24);
  }
  return {positions,width,height};
}

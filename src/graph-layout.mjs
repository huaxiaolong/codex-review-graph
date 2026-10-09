export function layoutGraph(nodes) {
  const groups=new Map(),positions=new Map();
  for(const node of nodes) {
    const key=node.component??node.id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(node);
  }
  let y=24,width=0,height=0;
  // ponytail: use a three-column grid per component; use a DAG layout if crossings impair review.
  for(const group of groups.values()) {
    group.sort((a,b)=>b.degree-a.degree||a.id.localeCompare(b.id));
    group.forEach((node,i)=>{
      const point={x:24+i%3*280,y:y+Math.floor(i/3)*140};positions.set(node.id,point);
      width=Math.max(width,point.x+224+24);height=Math.max(height,point.y+74+24);
    });
    y+=Math.ceil(group.length/3)*140+24;
  }
  return {positions,width,height};
}

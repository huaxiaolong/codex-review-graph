export function patchStats(rows) {
  const counts = {add:0,remove:0};
  for (const row of rows) if (row.kind in counts) counts[row.kind]++;
  return counts;
}

export function isAnchorLine(anchor,side,line){
  return !!anchor&&anchor.side===side&&Number.isInteger(line)&&line>=anchor.line&&line<=(anchor.endLine??anchor.line);
}

// Keep three unchanged lines next to each change. Gap IDs survive view switches.
export function foldContext(rows, expanded = new Map(), anchor = null) {
  const result = [];
  const anchorIndex=anchor?rows.findIndex(row=>row[anchor.side]===anchor.line):-1;
  const anchorEndIndex=anchor?rows.findIndex(row=>row[anchor.side]===(anchor.endLine??anchor.line)):-1;
  const first = rows.findIndex(row=>row.kind==='add'||row.kind==='remove');
  let last = -1;
  for (let i=rows.length-1;i>=0;i--) if (rows[i].kind==='add'||rows[i].kind==='remove') { last=i; break; }
  for (let i=0;i<rows.length;) {
    if (rows[i].kind !== 'context') { result.push(rows[i++]); continue; }
    const start=i;
    while (i<rows.length && rows[i].kind==='context') i++;
    const before = first>=0 && first<start;
    const after = last>=i;
    let head = before ? Math.min(3,i-start) : 0;
    let tail = after ? Math.min(3,i-start-head) : 0;
    const id = `${rows[start].old}:${rows[start].new}`;
    const extra = Math.min(Math.max(0,expanded.get(id)||0),i-start-head-tail);
    const fromHead = before && after ? Math.ceil(extra/2) : after ? 0 : extra;
    head += fromHead; tail += extra-fromHead;
    const target=anchorIndex>=0&&anchorEndIndex>=start&&anchorIndex<i?Math.max(start,anchorIndex):-1;
    if(target>=start){
      const keep=j=>j<start+head||j>=i-tail||(j>=anchorIndex-3&&j<=anchorEndIndex+3);
      for(let j=start;j<i;){
        if(keep(j)){result.push(rows[j++]);continue;}
        const from=j;while(j<i&&!keep(j))j++;
        const gapId=rows[from].old+':'+rows[from].new,extra=Math.min(j-from,expanded.get(gapId)||0);
        const revealFrom=j<=target?j-extra:from,revealTo=j<=target?j:from+extra;
        if(j>target)for(let k=revealFrom;k<revealTo;k++)result.push(rows[k]);
        if(j-from>extra)result.push({kind:'gap',id:gapId,count:j-from-extra});
        if(j<=target)for(let k=revealFrom;k<revealTo;k++)result.push(rows[k]);
      }
      continue;
    }
    for (let j=start;j<start+head;j++) result.push(rows[j]);
    if (i-start>head+tail) result.push({kind:'gap',id,count:i-start-head-tail});
    for (let j=i-tail;j<i;j++) result.push(rows[j]);
  }
  return result;
}

export function splitRows(rows) {
  const result = [];
  for (let i=0;i<rows.length;) {
    const row = rows[i];
    if (row.kind==='context') { result.push({kind:'pair',left:row,right:row}); i++; }
    else if (row.kind==='add'||row.kind==='remove') {
      const left=[], right=[], notices=[];
      while (i<rows.length) {
        const item=rows[i];
        if (['add','remove'].includes(item.kind)) { i++; (item.kind==='remove' ? left : right).push(item); }
        else if (item.kind==='meta' && item.text.startsWith('\\ No newline')) { i++; notices.push(item); }
        else break;
      }
      for (let j=0;j<Math.max(left.length,right.length);j++) result.push({kind:'pair',left:left[j]||null,right:right[j]||null});
      for (const notice of notices) result.push(notice);
    } else { result.push(row); i++; }
  }
  return result;
}

export function snapshotLines(rows, side) {
  const lines=rows.filter(row=>Number.isInteger(row[side]));
  if (!lines.length) {
    const emptyRange=side==='new' ? /\+0,0 @@/ : /@@ -0,0 /;
    return rows.some(row=>row.kind==='hunk' && emptyRange.test(row.text)) ? [] : null;
  }
  if (lines.some((row,i)=>row[side]!==i+1)) return null;
  return lines.map(row=>({number:row[side],text:row.text.slice(1)}));
}

export function anchorScrollTop(scrollTop,height,start,end,header=38){
  const available=Math.max(0,height-header);
  return Math.max(0,scrollTop+start+Math.min(end-start,available)/2-header-available/2);
}

export function fitFlowScale(size,viewport){
  if(!viewport.width||!viewport.height)return 1;
  return Math.min(2,viewport.width/size.width,viewport.height/size.height);
}

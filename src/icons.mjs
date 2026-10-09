// SVG geometry from @openai/apps-sdk-ui 0.2.2; see vendor/openai-icons.LICENSE.
import official from './vendor/openai-icons.json';

// The official set has no matching review wrap/diff glyphs.
const reviewPaths = {
  wrap:'M3 5h14M3 10h10a3 3 0 0 1 0 6H9m3-3-3 3 3 3M3 15h2',
  split:'M3 3h14v14H3zM10 3v14',
  unified:'M3 3h14v14H3zM3 10h14',
};
export function icon(name, className='') {
  const data=official[name];
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox',data?.viewBox||'0 0 20 20');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class',[className,data?'official-icon':''].filter(Boolean).join(' '));
  for (const attrs of data?.paths||[{d:reviewPaths[name]}]) {
    const path=document.createElementNS(svg.namespaceURI,'path');
    for(const [key,value] of Object.entries(attrs))path.setAttribute(key,value);
    svg.append(path);
  }
  return svg;
}

import {t} from './i18n.mjs';
const instructions={"zh":"生成流程图，对比改动前后，并标注对应代码。","en":"Generate a flowchart comparing before and after the changes, with code references.","ja":"変更前後を比較するフロー図を作成し、対応するコードを示してください。","ko":"변경 전후를 비교하는 흐름도를 생성하고 관련 코드를 표시해 주세요.","fr":"Génère un diagramme avant et après les modifications, avec les références au code.","de":"Erstelle ein Ablaufdiagramm vor und nach den Änderungen mit Codeverweisen.","es":"Genera un diagrama de flujo antes y después de los cambios, con referencias al código.","pt":"Gere um fluxograma antes e depois das alterações, com referências ao código.","it":"Genera un diagramma di flusso prima e dopo le modifiche, con riferimenti al codice.","ru":"Создай схему до и после изменений со ссылками на код.","ar":"أنشئ مخطط سير العمل قبل التغييرات وبعدها مع الإشارة إلى الكود."};
export function defaultFlowInstruction(locale='en') {
  let language;try{language=new Intl.Locale(locale.replaceAll('_','-')).language;}catch{language='en';}
  return instructions[language]||instructions.en;
}
export function flowRequestText(instruction,requestId) {
  if(typeof instruction!=='string'||!instruction.trim()||instruction.length>4000)throw Error(t('提示词不能为空且不能超过 4,000 字符。'));
  return `${instruction.trim()}\nflowRequest: ${requestId}`;
}

import type {Decision,Source} from './domain.ts';

const uncertain:Decision={verdict:'insufficient_evidence',reason:'ambiguous_details'};
const hardConflict:Decision={verdict:'distinct',reason:'specification_conflict'};
const negationConflict:Decision={verdict:'distinct',reason:'negation_conflict'};
const exact=/\b(?:only|exactly|exclusively|uniquement|exactement|genau|ausschließlich|nur|solo|exactamente)\b|فقط|حصرا|فحسب|בלבד|בדיוק|전용|정확히|仅|只要|限定|専用/iu;
const flexible=/\b(?:up to|at least|about|between|around|minimum|maximum|jusqu’à|environ|mindestens|höchstens|aproximadamente|hasta)\b|[~≈≤≥<>]|\p{N}\s*[-–—]\s*\p{N}|على الأقل|تقريبًا|לפחות|이상|이하|至少|最多|约|以上|以下|約/iu;
const identifiers=/(?<![\p{Script=Latin}\p{N}])([a-z]{1,12})[-_]([0-9]{1,10}[a-z]?)(?![\p{Script=Latin}\p{N}])/giu;
// Shared dimensional conversion; aliases only tokenize a surface form, never predict a relationship.
const measures=new Map<string,{dimension:string;scale:number}>();
for(const [dimension,scale,aliases] of [
 ['volume',1000,'l liter litre liters litres litro litros 升 リットル 리터 لتر ליטר'],['volume',1,'ml 毫升 ミリリットル 밀리리터 مل מ״ל'],
 ['voltage',1,'v volt volts voltio voltios 伏 ボルト 볼트 فولت וולט'],['power',1,'w watt watts 瓦 ワット 와트 واط ואט'],
 ['mass',1000,'kg 公斤 千克 キログラム 킬로그램 كغ ק״ג'],['mass',1,'g 克 グラム 그램 غرام גרם'],
 ['length',1,'mm 毫米 ミリメートル 밀리미터 مم מ״מ'],['length',10,'cm 厘米 センチメートル 센티미터 سم ס״מ'],
 ['temperature',1,'°c'],
] as const)for(const alias of aliases.split(' '))measures.set(alias,{dimension,scale});
const units=[...measures.keys()].sort((a,b)=>b.length-a.length).join('|');
const measurements=new RegExp(`(?<![\\p{Script=Latin}\\p{N}.,])([+\\-−]?\\d+(?:[.,]\\d{1,2})?)\\s*(${units})(?![\\p{Script=Latin}\\p{N}])`,'giu');
const measurementText=(text:string)=>text.normalize('NFKC').replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)%16)).replace(/٫/g,'.');
function quantities(text:string){
 const compatible=measurementText(text),result=new Map<string,Set<number>>();
 for(const match of compatible.matchAll(measurements)){
  const [,number,unit]=match;
  if(/[a-z]+[-_]$/iu.test(compatible.slice(0,match.index)))continue; // do not parse the numeric tail of a model code
  const spec=measures.get(unit.toLowerCase())!,values=result.get(spec.dimension)??new Set<number>();
  values.add(Number((Number(number.replace('−','-').replace(',','.'))*spec.scale).toPrecision(12)));
  result.set(spec.dimension,values);
 }
 return result;
}
const modelCodes=(text:string)=>new Set([...measurementText(text).matchAll(identifiers)].map(([,prefix,number])=>`${prefix}-${number}`.toUpperCase()));
const polarityPairs=[[/\bwith\b/iu,/\bwithout\b/iu],[/\bavec\b/iu,/\bsans\b/iu],[/\bmit\b/iu,/\bohne\b/iu],[/\bcon\b/iu,/\bsin\b/iu],
 [/包含/u,/不含/u],[/付き/u,/なし/u],[/포함/u,/없이/u],[/(?<!\p{L})مع(?!\p{L})/u,/بدون/u],
 [/(?<!\p{L})כולל(?!\p{L})/u,/ללא/u]] as const;
function mirroredExclusion(a:Source,b:Source){
 if(a.language!==b.language)return false; // the surface comparison below cannot translate feature names
 const normalize=(text:string)=>text.normalize('NFC').toLowerCase().replace(/\p{White_Space}+/gu,' ').trim();
 const x=normalize(a.text),y=normalize(b.text);
 return polarityPairs.some(([withFeature,withoutFeature])=>{
  const match=(positive:string,negative:string)=>withFeature.test(positive)&&withoutFeature.test(negative)
   &&!withoutFeature.test(positive)&&positive.replace(withFeature,'§')===negative.replace(withoutFeature,'§');
  return match(x,y)||match(y,x);
 });
}

// Neutral toward extra detail and recognized equivalent units. Never promote to equivalent.
export function equivalenceVeto(a:Source,b:Source):Decision|undefined{
 if(a.kind!==b.kind)return uncertain;
 if(mirroredExclusion(a,b))return negationConflict;
 const left=quantities(a.text),right=quantities(b.text);
 let uncertainNumbers=false;
 for(const [unit,x] of left){
  const y=right.get(unit);if(!y)continue; // one-sided detail alone is not a contradiction
  if(x.size===y.size&&[...x].every(value=>y.has(value)))continue;
  if(flexible.test(a.text)||flexible.test(b.text))continue; // local parser cannot compare ranges or tolerances
  if(x.size===1&&y.size===1&&left.size===1&&right.size===1&&unit!=='length'
   &&exact.test(a.text)&&exact.test(b.text))return hardConflict;
  if(x.size===1&&y.size===1)uncertainNumbers=true;
 }
 if(uncertainNumbers)return uncertain;
 const codesA=modelCodes(a.text),codesB=modelCodes(b.text);
 if(codesA.size&&codesB.size&&![...codesA].some(code=>codesB.has(code)))return uncertain;
}

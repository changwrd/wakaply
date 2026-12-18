// Exact four-decimal input matches PostgreSQL numeric(15,4). No floating-point money or division.
import type {InsightSource} from './model.ts';
const scale=10_000n;
const fixed=(value:string|null)=>{
 if(value===null||!/^\d{1,11}(?:\.\d{1,4})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.');return BigInt(whole)*scale+BigInt(fraction.padEnd(4,'0'));
};
const decimal=(value:bigint)=>`${value/scale}${value%scale?`.${String(value%scale).padStart(4,'0').replace(/0+$/,'')}`:''}`;
type Ratio={n:bigint;d:bigint};
const compare=(a:Ratio,b:Ratio)=>a.n*b.d-b.n*a.d;
const atPrecision=(r:Ratio)=>({value:decimal((r.n*scale*2n+r.d)/(2n*r.d)),rounded:r.n*scale%r.d!==0n});
export function summarizeEvidence(input:readonly InsightSource[]){
 const records=[...new Map(input.map(x=>[x.id,x])).values()];
 const quantity=new Map<string|null,{count:number;amount:bigint}>();
 const budgets=new Map<string,{currency:string;count:number;amount:bigint}>();
 const perUnit=new Map<string,{currency:string;unit:string|null;rates:Ratio[];derived:number}>();
 const noUnit=records.every(row=>!row.quantityUnit);
 for(const row of records){
  const n=fixed(row.quantity),money=fixed(row.budget),unit=row.quantityUnit||null;
  if(n!==null&&n>0n){const group=quantity.get(unit)??{count:0,amount:0n};group.amount+=n;group.count++;quantity.set(unit,group);}
  if(money===null||money<=0n||!/^\p{Lu}{3}$/u.test(row.currency))continue;
  if(row.budgetUnit==='total'){
   const group=budgets.get(row.currency)??{currency:row.currency,count:0,amount:0n};group.amount+=money;group.count++;budgets.set(row.currency,group);
  }
  const derived=row.budgetUnit==='total';
  // If units are mixed or partially recorded, never infer how an unlabeled total should compare.
  if((derived&&(!n||(!unit&&!noUnit)))||(!derived&&row.budgetUnit!=='unit'))continue;
  const key=JSON.stringify([row.currency,unit,unit?null:derived?'recorded-quantity':'stated-unit']);
  const group=perUnit.get(key)??{currency:row.currency,unit,rates:[],derived:0};
  group.rates.push({n:money,d:derived?n!:scale});if(derived)group.derived++;
  perUnit.set(key,group);
 }
 const dates=records.map(row=>row.date).filter(Boolean).sort();
 return {count:records.length,records,earliest:dates[0],latest:dates.at(-1),
  places:[...new Map(records.map(row=>[JSON.stringify([row.country,row.location]),{country:row.country,location:row.location}])).values()],
  quantities:[...quantity].map(([unit,q])=>({unit,count:q.count,amount:decimal(q.amount)})),
  budgets:[...budgets.values()].map(b=>({...b,amount:decimal(b.amount)})),
  rates:[...perUnit.values()].map(({rates,...group})=>{
   rates.sort((a,b)=>{const order=compare(a,b);return order<0n?-1:order>0n?1:0;});
   const low=atPrecision(rates[0]),high=atPrecision(rates[rates.length-1]);
   return {...group,count:rates.length,low:low.value,high:high.value,rounded:low.rounded||high.rounded};
  }),
  skippedBases:records.filter(row=>row.budget!==null&&(row.budgetUnit==='hour'||row.budgetUnit==='day')).length};
}

export function formatDecimal(locale:string,value:string,currency?:string){
 // Format integers with Intl and splice in the literal localized decimal digits, without Number(value).
 const [whole,fraction='']=value.split('.');
 const format=currency?new Intl.NumberFormat(locale,{style:'currency',currency,currencyDisplay:'code',maximumFractionDigits:4}):new Intl.NumberFormat(locale,{maximumFractionDigits:4});
 const digits=new Intl.NumberFormat(locale,{useGrouping:false});
 const parts=format.formatToParts(BigInt(whole));
 const mark=format.formatToParts(1.1).find(part=>part.type==='decimal')?.value??'.';
 const required=format.resolvedOptions().minimumFractionDigits??0;
 const exact=fraction.replace(/0+$/,'').padEnd(required,'0');
 const lastInteger=parts.findLastIndex(part=>part.type==='integer');
 return parts.map((part,index)=>part.type==='decimal'||part.type==='fraction'?'':part.value+
  (index===lastInteger&&exact?mark+[...exact].map(digit=>digits.format(BigInt(digit))).join(''):'' )).join('');
}

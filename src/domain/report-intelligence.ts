import type {Money} from './demand.ts';
export function countryTiles<T extends {country:string}>(records:readonly T[],options:readonly {code:string;label:string}[]){
 const counts=new Map<string,number>();
 for(const {country} of records)counts.set(country,(counts.get(country)??0)+1);
 return options.flatMap(option=>{
  const count=counts.get(option.code);
  return count?[{...option,count}]:[];
 });
}

// Compute with integers and round once (half up) to the currency's minor unit.
export function scenarioPrice(input:string,units:1|3,minorDigits:number){
 const raw=input.trim().replace(/[٠-٩۰-۹０-９]/g,c=>String(c.charCodeAt(0)%16)).replace(/[٫．,]/g,'.');
 if(!/^\d{1,15}(?:\.\d{1,15})?$/.test(raw)||!Number.isInteger(minorDigits)||minorDigits<0||minorDigits>4)return null;
 const [whole,fraction='']=raw.split('.');
 const value=BigInt(whole+fraction);
 if(value===0n)return null;
 const denominator=BigInt(units)*10n**BigInt(fraction.length);
 const numerator=value*10n**BigInt(minorDigits);
 const rounded=(2n*numerator+denominator)/(2n*denominator);
 const digits=rounded.toString().padStart(minorDigits+1,'0');
 const decimal=minorDigits?`${digits.slice(0,-minorDigits)}.${digits.slice(-minorDigits)}`:digits;
 return {decimal,rounded:numerator%denominator!==0n};
}
export function exampleBudgetSeries(entries:readonly {budget?:Money}[]){
 const grouped=new Map<string,number[]>();
 let missing=0;
 for(const {budget} of entries){
  if(!budget){missing++;continue;}
  const amounts=grouped.get(budget.currency)??[];
  amounts.push(budget.amount);grouped.set(budget.currency,amounts);
 }
 return {missing,series:[...grouped].map(([currency,amounts])=>({currency,amounts:amounts.sort((a,b)=>a-b)}))};
}

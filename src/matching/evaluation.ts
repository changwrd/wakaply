import {verdicts,type Decision} from './domain.ts';
import {evaluationPairs} from './fixtures.ts';
import {locales} from '../i18n/locales.ts';
type Pair=typeof evaluationPairs[number];
type Predict=(id:string)=>Decision['verdict']|undefined;
export function evaluate(predict:(id:string)=>Decision['verdict']|undefined,pairs:readonly (typeof evaluationPairs[number])[]=evaluationPairs){
 let trueMerges=0,correctClassifications=0;const falseMerges:string[]=[],missedEquivalents:string[]=[],abstentions:string[]=[];
 const confusion=Object.fromEntries(verdicts.map(actual=>[actual,{equivalent:0,related:0,distinct:0,insufficient_evidence:0}]));
 const incorrectPairs:{id:string;expected:Decision['verdict'];predicted:Decision['verdict']}[]=[];
 for(const {id,label} of pairs){
  const prediction=predict(id)??'insufficient_evidence';
  confusion[label][prediction]++;
  if(label===prediction)correctClassifications++;
  else incorrectPairs.push({id,expected:label,predicted:prediction});
  if(prediction==='equivalent'&&label==='equivalent')trueMerges++;
  if(prediction==='equivalent'&&label!=='equivalent')falseMerges.push(id);
  if(prediction!=='equivalent'&&label==='equivalent')missedEquivalents.push(id);
  if(prediction==='insufficient_evidence')abstentions.push(id);
 }
 const ratio=(a:number,b:number)=>b?a/b:null;
 const perClass=Object.fromEntries(verdicts.map(label=>{
  const correct=confusion[label][label];
  const support=verdicts.reduce((n,v)=>n+confusion[label][v],0);
  const predicted=verdicts.reduce((n,v)=>n+confusion[v][label],0);
  return [label,{support,predicted,precision:ratio(correct,predicted),recall:ratio(correct,support),f1:ratio(2*correct,support+predicted)}];
 }));
 const scores=Object.values(perClass).flatMap(row=>row.f1===null?[]:[row.f1]);
 return {pairs:pairs.length,correctClassifications,fourClassAccuracy:ratio(correctClassifications,pairs.length),
  trueMerges,precision:ratio(trueMerges,trueMerges+falseMerges.length),
  recall:ratio(trueMerges,trueMerges+missedEquivalents.length),falseMerges,missedEquivalents,abstentions,
  falseMergeCount:falseMerges.length,missedEquivalentCount:missedEquivalents.length,abstentionCount:abstentions.length,
  confusion,perClass,macroF1:ratio(scores.reduce((sum,value)=>sum+value,0),scores.length),incorrectPairs};
}

export function languageMetrics(predict:Predict,pairs:readonly Pair[],corpus:readonly Pair[]){
 const has=(pair:Pair,language:string)=>pair.left.language===language||pair.right.language===language;
 return Object.fromEntries(locales.map(language=>{
  const relevant=pairs.filter(pair=>has(pair,language)),total=corpus.filter(pair=>has(pair,language)).length;
  return [language,{...evaluate(predict,relevant),fixturePairs:total,unprocessedCount:total-relevant.length}];
 }));
}

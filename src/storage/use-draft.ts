'use client';
import {useState,useSyncExternalStore} from 'react';
const noop=()=>()=>{};
const initialSnapshot=()=>undefined;
export function useDraft<T>(key:string,initial:T,decode:(raw:string)=>T){
 const snapshot=useSyncExternalStore(noop,()=>{try{return sessionStorage.getItem(key);}catch{return null;}},initialSnapshot);
 const [local,setLocal]=useState<T>();
 let restored=initial;
 if(typeof snapshot==="string"){try{restored=decode(snapshot);}catch{}}
 return [local??restored,(next:T)=>{setLocal(next);try{sessionStorage.setItem(key,JSON.stringify(next));}catch{}},()=>{setLocal(initial);try{sessionStorage.removeItem(key);}catch{}},snapshot!==undefined] as const;
}
'use client';
import {useEffect} from 'react';

export function discardCompletedDraft(viewer:string,completed:string){
 if(!completed)return;
 try{
  const prefix=`wakaply.phase2.${viewer}.`;
  for(let i=sessionStorage.length-1;i>=0;i--){
   const key=sessionStorage.key(i);if(!key?.startsWith(prefix))continue;
   try{const entry=sessionStorage.getItem(key);if(entry&&JSON.parse(entry).key===completed)sessionStorage.removeItem(key);}catch{}
  }
 }catch{}
}
export function DraftCompletion({viewer,completed}:{viewer:string;completed:string}){
 useEffect(()=>discardCompletedDraft(viewer,completed),[viewer,completed]);
 return null;
}
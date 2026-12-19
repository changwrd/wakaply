'use client';

import {useLayoutEffect,useRef,type ReactNode} from 'react';

// A server render token identifies a projection that may be retained in the
// App Router history cache. It is not an evidence ID and is never persisted.
const shown=new Set<string>();

export function FreshPublicView({renderToken,children}:{renderToken:string;children:ReactNode}){
 const element=useRef<HTMLDivElement>(null);
 const mountedToken=useRef('');
 useLayoutEffect(()=>{
  const node=element.current;
  if(!node)return;
  const reload=()=>{node.hidden=true;window.location.reload();};
  if(mountedToken.current!==renderToken&&shown.has(renderToken)){
   reload();
   return;
  }
  mountedToken.current=renderToken;
  shown.add(renderToken);
  // A whole-document history restore keeps this component mounted, unlike
  // an App Router remount. Hide before its snapshot and revalidate on restore.
  const hide=(event:PageTransitionEvent)=>{if(event.persisted)node.hidden=true;};
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)reload();};
  window.addEventListener('pagehide',hide);
  window.addEventListener('pageshow',restore);
  return ()=>{
   window.removeEventListener('pagehide',hide);
   window.removeEventListener('pageshow',restore);
  };
 },[renderToken]);
 return <div ref={element}>{children}</div>;
}

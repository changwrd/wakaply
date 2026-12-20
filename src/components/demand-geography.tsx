'use client';

import {useState} from 'react';
import type {geographyLabels} from '@/evidence/report-labels';
import geometry from '@/evidence/world-miller.json';

type Tile={code:string;label:string;count:number};
const paths:Readonly<Record<string,string>>=geometry;
const shapes=Object.entries(paths);

export function DemandGeography({locale,tiles,labels,selected,links,onSelect,heading,description}:{
 locale:string;tiles:readonly Tile[];labels:ReturnType<typeof geographyLabels>;selected:string;
 links?:Readonly<Record<string,string>>;onSelect?:(code:string)=>void;
 heading?:string;description?:string;
}){
 const [hover,setHover]=useState(''),[focus,setFocus]=useState('');
 const byCode=new Map(tiles.map(tile=>[tile.code,tile]));
 const format=new Intl.NumberFormat(locale);
 const detail=(count:number)=>`${labels.count}: ${format.format(count)}`;
 const tileDescription=({label,count}:Tile)=>`${label} — ${detail(count)}`;
 const active=hover||focus||selected;
 const activeTile=byCode.get(active);
 const activeLabel=activeTile?.label??labels.countries[active];
 const control=(code:string,label:string,count?:number)=>links?
  <a href={links[code]} aria-current={code===selected?'true':undefined}>{label}{count!==undefined&&<span className="geo-count">{detail(count)}</span>}</a>:
  <button type="button" onClick={()=>onSelect?.(code)} aria-pressed={code===selected}>{label}{count!==undefined&&<span className="geo-count">{detail(count)}</span>}</button>;

 return <section className="demand-geo" aria-labelledby="geo-heading">
  <header><h2 id="geo-heading">{heading??labels.title}</h2>{selected&&control('',labels.all)}</header>
  {!tiles.length?<p>{labels.empty}</p>:<>
   <p id="geo-hint" className="phase-hint">{description??labels.description}</p>
   <div className="geo-stage">
    <svg className="geo-world" viewBox="0 0 900 441" role="group" aria-labelledby="geo-heading" aria-describedby="geo-hint"
     onPointerLeave={()=>setHover('')}>
     <g aria-hidden="true">{shapes.filter(([code])=>!byCode.has(code)).map(([code,path])=>
      <path key={code} data-country={code} d={path} onPointerEnter={()=>setHover(code)}/>)}</g>
     {tiles.filter(({code})=>Object.hasOwn(paths,code)).map(tile=>{
      const {code}=tile;
      const attrs={
       className:'geo-hit','data-country':code,'aria-label':tileDescription(tile),
       onPointerEnter:()=>setHover(code),onFocus:()=>{setHover('');setFocus(code);},onBlur:()=>setFocus('')
      };
      const path=<path d={paths[code]}/>;
      return links?
       <a key={code} {...attrs} href={links[code]} aria-current={selected===code?'true':undefined}>{path}</a>:
       <g key={code} {...attrs} role="button" tabIndex={0} aria-pressed={selected===code} onClick={()=>onSelect?.(code)}
        onKeyDown={event=>{
         if(event.key!=='Enter'&&event.key!==' ')return;
         event.preventDefault();
         if(!event.repeat)onSelect?.(code);
        }}>{path}</g>;
     })}
    </svg>
    <div className="geo-readout" aria-hidden="true">
     {activeLabel?<><strong>{activeLabel}</strong><span>{activeTile?detail(activeTile.count):labels.notShown}</span></>:null}
    </div>
   </div>
   <ul className="geo-legend"><li><i aria-hidden="true"/>{labels.shown}</li><li><i aria-hidden="true"/>{labels.notShown}</li></ul>
   <details className="geo-list"><summary>{labels.list}</summary>
    <ul>{tiles.map(({code,label,count})=><li key={code}>{control(code,label,count)}</li>)}</ul>
   </details>
  </>}
 </section>;
}

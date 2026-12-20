'use client';

import {useState} from 'react';
import {Link} from '@/i18n/routing';
import {categoryIcons,OutArrow} from './icons';

type Category='food'|'mobility'|'home'|'work';
export type FeaturedItem={id:string;title:string;category:Category;categoryLabel:string;typeLabel:string;city:string;countryLabel:string;
 quote:string;evidenceCount:string;date:string;dateLabel:string;reportLabel:string;requestCountLabel:string};
export function HomeFeatured({items,categories,filterLabel}:{
 items:readonly FeaturedItem[];categories:readonly {value:'all'|Category;label:string}[];filterLabel:string;
}){
 const [selected,setSelected]=useState<'all'|Category>('all');
 const visible=items.filter(item=>selected==='all'||item.category===selected).slice(0,3);
 return <div className="home-featured">
  <div className="home-filter" role="group" aria-label={filterLabel}>
   {categories.map(option=><button key={option.value} type="button" aria-pressed={selected===option.value}
    onClick={()=>setSelected(option.value)}>{option.label}</button>)}
  </div>
  <div className="report-grid">{visible.map(item=>{
   const Icon=categoryIcons[item.category];
   return <article className="report-card" key={item.id}>
    <div className="card-top"><span className="category-icon"><Icon size={21} aria-hidden="true"/></span>
     <span className="kicker">{item.categoryLabel} · {item.typeLabel}</span></div>
    <p className="place">{item.city}, {item.countryLabel}</p>
    <h3>{item.title}</h3><p className="card-quote">“{item.quote}”</p>
    <div className="card-meta"><span>{item.evidenceCount} · {item.requestCountLabel}</span><time dateTime={item.date}>{item.dateLabel}</time></div>
    <Link href={`/discover/${item.id}`} className="text-link" aria-label={`${item.reportLabel}: ${item.title}`}>{item.reportLabel} <OutArrow/></Link>
   </article>;
  })}</div>
 </div>;
}

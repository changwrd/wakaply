import type {Category} from '@/domain/demand';
import {Bike, BriefcaseBusiness, House, Snowflake, ArrowUpRight} from 'lucide-react';
export const categoryIcons={food:Snowflake,mobility:Bike,home:House,work:BriefcaseBusiness} satisfies Record<Category,unknown>;
export function Brand(){return <span className="brand"><svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#D3321F"/><path d="m8 12 6 15 6-10 6 10 6-15" fill="none" stroke="white" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="20" cy="10" r="2" fill="white"/></svg><span className="brand-word" dir="ltr">Wakaply<span>.</span></span></span>}
export function OutArrow(){return <ArrowUpRight className="directional" size={17} aria-hidden="true"/>}
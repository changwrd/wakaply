export const requestStatuses=['draft','pending_review','published','rejected','fulfilled','withdrawn'] as const;
export type RequestStatus=typeof requestStatuses[number];
export const openRequestStatuses=['draft','pending_review','published'] as const;
export function requestFilter(value:string):RequestStatus|''{return requestStatuses.find(status=>status===value)||'';}
export function pageIndex(value:string){const i=Number(value);return Number.isSafeInteger(i)&&i>0?Math.min(i,1000000):1;}
export function workspaceActive(path:string,href:string){return path===href||(href!=='/workspace'&&path.startsWith(href+'/'));}
export function canEditRequest(status:RequestStatus){return status!=='withdrawn'&&status!=='fulfilled';}
export function requestDisposition(status:RequestStatus,visibility:string){
 if(status==='withdrawn')return null;
 return visibility==='private'?'deleteRequest':'withdrawRequest';
}
export function initials(name:string,locale:string){
 const chunks=name.trim().split(/\s+/u).filter(Boolean);
 const segmenter=new Intl.Segmenter(locale,{granularity:'grapheme'});
 return (chunks.slice(0,2).map(word=>segmenter.segment(word)[Symbol.iterator]().next().value?.segment??'').join('')||'W').toLocaleUpperCase(locale);
}
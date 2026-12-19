import {z} from 'zod';
import {lotSchema,noticeSchema,publicationId,reference,SourceFailure,type Connector,type ExternalLot,type SyncContext} from './connector.ts';
import {at,children,code,xmlRoot} from './xml.ts';

const api='https://api.ted.europa.eu/v3/notices/search';
const site='https://ted.europa.eu';
export const tedSearchEndpoint=api;
const limits={pageSize:2,pagesPerQuery:2,maxNotices:12} as const;
const lanes=['form-type=result AND non-award-justification=no-rece','form-type=competition','form-type=result'];
const fields=['publication-number','publication-date','form-type','classification-cpv','place-of-performance-country-lot','non-award-justification'];
const response=z.object({
 notices:z.array(z.record(z.string(),z.unknown())).max(limits.pageSize),
 totalNoticeCount:z.number().int().nonnegative(),timedOut:z.boolean().optional()
});
const value=(node:Parameters<typeof at>[0],pattern:RegExp,...keys:string[])=>code(at(node,...keys),pattern);
const day=(node:Parameters<typeof at>[0])=>{
 const raw=code(node,/^\d{4}-\d{2}-\d{2}(?:Z|[+-]\d{2}:\d{2})?$/)?.slice(0,10);
 return z.iso.date().safeParse(raw).success?raw!:null;
};

const publicationKey=(value:string)=>value.replace(/^0+(?=\d)/,'');
function single<T>(raw:unknown,normalize:(value:string)=>T|null){
 const entries=Array.isArray(raw)?raw:[raw];
 if(!entries.length||entries.some(value=>typeof value!=='string'))return null;
 const values=new Set(entries.map(value=>normalize(value.trim())));
 return values.size===1?[...values][0]:null;
}
const searchId=(raw:unknown)=>single(raw,value=>publicationId.safeParse(value).success&&/^[1-9]/.test(publicationKey(value))?publicationKey(value):null);
function searchNotice(row:Record<string,unknown>,publication:string,expectedDay:string){
 const published=single(row['publication-date'],value=>{
  if(!/^\d{4}-\d{2}-\d{2}(?:Z|[+-]\d{2}:\d{2})?$/.test(value))return null;
  return value.slice(0,10);
 });
 const kind=single(row['form-type'],value=>value==='competition'||value==='result'?value:null);
 if(!kind||published!==expectedDay)return null;
 // These are independent notice-level sets. Keep only unambiguous singletons,
 // not a fabricated lot or a relationship between the supplied fields.
 const cpv=single(row['classification-cpv'],value=>/^\d{8}$/.test(value)?value:null);
 const country=single(row['place-of-performance-country-lot'],value=>/^[A-Z]{3}$/.test(value)?value:null);
 const reason=kind==='result'?single(row['non-award-justification'],value=>{
  const parsed=lotSchema.shape.reason.safeParse(value);
  return parsed.success?parsed.data:null;
 }):null;
 const parsed=noticeSchema.safeParse({publication,published,kind,identifier:null,version:null,procedure:null,language:null,replaces:null,
  lots:[{lot:null,outcome:kind==='competition'?'request':'unclear',reason,cpv,country,region:null,deadline:null,estimate:null,currency:null}]});
 return parsed.success?parsed.data:null;
}

export function parseTedNotice(xml:string,publication:string){
 const root=xmlRoot(xml),type=at(root,'cbc:NoticeTypeCode');
 const typeCode=code(type,/^[a-z-]{1,30}$/);
 const kind=typeCode?.startsWith('cn-')?'competition':typeCode?.startsWith('can-')?'result':null;
 // Deliberately start with the ordinary contract/concession notices. A UBL
 // award root alone is not evidence: it is also used by other eForms types.
 if(!(root.key==='cn:ContractNotice'&&kind==='competition'&&['cn-standard','cn-social','cn-desg'].includes(typeCode??''))&&
    !(root.key==='can:ContractAwardNotice'&&kind==='result'&&['can-standard','can-social','can-desg'].includes(typeCode??'')))return null;
 const extensions=children(at(root,'ext:UBLExtensions'),'ext:UBLExtension')
  .flatMap(node=>children(at(node,'ext:ExtensionContent'),'efext:EformsExtension'));
 if(extensions.length!==1)return null;
 const [extension]=extensions, info=at(extension,'efac:Publication');
 // Do not import a newer notice that carries a notice-wide non-disclosure
 // group until the publication/release semantics have been reconciled.
 if(children(extension,'efac:NoticeInformationNondisclosure').length)return null;
 const actual=at(info,'efbc:NoticePublicationID'),published=day(at(info,'efbc:PublicationDate'));
 const actualId=code(actual,/^\d{1,8}-20\d{2}$/);
 if(actual?.attrs.get('schemeName')!=='ojs-notice-id'||!actualId||!published)return null;
 const key=(id:string)=>id.replace(/^0+(?=\d)/,'');
 if(key(actualId)!==key(publication))throw new SourceFailure('malformed');
 const changes=at(extension,'efac:Changes');
 if(children(extension,'efac:Changes').length>1)return null;
 const replacement=at(changes,'efbc:ChangedNoticeIdentifier');
 const ref=code(replacement,/^[a-fA-F0-9-]{6,39}$/)?.toLowerCase();
 const replaces=reference.safeParse(ref);
 if(changes&&!replaces.success)return null;
 const changeCode=at(changes,'efac:ChangeReason','cbc:ReasonCode');
 const changeReason=changeCode?.attrs.get('listName')==='change-corrig-justification'?
  code(changeCode,/^(cancel|cancel-intent|cor-buy|cor-esen|cor-pub|info-release|susp-review|update-add)$/):null;
 if(changes&&!changeReason)return null;
 const byLot=new Map<string,Parameters<typeof at>[0]>();
 for(const lot of children(root,'cac:ProcurementProjectLot')){
  const entry=at(lot,'cbc:ID'),id=entry?.attrs.get('schemeName')==='Lot'?code(entry,/^LOT-\d{4}$/):null;
  if(!id||byLot.has(id))return null;
  byLot.set(id,lot);
 }
 const project=(lot:Parameters<typeof at>[0],id:string|null):Omit<ExternalLot,'outcome'|'reason'>=>{
  const deadline=at(lot,'cac:TenderingTerms','cac:TenderSubmissionDeadlinePeriod','cbc:EndDate')??
   at(lot,'cac:TenderingProcess','cac:TenderSubmissionDeadlinePeriod','cbc:EndDate');
  const p=at(lot,'cac:ProcurementProject');
  const address=at(p,'cac:RealizedLocation','cac:Address');
  const country=at(address,'cac:Country','cbc:IdentificationCode'),region=at(address,'cbc:CountrySubentityCode');
  const cpv=at(p,'cac:MainCommodityClassification','cbc:ItemClassificationCode');
  const amount=at(p,'cac:RequestedTenderTotal','cbc:EstimatedOverallContractAmount');
  const estimate=code(amount,/^\d{1,18}(?:\.\d{1,8})?$/),currency=amount?.attrs.get('currencyID')??'';
  const hasValue=estimate!==null&&/^[A-Z]{3}$/.test(currency);
  return {lot:id,
   cpv:cpv?.attrs.get('listName')==='cpv'?code(cpv,/^\d{8}$/):null,
   country:country?.attrs.get('listName')==='country'?code(country,/^[A-Z]{3}$/):null,
   region:region?.attrs.get('listName')==='nuts'?code(region,/^[A-Z]{2}[A-Z0-9]{1,3}$/):null,
   estimate:hasValue?estimate:null,currency:hasValue?currency:null,
   deadline:day(deadline)};
 };
 const lots:ExternalLot[]=[];
 if(changeReason==='cancel'||changeReason==='cancel-intent'||changeReason==='susp-review'){
  // An intention or suspension is not a cancellation or a supply-gap signal.
  lots.push({...project(undefined,null),outcome:changeReason==='cancel'?'cancelled':'pending',reason:changeReason});
 }else if(kind==='competition'){
  for(const [id,lot] of byLot)lots.push({...project(lot,id),outcome:'request',reason:null});
  if(!lots.length)lots.push({...project(root,null),outcome:'request',reason:null});
 }else{
  const results=children(at(extension,'efac:NoticeResult'),'efac:LotResult');
  const ids=new Set<string>();
  for(const r of results){
   const entry=at(r,'efac:TenderLot','cbc:ID'),id=entry?(entry.attrs.get('schemeName')==='Lot'?code(entry,/^LOT-\d{4}$/):null):null;
   if(entry&&!id)return null;
   if(id){if(ids.has(id)||!byLot.has(id))return null;ids.add(id);} // Never join by structural array position or guess a lot.
   else if(results.length!==1||byLot.size>0)return null;
   const decision=at(r,'efac:DecisionReason'),statusNode=at(r,'cbc:TenderResultCode'),reasonNode=at(decision,'efbc:DecisionReasonCode');
   const status=!children(r,'efac:FieldsPrivacy').some(n=>value(n,/^win-cho$/,'efbc:FieldIdentifierCode'))&&
    statusNode?.attrs.get('listName')==='winner-selection-status'?code(statusNode,/^(clos-nw|open-nw|selec-w)$/):null;
   const reason=status==='clos-nw'&&!children(decision,'efac:FieldsPrivacy').some(n=>value(n,/^no-awa-rea$/,'efbc:FieldIdentifierCode'))&&
    reasonNode?.attrs.get('listName')==='non-award-justification'?
    code(reasonNode,/^(no-rece|all-rej|chan-need|ins-fund|no-signed|one-admis|other|rev-body|rev-buyer|tch-pr-error)$/) as ExternalLot['reason']:null;
   lots.push({...project(id?byLot.get(id):root,id),reason,
    outcome:status==='selec-w'?'awarded':status==='open-nw'?'pending':
     reason==='no-rece'?'no_submissions':status==='clos-nw'?'unsuccessful':'unclear'});
  }
 }
 const data=noticeSchema.safeParse({publication:key(publication),identifier:value(root,/^[a-fA-F0-9-]{36}$/,'cbc:ID')?.toLowerCase(),
  procedure:value(root,/^[a-fA-F0-9-]{36}$/,'cbc:ContractFolderID')?.toLowerCase(),
  version:Number(value(root,/^\d{1,2}$/,'cbc:VersionID')),kind,published,
  language:value(root,/^[A-Za-z]{3}$/,'cbc:NoticeLanguageCode')?.toUpperCase(),
  replaces:replaces.success?(publicationId.safeParse(replaces.data).success?key(replaces.data):replaces.data):null,lots});
 return data.success?data.data:null;
}

function retryDelay(header:string|null){
 const seconds=header&&/^\d{1,8}$/.test(header)?Number(header):header?Math.ceil((Date.parse(header)-Date.now())/1000):60;
 return Number.isFinite(seconds)?Math.min(86400,Math.max(60,seconds)):60;
}
async function body(fetcher:typeof fetch,url:string,init:RequestInit,context:SyncContext,max:number){
 const signal=AbortSignal.any([context.signal,AbortSignal.timeout(5000)]);
 try{
  const res=await fetcher(url,{...init,signal,redirect:'error',cache:'no-store',credentials:'omit'});
  if(res.status===429){void res.body?.cancel().catch(()=>{});throw new SourceFailure('rate_limited',retryDelay(res.headers.get('retry-after')));}
  if(!res.ok){void res.body?.cancel().catch(()=>{});throw new SourceFailure('unavailable');}
  const reader=res.body?.getReader();if(!reader)throw new SourceFailure('malformed');
  const decoder=new TextDecoder('utf-8',{fatal:true});let total=0,text='';
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;
    if(total>max)throw new SourceFailure('malformed');text+=decoder.decode(value,{stream:true});}
   return text+decoder.decode();
  }catch(error){void reader.cancel().catch(()=>{});if(signal.aborted)throw new SourceFailure('timeout');throw error instanceof SourceFailure?error:new SourceFailure('malformed');}
  finally{reader.releaseLock();}
 }catch(error){throw error instanceof SourceFailure?error:new SourceFailure(signal.aborted?'timeout':'unavailable');}
}
export function tedConnector(fetcher:typeof fetch=fetch):Connector{
 if(typeof window!=='undefined')throw new Error('TED connector is server-only');
 return {id:'ted',officialUrl:site,termsUrl:`${site}/en/legal-notice`,attribution:'TED · Publications Office of the European Union',
  coverage:'ted',permissions:{privateMetadata:true,redistribution:false,externalAI:false},limits,
  enabled:(env=process.env)=>env.WAKAPLY_TED_SYNC_ENABLED==='on'&&env.WAKAPLY_TED_REUSE_REVIEWED==='yes',
  noticeUrl:id=>`${site}/en/notice/-/detail/${publicationId.parse(id)}`,
  async *scan(context){
   if(!z.iso.date().safeParse(context.day).success)throw new SourceFailure('malformed');
   for(const lane of lanes)for(let page=1;page<=limits.pagesPerQuery;page++){
    const raw=await body(fetcher,api,{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},
     body:JSON.stringify({query:`${lane} AND publication-date=${context.day.replaceAll('-','')} SORT BY publication-date DESC`,
      fields,page,limit:limits.pageSize,scope:'ALL',paginationMode:'PAGE_NUMBER'})},context,160000);
    let payload:unknown;try{payload=JSON.parse(raw);}catch{throw new SourceFailure('malformed');}
    const parsed=response.safeParse(payload);
    if(!parsed.success)throw new SourceFailure('malformed');
    if(parsed.data.timedOut)throw new SourceFailure('timeout');
    for(const row of parsed.data.notices){
     const id=searchId(row['publication-number']);
     if(!id){context.stats.excluded++;continue;}
     if(context.seen.has(id)){context.stats.duplicates++;continue;}
     if(context.seen.size>=limits.maxNotices){context.bounded=true;return;}
     context.seen.add(id);
     const notice=searchNotice(row,id,context.day);
     if(!notice){context.stats.excluded++;continue;}
     yield notice;
    }
    if(page*limits.pageSize>=parsed.data.totalNoticeCount)break;
    if(page===limits.pagesPerQuery)context.bounded=true;
   }
  }};
}

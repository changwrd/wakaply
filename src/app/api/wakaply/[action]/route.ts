import {randomBytes} from 'node:crypto';
import {NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {z} from 'zod';
import {authMode,identity,signup,signin,signout,recover,verifyToken,resetPassword,readSession,refresh,enrollMfa,verifyMfa,flashWrite,writeTestMailPreview,clearTestMailPreview,AuthFault} from '@/phase2/auth';
import {scoped} from '@/phase2/db';
import {businessMutationSection,businessPath} from '@/phase2/business-model';
import {startGoogle} from '@/phase2/google-routes';
import {saveDemandSignal,writeMissedSale} from '@/phase2/demand-writes';
import {email,password,uuid,text,role,signalInput,saleInput,dataFromForm,digest,legalOrigin,csvCell,importKey,isUuid,inviteToken} from '@/phase2/rules';
import {isLocale,type Locale} from '@/i18n/locales';
import {demoReports} from '@/demo/fixtures';
import {textFor} from '@/phase2/copy';
import {analyzeInsights} from '@/insights/storage';
import {featureSchema,purposeSchema,relationshipStates} from '@/insights/model';
import {renewMutationSession} from '@/phase2/auth';
import {workspaceDestination,workspacePath,mfaDestination,signInDestination,reportDestination} from '@/phase2/workspace-return';
import {evidenceReasons,evidenceStates,evidenceTopics} from '@/evidence/model';
import {publicEvidenceEnabled} from '@/evidence/data';
import {analyzePublicEvidence,clusterScope,generateExactCandidates} from '@/evidence/cluster-service';
import {requirements as clusterRequirements} from '@/evidence/cluster-engine';
import {syncTed} from '@/external/storage';
import {interpretExternalObservation,reviewExternalInterpretation} from '@/external/interpret';

export const runtime='nodejs';
const accountActions=new Set(['signup','signin','recover','verify','reset','signout','refresh','mfa-enroll','mfa-verify']);
const languages=['en','zh','es','fr','ar','he','de','ko','ja'] as const;
const authPages=new Set(['signup','signin','recover','verify','reset','mfa','invite']);
const clusterActions=new Set(['cluster-run','cluster-projection','cluster-pair','cluster-group-create','cluster-group-review',
 'cluster-publish','cluster-publication-reopen','cluster-proof-reject']);
const clusterVersion=z.string().regex(/^(0|[1-9]\d{0,7})$/).transform(Number);
const common=['key','description','category','kind','country','location','quantity','budget','currency','budgetUnit','urgency','language'];
const checks=new Set(['invalid','consentRequired','lastOwner','noContact','chooseOrg','authFailed','verificationNeeded','forbidden','expired','unavailable','rateLimited','mfaInvalid']);
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function errorKey(error:unknown){
 if(error instanceof AuthFault)return error.code;
 if(error instanceof z.ZodError)return error.issues.map(x=>x.message).find(x=>checks.has(x))??'invalid';
 const code=(error as {code?:string;cause?:{code?:string}})?.cause?.code??(error as {code?:string})?.code;
 const detail=(error as {message?:string;cause?:{message?:string}})?.cause?.message??(error as {message?:string})?.message??'';
 if(code==='42501')return 'forbidden';
 if(code==='22023'&&detail.includes('cluster_incomplete'))return 'clusterIncomplete';
 if(code==='23514'&&detail.includes('last_owner'))return 'lastOwner';
 if(code?.startsWith('22')||code?.startsWith('23'))return 'invalid';
 return 'unavailable';
}
async function form(request:Request){
 if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))throw new z.ZodError([]);
 const reader=request.body?.getReader();if(!reader)throw new z.ZodError([]);
 let size=0,raw='';const decode=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>24_000){await reader.cancel();throw new z.ZodError([]);}raw+=decode.decode(value,{stream:true});}
 const result=new FormData();for(const [key,value] of new URLSearchParams(raw+decode.decode()))result.append(key,value);
 return dataFromForm(result);
}
function destination(locale:Locale,base:string,params:Record<string,string>={}){
 const query=new URLSearchParams(params);const url=new URL(`/${locale}${base}${query.size?'?'+query.toString():''}`,process.env.WAKAPLY_ORIGIN!);
 return NextResponse.redirect(url,{status:303,headers});
}
export async function POST(request:Request,{params}:{params:Promise<{action:string}>}){
 const {action}=await params;
 let locale:Locale='en',base='/workspace',context:Record<string,string>={};
 try{
  if(!process.env.WAKAPLY_ORIGIN||!legalOrigin(request.headers.get('origin'),process.env.WAKAPLY_ORIGIN))return new NextResponse(null,{status:403,headers});
  const {get,fields,list,checked}=await form(request);
  const lang=get('locale');if(isLocale(lang))locale=lang;
  const from=get('from');
  const reportBack=action==='save-report'?reportDestination(get('reportPath'),locale):undefined;
  const back=(action==='signin'||action==='google'?signInDestination(get('returnTo'),locale):workspaceDestination(get('returnTo'),locale))??reportBack;
  if(action==='google')return startGoogle(locale,from==='signup'?'signup':'signin',back);
  if(authPages.has(from))base=`/account/${from}`;
  else if(from==='business')base='/workspace/business';else if(from==='admin')base='/workspace/admin';
  if(action==='profile')base='/workspace/profile';
  if(action==='signal-save')base='/workspace/requests/new';
  if(action==='signal-state'||action==='signal-import')base='/workspace/requests';
  if(action==='save-report'&&from==='saved')base='/workspace/saved';
  const business=businessMutationSection(action);if(business)base=businessPath(business);
  const org=get('organization');if((business||from==='business')&&isUuid(org))context={org};
  if(reportBack)base=workspacePath(reportBack,locale);
  const edit=get('id');if(isUuid(edit)&&['signal-save','sale-save'].includes(action))context={...context,edit};
  if(action==='evidence-submit'||action==='evidence-withdraw'||action==='cluster-consent'){
   base='/workspace/requests/new';if(isUuid(edit))context={edit};
  }
  if(['evidence-review','evidence-publish','evidence-suspend','evidence-restrict'].includes(action)){
   base='/workspace/admin';const selected=get('evidenceState');
   if(selected==='all'||evidenceStates.some(value=>value===selected))context={evidenceState:selected};
  }
  if(clusterActions.has(action)){
   base='/workspace/admin/clusters';
   const selected=clusterScope.safeParse([get('country'),get('period')]);
   if(selected.success)context={country:selected.data[0],period:selected.data[1]};
  }
  if(action==='external-sync')base='/workspace/admin/external';
  if(action==='external-interpret'||action==='external-interpret-review')base='/workspace/admin/external';
  const saleBack=action==='sale-save'&&isUuid(edit)&&get('back')==='insights';
  if(saleBack)context={...context,back:'insights'};
  if(action==='invite-accept'){const raw=get('token');if(inviteToken.safeParse(raw).success)context={token:raw};}
  const mfaAction=action==='mfa-enroll'||action==='mfa-verify';
  if(mfaAction){base='/account/mfa';context={returnTo:mfaDestination(get('returnTo'),locale)??`/${locale}/workspace/profile`};}
  if(back&&(action==='signin'||action==='refresh'))context={returnTo:back};
  const mode=authMode();if(!mode)throw new AuthFault('unavailable');
  if(action==='signout'){
   await signout();const response=destination(locale,'/account/signin');
   if(mode==='test'){clearTestMailPreview(response,'verify');clearTestMailPreview(response,'reset');}
   return response;
  }
  if(accountActions.has(action)){
   if(mfaAction)await renewMutationSession();
   const rawEmail=get('email').trim();
   const rate=await scoped(null,async q=>{
    const key=digest(rawEmail.toLowerCase());const [global]=await q<{ok:boolean}>('select wakaply.hit_rate($1,120,60) as ok',`auth-global:${action}`);
    if(!global.ok)return false;
    const [local]=await q<{ok:boolean}>('select wakaply.hit_rate($1,12,300) as ok',`auth:${action}:${key}`);
    return local.ok;
   });
   if(!rate)throw new AuthFault('rateLimited');
   switch(action){
    case 'signup':{
     const token=await signup(email.parse(rawEmail),password.parse(get('password')),locale);
     return writeTestMailPreview(destination(locale,'/account/signup',{state:'mailNotice'}),'verify',token);
    }
    case 'signin':await signin(email.parse(rawEmail),text(1,128).parse(get('password')));return destination(locale,back?workspacePath(back,locale):'/workspace');
    case 'recover':{
     const token=await recover(email.parse(rawEmail),locale);
     return writeTestMailPreview(destination(locale,'/account/recover',{state:'mailNotice'}),'reset',token);
    }
    case 'verify':{
     const purpose=get('type')==='reset'?'reset':'verify';
     await verifyToken(z.string().regex(/^[A-Za-z0-9_-]{15,300}$/).parse(get('token')),purpose);
     const response=destination(locale,purpose==='reset'?'/account/reset':'/workspace');
     return mode==='test'?clearTestMailPreview(response,purpose):response;
    }
    case 'reset':await resetPassword(password.parse(get('password')));return destination(locale,'/account/signin',{state:'done'});
    case 'refresh':await refresh();return destination(locale,back?workspacePath(back,locale):'/workspace');
    case 'mfa-enroll':await enrollMfa();return destination(locale,base,context);
    case 'mfa-verify':await verifyMfa(z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(get('factor')),z.string().regex(/^\d{6}$/, 'mfaInvalid').parse(get('code')));return destination(locale,base,context);
   }
  }
  await renewMutationSession();
  const user=await identity(locale);if(!user)return destination(locale,'/account/signin',{state:'expired',...(back?{returnTo:back}:{})});
  if(action==='external-sync'){
   if(user.aal!=='aal2'||!await scoped(user,async q=>(await q<{ok:boolean}>('select wakaply.admin() as ok'))[0]?.ok))throw new AuthFault('forbidden');
   const day=z.iso.date().parse(get('day'));
   const sync=await syncTed(user,day);
   return destination(locale,base,{sync});
  }
  if(action==='external-interpret'){
   if(!checked('external-ai-approve')||!checked('external-ai-confirm'))throw new z.ZodError([{code:'custom',path:[],message:'consentRequired'}]);
   const state=await interpretExternalObservation(user,{publication:get('publication'),lot:get('lot'),quote:get('quote'),approve:true,confirmCost:true});
   return destination(locale,base,{ai:state});
  }
  if(action==='external-interpret-review'){
   const state=await reviewExternalInterpretation(user,{id:get('id'),decision:get('decision')});
   return destination(locale,base,{ai:state==='completed'?'reviewed':state});
  }
  if(action==='insight-analyze'){
   if(!checked('external-confirm'))throw new z.ZodError([{code:'custom',path:[],message:'consentRequired'}]);
   const result=await analyzeInsights(user,uuid.parse(org),uuid.parse(get('run')),z.string().regex(/^[a-f0-9]{64}$/).parse(get('quote')));
   return destination(locale,base,{...context,insight:result,...(result==='replay'?{view:'history'}:{})});
  }
  if(action==='cluster-run'){
   const [country,period]=clusterScope.parse([context.country,context.period]);
   await scoped(user,async q=>{
    if(!(await q<{ok:boolean}>('select wakaply.admin() as ok'))[0]?.ok)throw new AuthFault('forbidden');
    if(!(await q<{ok:boolean}>("select wakaply.hit_rate($1,8,60) as ok",`cluster-run:${user.id}`))[0]?.ok)throw new AuthFault('rateLimited');
   });
   const target=get('targetA')||get('targetB')?z.tuple([uuid,uuid]).parse([get('targetA'),get('targetB')]):undefined;
   const method=z.enum(['exact','ai']).parse(get('method'));
   if(method==='ai'&&!checked('external-confirm'))throw new z.ZodError([{code:'custom',path:[],message:'consentRequired'}]);
   const state=method==='exact'?await generateExactCandidates(user,country,period,target):await analyzePublicEvidence(user,country,period,get('quote'),target);
   return destination(locale,base,{...context,run:state});
  }
  let changedLocale:Locale=locale,attachment:NextResponse|undefined;
  await scoped(user,async q=>{
   const [limit]=await q<{ok:boolean}>('select wakaply.hit_rate($1,80,60) as ok',`writes:${user.id}`);if(!limit.ok)throw new AuthFault('rateLimited');
   switch(action){
    case 'cluster-consent':{
     const agree=z.enum(['grant','revoke']).parse(get('op'))==='grant';
     if(agree&&!checked('cluster-opt-in'))throw new z.ZodError([{code:'custom',path:[],message:'consentRequired'}]);
     const revision=uuid.parse(get('revision'));
     const [row]=await q<{owned:boolean}>("select coalesce(wakaply.cluster_owner_consent($1::uuid)->>'revision'=$2,false) as owned",uuid.parse(edit),revision);
     if(!row.owned)throw new AuthFault('forbidden');
     await q('select wakaply.cluster_consent($1::uuid,$2::boolean,$3,$4)',revision,agree,agree?purposeSchema.parse(get('purpose')):null,
      agree?z.enum(clusterRequirements).parse(get('requirement')):null);break;
    }
    case 'cluster-projection':
     await q('select wakaply.cluster_review_projection($1::uuid)',uuid.parse(edit));break;
    case 'cluster-pair':
     await q('select wakaply.cluster_decide_pair($1::uuid,$2,$3)',uuid.parse(edit),
      z.enum(['confirm','reject','reopen']).parse(get('decision')),z.enum(['pending','confirmed','rejected','reviewed']).parse(get('expected')));break;
    case 'cluster-group-create':{
     const ids=z.array(uuid).min(3).max(8).parse(list('member'));
     if(!checked('group-attestation')||new Set(ids).size!==ids.length)throw new z.ZodError([]);
     await q("select wakaply.cluster_group_create(string_to_array($1,',')::uuid[])",ids.join(','));break;
    }
    case 'cluster-group-review':
     if(get('decision')==='confirm'&&!checked('group-attestation'))throw new z.ZodError([]);
     await q('select wakaply.cluster_group_decide($1::uuid,$2,$3::int)',uuid.parse(edit),
      z.enum(['confirm','reject','reopen']).parse(get('decision')),z.string().regex(/^(0|[1-9]\d{0,7})$/).transform(Number).parse(get('version')));break;
    case 'cluster-publish':{
     if(!publicEvidenceEnabled()||!checked('confirm-publication'))throw new AuthFault('forbidden');
     const [country,period]=clusterScope.parse([context.country,context.period]);
     await q('select wakaply.cluster_publish($1::uuid,$2::int,$3::text,$4::date)',uuid.parse(edit),
      clusterVersion.parse(get('version')),country,period);break;
    }
    case 'cluster-publication-reopen':
     if(!checked('confirm-withdrawal'))throw new AuthFault('forbidden');
     await q('select wakaply.cluster_reopen_publication($1::uuid,$2::int)',uuid.parse(edit),clusterVersion.parse(get('version')));break;
    case 'cluster-proof-reject':
     if(!checked('confirm-withdrawal'))throw new AuthFault('forbidden');
     await q('select wakaply.cluster_reject_sealed_proof($1::uuid,$2::uuid,$3::int)',uuid.parse(edit),
      uuid.parse(get('proof')),clusterVersion.parse(get('version')));break;
    case 'insight-consent':{
     const allow=z.enum(['allow','revoke']).parse(get('op'))==='allow';
     if(allow&&!checked('external-consent'))throw new z.ZodError([{code:'custom',path:[],message:'consentRequired'}]);
     await q('select wakaply.insight_consent($1::uuid,$2::uuid,$3::uuid,$4::boolean,$5,$6)',
      uuid.parse(org),uuid.parse(edit),uuid.parse(get('revision')),allow,allow?purposeSchema.parse(get('purpose')):null,
      allow?featureSchema.parse(get('feature')):null);
     context={...context,view:'consent',sale:edit,...(!allow?{feedback:'revoked'}:{})};
     break;
    }
    case 'insight-review':{
     const revision=z.string().regex(/^(0|[1-9]\d{0,8})$/).transform(Number).parse(get('revision'));
     const decision=z.enum(relationshipStates).parse(get('decision'));
     await q('select wakaply.insight_review($1::uuid,$2::uuid,$3::int,$4)',uuid.parse(org),uuid.parse(edit),
      revision,decision);
     context={...context,view:decision==='suggested'?'suggested':decision==='dismissed'||decision==='insufficient'?'dismissed':'confirmed',pair:edit,
      ...(decision==='confirmed'||decision==='suggested'?{feedback:decision}:{})};
     break;
    }
    case 'profile':{
     changedLocale=z.enum(languages).parse(get('preference'));
     await q('select wakaply.edit_profile($1,$2)',text(0,100).parse(get('displayName')),changedLocale);break;
    }
    case 'org-create':case 'org-edit':{
     const [row]=await q<{id:string}>('select wakaply.write_org($1::uuid,$2,$3) as id',action==='org-create'?null:uuid.parse(org),text(2,120).parse(get('name')),text(0,600).parse(get('about')));
     base=businessPath(action==='org-create'?'overview':'settings');context={org:row.id};break;
    }
    case 'member':await q('select wakaply.set_member($1::uuid,$2::uuid,$3::wakaply.member_role)',uuid.parse(org),uuid.parse(get('member')),get('op')==='remove'?null:role.parse(get('role')));break;
    case 'invite':{
     const token=randomBytes(32).toString('base64url');await q('select wakaply.create_invitation($1::uuid,$2,$3::wakaply.member_role,$4)',uuid.parse(org),email.parse(get('email')),role.parse(get('role')),digest(token));
     await flashWrite(`invite:${org}:${token}`);break;
    }
    case 'invite-accept':{
     const [row]=await q<{id:string}>('select wakaply.accept_invitation($1) as id',digest(inviteToken.parse(get('token'))));base='/workspace/business';context={org:row.id};break;
    }
    case 'signal-save':case 'signal-import':{
     const importing=action==='signal-import';if(importing&&!checked('importConsent'))throw new AuthFault('forbidden');
     const data=signalInput.parse({...fields(common),key:importing?importKey('need',uuid.parse(get('localId'))):get('key'),
      organization:importing?'':org,visibility:importing?'private':get('visibility'),processing:!importing&&checked('processing'),sharing:!importing&&checked('sharing')});
     await saveDemandSignal(q,data,!importing&&edit?uuid.parse(edit):null,importing);base='/workspace/requests';context=importing?{}:{completed:data.key};break;
    }
    case 'signal-state':await q('select wakaply.transition_signal($1::uuid,$2)',uuid.parse(edit),z.enum(['fulfilled','withdrawn']).parse(get('status')));break;
    case 'sale-save':case 'sale-import':{
     const importing=action==='sale-import';if(importing&&!checked('importConsent'))throw new AuthFault('forbidden');
     const validOrg=uuid.parse(org);const data=saleInput.parse({...fields([...common,'reason','date']),key:importing?importKey(validOrg,uuid.parse(get('localId'))):get('key'),anonymized:checked('anonymized')});
     await writeMissedSale(q,validOrg,!importing&&edit?uuid.parse(edit):null,data,importing);
     base=businessPath(saleBack?'insights':'missed-sales');
     context=importing?{org}:saleBack?{org,completed:data.key,view:'consent',sale:edit}:{org,completed:data.key};break;
    }
    case 'sale-delete':await q('select wakaply.delete_sale($1::uuid,$2::uuid)',uuid.parse(org),uuid.parse(edit));break;
    case 'export':{
     const data=await q('select * from wakaply.export_sales($1::uuid)',uuid.parse(org));const labels=['sale_date','description','quantity','reason','budget','currency','location','urgency'];
     const output=[labels.map(csvCell).join(','),...data.map(row=>labels.map(col=>csvCell(row[col])).join(','))].join('\r\n');
     attachment=new NextResponse(output,{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="wakaply-missed-sales.csv"'}});break;
    }
    case 'save-report':{
     const key=text(1,100).parse(get('report'));const demo=key.startsWith('demo:')&&demoReports(locale).some(r=>r.id===key.slice(5));
     const published=key.startsWith('public:')&&isUuid(key.slice(7))&&(await q('select id from wakaply.public_signals($1::uuid)',key.slice(7))).length>0;
     if(checked('wanted')&&!demo&&!published)throw new AuthFault('forbidden');
     await q('select wakaply.save_report($1,$2)',key,checked('wanted'));break;
    }
    case 'evidence-submit':
     if(!checked('aggregate-opt-in'))throw new z.ZodError([{code:'custom',path:[],message:'consentRequired'}]);
     await q('select wakaply.evidence_submit($1::uuid,$2::text,true)',uuid.parse(edit),z.enum(evidenceTopics).parse(get('topic')));break;
    case 'evidence-withdraw':await q('select wakaply.evidence_withdraw($1::uuid)',uuid.parse(edit));break;
    case 'evidence-review':
     await q('select wakaply.evidence_review($1::uuid,$2::text,$3::text)',uuid.parse(edit),
      z.enum(['approved','rejected','requires_changes','suspended']).parse(get('decision')),z.enum(evidenceReasons).parse(get('reason')));break;
    case 'evidence-publish':
     if(!publicEvidenceEnabled()||!checked('confirm-publication'))throw new AuthFault('forbidden');
     await q('select wakaply.evidence_publish($1::text,$2::text,$3::date)',z.enum(evidenceTopics).parse(get('topic')),
      z.string().regex(/^[A-Z]{2}$/).parse(get('country')),z.iso.date().parse(get('period')));break;
    case 'evidence-suspend':await q('select wakaply.evidence_suspend_finding($1::uuid)',uuid.parse(edit));break;
    case 'evidence-restrict':await q('select wakaply.evidence_restrict($1::uuid,$2::boolean)',
     uuid.parse(edit),z.enum(['restrict','restore']).parse(get('decision'))==='restrict');break;
    case 'moderate':await q('select wakaply.moderate($1::uuid,$2,$3)',uuid.parse(edit),z.enum(['approved','rejected','closed']).parse(get('decision')),text(3,500).parse(get('reason')));break;
    case 'flag':await q('select wakaply.flag_signal($1::uuid,$2)',uuid.parse(edit),z.enum(['duplicate','suspicious']).parse(get('kind')));break;
    default:throw new AuthFault('forbidden');
   }
  });
  if(attachment)return attachment;
  if(action==='profile')(await cookies()).set('NEXT_LOCALE',changedLocale,{path:'/',sameSite:'lax',maxAge:31536000});
  return destination(changedLocale,base,{...context,state:'done'});
 }catch(error){
  const status=errorKey(error);
  if(!process.env.WAKAPLY_ORIGIN)return new NextResponse(textFor(locale)('unavailable'),{status:503,headers});
  // Never return SQL details, tokens, credentials, or provider responses to the browser.
  if(action==='signout'&&!await readSession())return destination(locale,'/account/signin');
  return destination(locale,base,{...context,state:status});
 }
}
export async function GET(){return new NextResponse(null,{status:405,headers:{...headers,Allow:'POST'}});}

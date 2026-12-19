import {SourceFailure,type Connector,type ExternalNotice,type Status,type SyncContext} from './connector.ts';

export type RunStore={
 begin(source:string,day:string):Promise<string|null>;
 save(run:string,notice:ExternalNotice):Promise<boolean>;
 finish(run:string,status:Status,duplicates:number,excluded:number,wait:number):Promise<void>;
};
export async function syncSource(connector:Connector,day:string,store:RunStore,signal=AbortSignal.timeout(28000)){
 if(!connector.enabled())return 'disabled';
 const run=await store.begin(connector.id,day);if(!run)return 'busy';
 const stats={duplicates:0,excluded:0},context:SyncContext={day,signal,seen:new Set(),stats,bounded:false};
 let status:Status='completed',wait=0;
 try{
  for await(const notice of connector.scan(context)){
   if(signal.aborted)throw new SourceFailure('timeout');
   if(!await store.save(run,notice))stats.duplicates++;
  }
  if(context.bounded)status='bounded';
 }catch(error){
  status=error instanceof SourceFailure?error.code:'unavailable';
  if(error instanceof SourceFailure)wait=error.wait;
 }
 await store.finish(run,status,stats.duplicates,stats.excluded,wait);
 return status;
}

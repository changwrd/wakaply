import type {Locale} from '../i18n/locales.ts';
export interface EntryRepository<T> {list():T[]; add(entry:T):T[]; remove(id:string):T[]}
export interface RemoteEntryRepository<T> {list():Promise<T[]>; add(entry:T):Promise<void>; remove(id:string):Promise<void>}
export interface PermittedSignal {id:string;sourceReference:string;permissionReference:string;originalText:string;locale:Locale;country?:string;receivedAt:string}
export interface SignalSource {read(cursor?:string):Promise<{signals:PermittedSignal[];nextCursor?:string}>}
export interface EvidenceInterpreter {suggest(signals:readonly PermittedSignal[]):Promise<readonly {summary:string;evidenceIds:readonly string[];limitations:readonly string[]}[]>}
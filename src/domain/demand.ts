import type {Locale} from '../i18n/locales.ts';
export type Category = 'food'|'mobility'|'home'|'work';
export type Money = {amount:number;currency:string};
export type FictionalReport = {
 id:string; kind:'fictional'; city:string; country:string; category:Category; type:'product'|'service'; date:string;
 title:string; currency:string; evidence:{text:string;original:string;originalLocale:Locale;budget?:Money}[];
};
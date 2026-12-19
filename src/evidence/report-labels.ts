import {messages} from '../i18n/messages.ts';
import type {Locale} from '../i18n/locales.ts';
import {reportText} from './report-copy.ts';
import boundaries from './world-miller.json' with {type:'json'};
export function geographyLabels(locale:Locale,view:'examples'|'published'){
 const names=new Intl.DisplayNames(locale,{type:'region'});
 return {title:reportText(locale,'geography'),description:reportText(locale,'geoHint'),empty:reportText(locale,'geoEmpty'),
  all:messages(locale).all,list:reportText(locale,'geoList'),shown:reportText(locale,'geoShown'),notShown:reportText(locale,'geoNotShown'),
  count:reportText(locale,view==='examples'?'geoExampleCount':'geoFindingCount'),
  countries:Object.fromEntries(Object.keys(boundaries).filter(code=>/^[A-Z]{2}$/.test(code)).map(code=>[code,names.of(code)??code]))};
}

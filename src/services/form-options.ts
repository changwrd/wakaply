import {countries,currencies} from '@/domain/places';
import type {Locale} from '@/i18n/locales';
import {countryName} from '@/services/explore';

export type FieldOption={value:string;label:string};
export type LocalizedFieldOptions={country:FieldOption[];currency:FieldOption[]};

// Use the server's Intl snapshot for the first render and hydration. Browser ICU versions can name the same code differently.
export function localizedFieldOptions(locale:Locale):LocalizedFieldOptions {
 const names=new Intl.DisplayNames([locale],{type:'currency'});
 return {
  country:countries.map(value=>({value,label:countryName(locale,value)})).sort((a,b)=>a.label.localeCompare(b.label,locale)),
  currency:currencies.map(value=>({value,label:`${value} — ${names.of(value)}`})),
 };
}
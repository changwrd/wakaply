export function mfaDigits(value:string){
 return value.replace(/[٠-٩۰-۹０-９]/g,char=>String(char.charCodeAt(0)%16)).replace(/[^0-9]/g,'').slice(0,6);
}

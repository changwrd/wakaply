export function parseDecimal(input:string):number|null{
 const raw=input.trim().replace(/[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=0xff10?0xff10:c.charCodeAt(0)>=0x06f0?0x06f0:0x0660))).replace(/[\u066b\uff0e,]/g,'.');
 if(!/^\d+(?:\.\d+)?$/.test(raw))return null;
 const value=Number(raw);return Number.isFinite(value)?value:null;
}
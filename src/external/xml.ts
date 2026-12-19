import {SourceFailure} from './connector.ts';

type Element={key:string;attrs:Map<string,string>;children:Element[];text:string};
const names:Readonly<Record<string,string>>={
 'urn:oasis:names:specification:ubl:schema:xsd:ContractNotice-2':'cn',
 'urn:oasis:names:specification:ubl:schema:xsd:ContractAwardNotice-2':'can',
 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2':'cbc',
 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2':'cac',
 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2':'ext',
 'http://data.europa.eu/p27/eforms-ubl-extensions/1':'efext',
 'http://data.europa.eu/p27/eforms-ubl-extension-basic-components/1':'efbc',
 'http://data.europa.eu/p27/eforms-ubl-extension-aggregate-components/1':'efac'
};
// Small non-validating XML subset for the eForms projection. No entities are
// resolved, no external resources are loaded, and unsupported declarations
// fail closed. Only short ASCII leaf values and plain coded attributes are read.
export function xmlRoot(input:string){
 const fail=():never=>{throw new SourceFailure('malformed');};
 const token=/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?xml\s[^?]*\?>|<\/[A-Za-z_][\w.:-]*\s*>|<[A-Za-z_][\w.:-]*(?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?>|[^<]+/gy;
 const attrs=/([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
 const stack:{name:string;ns:Map<string,string>;element:Element}[]=[];
 let root:Element|undefined,offset=0,count=0;
 while(offset<input.length){
  const match=token.exec(input);if(!match)throw new SourceFailure('malformed');
  const value=match[0],start=offset;offset=token.lastIndex;
  const parent=stack.at(-1);
  if(value.startsWith('<!--'))continue;
  if(value.startsWith('<?')){if(start!==0)fail();continue;}
  if(value.startsWith('</')){if(stack.pop()?.name!==value.slice(2,-1).trim())fail();continue;}
  if(!value.startsWith('<')||value.startsWith('<![CDATA[')){
   if(!parent&&value.trim())fail();
   if(parent)parent.element.text=(parent.element.text+value.slice(0,129)).slice(0,129);
   continue;
  }
  if(++count>40000||stack.length>48||value.length>8192)fail();
  const name=/^<([A-Za-z_][\w.:-]*)/.exec(value)![1];
  const ns=new Map(parent?.ns),values=new Map<string,string>();
  for(const [,key,dq,sq] of value.slice(1+name.length).matchAll(attrs)){
   if(values.has(key))fail();
   const attr=dq??sq;values.set(key,attr);
   if(key==='xmlns')ns.set('',attr);
   else if(key.startsWith('xmlns:'))ns.set(key.slice(6),attr);
  }
  const [prefix,local]=name.includes(':')?name.split(':'):['',name];
  const element={key:`${names[ns.get(prefix)??'']??'unknown'}:${local}`,attrs:values,children:[],text:''};
  if(parent)parent.element.children.push(element);
  else{if(root)fail();root=element;}
  if(!value.endsWith('/>'))stack.push({name,ns,element});
 }
 if(stack.length||!root)throw new SourceFailure('malformed');
 return root;
}
export const children=(e:Element|undefined,key:string)=>e?.children.filter(n=>n.key===key)??[];
export function at(e:Element|undefined,...keys:string[]){
 for(const key of keys){const nodes=children(e,key);e=nodes.length===1?nodes[0]:undefined;}
 return e;
}
export function code(e:Element|undefined,pattern:RegExp){
 const value=e?.text.trim();
 return value&&!e?.children.length&&pattern.test(value)?value:null;
}

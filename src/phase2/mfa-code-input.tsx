'use client';
import {useId} from 'react';
import {mfaDigits} from './mfa-digits';
type Props={label:string;invalid?:boolean;describedBy?:string};
export function MfaCodeInput({label,invalid=false,describedBy}:Props){
 const id=useId();
 return <div className={`mfa-code${invalid?' invalid':''}`}>
  <label htmlFor={id}>{label}</label>
  <div className="mfa-code-field" dir="ltr">
   <span className="mfa-code-slots" aria-hidden="true">{Array.from({length:6},(_,index)=><i key={index}/>)}</span>
   <input id={id} name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
    pattern="[0-9]{6}" maxLength={6} required aria-invalid={invalid||undefined} aria-describedby={describedBy}
    onPaste={event=>{
     const digits=mfaDigits(event.clipboardData.getData('text'));if(digits.length!==6)return;
     event.preventDefault();event.currentTarget.value=digits;
    }}
    onInput={event=>{
     const input=event.currentTarget;const next=mfaDigits(input.value);
     if(input.value!==next)input.value=next;
    }}/>
  </div>
 </div>;
}

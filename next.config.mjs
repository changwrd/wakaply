import createNextIntlPlugin from 'next-intl/plugin';

export default createNextIntlPlugin('./src/i18n/request.ts')({
 devIndicators:false,
 // Verification and invitation URLs can contain secrets; leave ordinary POST status logs enabled.
 logging:{incomingRequests:{ignore:[/\/account\/(?:verify|invite)(?:[/?]|$)/,/\/auth\/callback(?:[/?]|$)/]}},
 async headers(){
  // Native POSTs need an Origin. strict-origin omits paths and queries, including auth tokens.
  return [
   {source:'/:path*',headers:[{key:'Referrer-Policy',value:'strict-origin'}]},
   // This endpoint only handles a GET and redirects; suppress its callback URL entirely.
   {source:'/auth/callback',headers:[{key:'Referrer-Policy',value:'no-referrer'}]},
  ];
 },
});
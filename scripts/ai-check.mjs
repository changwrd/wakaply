import {AiError,aiConfig} from '../src/ai/config.ts';

import {diagnosticMode,formatDiagnostic} from '../src/ai/diagnostics.ts';

try{
 const mode=diagnosticMode(process.argv.slice(2),process.env.NODE_ENV);
 if(!mode){
  console.error('Use --diagnostics only with --live and NODE_ENV=development.');
  throw new AiError('configuration');
 }
 const required=['FIREWORKS_API_KEY','FIREWORKS_MODEL','FIREWORKS_PRICING_MODEL','FIREWORKS_INPUT_USD_PER_MILLION','FIREWORKS_OUTPUT_USD_PER_MILLION'];
 if(mode.live||!required.every(key=>process.env[key])){
  try{process.loadEnvFile(new URL('../.env.local',import.meta.url));}
  catch(error){if(error?.code!=='ENOENT'){console.error('Cannot read .env.local from this account.');throw new AiError('configuration');}}
 }
 aiConfig(process.env,false);
 if(mode.live){
  const {checkFictionalFixture}=await import('../src/ai/service.ts');
  const result=await checkFictionalFixture(mode.diagnostics?event=>console.error(formatDiagnostic(event)):undefined);
  console.log(result.cached?'Fictional check validated from cache; no inference sent.':'Fictional inference validated and usage recorded.');
 }else{
  console.log(`Fireworks configuration is valid (AI ${process.env.WAKAPLY_AI_ENABLED==='on'?'enabled':'disabled'}). No network or inference performed.`);
 }
}catch(error){
 console.error(error instanceof AiError?error.message:'Wakaply AI check failed.');
 process.exitCode=1;
}

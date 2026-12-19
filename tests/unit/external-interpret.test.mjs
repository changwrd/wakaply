import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpvInfo} from '../../src/external/cpv.ts';
import {decodeExternalInterpretation,externalAiSetup,externalOutcomeClass,validateExternalInterpretation} from '../../src/external/interpretation.ts';
import {deepSeekFlash1214} from '../../src/ai/fireworks.ts';

const snapshot={source:'ted',publication:'123457-2026',observation:{kind:'result',outcome:'unclear',reason:'no-rece',cpv:'42513000',country:'FRA',
 published:'2026-12-18',lot:'',region:null,deadline:null,budgetAvailable:false,procedureKnown:false,revisionKnown:false,language:null},
 candidates:[{index:0,publication:'123459-2026',kind:'result',outcome:'unclear',reason:'no-rece',cpv:'42513000',country:'FRA',published:'2026-12-18'}]};
const valid={theme:'goods',outcomeClass:'reported_no_submissions',relationship:'possibly_related',relatedIndices:[0],limitations:['budget_not_available'],abstained:false};
test('CPV divisions translate to authoritative titles and bounded themes',()=>{
 assert.deepEqual(cpvInfo('42513000'),{code:'42513000',division:'42',title:'Industrial machinery',theme:'goods'});
 assert.equal(cpvInfo('45000000').theme,'construction');
 assert.equal(cpvInfo('99999999').theme,'unclear');
 assert.equal(cpvInfo(null),null);
 assert.equal(externalOutcomeClass('request'),'open_request');
 assert.equal(externalOutcomeClass('unclear'),'unknown');
});
test('interpretation validation enforces CPV theme, outcome class, candidate bounds and deterministic limitations',()=>{
 const result=validateExternalInterpretation(valid,snapshot);
 assert.ok(result);
 assert.equal(result.theme,'goods');
 assert.ok(result.limitations.includes('lot_relationship_unknown'));
 assert.ok(result.limitations.includes('budget_not_available'));
 assert.equal(validateExternalInterpretation({...valid,theme:'services'},snapshot),null);
 assert.equal(validateExternalInterpretation({...valid,outcomeClass:'open_request'},snapshot),null);
 assert.equal(validateExternalInterpretation({...valid,relatedIndices:[1]},snapshot),null);
 assert.equal(validateExternalInterpretation({...valid,relationship:'standalone',relatedIndices:[0]},snapshot),null);
 assert.equal(validateExternalInterpretation({...valid,abstained:true},snapshot),null);
 assert.equal(validateExternalInterpretation({...valid,relationship:'possibly_related',relatedIndices:[]},snapshot),null);
});
test('structured provider output is decoded strictly and malformed output is rejected',()=>{
 const choice=content=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}]});
 assert.deepEqual(decodeExternalInterpretation(choice(valid).choices,snapshot).result?.theme,'goods');
 assert.equal(decodeExternalInterpretation([{finish_reason:'length',message:{content:JSON.stringify(valid)}}],snapshot).stage,'finish_length');
 assert.equal(decodeExternalInterpretation([{finish_reason:'stop',message:{content:'not-json'}}],snapshot).stage,'invalid_json');
 assert.equal(decodeExternalInterpretation([{finish_reason:'stop',message:{content:JSON.stringify({...valid,extra:1})}}],snapshot).stage,'schema_or_semantic_validation_failure');
});
test('external AI setup requires both explicit switches and the approved DeepSeek profile',()=>{
 const base={FIREWORKS_API_KEY:'fixture',FIREWORKS_MODEL:deepSeekFlash1214,FIREWORKS_PRICING_MODEL:deepSeekFlash1214,
  FIREWORKS_INPUT_USD_PER_MILLION:'0.15',FIREWORKS_OUTPUT_USD_PER_MILLION:'0.6',FIREWORKS_MAX_INPUT_TOKENS:'256',FIREWORKS_MAX_OUTPUT_TOKENS:'32',
  FIREWORKS_TIMEOUT_MS:'8000',WAKAPLY_AI_CAP_USD:'0.25',WAKAPLY_AI_ENABLED:'on',WAKAPLY_EXTERNAL_AI_ENABLED:'on'};
 assert.equal(externalAiSetup({...base,WAKAPLY_EXTERNAL_AI_ENABLED:'off'}).status,'disabled');
 const setup=externalAiSetup(base);
 assert.equal(setup.status,'ready');
 assert.match(setup.maximum,/^0\.\d+$/);
 assert.match(setup.quote,/^[a-f0-9]{64}$/);
});

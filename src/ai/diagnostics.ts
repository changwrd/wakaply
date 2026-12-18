import {z} from 'zod';

export const tokenCount=z.number().int().min(0).max(2_147_483_647);
export const knownFinishReason=z.enum(['stop','length','tool_calls','function_call','content_filter','error']);
export const diagnosticSchema=z.object({
 outcome:z.enum(['validated','response_decoding_failure','response_size_exceeded','unexpected_choices','non_stop_finish',
  'missing_content','empty_content','invalid_json','schema_validation_failure','category_mismatch','timeout','authentication','provider_failure']),
 finishReason:knownFinishReason.or(z.enum(['missing','unknown'])).optional(),
 usage:z.enum(['valid','unavailable','invalid','over_limit']),
 inputTokens:tokenCount.optional(),
 outputTokens:tokenCount.optional(),
});
export type InferenceDiagnostic=z.infer<typeof diagnosticSchema>;
export type DiagnosticSink=(diagnostic:InferenceDiagnostic)=>void;

export function formatDiagnostic(value:unknown):string{
 // Strip unexpected properties and refuse unknown labels; never serialize arbitrary provider fields.
 const result=diagnosticSchema.safeParse(value);
 return result.success?`Wakaply AI diagnostic: ${JSON.stringify(result.data)}`:'Wakaply AI diagnostic: unavailable';
}

export function diagnosticMode(args:string[],nodeEnv:string|undefined){
 const live=args.includes('--live'),diagnostics=args.includes('--diagnostics');
 if(new Set(args).size!==args.length||args.some(flag=>flag!=='--live'&&flag!=='--diagnostics')
  ||(diagnostics&&(!live||nodeEnv!=='development')))return null;
 return {live,diagnostics};
}

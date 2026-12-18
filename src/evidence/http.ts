import {publicEvidenceEnabled,publicEvidenceFeed} from './data.ts';
import {publicFindingSchema} from './model.ts';

const responseHeaders={
 'Cache-Control':'private, no-store, max-age=0',
 'X-Content-Type-Options':'nosniff',
 'X-Robots-Tag':'noindex'
};

// The public evidence boundary deliberately accepts no request input. There is
// no lookup, filter, pagination or diagnostic path that can probe a suppressed cell.
export async function evidenceFindingsResponse(load=publicEvidenceFeed,enabled=publicEvidenceEnabled){
 const findings=(enabled()?await load().catch(()=>[]):[])
  .map(row=>publicFindingSchema.safeParse(row))
  .filter(result=>result.success)
  .map(result=>result.data);
 return Response.json({findings},{headers:responseHeaders});
}

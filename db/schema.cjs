// Drizzle's table catalog used by the PostgreSQL adapter. Versioned SQL owns policies, checks and grants.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node loads this SQL catalog synchronously outside the Next bundle.
const {pgSchema,uuid,text,timestamp,date,numeric,boolean,jsonb,integer,primaryKey,unique}=require('drizzle-orm/pg-core');
const schema=pgSchema('wakaply');
const id=()=>uuid('id').primaryKey().defaultRandom();
const created=()=>timestamp('created_at',{withTimezone:true}).notNull().defaultNow();
const updated=()=>timestamp('updated_at',{withTimezone:true}).notNull().defaultNow();
const amount=(name)=>numeric(name,{precision:15,scale:4});
const role=schema.enum('member_role',['owner','manager','contributor','viewer']);
const status=schema.enum('signal_status',['draft','pending_review','published','rejected','fulfilled','withdrawn']);
const visibility=schema.enum('visibility',['private','organization','public']);
const profiles=schema.table('profiles',{id:uuid('id').primaryKey(),email:text('email').notNull(),displayName:text('display_name').notNull().default(''),locale:text('locale').notNull().default('en'),platformAdmin:boolean('platform_admin').notNull().default(false),createdAt:created(),updatedAt:updated()});
const organizations=schema.table('organizations',{id:id(),name:text('name').notNull(),description:text('description').notNull().default(''),createdBy:uuid('created_by').notNull().references(()=>profiles.id),createdAt:created(),updatedAt:updated()});
const org=()=>uuid('organization_id').references(()=>organizations.id);
const user=()=>uuid('user_id').notNull().references(()=>profiles.id);
const members=schema.table('organization_members',{organizationId:org().notNull(),userId:user(),role:role('role').notNull(),createdAt:created()},t=>[primaryKey({columns:[t.organizationId,t.userId]})]);
const invitations=schema.table('invitations',{id:id(),organizationId:org().notNull(),email:text('email').notNull(),role:role('role').notNull(),tokenHash:text('token_hash').notNull(),invitedBy:uuid('invited_by').notNull().references(()=>profiles.id),createdAt:created(),expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),acceptedAt:timestamp('accepted_at',{withTimezone:true}),acceptedBy:uuid('accepted_by').references(()=>profiles.id)});
const dataSources=schema.table('data_sources',{id:id(),code:text('code').notNull(),kind:text('kind').notNull(),createdAt:created()});
const demandSignals=schema.table('demand_signals',{id:id(),contributorId:uuid('contributor_id').notNull().references(()=>profiles.id),organizationId:org(),sourceId:uuid('source_id').notNull().references(()=>dataSources.id),clientKey:uuid('client_key').notNull(),description:text('description').notNull(),kind:text('kind').notNull(),category:text('category').notNull(),country:text('country').notNull(),location:text('location').notNull(),quantity:amount('quantity'),budget:amount('budget'),currency:text('currency').notNull(),budgetUnit:text('budget_unit').notNull(),urgency:text('urgency').notNull(),originalLanguage:text('original_language').notNull(),visibility:visibility('visibility').notNull().default('private'),status:status('status').notNull().default('draft'),processingConsent:boolean('processing_consent').notNull().default(false),sharingConsent:boolean('sharing_consent').notNull().default(false),publishedAt:timestamp('published_at',{withTimezone:true}),createdAt:created(),updatedAt:updated()},t=>[unique('demand_signals_contributor_id_client_key_key').on(t.contributorId,t.clientKey)]);
const signal=()=>uuid('signal_id').references(()=>demandSignals.id);
const missedSales=schema.table('missed_sales',{id:id(),signalId:signal().notNull().unique('missed_sales_signal_id_key'),organizationId:org().notNull(),reason:text('reason').notNull(),saleDate:date('sale_date').notNull(),anonymizedAnalysis:boolean('anonymized_analysis').notNull().default(false),createdAt:created(),updatedAt:updated(),deletedAt:timestamp('deleted_at',{withTimezone:true}),insightRevision:uuid('insight_revision').notNull().defaultRandom(),
 externalAiAt:timestamp('external_ai_at',{withTimezone:true}),externalPurpose:text('external_purpose'),externalFeature:text('external_feature')});
const actor=()=>uuid('actor_id').references(()=>profiles.id);
const consentEvents=schema.table('consent_events',{id:id(),signalId:signal().notNull(),actorId:actor().notNull(),purpose:text('purpose').notNull(),granted:boolean('granted').notNull(),createdAt:created()});
const moderationCases=schema.table('moderation_cases',{id:id(),signalId:signal().notNull(),state:text('state').notNull(),kind:text('kind').notNull().default('submission'),reason:text('reason'),reviewerId:uuid('reviewer_id').references(()=>profiles.id),createdAt:created(),resolvedAt:timestamp('resolved_at',{withTimezone:true})});
const auditLogs=schema.table('audit_logs',{id:id(),actorId:actor(),event:text('event').notNull(),subjectId:uuid('subject_id'),meta:jsonb('meta').notNull().default({}),createdAt:created()});
const savedReports=schema.table('saved_reports',{userId:user(),reportKey:text('report_key').notNull(),createdAt:created()},t=>[primaryKey({columns:[t.userId,t.reportKey]})]);
const processingJobs=schema.table('processing_jobs',{id:id(),signalId:signal(),kind:text('kind').notNull(),state:text('state').notNull().default('queued'),createdAt:created(),availableAt:timestamp('available_at',{withTimezone:true}).notNull().defaultNow()});
const money=name=>numeric(name,{precision:24,scale:12});
const aiBudget=schema.table('ai_budget',{singleton:boolean('singleton').primaryKey().default(true),committedUsd:money('committed_usd').notNull().default('0'),halted:boolean('halted').notNull().default(false)});
const aiUsage=schema.table('ai_usage',{id:id(),organizationId:uuid('organization_id').references(()=>organizations.id),saleId:uuid('sale_id').references(()=>missedSales.id),actorId:uuid('actor_id').references(()=>profiles.id),
 model:text('model').notNull(),promptVersion:text('prompt_version').notNull(),category:text('category').notNull(),
 inputLimit:integer('input_limit').notNull(),outputLimit:integer('output_limit').notNull(),
 inputRate:numeric('input_rate',{precision:10,scale:6}).notNull(),outputRate:numeric('output_rate',{precision:10,scale:6}).notNull(),
 reservedUsd:money('reserved_usd').notNull(),inputTokens:integer('input_tokens'),outputTokens:integer('output_tokens'),estimatedUsd:money('estimated_usd'),
 state:text('state').notNull().default('pending'),matchResult:jsonb('match_result'),createdAt:created(),finishedAt:timestamp('finished_at',{withTimezone:true})});
module.exports={profiles,organizations,members,invitations,dataSources,demandSignals,missedSales,consentEvents,moderationCases,auditLogs,savedReports,processingJobs,aiBudget,aiUsage};

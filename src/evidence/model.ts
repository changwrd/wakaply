import {z} from 'zod';

export const evidenceTopics=['food-storage','food-container','food-delivery','transport-equipment','local-transport','home-repair','household-supplies','work-equipment','skills-training','general-supplies'] as const;
export const evidenceStates=['pending','approved','rejected','requires_changes','withdrawn','suspended','superseded','expired'] as const;
export const evidenceReasons=['verified','privacy','duplicate','classification','incomplete','policy'] as const;
export const eligibilityCodes=['eligible','scope','internal','blocked','geography','privacy','classification','withdrawn','expired'] as const;
export type Topic=typeof evidenceTopics[number];
export type EvidenceState=typeof evidenceStates[number];
export type EvidenceReason=typeof evidenceReasons[number];
export type Eligibility=typeof eligibilityCodes[number];
export const publicFindingSchema=z.strictObject({
 id:z.string().uuid(),
 topic:z.enum(evidenceTopics),
 country:z.string().regex(/^[A-Z]{2}$/),
 windowStart:z.iso.date(),
 windowEnd:z.iso.date(),
 coverage:z.enum(['5-9','10-19','20+']),
 reviewedOn:z.iso.date(),
 source:z.literal('first_party'),
 calculation:z.string().regex(/^[a-z0-9-]{1,60}$/),
 limitation:z.string().min(1).max(200),
 budget:z.strictObject({
  currency:z.string().regex(/^[A-Z]{3}$/),
  basis:z.enum(['total','unit','hour','day']),
  bandLow:z.number().int().nonnegative(),
  bandHigh:z.number().int().positive()
 }).nullable()
});
export type PublicFinding=z.infer<typeof publicFindingSchema>;
export type OwnerEvidence={eligibility:Eligibility;country:string|null;topics:Topic[];history:{topic:Topic;state:EvidenceState;reason:EvidenceReason|null;at:string}[]};
export type AdminEvidence={enabled:boolean;
 queue:{caseId:string;revision:string;topic:Topic;country:string;period:string;state:EvidenceState;reason:EvidenceReason|null;eligibility:Eligibility;budgetPresent:boolean;quantityPresent:boolean;self:boolean;blocked:boolean;
 history:{revision:string;topic:Topic;state:EvidenceState;reason:EvidenceReason|null;at:string}[]}[];
 groups:{topic:Topic;country:string;period:string;records:number;contributors:number;ready:boolean;statistics:{missingBudget:number;budgets:{currency:string;basis:'total'|'unit'|'hour'|'day';observations:number;median:string}[]}}[];
 published:{id:string;topic:Topic;country:string;period:string;state:'published'|'suspended';visible:boolean}[];
 audit:{event:string;at:string;reason:EvidenceReason|null;state:EvidenceState|null}[]};

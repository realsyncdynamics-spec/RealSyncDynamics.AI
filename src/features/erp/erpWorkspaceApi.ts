/** Development-only, not mounted. Requires reviewed and approved additive ERP schema. */
import { getSupabase } from '../../lib/supabase';
import {
  assertScopedRows, canDraft, canWrite, customerStatus, ERP_LIST_LIMIT, integer, optionalText,
  parseRole, projectStatus, requireId, requiredText, scopeMatches, validDate, validErpId,
  type ErpScope, type Workspace, type Customer, type Project, type TeamMember, type TimeEntry,
  type InvoiceDraft, type DraftLine, type TeamCost,
} from './erpWorkspaceModel';
type DbError={code?:string|null}|null;
function check(error:DbError){if(error)throw new Error(error.code==='PGRST205'||error.code==='42P01'||error.code==='42883'?'ERP-Datenmodell noch nicht freigegeben.':'ERP-Zugriff fehlgeschlagen.');}
const CUSTOMER='id,tenant_id,name,email,phone,billing_address,status';
const PROJECT='id,tenant_id,customer_id,name,status,budget_cents,hourly_rate_cents';
const TEAM='id,tenant_id,name,weekly_minutes,active';
const TIME='id,tenant_id,project_id,team_member_id,work_date,minutes,description,reserved_draft_id';
const DRAFT='id,tenant_id,project_id,customer_id,created_at,service_from,service_to,net_cents,state';
const LINE='id,tenant_id,draft_id,time_entry_id,description,minutes,hourly_rate_cents,line_net_cents';

// Backend RLS and grants remain authoritative. No auth, service role, pricing or tenant policy changed.
export async function resolveErpScope(tenantId:string):Promise<ErpScope>{
  requireId(tenantId);const sb=getSupabase();const {data,error}=await sb.auth.getUser();
  const userId=data.user?.id;
  if(error||!validErpId(userId))throw new Error('Anmeldung erforderlich.');const {data:member,error:memberError}=await sb.from('memberships').select('tenant_id,role').eq('tenant_id',tenantId).eq('user_id',userId).maybeSingle();
  const role=parseRole(member?.role);
  if(memberError||member?.tenant_id!==tenantId||!role)throw new Error('Mandantenzugriff nicht bestätigt.');
  return {tenantId,userId,role};
}
async function verify(scope:ErpScope,kind:'read'|'write'|'finance'='read'){
  const current=await resolveErpScope(scope.tenantId);if(!scopeMatches(scope,current))throw new Error('Sitzung oder Berechtigung hat sich geändert.');
  if(kind==='write'&&!canWrite(current.role))throw new Error('Schreibzugriff nicht erlaubt.');
  if(kind==='finance'&&!canDraft(current.role))throw new Error('Finanzzugriff nicht erlaubt.');
  return getSupabase();
}
export async function loadErpWorkspace(scope:ErpScope):Promise<Workspace>{
  const sb=await verify(scope);const cap=ERP_LIST_LIMIT+1;
  const [customers,projects,team,times,drafts,costs]=await Promise.all([
    sb.from('erp_customers').select(CUSTOMER).eq('tenant_id',scope.tenantId).order('name').order('id').limit(cap),
    sb.from('erp_projects').select(PROJECT).eq('tenant_id',scope.tenantId).order('name').order('id').limit(cap),
    sb.from('erp_team_members').select(TEAM).eq('tenant_id',scope.tenantId).order('name').order('id').limit(cap),
    sb.from('erp_time_entries').select(TIME).eq('tenant_id',scope.tenantId).order('work_date',{ascending:false}).order('id').limit(cap),
    canDraft(scope.role)?sb.from('erp_invoice_drafts').select(DRAFT).eq('tenant_id',scope.tenantId).order('created_at',{ascending:false}).order('id').limit(cap):Promise.resolve(null),
    canDraft(scope.role)?sb.from('erp_team_costs').select('tenant_id,team_member_id,cost_per_hour_cents').eq('tenant_id',scope.tenantId).order('team_member_id').limit(cap):Promise.resolve(null),
  ]);
  for(const response of [customers,projects,team,times,drafts,costs])if(response)check(response.error);
  await verify(scope);
  const cs=assertScopedRows((customers.data??[]) as Customer[],scope),ps=assertScopedRows((projects.data??[]) as Project[],scope),ts=assertScopedRows((team.data??[]) as TeamMember[],scope),es=assertScopedRows((times.data??[]) as TimeEntry[],scope),ds=drafts?assertScopedRows((drafts.data??[]) as InvoiceDraft[],scope):null;
  const costRows=costs?assertScopedRows((costs.data??[]) as TeamCost[],scope):null;
  return {scope,customers:cs.slice(0,ERP_LIST_LIMIT),projects:ps.slice(0,ERP_LIST_LIMIT),team:ts.slice(0,ERP_LIST_LIMIT),times:es.slice(0,ERP_LIST_LIMIT),drafts:ds?.slice(0,ERP_LIST_LIMIT)??null,costs:costRows?.slice(0,ERP_LIST_LIMIT)??null,limited:[cs,ps,ts,es,ds??[],costRows??[]].some(r=>r.length>ERP_LIST_LIMIT)};
}
export async function saveCustomer(scope:ErpScope,input:{id?:string;name:string;email:string;phone:string;address:string;status:string}):Promise<void>{
  const sb=await verify(scope,'write');const patch={name:requiredText(input.name,200),email:optionalText(input.email,254),phone:optionalText(input.phone,80),billing_address:optionalText(input.address,2000),status:customerStatus(input.status)};
  const result=input.id?await sb.from('erp_customers').update(patch).eq('tenant_id',scope.tenantId).eq('id',requireId(input.id)).select('id').single():await sb.from('erp_customers').insert({tenant_id:scope.tenantId,...patch}).select('id').single();check(result.error);if(!result.data)throw new Error('Speicherung nicht bestätigt.');
}
export async function saveProject(scope:ErpScope,input:{id?:string;customerId:string;name:string;status:string;budgetCents:number;rateCents:number}):Promise<void>{
  const sb=await verify(scope,'write');const patch={name:requiredText(input.name,200),status:projectStatus(input.status),budget_cents:integer(input.budgetCents,0,1e12),hourly_rate_cents:integer(input.rateCents,0,1e7)};
  const result=input.id?await sb.from('erp_projects').update(patch).eq('tenant_id',scope.tenantId).eq('id',requireId(input.id)).select('id').single():await sb.from('erp_projects').insert({tenant_id:scope.tenantId,customer_id:requireId(input.customerId),...patch}).select('id').single();check(result.error);if(!result.data)throw new Error('Speicherung nicht bestätigt.');
}
export async function saveTeam(scope:ErpScope,input:{id?:string;name:string;weeklyMinutes:number;active:boolean}):Promise<void>{
  const sb=await verify(scope,'write');const patch={name:requiredText(input.name,200),weekly_minutes:integer(input.weeklyMinutes,0,10080),active:input.active};
  const result=input.id?await sb.from('erp_team_members').update(patch).eq('tenant_id',scope.tenantId).eq('id',requireId(input.id)).select('id').single():await sb.from('erp_team_members').insert({tenant_id:scope.tenantId,...patch}).select('id').single();check(result.error);if(!result.data)throw new Error('Speicherung nicht bestätigt.');
}
export async function saveTime(scope:ErpScope,input:{id?:string;projectId:string;teamMemberId:string;date:string;minutes:number;description:string}):Promise<void>{
  const sb=await verify(scope,'write');const patch={work_date:validDate(input.date),minutes:integer(input.minutes,1,1440),description:requiredText(input.description,2000)};
  const result=input.id?await sb.from('erp_time_entries').update(patch).eq('tenant_id',scope.tenantId).eq('id',requireId(input.id)).is('reserved_draft_id',null).select('id').single():await sb.from('erp_time_entries').insert({tenant_id:scope.tenantId,project_id:requireId(input.projectId),team_member_id:requireId(input.teamMemberId),...patch}).select('id').single();check(result.error);if(!result.data)throw new Error('Zeitbuchung nicht bestätigt oder bereits reserviert.');
}
export async function createInvoiceDraft(scope:ErpScope,projectId:string,requestId:string):Promise<string>{
  const sb=await verify(scope,'finance');const {data:project,error:lookupError}=await sb.from('erp_projects').select('id').eq('tenant_id',scope.tenantId).eq('id',requireId(projectId)).maybeSingle();if(lookupError||!project)throw new Error('Projektzugriff nicht bestätigt.');
  const {data,error}=await sb.rpc('erp_create_invoice_draft',{p_project_id:projectId,p_request_id:requireId(requestId)});check(error);if(!validErpId(data))throw new Error('Entwurfs-ID nicht bestätigt.');return data;
}
export async function loadDraftLines(scope:ErpScope,draftId:string):Promise<DraftLine[]>{
  const sb=await verify(scope,'finance');const {data,error}=await sb.from('erp_invoice_draft_lines').select(LINE).eq('tenant_id',scope.tenantId).eq('draft_id',requireId(draftId)).order('id').limit(1000);check(error);await verify(scope,'finance');return assertScopedRows((data??[]) as DraftLine[],scope);
}

/** Only owner/admin may update person-cost assumptions; not payroll. */
export async function saveTeamCost(scope:ErpScope,teamMemberId:string,costPerHourCents:number):Promise<void>{
  const sb=await verify(scope,'finance');
  const id=requireId(teamMemberId);
  const existing=await sb.from('erp_team_costs').select('team_member_id').eq('tenant_id',scope.tenantId).eq('team_member_id',id).maybeSingle();
  check(existing.error);
  const value=integer(costPerHourCents,0,10000000);
  const result=existing.data?await sb.from('erp_team_costs').update({cost_per_hour_cents:value}).eq('tenant_id',scope.tenantId).eq('team_member_id',id).select('team_member_id').single():await sb.from('erp_team_costs').insert({tenant_id:scope.tenantId,team_member_id:id,cost_per_hour_cents:value}).select('team_member_id').single();
  check(result.error);if(!result.data)throw new Error('Kostensatz nicht bestätigt.');
}

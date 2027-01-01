/** Domain and UI contracts for the native ERP workspace. No external API or mock data. */
export const ERP_ROLES = ['owner','admin','dpo','editor','viewer_auditor'] as const;
export type ErpRole = typeof ERP_ROLES[number];
export type ErpScope = { tenantId: string; userId: string; role: ErpRole };
export type Customer = {id:string;tenant_id:string;name:string;email:string|null;phone:string|null;billing_address:string|null;status:'lead'|'customer'|'archived'};
export type Project = {id:string;tenant_id:string;customer_id:string;name:string;status:'quote'|'active'|'done'|'archived';budget_cents:number;hourly_rate_cents:number};
export type TeamMember = {id:string;tenant_id:string;name:string;weekly_minutes:number;active:boolean};
export type TimeEntry = {id:string;tenant_id:string;project_id:string;team_member_id:string;work_date:string;minutes:number;description:string;reserved_draft_id:string|null};
export type InvoiceDraft = {id:string;tenant_id:string;project_id:string;customer_id:string;created_at:string;service_from:string;service_to:string;net_cents:number;state:'draft'};
export type DraftLine = {id:string;tenant_id:string;draft_id:string;time_entry_id:string;description:string;minutes:number;hourly_rate_cents:number;line_net_cents:number};
export type TeamCost = {tenant_id:string;team_member_id:string;cost_per_hour_cents:number};
export type Workspace = {scope:ErpScope;customers:Customer[];projects:Project[];team:TeamMember[];times:TimeEntry[];drafts:InvoiceDraft[]|null;costs?:TeamCost[]|null;limited:boolean};
export const ERP_LIST_LIMIT=200;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validErpId(v:unknown):v is string{return typeof v==='string'&&uuid.test(v);}
export function parseRole(v:unknown):ErpRole|null{return ERP_ROLES.find(r=>r===v)??null;}
export function canWrite(role:ErpRole|null):boolean{return role==='owner'||role==='admin'||role==='dpo'||role==='editor';}
export function canDraft(role:ErpRole|null):boolean{return role==='owner'||role==='admin';}
export function scopeMatches(a:ErpScope|null|undefined,b:ErpScope|null|undefined):boolean{return !!a&&!!b&&a.tenantId===b.tenantId&&a.userId===b.userId&&a.role===b.role;}
export function requireId(v:unknown):string{if(!validErpId(v))throw new Error('Ungültige Referenz');return v;}
export function integer(v:number,min:number,max:number):number{if(!Number.isSafeInteger(v)||v<min||v>max)throw new Error('Ungültige Zahl');return v;}
export function requiredText(v:string,max:number):string{const s=v.trim();if(s.length<1||s.length>max)throw new Error('Bitte gültigen Text eingeben');return s;}
export function optionalText(v:string|null|undefined,max:number):string|null{const s=v?.trim()||null;if(s&&s.length>max)throw new Error('Text zu lang');return s;}
export function parseEuroCents(raw:string,max=1_000_000_000_000):number {
  const match=raw.trim().match(/^(\d+)(?:[,.](\d{1,2}))?$/);
  if(!match)throw new Error('Bitte Euro-Betrag mit höchstens zwei Nachkommastellen eingeben');
  const value=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
  return integer(value,0,max);
}
export function formatEuro(cents:number):string{return new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents/100);}
export function centsInput(cents:number):string{return (cents/100).toFixed(2).replace('.',',');}
export function parseMinutes(raw:string,max=1440,min=1):number{if(!/^\d+$/.test(raw.trim()))throw new Error('Bitte ganze Minuten eingeben');return integer(Number(raw),min,max);}
export function validDate(raw:string):string{if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))throw new Error('Ungültiges Datum');const d=new Date(`${raw}T00:00:00Z`);if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==raw)throw new Error('Ungültiges Datum');return raw;}
export function customerStatus(v:string):Customer['status']{if(v==='lead'||v==='customer'||v==='archived')return v;throw new Error('Ungültiger Kundenstatus');}
export function projectStatus(v:string):Project['status']{if(v==='quote'||v==='active'||v==='done'||v==='archived')return v;throw new Error('Ungültiger Projektstatus');}
export function assertScopedRows<T extends {tenant_id:string}>(rows:T[],scope:ErpScope):T[]{if(rows.some(r=>r.tenant_id!==scope.tenantId))throw new Error('Mandantenkontext nicht bestätigt');return rows;}
/** Local UI preview only; authoritative net cents are calculated by the database RPC. */
export function lineNetCents(minutes:number,rateCents:number):number{return Math.floor((integer(minutes,1,1440)*integer(rateCents,0,10_000_000)+30)/60);}
export function unreservedTimes(w:Workspace,projectId:string):TimeEntry[]{return w.times.filter(t=>t.tenant_id===w.scope.tenantId&&t.project_id===projectId&&!t.reserved_draft_id);}
export class DraftRequestBook {
  private requests=new Map<string,string>();
  private readonly createId:()=>string;
  constructor(createId:()=>string){this.createId=createId;}
  get(scope:ErpScope,projectId:string):string{const key=`${scope.tenantId}:${scope.userId}:${requireId(projectId)}`;const existing=this.requests.get(key);if(existing)return existing;const id=requireId(this.createId());this.requests.set(key,id);return id;}
  complete(scope:ErpScope,projectId:string):void{this.requests.delete(`${scope.tenantId}:${scope.userId}:${projectId}`);}
  reset():void{this.requests.clear();}
}

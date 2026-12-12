import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const ok=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,'content-type':'application/json'}});
const err=(s:number,c:string,m:string)=>ok({ok:false,error:{code:c,message:m}},s);
// Wertebereich gespiegelt aus src/config/sectors.ts, VALID_SECTORS in
// save-company-profile und company_profiles_sector_check. Diese Function ist die
// vierte Ebene desselben Vertrags; ohne die neuen Typen wies sie sie mit
// INVALID_SECTOR ab, obwohl Datenbank und save-company-profile sie akzeptieren.
// Geprueft von test/edge/onboarding-setup-functions.test.ts.
const sectors=new Set(['small_business','retail','furniture_retail','manufacturing','services','agency','industrial','saas','healthcare','public_sector','generic']);
function domainOf(raw:string|null){if(!raw)return null;try{return new URL(raw.includes('://')?raw:`https://${raw}`).hostname.toLowerCase().replace(/^www\./,'')}catch{return null}}
// Schreibt nach tenants.industry. JEDER Wert hier muss in
// TENANT_INDUSTRY_OPTIONS (src/lib/policy-packs/recommend.ts) vorkommen, sonst
// laeuft der Branchen-Vergleich in recommendPacks (pack.industry === industry,
// W_INDUSTRY = 40 Punkte) ins Leere und die Branchen-Empfehlung greift nie.
//
// Drei Bestandswerte taten genau das: 'software' und 'professional-services'
// gibt es dort nicht, 'healthcare' heisst dort 'health'. Korrigiert auf 'saas',
// 'other' und 'health'. Gemessen am 2026-08-31 gegen die Live-Datenbank: von
// fuenf Mandanten tragen vier NULL und einer 'generic' — keine einzige Zeile
// fuehrt einen der drei alten Werte, die Korrektur schreibt also keine
// bestehende Branche um. 'software' kommt auch sonst nirgends im Code vor.
//
// Fertigung und Industrie auf 'manufacturing': existiert dort und loest eine
// Pack-Empfehlung aus. Handel, Moebelhaus, Dienstleister, Kleinunternehmen und
// Agentur auf 'other' — dafuer gibt es keinen passenden Pack-Branchenwert, und
// ein erfundener waere schlechter als ein ehrliches 'other'.
function industryOf(s:string){return ({saas:'saas',agency:'other',healthcare:'health',public_sector:'public-sector',generic:'other',small_business:'other',retail:'other',furniture_retail:'other',manufacturing:'manufacturing',services:'other',industrial:'manufacturing'} as Record<string,string>)[s]??'other'}
function persona(s:string,c:string){const r=({saas:'Produkt, Vertrieb, Support und Operations',agency:'Kundenkommunikation, Projekte, Vertrieb und Delivery',healthcare:'administrative Prozesse; keine Diagnose oder individuelle medizinische Beratung',public_sector:'Verwaltungs- und Organisationsprozesse; rechtswirksame Entscheidungen bleiben beim Menschen',generic:'Geschäftsprozesse und Kundenkommunikation',small_business:'Geschäftsprozesse und Kundenkommunikation',retail:'Verkauf, Warenwirtschaft und Kundenkommunikation',furniture_retail:'Verkauf, Produktdaten und Kundenkommunikation',manufacturing:'Produktions-, Lieferanten- und Qualitätsprozesse',services:'Kundenkommunikation, Projekte und Verwaltung',industrial:'Produktions-, Anlagen- und Lieferantenprozesse'} as Record<string,string>)[s];return `Du bist der digitale Unternehmensassistent von ${c}. Du unterstützt ${r}. Arbeite nachvollziehbar, datensparsam und eskaliere risikoreiche Entscheidungen an Menschen.`}
async function one(admin:any,table:string,match:Record<string,unknown>,values:Record<string,unknown>){let q=admin.from(table).select('*').limit(1);for(const [k,v] of Object.entries(match))q=q.eq(k,v);const {data,error}=await q.maybeSingle();if(error)throw error;if(data){const {data:u,error:e}=await admin.from(table).update(values).eq('id',data.id).select('*').single();if(e)throw e;return {row:u,created:false}}const {data:i,error:e}=await admin.from(table).insert({...match,...values}).select('*').single();if(e)throw e;return {row:i,created:true}}
Deno.serve(async req=>{if(req.method==='OPTIONS')return new Response('ok',{headers:cors});if(req.method!=='POST')return err(405,'METHOD_NOT_ALLOWED','method not allowed');const h=req.headers.get('Authorization');if(!h?.startsWith('Bearer '))return err(401,'UNAUTHORIZED','Authorization header required');let body:any;try{body=await req.json()}catch{return err(400,'BAD_REQUEST','invalid json')}if(!sectors.has(body?.sector))return err(400,'INVALID_SECTOR','Invalid sector value');const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!key)return err(500,'INTERNAL','Supabase configuration missing');const admin=createClient(url,key,{auth:{persistSession:false}});const {data:{user},error:ae}=await admin.auth.getUser(h.replace(/^Bearer\s+/i,''));if(ae||!user)return err(401,'UNAUTHORIZED','Invalid token');try{let tenantId=body.tenantId??null;if(tenantId){const {data:m}=await admin.from('memberships').select('id').eq('tenant_id',tenantId).eq('user_id',user.id).maybeSingle();if(!m)return err(403,'FORBIDDEN','not a member of this tenant')}else{const {data:ms,error:e}=await admin.from('memberships').select('tenant_id').eq('user_id',user.id).limit(2);if(e)throw e;if(!ms?.length)return err(400,'TENANT_NOT_FOUND','No tenant found for this user');if(ms.length>1)return err(400,'TENANT_AMBIGUOUS','Multiple tenants — tenantId required');tenantId=ms[0].tenant_id}
const a=body.answers&&typeof body.answers==='object'&&!Array.isArray(body.answers)?body.answers:{};const company=String(a.companyName??a.company_name??a.company??a.orgName??a.org_name??'Unternehmen').trim()||'Unternehmen';const websiteRaw=typeof a.website==='string'?a.website.trim():typeof a.websiteUrl==='string'?a.websiteUrl.trim():null;const domain=domainOf(websiteRaw);const sector=body.sector;const industry=industryOf(sector);const now=new Date().toISOString();await admin.from('tenants').update({company_name:company,org_name:company,industry,onboarded_at:now,is_public_sector:sector==='public_sector'}).eq('id',tenantId);const profile=await one(admin,'company_profiles',{tenant_id:tenantId},{sector,onboarding_answers:a,updated_at:now});let website:any=null;if(domain)website=(await one(admin,'websites',{tenant_id:tenantId,domain},{status:'audit_pending',plan_tier:'audit',updated_at:now,notes:`Provisioned during onboarding from ${websiteRaw}`})).row;const ais=await one(admin,'ai_systems',{tenant_id:tenantId,name:`${company} AI Assistant`},{vendor:'RealSyncDynamics.AI',model_name:'managed',department:'operations',owner_email:user.email??null,purpose:`AI assistant for ${company}; sector=${sector}`,data_types:['business_data','customer_communications'],ai_act_class:'unknown',risk_score:0,status:'active',updated_at:now});
// ── Bot nur mit Berechtigung (P0-5b) ──────────────────────────────────────
// Bisher wurde hier fuer JEDEN Mandanten ein Bot angelegt — auch fuer
// free_audit, das keinen fuehrt. Seit 20260920130000 lehnt ein BEFORE-INSERT-
// Trigger auf public.bots das ab, auch fuer service_role; ohne Vorpruefung
// endete jedes Free-Onboarding mit PROVISIONING_FAILED. Regel: Bot nur, wenn
// `bots.enabled` gewaehrt ist UND `limit.bots` einen weiteren zulaesst
// (-1 = unbegrenzt). Sonst wird das Onboarding trotzdem erfolgreich
// abgeschlossen — ohne Bot, ohne erfundene bot_id, ohne `next.chat`.
// Quelle ist dieselbe wie im Trigger: public.bots_quota(tenant), also der
// Entitlement-Aufloeser inklusive Grants und Add-on-Positionen.
const botName=`${company} Assistant`;
const botValues={description:`Automatically provisioned business assistant for ${company}`,channel:'chat',persona:persona(sector,company),greeting:`Hallo! Ich bin der digitale Assistent von ${company}. Wie kann ich helfen?`,capabilities:{chat:true,voice:true,governance:true,appointments:true},updated_at:now};
let bot:any=null;let botSkipped:string|null=null;
{const {data:vorhanden,error:ve}=await admin.from('bots').select('*').eq('tenant_id',tenantId).eq('name',botName).limit(1).maybeSingle();if(ve)throw ve;
// Berechtigung IMMER bestimmen — auch bei Bestand. Ein Free-Mandant mit
// Alt-Bot (Seed, Downgrade) hat keinen provisionierten Bot: die Zeile bleibt
// unangetastet in der DB, aber die Antwort traegt weder bot_id noch next.chat.
const {data:qrows,error:qe}=await admin.rpc('bots_quota',{p_tenant_id:tenantId});
const q=Array.isArray(qrows)?qrows[0]:qrows;
if(qe||!q){console.warn('onboarding: bots_quota nicht verfuegbar, Bot uebersprungen:',qe?.message??'leer');botSkipped='quota_unavailable'}
else if(q.enabled!==true||Number(q.max_bots)===0)botSkipped='not_entitled';
else if(vorhanden){
  // Idempotent: bestehenden Bot aktualisieren, nie einen zweiten anlegen —
  // auch bei used == limit, denn es entsteht kein zusaetzlicher Bot. config
  // wird gemergt statt ersetzt, sonst ginge agent_profile_id verloren.
  const {data:u,error:ue}=await admin.from('bots').update({...botValues,config:{...(vorhanden.config??{}),ai_system_id:ais.row.id,sector,residency:'inherit'}}).eq('id',vorhanden.id).select('*').single();if(ue)throw ue;bot=u;
}
else if(Number(q.max_bots)!==-1&&Number(q.used)>=Number(q.max_bots))botSkipped='quota_exhausted';
else{
  const {data:i,error:ie}=await admin.from('bots').insert({tenant_id:tenantId,name:botName,...botValues,config:{ai_system_id:ais.row.id,sector,residency:'inherit'},enabled:true}).select('*').single();
  if(ie){
    // Der Trigger hat das letzte Wort (z. B. paralleler Insert). Seine
    // Ablehnung ist kein Onboarding-Fehler, sondern „kein Bot".
    const code=String((ie as any).details??'');
    if(code.includes('BOT_QUOTA_EXCEEDED'))botSkipped='quota_exhausted';else if(code.includes('BOTS_NOT_ENTITLED'))botSkipped='not_entitled';else throw ie;
  }else bot=i;
}}
let agentId:string|null=bot?((bot.config??{}).agent_profile_id??null):null;
if(bot&&!agentId){const ap=await admin.from('agent_profiles').insert({name:botName,type:'business',description:`Self-service AI agent for ${company}`,system_prompt:persona(sector,company),enabled:true}).select('*').single();if(ap.error)throw ap.error;agentId=ap.data.id;const cfg={...(bot.config??{}),agent_profile_id:agentId,ai_system_id:ais.row.id,sector,residency:'inherit'};const {error:e}=await admin.from('bots').update({config:cfg}).eq('id',bot.id);if(e)throw e;bot={...bot,config:cfg}}
// M1 CP-02: `enabled` ist der Not-Aus je Mandant (nur service_role setzt ihn). Onboarding setzt ihn NICHT —
// neue Zeilen erhalten den Spalten-Default true, ein erneutes Onboarding hebt einen gesetzten Not-Aus nicht auf.
const cfg=await one(admin,'agent_configuration',{tenant_id:tenantId},{monthly_token_budget:100000,hourly_rate_limit:120,cache_enabled:true,cache_ttl_minutes:15,fallback_to_rules:true,auto_generate_digests:true,auto_generate_insights:true,alert_on_budget_warning:true,warning_threshold_percent:80,updated_at:now});const kb=agentId?await one(admin,'agent_knowledge_base',{agent_id:agentId,tenant_id:tenantId,title:'Onboarding company context'},{source_type:'onboarding',content:JSON.stringify({company,sector,industry,website:websiteRaw,domain,answers:a}),tags:['onboarding',sector,'company-context']}):null;const packs=['dsgvo-essentials','iso-27001-foundation'];if(sector==='healthcare')packs.push('eu-ai-act-high-risk');if(sector==='public_sector')packs.push('nis2-cybersecurity');if(sector==='generic'){}for(const pack_id of packs)await admin.from('policy_pack_activations').upsert({tenant_id:tenantId,pack_id,activated_at:now,created_by:user.id},{onConflict:'tenant_id,pack_id',ignoreDuplicates:true});await admin.from('inventory_audit_events').insert({tenant_id:tenantId,actor_user_id:user.id,action:'ONBOARDING_PROVISIONED',target_type:'tenant',target_id:tenantId,new_value:{sector,company,domain,ai_system_id:ais.row.id,bot_id:bot?.id??null,agent_profile_id:agentId},reason:'Automated onboarding provisioning',source:'onboarding-orchestrator',occurred_at:now});await admin.from('enterprise_ai_audit_events').insert({tenant_id:tenantId,actor:user.email??user.id,action:'ONBOARDING_PROVISIONED',system_name:`${company} AI Assistant`,risk_level:'pending',metadata:{sector,ai_system_id:ais.row.id,bot_id:bot?.id??null,agent_profile_id:agentId,website_id:website?.id??null},created_at:now});return ok({ok:true,success:true,tenant_id:tenantId,provisioned:{company_profile_id:profile.row.id,website_id:website?.id??null,ai_system_id:ais.row.id,bot_id:bot?.id??null,agent_profile_id:agentId,agent_configuration_id:cfg.row.id,knowledge_base_id:kb?.row.id??null,policy_packs:packs},bot:bot?{provisioned:true,id:bot.id}:{provisioned:false,reason:botSkipped},next:{...(bot?{chat:'bot-chat',voice:'bot-voice-webhook'}:{}),governance:['ai-act-risk-inventory','governance-agent','governance-risk-score']}})}catch(e){console.error(e);return err(500,'PROVISIONING_FAILED','Automatic onboarding provisioning failed')}})

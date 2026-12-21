import { integer, lineNetCents, type Workspace } from './erpWorkspaceModel';

/** Planning values, never booked revenue/payroll. Do not extrapolate a truncated dataset. */
export function twinSnapshot(workspace:Workspace, month:string) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('Bitte gültigen Monat wählen.');
  if(workspace.limited)return null;
  const tenant=workspace.scope.tenantId;
  const team=workspace.team.filter(t=>t.active&&t.tenant_id===tenant);
  const times=workspace.times.filter(t=>t.tenant_id===tenant);
  const projectMap=new Map(workspace.projects.filter(p=>p.tenant_id===tenant).map(p=>[p.id,p]));
  const capacityMinutes=Math.round(team.reduce((sum,t)=>sum+t.weekly_minutes,0)*52/12);
  const monthTimes=times.filter(t=>t.work_date.startsWith(month+'-'));
  const workedMinutes=monthTimes.reduce((sum,t)=>sum+t.minutes,0);
  const missingProject=times.some(t=>!projectMap.has(t.project_id));
  const plannedValueCents=missingProject?null:monthTimes.reduce((sum,t)=>sum+lineNetCents(t.minutes,projectMap.get(t.project_id)!.hourly_rate_cents),0);
  const costMap=new Map((workspace.costs??[]).filter(c=>c.tenant_id===tenant).map(c=>[c.team_member_id,c.cost_per_hour_cents]));
  const costComplete=workspace.costs!=null&&team.every(t=>costMap.has(t.id));
  const monthlyCapacityCostCents=costComplete?Math.round(team.reduce((sum,t)=>sum+t.weekly_minutes*52/12*(costMap.get(t.id)??0)/60,0)):null;
  const budgets=workspace.projects.filter(p=>p.tenant_id===tenant).map(p=>({
    id:p.id,name:p.name,budgetCents:p.budget_cents,
    plannedConsumedCents:times.filter(t=>t.project_id===p.id).reduce((sum,t)=>sum+lineNetCents(t.minutes,p.hourly_rate_cents),0),
  }));
  return {capacityMinutes,workedMinutes,utilization:capacityMinutes>0?workedMinutes/capacityMinutes:null,plannedValueCents,monthlyCapacityCostCents,budgets};
}
export function twinScenario(snapshot:NonNullable<ReturnType<typeof twinSnapshot>>,input:{months:number;newWeeklyMinutes:number;pricePercent:number;efficiencyPercent:number;newHourlyCostCents:number;fixedMonthlyCents:number}){
  const months=integer(input.months,1,36),addedMinutes=integer(input.newWeeklyMinutes,0,10080);
  const price=integer(input.pricePercent,-100,300)/100,eff=integer(input.efficiencyPercent,0,80)/100;
  const newCost=integer(input.newHourlyCostCents,0,10000000),fixed=integer(input.fixedMonthlyCents,0,1e12);
  const cap= snapshot.capacityMinutes+Math.round(addedMinutes*52/12);
  // Keep the observed demand/value as baseline. Efficiency reduces required minutes;
  // new hires add capacity, not automatic revenue. Price scenario is an assumption.
  const demand=Math.round(snapshot.workedMinutes*(1-eff));
  const baselineValue=snapshot.plannedValueCents==null?null:Math.round(snapshot.plannedValueCents*months);
  const scenarioValue=baselineValue==null?null:Math.round(baselineValue*(1+price));
  const baseCost=snapshot.monthlyCapacityCostCents==null?null:Math.round((snapshot.monthlyCapacityCostCents+fixed)*months);
  const scenarioCost=baseCost==null?null:baseCost+Math.round(addedMinutes*52/12*newCost/60*months);
  return {months,capacityMinutes:cap,demandMinutes:demand,utilization:cap>0?demand/cap:null,baselineValue,scenarioValue,baseCost,scenarioCost};
}

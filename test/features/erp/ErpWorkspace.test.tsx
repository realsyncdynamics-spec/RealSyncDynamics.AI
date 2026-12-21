import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErpRole, ErpScope, Workspace } from '../../../src/features/erp/erpWorkspaceModel';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222', U='33333333-3333-4333-8333-333333333333';
const mocks=vi.hoisted(()=>({tenant:'',user:'',role:'owner',authCallback:null as null|((event:string,session:{user:{id:string}}|null)=>void),load:vi.fn(),resolve:vi.fn(),customer:vi.fn(),project:vi.fn(),team:vi.fn(),time:vi.fn(),draft:vi.fn(),lines:vi.fn(),cost:vi.fn()}));
vi.mock('../../../src/core/access/TenantProvider',()=>({useTenant:()=>({activeTenantId:mocks.tenant,tenants:[{tenantId:mocks.tenant,role:mocks.role}],loading:false,error:null})}));
vi.mock('../../../src/lib/supabase',()=>({getSupabase:()=>({auth:{
 getUser:async()=>({data:{user:{id:mocks.user}},error:null}),
 onAuthStateChange:(callback:typeof mocks.authCallback)=>{mocks.authCallback=callback;return {data:{subscription:{unsubscribe:()=>{mocks.authCallback=null;}}}};},
}})}));
vi.mock('../../../src/features/erp/ErpOverview',()=>({ErpOverview:()=> <p>Bestehende Übersicht</p>}));
vi.mock('../../../src/features/erp/erpWorkspaceApi',()=>({
 resolveErpScope:mocks.resolve,loadErpWorkspace:mocks.load,saveCustomer:mocks.customer,
 saveProject:mocks.project,saveTeam:mocks.team,saveTime:mocks.time,createInvoiceDraft:mocks.draft,loadDraftLines:mocks.lines,saveTeamCost:mocks.cost,
}));
import {ErpWorkspace} from '../../../src/features/erp/ErpWorkspace';

function snapshot(scope:ErpScope):Workspace{
 return {scope,customers:[{id:'44444444-4444-4444-8444-444444444444',tenant_id:scope.tenantId,name:scope.tenantId===A?'Kunde A':'Kunde B',email:null,phone:null,billing_address:null,status:'lead'}],projects:[],team:[],times:[],drafts:scope.role==='owner'?[]:null,costs:null,limited:false};
}
beforeEach(()=>{
 mocks.tenant=A;mocks.user=U;mocks.role='owner';
 vi.clearAllMocks();mocks.resolve.mockImplementation(async (tenantId:string)=>({tenantId,userId:mocks.user,role:mocks.role as ErpRole}));
 mocks.load.mockImplementation(async(scope:ErpScope)=>snapshot(scope));
 mocks.customer.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('ERP workspace customer flows (mocked network, exercised React UI)',()=>{
 it('owner enters new customer data through actual form and reloads tenant scope',async()=>{
   render(<ErpWorkspace/>);
   await screen.findByText('Geladene Kunden');
   fireEvent.click(screen.getByRole('button',{name:'Kunden'}));
   expect(await screen.findByText('Kunde A')).toBeInTheDocument();
   fireEvent.change(screen.getByLabelText('Firma / Name'),{target:{value:'Neue Firma'}});
   fireEvent.change(screen.getByLabelText('E-Mail'),{target:{value:'kontakt@example.invalid'}});
   fireEvent.click(screen.getByRole('button',{name:'Anlegen'}));
   await waitFor(()=>expect(mocks.customer).toHaveBeenCalledWith(
     {tenantId:A,userId:U,role:'owner'},expect.objectContaining({name:'Neue Firma',email:'kontakt@example.invalid',status:'lead'})));
   expect(await screen.findByText('Gespeichert.')).toBeInTheDocument();
 });
 it('same-user token refresh preserves unsaved input and the selected tab; sign-out clears them',async()=>{
   render(<ErpWorkspace/>);await screen.findByText('Geladene Kunden');
   fireEvent.click(screen.getByRole('button',{name:'Kunden'}));
   await screen.findByText('Kunde A');
   fireEvent.change(screen.getByLabelText('Firma / Name'),{target:{value:'Noch nicht gespeichert'}});
   await act(async()=>mocks.authCallback?.('TOKEN_REFRESHED',{user:{id:U}}));
   expect(screen.getByLabelText('Firma / Name')).toHaveValue('Noch nicht gespeichert');
   expect(screen.getByRole('button',{name:'Kunden'})).toHaveAttribute('aria-pressed','true');
   await act(async()=>mocks.authCallback?.('SIGNED_OUT',null));
   expect(screen.queryByText('Kunde A')).not.toBeInTheDocument();
   expect(screen.queryByLabelText('Firma / Name')).not.toBeInTheDocument();
 });
 it('viewer can read CRM but has no write or financial actions',async()=>{
   mocks.role='viewer_auditor';render(<ErpWorkspace/>);
   await screen.findByText('Geladene Kunden');
   expect(screen.queryByRole('button',{name:'Rechnungsentwürfe'})).not.toBeInTheDocument();
   fireEvent.click(screen.getByRole('button',{name:'Kunden'}));
   expect(await screen.findByText('Kunde A')).toBeInTheDocument();
   expect(screen.queryByRole('button',{name:'Anlegen'})).not.toBeInTheDocument();
   expect(screen.queryByRole('button',{name:'Bearbeiten'})).not.toBeInTheDocument();
 });
 it('switching tenant clears old CRM rows before the new result arrives',async()=>{
   const view=render(<ErpWorkspace/>);await screen.findByText('Geladene Kunden');
   fireEvent.click(screen.getByRole('button',{name:'Kunden'}));
   expect(await screen.findByText('Kunde A')).toBeInTheDocument();
   mocks.tenant=B;view.rerender(<ErpWorkspace/>);
   expect(screen.queryByText('Kunde A')).not.toBeInTheDocument();
   await screen.findByText('Geladene Kunden');
   fireEvent.click(screen.getByRole('button',{name:'Kunden'}));
   expect(await screen.findByText('Kunde B')).toBeInTheDocument();
   expect(screen.queryByText('Kunde A')).not.toBeInTheDocument();
 });
 it('server rejection fails closed rather than rendering mock customer details',async()=>{
   mocks.load.mockRejectedValueOnce(new Error('ERP-Zugriff fehlgeschlagen.'));
   render(<ErpWorkspace/>);expect(await screen.findByRole('alert')).toHaveTextContent('ERP-Zugriff fehlgeschlagen.');
   expect(screen.queryByText('Geladene Kunden')).not.toBeInTheDocument();
 });
});

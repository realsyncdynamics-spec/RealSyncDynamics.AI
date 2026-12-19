import assert from 'node:assert/strict';
import {
  TOPUP, TOPUP_CENTS, TOPUP_TEST_TYPE, topupTestConfig, isTopupTestPath, topupTestMetadata,
  validTopupTestPrice, paidTopupTestBooking, revokedTopupTestBooking,
  type SessionFacts, type IntentFacts, type ChargeFacts, type PriceFacts, type LineFacts,
} from '../../supabase/functions/_shared/voice-topup-test.ts';

const tenantId = '11111111-1111-4111-8111-111111111111';
const orderId = '22222222-2222-4222-8222-222222222222';
const otherId = '33333333-3333-4333-8333-333333333333';
const priceId = 'price_synthetic';
const metadata = topupTestMetadata({ tenantId, orderId });
const config = { tenantId, priceId };
const price: PriceFacts = { id: priceId, active: true, livemode: false, currency: 'eur', type: 'one_time', unit_amount: 5900 };
const session: SessionFacts = { id: 'cs_test_synthetic', livemode: false, mode: 'payment', status: 'complete', payment_status: 'paid',
  currency: 'eur', amount_subtotal: 5900, amount_total: 5900, metadata, client_reference_id: orderId, payment_intent: 'pi_synthetic' };
const line: LineFacts = { quantity: 1, price, amount_subtotal: 5900, amount_total: 5900 };
const intent: IntentFacts = { id: 'pi_synthetic', livemode: false, status: 'succeeded', amount: 5900, amount_received: 5900, currency: 'eur', metadata };
const charge: ChargeFacts = { id: 'ch_synthetic', livemode: false, paid: true, captured: true, currency: 'eur', amount: 5900, amount_refunded: 0, disputed: false, payment_intent: intent.id };
const book = (s = session, l = [line], i = intent, c = charge) => paidTopupTestBooking(s, l, i, c, config);
const env = { VOICE_TOPUP_TEST_ENABLED: 'true', STRIPE_VOICE_TOPUP_TEST_KEY: ['rk','test','placeholder'].join('_'),
  STRIPE_VOICE_TOPUP_TEST_WEBHOOK_SECRET: ['whsec','placeholder'].join('_'),
  STRIPE_VOICE_TOPUP_TEST_PRICE_ID: priceId, VOICE_TOPUP_TEST_TENANT_ID: tenantId,
  VOICE_TOPUP_TEST_SUPABASE_URL: 'https://sandbox.invalid', SUPABASE_URL: 'https://sandbox.invalid' };
const cfg = (v: Record<string, string>) => topupTestConfig(key => v[key]);
export const topupCases: Record<string, () => void> = {
  'canonical price and duration': () => { assert.equal(TOPUP.minutes, 250); assert.equal(TOPUP_CENTS, 5900); assert.equal(TOPUP.availability,'preview'); },
  'disabled by default': () => assert.equal(cfg({}), null),
  'all dedicated sandbox guards required': () => { for (const k of Object.keys(env)) { const copy: Record<string,string> = {...env}; delete copy[k]; assert.equal(cfg(copy),null,k); } },
  'restricted test key accepted': () => assert.ok(cfg(env)),
  'live key denied': () => assert.equal(cfg({...env,STRIPE_VOICE_TOPUP_TEST_KEY:['rk','live','placeholder'].join('_')}),null),
  'different database denied': () => assert.equal(cfg({...env,SUPABASE_URL:'https://other.invalid'}),null),
  'wrong gate denied': () => assert.equal(cfg({...env,VOICE_TOPUP_TEST_ENABLED:'TRUE'}),null),
  'separate paths only': () => { assert.ok(isTopupTestPath('/functions/v1/stripe-checkout/voice-topup-test','stripe-checkout')); assert.ok(isTopupTestPath('/stripe-webhook/voice-topup-test/','stripe-webhook')); assert.equal(isTopupTestPath('/stripe-webhook','stripe-webhook'),false); assert.equal(isTopupTestPath('/stripe-checkout/voice-topup-test/other','stripe-checkout'),false); },
  'exact valid price': () => assert.ok(validTopupTestPrice(price,priceId)),
  'invalid prices': () => { for (const edit of [{active:false},{livemode:true},{currency:'usd'},{unit_amount:5800},{type:'recurring'},{recurring:{}},{id:'price_other'}]) assert.equal(validTopupTestPrice({...price,...edit},priceId),false); },
  'paid canonical booking': () => assert.deepEqual(book(), {tenantId,orderId,sessionId:session.id,paymentIntentId:intent.id,result:'credited'}),
  'unpaid never books': () => assert.equal(book({...session,payment_status:'unpaid'}),null),
  'no-payment-required rejected': () => assert.throws(()=>book({...session,payment_status:'no_payment_required'})),
  'live session denied': () => assert.throws(()=>book({...session,livemode:true})),
  'recurring session denied': () => assert.throws(()=>book({...session,mode:'subscription'})),
  'incomplete session denied': () => assert.throws(()=>book({...session,status:'open'})),
  'wrong currency, underpayment and overpayment denied': () => {for(const edit of [{currency:'usd'},{amount_total:5800},{amount_total:6000},{amount_subtotal:0}])assert.throws(()=>book({...session,...edit}));},
  'multiple lines, quantity or wrong price denied': () => { for(const ls of [[],[line,line],[{...line,quantity:2}],[{...line,price:{...price,id:'price_other'}}],[{...line,amount_total:0}]])assert.throws(()=>book(session,ls)); },
  'wrong session metadata tenant or order denied': () => { assert.throws(()=>book({...session,metadata:{...metadata,tenant_id:otherId}}));assert.throws(()=>book({...session,client_reference_id:otherId}));assert.throws(()=>book({...session,metadata:{...metadata,product_type:'other'}})); },
  'wrong plan identifier denied': () => assert.throws(()=>book({...session,metadata:{...metadata,topup_id:'other'}})),
  'payment intent binding rejected': () => {assert.throws(()=>book(session,[line],{...intent,id:'pi_other'}));assert.throws(()=>book(session,[line],{...intent,metadata:{...metadata,order_id:otherId}}));},
  'live or unsuccessful intent rejected': () => { for(const edit of [{livemode:true},{status:'processing'},{amount_received:0},{amount:1000},{currency:'usd'}])assert.throws(()=>book(session,[line],{...intent,...edit})); },
  'unpaid or unrelated charge rejected': () => { for(const edit of [{livemode:true},{paid:false},{captured:false},{currency:'usd'},{amount:1000},{payment_intent:'pi_other'},{amount_refunded:-1}])assert.throws(()=>book(session,[line],intent,{...charge,...edit})); },
  'partial or full refund seen at checkout revokes': () => { for(const amount_refunded of [1,5900]) assert.equal(book(session,[line],intent,{...charge,amount_refunded})?.result,'revoked'); },
  'disputed charge revokes': () => assert.equal(book(session,[line],intent,{...charge,disputed:true})?.result,'revoked'),
  'refund before checkout produces same bound order tombstone': () => assert.deepEqual(revokedTopupTestBooking(intent,{...charge,amount_refunded:1},tenantId),{tenantId,orderId,sessionId:null,paymentIntentId:intent.id,result:'revoked'}),
  'false refund denied and cross-tenant rejected': () => { assert.throws(()=>revokedTopupTestBooking(intent,charge,tenantId));assert.throws(()=>revokedTopupTestBooking(intent,{...charge,amount_refunded:5900},otherId)); },
  'metadata explicitly marks isolated test': () => assert.equal(metadata.product_type,TOPUP_TEST_TYPE),
};

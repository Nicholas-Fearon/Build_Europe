import {createClient} from '@supabase/supabase-js';
import {adminEmail,siteOrigin,storageMode,supabasePublicConfig,isAdminUser,ticketSalesEnabled,stripeSecretKey,stripeIsLive,stripeWebhookSecret,ticketEmailFrom,cronSecret} from '../lib/runtime-config.mjs';
try{process.loadEnvFile('.env.local');}catch(error){if(error.code!=='ENOENT')throw error;}
const env={...process.env,NODE_ENV:'production'};
const origin=siteOrigin(env);storageMode(env);const {url}=supabasePublicConfig(env);
if(!env.SUPABASE_SECRET_KEY)throw new Error('SUPABASE_SECRET_KEY is missing.');
const client=createClient(url,env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const {error}=await client.rpc('admin_submissions_page',{p_type:'all',p_search:'',p_page:1,p_page_size:1});
if(error)throw new Error('Production schema or database access is not ready. Apply schema.sql and production.sql.');
let admin;
for(let page=1;!admin;page++){const {data,error}=await client.auth.admin.listUsers({page,perPage:1000});if(error)throw new Error('Cannot verify admin provisioning.');admin=data.users.find(user=>user.email?.toLowerCase()===adminEmail(env));if(data.users.length<1000)break;}
if(!isAdminUser(admin))throw new Error('The verified administrator account has not been provisioned.');
{const {error:ticketError}=await client.rpc('public_ticket_tiers');if(ticketError)throw new Error('Ticketing schema is not ready. Apply supabase/tickets.sql.');}
if(cronSecret(env).length<16)console.warn('Warning: CRON_SECRET is not set (16+ characters); the daily data-retention job will be refused.');
if(!/^G-[A-Z0-9]{4,20}$/.test(env.NEXT_PUBLIC_GA_MEASUREMENT_ID||''))console.warn('Note: NEXT_PUBLIC_GA_MEASUREMENT_ID is not set; analytics and the cookie banner are off.');
if(ticketSalesEnabled(env)){
  stripeSecretKey(env);stripeWebhookSecret(env);
  if(!stripeIsLive(env))throw new Error('Ticket sales are enabled but STRIPE_SECRET_KEY is a test key.');
  if(!env.RESEND_API_KEY||!ticketEmailFrom(env))throw new Error('Ticket sales are enabled but RESEND_API_KEY and TICKET_EMAIL_FROM are not configured.');
  console.log('Ticket sales: LIVE (Stripe live mode, ticket emails configured).');
}else console.log('Ticket sales: hidden from customers (TICKET_SALES_ENABLED is not true).');
console.log('Production configuration, database RPC, and administrator verified for '+origin+'.');

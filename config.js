// Fill these in after you create the Supabase project and deploy the worker.
// Never put the Supabase service-role key, the Microsoft client secret or any
// refresh token in this file. This file ships to the browser.
export const config = {
  SUPABASE_URL: 'https://ipaczoijdfgyhpdcufdk.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_lvRf-oItTxoKJbkuxTK1Rw_-7dMaDa5',
  WORKER_URL: 'https://email-portal.zainulfx01.workers.dev',
  APP_NAME: 'Email Inbox Portal',
  SUPPORT_EMAIL: 'zainulfx01@gmail.com',
};

export const hasSupabase = () => Boolean(config.SUPABASE_URL && config.SUPABASE_ANON_KEY);
export const hasWorker = () => Boolean(config.WORKER_URL);

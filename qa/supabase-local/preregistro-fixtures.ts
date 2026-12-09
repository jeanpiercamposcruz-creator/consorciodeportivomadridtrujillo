import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, type APIRequestContext } from '@playwright/test';
const base='http://127.0.0.1:54321';
export function fixtureConfig() {
  if(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||process.env.NEXT_PUBLIC_SUPABASE_URL!==base)throw Error('Solo fixtures efímeros Actions');
  const status=JSON.parse(readFileSync(process.env.ERP_LOCAL_STATUS!,'utf8'));
  expect(status.API_URL).toBe(base);
  return {base,apikey:status.ANON_KEY,service:{apikey:status.SERVICE_ROLE_KEY,Authorization:'Bearer '+status.SERVICE_ROLE_KEY}};
}
export async function cleanHistory(paths:string[]) {
  fixtureConfig();
  const {Client}=createRequire(process.cwd()+"/package.json")('pg');
  const db=new Client({connectionString:'postgresql://postgres:postgres@127.0.0.1:54322/postgres'});
  await db.connect();
  try {
    await db.query('DELETE FROM private.documentos_confirmados WHERE ruta=ANY($1)',[paths]);
    expect((await db.query('SELECT 1 FROM private.documentos_confirmados WHERE ruta=ANY($1)',[paths])).rowCount).toBe(0);
  } finally { await db.end(); }
}
export async function auth(request:APIRequestContext,email=process.env.ERP_USER!) {
  const {apikey}=fixtureConfig();
  const response=await request.post(base+'/auth/v1/token?grant_type=password',{headers:{apikey},data:{email,password:process.env.ERP_PASSWORD}});
  expect(response.ok()).toBeTruthy();
  return {apikey,Authorization:'Bearer '+(await response.json()).access_token};
}

export async function cleanSolicitud(id:string) {
  fixtureConfig();
  expect(id).toMatch(/^[a-f0-9]{32}$/);
  const {Client}=createRequire(process.cwd()+"/package.json")('pg');
  const db=new Client({connectionString:'postgresql://postgres:postgres@127.0.0.1:54322/postgres'});
  await db.connect();
  try {
    await db.query('BEGIN');
    const row=(await db.query('SELECT * FROM public.preregistros WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(row){
      expect(['81820001','81820002','81820003']).toContain(row.dni);
      await db.query('DELETE FROM public.preregistros WHERE id=$1',[id]);
      if(row.alumno_id){
        expect((await db.query('SELECT * FROM public.caja_movimientos WHERE detalle=$1',[row.alumno_id])).rowCount).toBe(0);
        await db.query('DELETE FROM public.cronograma_cuotas WHERE alumno_id=$1',[row.alumno_id]);
        await db.query('DELETE FROM public.alumnos WHERE id=$1',[row.alumno_id]);
      }
    }
    await db.query('COMMIT');
  } catch(error){await db.query('ROLLBACK');throw error;} finally {await db.end();}
}

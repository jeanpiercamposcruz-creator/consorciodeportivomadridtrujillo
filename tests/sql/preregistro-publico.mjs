import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (process.env.CI !== 'true' || url !== 'postgresql://postgres:postgres@127.0.0.1:54322/postgres') throw Error('Solo Actions efímero.');
const db = new Client({ connectionString: url });
let failures = [];
await db.connect();
try {
  await db.query('BEGIN');
  const hasHorario = (await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='preregistros' AND column_name='horario_id'")).rowCount;
  const base = { modalidad: 'Virtual', nombres: 'Persona', apellidos: 'Sintética', dni: '80987654', sexo: 'F', fecha_nacimiento: `${new Date().getUTCFullYear()-12}-06-15`, deporte_id:'DEP-LOCAL', sede_id:'SED-LOCAL-A', apoderado:'Tutor Sintético', celular_apoderado:'987654321' };
  if (hasHorario) base.horario_id = 'HOR-LOCAL-A';
  let sequence = 0;
  async function insert(changes={}) {
    const row = { ...base, id: (++sequence).toString(16).padStart(32,'0'), ...changes };
    const keys = Object.keys(row);
    return db.query(`INSERT INTO public.preregistros (${keys.join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')})`, Object.values(row));
  }
  async function rejects(label, changes) {
    await db.query('SAVEPOINT caso');
    let rejected=false;
    try { await insert(changes); } catch { rejected=true; }
    await db.query('ROLLBACK TO caso');
    if (!rejected) failures.push(label);
    console.log(`${rejected?'OK':'DEFECTO'} preregistro: ${label}`);
  }
  await rejects('nombre vacío', { nombres:'' });
  await rejects('DNI obligatorio', { dni:null });
  await rejects('celular obligatorio de nueve dígitos', { celular_apoderado:'1' });
  await rejects('edad fuera de categoría', { fecha_nacimiento:'1900-01-01' });
  await rejects('sede/deporte sin oferta compatible', { sede_id:'SED-LOCAL-B', deporte_id:'DEP-FUT' });
  await rejects('ruta ajena', { doc_dni_frente:`preregistro/${'f'.repeat(32)}/dni-1796800000000.jpg` });
  await insert();
  await rejects('DNI pendiente duplicado', {});
  const priv = (await db.query("SELECT has_table_privilege('anon','public.preregistros','INSERT') AS escribe, has_table_privilege('anon','public.sedes','SELECT') AS sede")).rows[0];
  if (priv.escribe || priv.sede) failures.push('anon escribe directo o lee datos de sede ajenos al catálogo mínimo');
  await db.query('ROLLBACK');
  assert.deepEqual(failures, [], 'Defectos reproducidos antes de la corrección');
  console.log('OK preregistro-publico: validación servidor, rutas, duplicados y privilegios mínimos; rollback sin residuos.');
} finally {
  await db.query('ROLLBACK').catch(()=>{});
  await db.end();
}

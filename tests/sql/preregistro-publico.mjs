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
  await rejects('correo inválido', { correo_apoderado:'correo-invalido' });
  await rejects('fecha inexistente', { fecha_nacimiento:'2014-02-30' });
  await rejects('celular obligatorio de nueve dígitos', { celular_apoderado:'1' });
  await rejects('edad fuera de categoría', { fecha_nacimiento:'1900-01-01' });
  await rejects('sede/deporte sin oferta compatible', { sede_id:'SED-LOCAL-B', deporte_id:'DEP-FUT' });
  await rejects('ruta ajena', { doc_dni_frente:`preregistro/${'f'.repeat(32)}/dni-1796800000000.jpg` });
  await insert();
  await rejects('DNI pendiente duplicado', {});
  const priv = (await db.query("SELECT has_table_privilege('anon','public.preregistros','INSERT') AS escribe, has_table_privilege('anon','public.sedes','SELECT') AS sede")).rows[0];
  if (priv.escribe || priv.sede) failures.push('anon escribe directo o lee datos de sede ajenos al catálogo mínimo');
  if (hasHorario) {
    const catalog=(await db.query('SELECT * FROM public.preregistro_catalogo()')).rows;
    assert.ok(catalog.length>0);
    assert.deepEqual(Object.keys(catalog[0]).sort(),['horario_id','sede_id','sede','deporte_id','deporte','categoria','dia','inicio','fin'].sort());
    for (const age of [5,17]) {
      const id='QA-PRE-HOR-'+age, category=new Date().getUTCFullYear()-age;
      await db.query("INSERT INTO public.horarios(id,sede_id,deporte_id,categoria,dia_semana,hora_inicio,hora_fin,estado) VALUES($1,'SED-LOCAL-A','DEP-LOCAL',$2,'3','10:00','11:00','Activo')",[id,category]);
      await insert({dni:age===5?'80987005':'80987017',horario_id:id,fecha_nacimiento:`${category}-12-31`});
      console.log('OK preregistro: límite inclusivo '+age+' por año calendario Lima');
    }
    const rec=(await db.query("SELECT user_id FROM public.perfiles WHERE rol='REC' LIMIT 1")).rows[0];
    await db.query('SAVEPOINT acceso');
    await db.query('SET LOCAL ROLE authenticated');
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[rec.user_id]);
    let denied;
    try { await insert({dni:null}); } catch(error) { denied=error; }
    await db.query('ROLLBACK TO acceso');
    assert.equal(denied?.code,'42501','REC no debe recibir errores de dominio antes del rechazo RLS');
  }
  await db.query('ROLLBACK');
  assert.deepEqual(failures, [], 'Defectos reproducidos antes de la corrección');
  console.log('OK preregistro-publico: validación servidor, rutas, duplicados y privilegios mínimos; rollback sin residuos.');
} finally {
  await db.query('ROLLBACK').catch(()=>{});
  await db.end();
}

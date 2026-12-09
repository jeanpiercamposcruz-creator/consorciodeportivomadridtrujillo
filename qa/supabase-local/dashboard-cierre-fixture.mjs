// Exclusivo del PostgreSQL desechable del runner; nunca accede a QA alojado.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (url !== 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' || process.env.CI !== 'true') throw new Error('Fixture permitido solo en CI efímero de loopback.');
const db = new Client({ connectionString: url });
await db.connect();
try {
  await db.query('BEGIN');
  const hoy = (await db.query("select (now() at time zone 'America/Lima')::date::text as f")).rows[0].f;
  const m2 = hoy.slice(0,7);
  const m1 = new Date(Date.UTC(+hoy.slice(0,4), +hoy.slice(5,7)-2, 1)).toISOString().slice(0,7);
  const adm = (await db.query("select user_id from public.perfiles where rol='ADM' order by user_id limit 1")).rows[0].user_id;
  await db.query("select set_config('request.jwt.claim.sub',$1,true)",[adm]);
  const cash = async (fecha,sede,tipo,concepto,detalle,monto,origen='manual',id=randomUUID()) => {
    await db.query('insert into public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto,origen) values($1,$2,$3,$4,$5,$6,$7,$8)',[id,fecha,sede,tipo,concepto,detalle,monto,origen]); return id;
  };
  for (const [i,letra] of ['A','B'].entries()) {
    const sede='SED-QA-CIERRE-'+letra, alu='QA-CIERRE-ALU-'+letra, hor='QA-CIERRE-HOR-'+letra;
    await db.query("insert into public.sedes(id,nombre,estado,codigo_corto) values($1,$2,'Activo',$3)",[sede,'Cierre '+letra,'ZC'+letra]);
    await db.query('insert into public.contratos_alquiler(id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) values($1,$2,$3,$4,$5,true)',[sede+'-CTR',sede,m1+'-01',new Date(Date.UTC(+m2.slice(0,4),+m2.slice(5,7),0)).toISOString().slice(0,10),[30.01,40.02][i]]);
    await db.query("insert into public.horarios(id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado) values($1,$2,'DEP-LOCAL',2014,'11:00','12:00','1','Activo')",[hor,sede]);
    const inicial=[100,90][i], abono=[60.02,70.03][i], reverso=[10.01,20.02][i], cm=[20,10][i], mensual=[80,90][i];
    const neto=Math.round((inicial+abono-reverso)*100)/100;
    await db.query(`insert into public.alumnos(id,nombres,apellidos,dni,sexo,fecha_nacimiento,deporte_id,sede_id,horario_id,condicion,modalidad,estado,costo_matricula,costo_mensualidad,meses,monto_pagado,fecha_registro)
      values($1,'QA Cierre',$2,$3,'M','2014-06-15','DEP-LOCAL',$4,$5,'Ninguna','Formativo','Activo',$6,$7,2,$8,$9)`,[alu,letra,'9876543'+i,sede,hor,cm,mensual,neto,m1+'-01']);
    for(let n=1;n<=2;n++) {
      const abonado=Math.min(mensual,Math.max(0,Math.round((neto-cm-mensual*(n-1))*100)/100));
      await db.query('insert into public.cronograma_cuotas(id,alumno_id,numero_cuota,fecha_vencimiento,monto,estado,monto_abonado,saldo_pendiente) values($1,$2,$3,$4,$5,$6,$7,$8)',[alu+'-Q'+n,alu,n,[m1,m2][n-1]+'-01',mensual,abonado===mensual?'Pagada':abonado>0?'Parcial':'Pendiente',abonado,Math.round((mensual-abonado)*100)/100]);
    }
    await cash(m1+'-01',sede,'I','Matrícula / mensualidad',alu,inicial,'matricula:'+alu);
    const ing=await cash(m2+'-01',sede,'I','Matrícula / mensualidad',alu,abono,'matricula:'+alu);
    await cash(m2+'-01',sede,'E','Reversión de pago de matrícula',alu,reverso,'reversion:'+ing);
    for(const [j,mes] of [m1,m2].entries()) {
      const kit=alu+'-KIT'+j, precio=j===0?[50.05,60.07][i]:[30.03,40.04][i], costo=j===0?[20.02,25.03][i]:[10.01,15.02][i];
      await db.query("insert into public.kits_ventas(id,alumno_id,alumno_nombre,sede_id,prenda,talla,fecha_pedido,precio_publico,costo_confeccion) values($1,$2,'QA Cierre',$3,'Camiseta','M',$4,$5,$6)",[kit,alu,sede,mes+'-01',precio,costo]);
      await cash(mes+'-01',sede,'I','Indumentaria',alu,precio,'kit|'+kit);
      // Primer lunes del mes: asistencia y pago real, con vínculo íntegro.
      const fecha=new Date(mes+'-01T12:00:00Z');
      while(fecha.getUTCDay()!==1) fecha.setUTCDate(fecha.getUTCDate()+1);
      // En el mes actual no usar una asistencia futura.
      if(fecha.toISOString().slice(0,10)>hoy) throw new Error('Este fixture requiere haber llegado al primer lunes del mes.');
      const f=fecha.toISOString().slice(0,10), campo=randomUUID();
      await db.query("insert into public.asistencias(id,fecha,tipo,alumno_id,horario_id,asistio,pago_campo,pago_campo_movimiento_id) values($1,$2,'A',$3,$4,true,true,$5)",[alu+'-AS'+j,f,alu,hor,campo]);
      await cash(f,sede,'I','Pago de campo',alu,[5.01,6.02][i],`campo|${f}|${alu}|${hor}|${campo}`,campo);
      await cash(mes+'-01',sede,'I','Otros','QA Cierre ingreso',[7.03,8.04][i]);
      await cash(mes+'-01',sede,'E','Compras','QA Cierre compra',[11.02,12.03][i]);
      await cash(mes+'-01',sede,'E','Otros','QA Cierre otros',[3.01,4.02][i]);
      await cash(mes+'-01',sede,'E','Pago de alquiler','QA Cierre alquiler',[30.01,40.02][i]);
    }
  }
  for(const [persona,fijo] of [['QA-CIERRE-FIJO',100.01],['QA-CIERRE-INTERACTIVO',30.01]]) {
    await db.query("insert into public.personal(id,nombres,rol,activo,precio_hora,sueldo_fijo,tipo_contrato,fecha_inicio,permite_varias_sedes) values($1,$1,'ENT',1,1,0,'Planilla',$2,true)",[persona,m1+'-01']);
    for(const letra of ['A','B']) await db.query('insert into public.personal_sedes(id,personal_id,sede_id) values($1,$2,$3)',[persona+letra,persona,'SED-QA-CIERRE-'+letra]);
    // Semilla histórica sintética solo dentro de esta transacción efímera.
    await db.query('alter table private.personal_vigencias_tarifarias disable trigger personal_vigencias_validar');
    await db.query("insert into private.personal_vigencias_tarifarias(personal_id,modalidad,vigente_desde,moneda,sueldo_fijo,periodo_sueldo) values($1,'SUELDO_FIJO',$2,'PEN',$3,'MES')",[persona,m1+'-01',fijo]);
    await db.query('alter table private.personal_vigencias_tarifarias enable trigger personal_vigencias_validar');
    for(const mes of persona==='QA-CIERRE-FIJO'?[m1,m2]:[m2]) {
      const parametros={prorratear_dias_calendario:false,asignaciones:[{sede_id:'SED-QA-CIERRE-B',porcentaje:50},{sede_id:'SED-QA-CIERRE-A',porcentaje:50}]};
      const id=(await db.query('select public.erp_crear_borrador_planilla($1,$2,$3) as id',[persona,mes+'-01',parametros])).rows[0].id;
      if(persona==='QA-CIERRE-FIJO') {
        const calc=(await db.query('select public.erp_calcular_borrador_planilla($1) as d',[id])).rows[0].d;
        if(JSON.stringify(calc.lineas.map(x=>[x.sede_imputacion_id,Number(x.monto)]))!==JSON.stringify([['SED-QA-CIERRE-A',50],['SED-QA-CIERRE-B',50.01]])) throw new Error('Residuo incorrecto');
        await db.query('select public.erp_emitir_planilla($1)',[id]);
        if(mes===m1) {
          const pago=randomUUID();
          await db.query('select public.erp_pagar_planilla($1,$2,40,$3,$4,$5)',[id,pago,hoy,'SED-QA-CIERRE-A','QA Cierre pago']);
          await db.query('select public.erp_revertir_pago_planilla($1,$2,$3,$4,$5)',[pago,randomUUID(),hoy,'QA Cierre recuperación','QA REC Cierre']);
          await db.query('select public.erp_anular_planilla($1,$2,$3)',[id,hoy,'QA Cierre ajuste mes siguiente']);
        }
      }
    }
  }
  await db.query('COMMIT');
  console.log('Fixture integral persistido con restricciones activas: dos sedes, meses consecutivos, matrícula/cuotas/abonos/reversos/campo/kits/alquiler/planillas/otros; residuo 50.00 + 50.01 = 100.01. Se desecha con el stack.');
} catch(e) { await db.query('ROLLBACK'); throw e; } finally { await db.end(); }

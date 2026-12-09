import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { PDFDocument, PDFName } from 'pdf-lib';
import { normalizeFile } from '../../supabase/functions/_shared/preregistro-files.mjs';

test('decodifica y reconstruye JPEG/PNG/PDF reales', async () => {
  const jpegBytes=jpeg.encode({width:2,height:2,data:Buffer.alloc(16,255)},80).data;
  assert.equal((await normalizeFile(jpegBytes,'image/jpeg')).ext,'jpg');
  const png=PNG.sync.write({width:2,height:2,data:Buffer.alloc(16,255)});
  assert.equal((await normalizeFile(png,'image/png')).ext,'png');
  const pdf=await PDFDocument.create(); pdf.addPage();
  const normalized=await normalizeFile(await pdf.save(),'application/pdf');
  assert.equal((await PDFDocument.load(normalized.bytes)).getPageCount(),1);
});

test('rechaza MIME falso, contenido truncado, archivos vacíos y superiores a 5 MB', async () => {
  for (const type of ['image/jpeg','image/png','application/pdf','text/html']) {
    await assert.rejects(()=>normalizeFile(Buffer.from('<html>falso</html>'),type));
    await assert.rejects(()=>normalizeFile(Buffer.alloc(0),type));
    await assert.rejects(()=>normalizeFile(Buffer.alloc(5000001),type));
  }
  const jpg=jpeg.encode({width:2,height:2,data:Buffer.alloc(16,255)},80).data;
  await assert.rejects(()=>normalizeFile(jpg.subarray(0,40),'image/jpeg'));
  await assert.rejects(()=>normalizeFile(jpg,'image/png'));
});

test('rechaza PDF con JavaScript y PDF usado como foto', async () => {
  const pdf=await PDFDocument.create(); pdf.addPage();
  pdf.catalog.set(PDFName.of('OpenAction'),pdf.context.obj({S:'JavaScript',JS:'app.alert(1)'}));
  const bytes=await pdf.save();
  await assert.rejects(()=>normalizeFile(bytes,'application/pdf'));
  await assert.rejects(()=>normalizeFile(bytes,'application/pdf',true));
});

test('rechaza PNG con dimensión de descompresión abusiva y CRC alterado', async () => {
  const bytes=PNG.sync.write({width:2,height:2,data:Buffer.alloc(16,255)});
  const huge=Buffer.from(bytes); huge.writeUInt32BE(1000000,16);
  await assert.rejects(()=>normalizeFile(huge,'image/png'));
  const bad=Buffer.from(bytes); bad[30]^=255;
  await assert.rejects(()=>normalizeFile(bad,'image/png'));
});

import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { Buffer } from 'node:buffer';
import { PDFDocument, PDFDict, PDFArray, PDFName, PDFRawStream } from 'pdf-lib';

const forbidden = new Set(['JavaScript','JS','Launch','AA','OpenAction','EmbeddedFiles','EmbeddedFile','RichMedia','XFA','AcroForm','SubmitForm','ImportData','GoToR','URI']);
function inspectPdf(value, seen = new Set()) {
  if (!value || seen.has(value)) return;
  seen.add(value);
  if (value instanceof PDFName && forbidden.has(value.decodeText())) throw Error('PDF con contenido activo');
  if (value instanceof PDFRawStream) inspectPdf(value.dict,seen);
  if (value instanceof PDFDict) for (const [key,item] of value.entries()) { inspectPdf(key,seen); inspectPdf(item,seen); }
  if (value instanceof PDFArray) for (const item of value.asArray()) inspectPdf(item,seen);
}
export async function normalizeFile(bytes, mime, photo = false) {
  if (!bytes.length || bytes.length > 5000000) throw Error('Cada archivo debe pesar entre 1 byte y 5 MB');
  const b = Buffer.from(bytes);
  if (mime === 'image/jpeg') {
    if (b[0] !== 0xff || b[1] !== 0xd8 || b.at(-2) !== 0xff || b.at(-1) !== 0xd9) throw Error('JPEG inválido');
    const decoded = jpeg.decode(b,{useTArray:true,maxResolutionInMP:16,maxMemoryUsageInMB:128,tolerantDecoding:false});
    // Reencode: elimina metadatos y bytes ajenos a la imagen decodificada.
    const output = jpeg.encode(decoded,85).data;
    if (output.length > 5000000 || (photo && output.length >= 149000)) throw Error('Imagen demasiado grande');
    return { bytes:output, mime, ext:'jpg' };
  }
  if (mime === 'image/png') {
    if (b.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' || b.length<33 || b.readUInt32BE(16)*b.readUInt32BE(20)>16000000) throw Error('PNG inválido');
    const decoded = PNG.sync.read(b,{checkCRC:true});
    const output = PNG.sync.write(decoded);
    if (output.length>5000000 || (photo && output.length>=149000)) throw Error('Imagen demasiado grande');
    return { bytes:output,mime,ext:'png' };
  }
  if (mime === 'application/pdf' && !photo) {
    if (b.subarray(0,5).toString() !== '%PDF-' || !/%%EOF\s*$/.test(b.subarray(-1024).toString())) throw Error('PDF inválido');
    const doc = await PDFDocument.load(b,{ignoreEncryption:false,throwOnInvalidObject:true});
    if (!doc.getPageCount() || doc.getPageCount()>100 || doc.context.enumerateIndirectObjects().length>10000) throw Error('PDF demasiado complejo');
    for (const [,object] of doc.context.enumerateIndirectObjects()) inspectPdf(object);
    const clean = await PDFDocument.create();
    for (const page of await clean.copyPages(doc,doc.getPageIndices())) clean.addPage(page);
    const output = await clean.save();
    if (output.length>5000000) throw Error('PDF demasiado grande');
    return { bytes:output,mime,ext:'pdf' };
  }
  throw Error('Tipo de archivo no permitido');
}

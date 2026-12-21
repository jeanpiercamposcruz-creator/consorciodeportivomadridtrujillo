import { test,expect } from '@playwright/test';
test.skip(!process.env.ERP_URL,'Requiere ERP_URL con el backend de la revisión');

test('Storage impide subida anónima directa y documentos públicos @preregistro-publico',async({request})=>{
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const headers={apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,Authorization:'Bearer '+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!};
  const path='preregistro/'+'f'.repeat(32)+'/dni-1796800000000.jpg';
  const upload=await request.post(base+'/storage/v1/object/documentos/'+path,{headers:{...headers,'Content-Type':'image/jpeg'},data:Buffer.from('contenido falso')});
  expect(upload.ok()).toBeFalsy();
  const publicRead=await request.get(base+'/storage/v1/object/public/documentos/'+path,{headers});
  expect(publicRead.ok()).toBeFalsy();
});

import { defineConfig, devices } from '@playwright/test';

if (
  process.env.ERP_URL !== 'http://127.0.0.1:3102' ||
  process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:54321' ||
  !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  !process.env.ERP_USER ||
  !process.env.ERP_PASSWORD
) {
  throw new Error('La integración local exige el ERP y Supabase CLI en los puertos de loopback configurados, y una cuenta sintética.');
}

export default defineConfig({
  testDir: '.',
  testMatch: ['**/qa/supabase-local/*.spec.ts', '**/tests/example.spec.ts', '**/tests/financial-math.spec.ts', '**/tests/public-preregistro.spec.ts', '**/tests/preregistro-storage-cleanup.spec.ts'],
  grep: /@matriculas|@integracion-local|@vinculos-caja|@autorizacion-asistencias|@autorizacion-indumentaria|@sedes-alquileres|@autorizacion-sedes-alquileres|@finanzas-alquileres|@horarios-categorias|@autorizacion-horarios-categorias|@personal-planillas|@dashboard-gerencial|@preregistro-publico/,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: process.env.ERP_URL, trace: 'off' },
});

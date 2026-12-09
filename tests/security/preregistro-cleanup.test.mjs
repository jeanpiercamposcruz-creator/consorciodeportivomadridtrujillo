import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';

for (const prefix of ['a'.repeat(32), 'b'.repeat(32)]) {
  test(`la clave anon compartida no autoriza eliminar documentos (${prefix[0]})`, async () => {
    let handler, deletes = 0;
    const source = readFileSync(new URL('../../supabase/functions/preregistro-cleanup/index.ts', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(js, {
      Request, Response, console,
      Deno: { serve: (fn) => { handler = fn; }, env: { get: () => 'synthetic-service' } },
      fetch: async () => { deletes++; return new Response('{}'); },
    });
    const response = await handler(new Request('http://local/preregistro-cleanup', {
      method: 'POST', headers: { Authorization: 'Bearer shared-anon-key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [`preregistro/${prefix}/dni-1796800000000.jpg`] }),
    }));
    assert.equal(response.status, 403);
    assert.equal(deletes, 0);
  });
}

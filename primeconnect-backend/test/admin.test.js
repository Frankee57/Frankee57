import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/server.js';
import { createStore } from '../src/store/memoryStore.js';

const KEY = 'test-admin-key';
beforeEach(() => {
  process.env.ADMIN_API_KEY = KEY;
  process.env.UPLOADS_DIR = mkdtempSync(join(tmpdir(), 'pc-uploads-'));
});

describe('admin routes', () => {
  it('rejects requests without the admin key', async () => {
    const res = await request(createApp(createStore())).get('/admin/submissions');
    expect(res.status).toBe(401);
  });

  it('lists and updates a submission with the correct key', async () => {
    const store = createStore();
    const s = store.createSubmission({ type: 'contact', pays: 'FR', reference: 'REF-1', data: { nom: 'Ada' } });
    const app = createApp(store);
    const list = await request(app).get('/admin/submissions').set('x-admin-key', KEY);
    expect(list.body.total).toBe(1);
    const patch = await request(app).patch(`/admin/submissions/${s.id}`).set('x-admin-key', KEY).send({ status: 'lu' });
    expect(patch.body.status).toBe('lu');
  });

  it('exports submissions as CSV', async () => {
    const store = createStore();
    store.createSubmission({ type: 'contact', pays: 'FR', reference: 'REF-1', data: { nom: 'Ada' } });
    const res = await request(createApp(store)).get('/admin/export.csv').set('x-admin-key', KEY);
    expect(res.headers['content-type']).toMatch(/csv/);
    expect(res.text).toContain('REF-1');
  });

  it('streams a submission\'s uploaded file by id', async () => {
    const filePath = join(process.env.UPLOADS_DIR, 'file-1');
    writeFileSync(filePath, 'contenu du CV');
    const store = createStore();
    const s = store.createSubmission({
      type: 'carriere',
      reference: 'REF-CV',
      data: { nom: 'Ada', cv: { id: 'file-1', path: filePath, mimeType: 'application/pdf', sizeBytes: 13 } }
    });
    const app = createApp(store);
    const res = await request(app).get(`/admin/submissions/${s.id}/files/file-1`).set('x-admin-key', KEY);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(res.body).toString('utf8')).toBe('contenu du CV');
  });

  it('accepts the admin key as a query parameter, for plain download links', async () => {
    const filePath = join(process.env.UPLOADS_DIR, 'file-2');
    writeFileSync(filePath, 'document partenaire');
    const store = createStore();
    const s = store.createSubmission({
      type: 'partenaire',
      reference: 'REF-DOC',
      data: { centre: 'Atlas', documents: [{ id: 'file-2', path: filePath, mimeType: 'application/pdf', sizeBytes: 20 }] }
    });
    const res = await request(createApp(store)).get(`/admin/submissions/${s.id}/files/file-2?key=${KEY}`);
    expect(res.status).toBe(200);
    expect(Buffer.from(res.body).toString('utf8')).toBe('document partenaire');
  });

  it('404s for an unknown file id on a submission', async () => {
    const store = createStore();
    const s = store.createSubmission({ type: 'carriere', reference: 'REF-CV2', data: { nom: 'Bo' } });
    const res = await request(createApp(store)).get(`/admin/submissions/${s.id}/files/does-not-exist`).set('x-admin-key', KEY);
    expect(res.status).toBe(404);
  });
});

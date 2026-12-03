// validation.test.js — request schemas: unknown fields stripped, coercion, bounds, readable 400s.

const test = require('node:test');
const assert = require('node:assert');
const { validate, schemas } = require('../validation');

// Runs the middleware; returns { ok, body } on pass or { c, j } for the 400.
function run(schema, body) {
    const req = { body };
    let out = null;
    const res = { status(c) { out = { c }; return this; }, json(j) { out.j = j; } };
    validate(schema)(req, res, () => { out = { ok: true, body: req.body }; });
    return out;
}

test('unknown fields are stripped, strings trimmed and coerced', () => {
    const r = run(schemas.createUser,
        { username: ' bob ', password: 'x', role: 'admin', is_deleted: true, dailyCap: '5' });
    assert.deepEqual(r.body, { username: 'bob', password: 'x', role: 'admin', dailyCap: 5 });
    assert.equal(run(schemas.createUser, { username: 'a', password: 'b' }).body.role, 'user');
    assert.equal(run(schemas.chat, { sessionId: '3' }).body.sessionId, 3);
    assert.deepEqual(run(schemas.historyAdd, {}).body,
        { prompt: '', response: '', inputTokens: 0, outputTokens: 0, cost: 0 });
});

test('bad input is a 400 naming the field', () => {
    const r = run(schemas.createUser, { username: 'a', password: 'b', role: 'trainer' });
    assert.equal(r.c, 400);
    assert.match(r.j.error, /^role: /);
    assert.match(run(schemas.topup, { amount: '0' }).j.error, /^amount: amount must be > 0/);
    assert.equal(run(schemas.topup, { amount: 'Infinity' }).c, 400);
    assert.equal(run(schemas.updateProject, { targetRelease: 'v999' }).c, 400);
    assert.match(run(schemas.createProject, { name: 'n', projectId: 'a b' }).j.error,
        /projectId must be alphanumeric/);
});

test('null clears where the API allows it', () => {
    assert.equal(run(schemas.updateProject, { apiKey: null }).body.apiKey, null);
    assert.equal(run(schemas.dailyCap, { dailyCap: null }).body.dailyCap, null);
});

test('NUL is stripped from a chat prompt (Postgres TEXT cannot store it)', () => {
    assert.equal(run(schemas.chat, { prompt: 'a\u0000b' }).body.prompt, 'ab');
});

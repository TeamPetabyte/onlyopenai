// models.test.js — resolving the client's model and effort request (both straight from req.body).

const test = require('node:test');
const assert = require('node:assert');
const models = require('../lib/models');

const DEFAULT = 'gpt-5.6-terra';

test('resolveModel: an explicit known model is honoured, with its API path', () => {
    assert.deepEqual(models.resolveModel('gpt-5.6-sol', DEFAULT),
        { model: 'gpt-5.6-sol', path: 'responses' });
    assert.deepEqual(models.resolveModel('gpt-6-astra', DEFAULT),
        { model: 'gpt-6-astra', path: 'responses' });
    for (const m of ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra']) {
        assert.deepEqual(models.resolveModel(m, DEFAULT), { model: m, path: 'responses' });
    }
    assert.deepEqual(models.resolveModel('gpt-6.1-sol', DEFAULT),
        { model: 'gpt-6.1-sol', path: 'responses' });
    assert.deepEqual(models.resolveModel('gpt-6-sol', DEFAULT),
        { model: 'gpt-6-sol', path: 'responses' });
    assert.deepEqual(models.resolveModel('gpt-6-luna', DEFAULT),
        { model: 'gpt-6-luna', path: 'responses' });
    assert.deepEqual(models.resolveModel('gpt-5.5', DEFAULT),
        { model: 'gpt-5.5', path: 'chat' });
});

test('resolveModel: gpt-5.6 is an alias for sol', () => {
    assert.deepEqual(models.resolveModel('gpt-5.6', DEFAULT),
        { model: 'gpt-5.6-sol', path: 'responses' });
});

test('resolveModel: an unknown or missing model falls back to the deployment default', () => {
    for (const req of ['nope', '', null, undefined]) {
        assert.deepEqual(models.resolveModel(req, DEFAULT), { model: DEFAULT, path: 'responses' });
    }
});

test('resolveModel: prototype keys do not resolve to a model', () => {
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
        const r = models.resolveModel(key, DEFAULT);
        assert.equal(typeof r.model, 'string', `${key} produced ${typeof r.model}`);
        assert.equal(r.model, DEFAULT);
    }
});

test('resolveEffort: the three valid values pass through', () => {
    for (const e of ['low', 'medium', 'high']) assert.equal(models.resolveEffort(e), e);
});

test('resolveEffort: retired values map to the nearest survivor', () => {
    // browsers still hold max/xhigh/none in localStorage; mapping beats silently resetting
    assert.equal(models.resolveEffort('max'), 'high');
    assert.equal(models.resolveEffort('xhigh'), 'high');
    assert.equal(models.resolveEffort('none'), 'low');
});

test('resolveEffort: anything unrecognised becomes the default', () => {
    for (const e of ['zzz', '', null, undefined, 42]) {
        assert.equal(models.resolveEffort(e), 'medium');
    }
});

test('resolveEffort: always returns one of the valid efforts, never a function', () => {
    // EFFORT_ALIASES['constructor'] once returned Object, which JSON.stringify silently dropped
    for (const key of ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty']) {
        const got = models.resolveEffort(key);
        assert.equal(typeof got, 'string', `${key} produced a ${typeof got}`);
        assert.ok(models.VALID_EFFORTS.includes(got), `${key} produced ${got}`);
    }
});

test('every allowed model declares a path the chat loop understands', () => {
    for (const [id, cfg] of Object.entries(models.ALLOWED_MODELS)) {
        assert.ok(['responses', 'chat'].includes(cfg.path), `${id} has path ${cfg.path}`);
        assert.equal(typeof cfg.label, 'string');
    }
});

test('every alias points at a real model', () => {
    for (const [alias, target] of Object.entries(models.MODEL_ALIASES)) {
        assert.ok(models.ALLOWED_MODELS[target], `${alias} → ${target}, which is not allowed`);
    }
});

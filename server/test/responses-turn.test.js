// responses-turn.test.js — Responses API context threading with store:false.
// Every call must carry the previous turn's reasoning + function_call itself; no previous_response_id.
// Uses a fake client — no network, no cost.

const test = require('node:test');
const assert = require('node:assert');
const createAiTools = require('../services/ai/tools');

const { runResponsesTurn } = createAiTools({
    ai: {
        HAS_API_KEY: true,
        openai: null,
        getVectorStoreId: () => null,
        markProjectKeyInvalid: async () => null,
        KNOWLEDGE_DIR: __dirname,
    },
});

function streamOf(events) {
    return { async *[Symbol.asyncIterator]() { for (const ev of events) yield ev; } };
}

/** client ปลอมที่บันทึก args ของทุก call ไว้ให้ตรวจ */
function fakeClient(turns) {
    const seen = [];
    return {
        seen,
        responses: {
            create: async (args) => {
                seen.push(structuredClone(args));
                return streamOf(turns[seen.length - 1] || []);
            },
        },
    };
}

const TOOL_CALL_ITEM = {
    type: 'function_call', id: 'fc_1', call_id: 'call_1',
    name: 'no_such_tool', arguments: '{"q":"x"}',
};

// turn 1: โมเดลขอเรียก tool | turn 2: ตอบเป็นข้อความ
const TURNS = [
    [
        { type: 'response.output_item.added', item: { id: 'fc_1', type: 'function_call', call_id: 'call_1', name: 'no_such_tool' } },
        { type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"q":"x"}' },
        { type: 'response.completed', response: {
            id: 'resp_1', usage: { input_tokens: 100, output_tokens: 20 },
            output: [{ type: 'reasoning', id: 'rs_1', encrypted_content: 'enc' }, TOOL_CALL_ITEM] } },
    ],
    [
        { type: 'response.output_text.delta', delta: 'คำตอบสุดท้าย' },
        { type: 'response.completed', response: {
            id: 'resp_2', usage: { input_tokens: 250, output_tokens: 40 },
            output: [{ type: 'message', id: 'msg_1' }] } },
    ],
];

async function run(turns = TURNS, opts = {}) {
    const oai = fakeClient(turns);
    const acc = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, reasoningTokens: 0, fullText: '' };
    const events = [];
    await runResponsesTurn({
        oai, userId: 1, model: 'gpt-5.6-sol', effort: 'medium',
        instructions: 'SYSTEM PROMPT', userPrompt: 'ช่วยดูโค้ดนี้',
        history: opts.history || [], tools: [],
        sendEvent: (e) => events.push(e), acc,
        isAborted: () => false, setStream: () => {},
    });
    return { calls: oai.seen, acc, events };
}

test('responses turn: ไม่ขอให้ OpenAI เก็บบทสนทนา และไม่อ้าง previous_response_id', async () => {
    const { calls } = await run();
    assert.equal(calls.length, 2);
    for (const c of calls) {
        assert.equal(c.store, false, 'ทุก call ต้อง store:false');
        assert.equal(c.previous_response_id, undefined, 'ห้ามอ้าง state ฝั่งผู้ให้บริการ');
        assert.deepEqual(c.include, ['reasoning.encrypted_content']);
        assert.equal(c.instructions, 'SYSTEM PROMPT', 'system prompt ต้องส่งใหม่ทุก call');
    }
});

test('responses turn: turn ถัดไปพก reasoning, function_call และผลของ tool ไปเอง', async () => {
    const { calls } = await run();
    const first = calls[0].input;
    assert.deepEqual(first, [{ role: 'user', content: 'ช่วยดูโค้ดนี้' }]);

    const second = calls[1].input;
    const types = second.map(i => i.type || `role:${i.role}`);
    assert.deepEqual(types, ['role:user', 'reasoning', 'function_call', 'function_call_output']);
    assert.equal(second[2].call_id, 'call_1');
    assert.equal(second[3].call_id, 'call_1');
    assert.match(second[3].output, /Unknown tool/);
});

test('responses turn: ประวัติของห้องแชทถูกส่งไปก่อนข้อความล่าสุด', async () => {
    const { calls } = await run(TURNS, { history: [
        { role: 'user', content: 'คำถามก่อนหน้า' },
        { role: 'assistant', content: 'คำตอบก่อนหน้า' },
    ] });
    assert.deepEqual(calls[0].input.map(i => i.content),
        ['คำถามก่อนหน้า', 'คำตอบก่อนหน้า', 'ช่วยดูโค้ดนี้']);
});

test('responses turn: usage รวมจากทุก call — ไม่ใช่แค่ call สุดท้าย', async () => {
    const { acc } = await run();
    assert.equal(acc.inputTokens, 350);
    assert.equal(acc.outputTokens, 60);
    assert.equal(acc.fullText, 'คำตอบสุดท้าย');
    assert.equal(acc.apiCalls, 2);
});

test('responses turn: คำตอบที่ถูกตัดจะขอต่อโดยยังพก context เดิมไว้', async () => {
    const truncated = [
        [
            { type: 'response.output_text.delta', delta: 'ครึ่งแรก' },
            { type: 'response.incomplete', response: {
                id: 'resp_1', usage: { input_tokens: 10, output_tokens: 5 },
                incomplete_details: { reason: 'max_output_tokens' },
                output: [{ type: 'message', id: 'msg_1' }] } },
        ],
        [
            { type: 'response.output_text.delta', delta: 'ครึ่งหลัง' },
            { type: 'response.completed', response: { id: 'resp_2', usage: { input_tokens: 12, output_tokens: 6 }, output: [] } },
        ],
    ];
    const { calls, acc } = await run(truncated);
    assert.equal(acc.fullText, 'ครึ่งแรกครึ่งหลัง');
    const second = calls[1].input;
    assert.equal(second.length, 3, 'user เดิม + message ที่ถูกตัด + คำสั่งให้เขียนต่อ');
    assert.match(second[2].content, /Continue exactly where you left off/);
});

test('responses turn: Stop กลาง call หลัง tool call — call ที่ถูกตัดยังถูกคิดเงินแบบประมาณ', async () => {
    let aborted = false;
    const oai = fakeClient([TURNS[0], [{ type: 'response.output_text.delta', delta: 'x'.repeat(700) }]]);
    const acc = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, reasoningTokens: 0, fullText: '' };
    await runResponsesTurn({
        oai, userId: 1, model: 'gpt-6.1-sol', effort: 'low', instructions: 'i'.repeat(350), userPrompt: 'hi',
        history: [], tools: [], acc, setStream() {}, release: null,
        sendEvent(ev) { if (ev.type === 'chunk') aborted = true; },   // user presses Stop on the first text
        isAborted: () => aborted,
    });
    assert.ok(acc.inputTokens > 100 + 100, 'call 2 input estimated on top of call 1');
    assert.strictEqual(acc.outputTokens, 20 + 200);
});

test('responses turn: ครบโควตา tool แล้วมีแค่ประโยคนำ — ยังบังคับให้ตอบจริง', async () => {
    const withPreamble = [{ type: 'response.output_text.delta', delta: 'checking… ' }, ...TURNS[0]];
    const oai = fakeClient([withPreamble, withPreamble, withPreamble, TURNS[1]]);
    const acc = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, reasoningTokens: 0, fullText: '' };
    await runResponsesTurn({
        oai, userId: 1, model: 'gpt-6.1-sol', effort: 'low', instructions: 'sys', userPrompt: 'hi',
        history: [], tools: [], acc, sendEvent() {}, setStream() {}, release: null, isAborted: () => false,
    });
    assert.strictEqual(oai.seen.length, 4);
    assert.strictEqual(oai.seen[3].tool_choice, 'none');
    assert.match(acc.fullText, /คำตอบสุดท้าย$/);
});

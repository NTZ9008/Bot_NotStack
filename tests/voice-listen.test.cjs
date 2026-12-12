const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PcmMixer } = require('../apps/backend/dist/voice-listen/pcm-mixer');
const { VoiceListenService } = require('../apps/backend/dist/voice-listen/voice-listen.service');
const { VoiceListenController } = require('../apps/backend/dist/voice-listen/voice-listen.controller');

const FRAME = 960; // 480 samples × 2 ไบต์

const frameOf = (value, count = 1) => {
    const buf = Buffer.alloc(FRAME * count);
    for (let i = 0; i < buf.length; i += 2) buf.writeInt16LE(value, i);
    return buf;
};

test('mixer waits for 60ms of audio before playing a speaker', () => {
    const mixer = new PcmMixer();
    mixer.push('a', frameOf(100, 2));
    assert.equal(mixer.next(), null);
    mixer.push('a', frameOf(100));
    const frame = mixer.next();
    assert.equal(frame.length, FRAME);
    assert.equal(frame.readInt16LE(0), 100);
    // เริ่มเล่นแล้ว เฟรมที่เหลือออกทีละเฟรมโดยไม่ต้องรอสะสม
    assert.equal(mixer.next().readInt16LE(FRAME - 2), 100);
    assert.equal(mixer.next().readInt16LE(0), 100);
    assert.equal(mixer.next(), null);
});

test('mixer sums speakers and clamps to 16-bit', () => {
    const mixer = new PcmMixer();
    mixer.push('a', frameOf(30000, 3));
    mixer.push('b', frameOf(10000, 3));
    mixer.push('c', frameOf(-500, 3));
    assert.equal(mixer.next().readInt16LE(0), 32767);
    mixer.remove('a');
    assert.equal(mixer.next().readInt16LE(0), 9500);
});

test('mixer drops old audio beyond half a second', () => {
    const mixer = new PcmMixer();
    mixer.push('a', frameOf(1, 25));
    mixer.push('a', frameOf(2, 5));
    let frames = 0;
    let first;
    for (let frame; (frame = mixer.next()); frames++) first ??= frame.readInt16LE(0);
    assert.equal(frames, 25);
    assert.equal(first, 1);
});

test('service clock sends mixed frames and a keepalive to listeners', () => {
    const service = new VoiceListenService({});
    const mixer = new PcmMixer();
    const got = [];
    let closed = false;
    const session = {
        guildId: '1',
        connection: { state: { status: 'ready' } },
        mixer,
        streams: new Map(),
        sinks: new Set(),
        lastSentAt: Date.now(),
        emptySince: null,
    };
    service.sessions.set('1', session);
    service.subscribe('1', { write: (f) => got.push(f), close: () => (closed = true) });
    mixer.push('a', frameOf(7, 3));

    service.nextAt = 0;
    service.tick(60); // ส่งได้สูงสุด 5 เฟรมต่อรอบ แต่มีเสียงแค่ 3
    assert.equal(got.length, 3);
    assert.equal(got[0].readInt16LE(0), 7);

    session.lastSentAt = Date.now() - 20_000;
    service.tick(service.nextAt);
    assert.equal(got.length, 4);
    assert.equal(got[3].readInt16LE(0), 0);

    service.detach(session);
    assert.equal(closed, true);
    assert.throws(() => service.subscribe('1', { write() {}, close() {} }));
});

test('VoiceListenService.detach idempotently cleans up speaker streams and deletes OpusScript decoders', () => {
    const service = new VoiceListenService({});
    const mixer = new PcmMixer();
    let deleteCount = 0;
    let destroyCount = 0;
    const fakeStream = Object.assign(new EventEmitter(), {
        destroyed: false,
        destroy() {
            this.destroyed = true;
            destroyCount++;
            // Intentionally do NOT emit 'close' to ensure detach still frees WASM decoder
        },
    });
    const fakeDecoder = {
        delete() {
            deleteCount++;
        },
    };
    const session = {
        guildId: 'g-cleanup',
        connection: { state: { status: 'ready' } },
        mixer,
        streams: new Map(),
        sinks: new Set(),
        lastSentAt: Date.now(),
        emptySince: null,
    };
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        session.streams.delete('u1');
        session.mixer.remove('u1');
        fakeDecoder.delete();
        if (!fakeStream.destroyed) fakeStream.destroy();
    };
    fakeStream.once('close', cleanup);
    session.streams.set('u1', { stream: fakeStream, decoder: fakeDecoder, cleanup });
    service.sessions.set('g-cleanup', session);

    service.detach(session);
    assert.equal(session.streams.size, 0);
    assert.equal(deleteCount, 1);
    assert.equal(destroyCount, 1);

    // Late close event must not double-free WASM decoder
    fakeStream.emit('close');
    assert.equal(deleteCount, 1);
});

test('VoiceListenController delegates status/join/leave, does not emit 200 headers on 404 subscribe, and revalidates sessions', async (t) => {
    const intervals = [];
    t.mock.method(globalThis, 'setInterval', (fn) => {
        const handle = { fn, cleared: false, unref() {} };
        intervals.push(handle);
        return handle;
    });
    t.mock.method(globalThis, 'clearInterval', (handle) => {
        if (handle) handle.cleared = true;
    });

    let capturedSink = null;
    let subscribeShouldThrow = false;
    let unsubscribed = 0;
    const voiceStub = {
        status: (gid) => ({ guildId: gid, connected: true, channelId: 'c1', speakers: [], listeners: 1 }),
        join: async (gid, cid) => ({ guildId: gid, connected: true, channelId: cid, speakers: [], listeners: 0 }),
        leave: () => {},
        subscribe(_gid, sink) {
            if (subscribeShouldThrow) throw new Error('Not in voice channel');
            capturedSink = sink;
            return () => {
                unsubscribed++;
            };
        },
    };
    let accessLevel = 'manage';
    let sessionValid = true;
    const controller = new VoiceListenController(
        voiceStub,
        { resolve: async () => accessLevel },
        { validateSession: async () => (sessionValid ? { id: 10, role: 'USER', tokenVersion: 1 } : null) },
    );

    assert.equal(controller.status('g1').connected, true);
    const joinAudit = {};
    assert.equal((await controller.join('g1', { channelId: 'c2' }, joinAudit)).channelId, 'c2');
    assert.equal(joinAudit.action, 'voice_listen.join');
    const leaveAudit = {};
    assert.deepEqual(controller.leave('g1', leaveAudit), { success: true });
    assert.equal(leaveAudit.action, 'voice_listen.leave');

    const makeReqRes = () => {
        const req = Object.assign(new EventEmitter(), { authSessionId: 's1' });
        const writes = [];
        const res = Object.assign(new EventEmitter(), {
            destroyed: false,
            writableEnded: false,
            writableLength: 0,
            statusCode: 0,
            headers: {},
            status(c) {
                this.statusCode = c;
                return this;
            },
            setHeader(k, v) {
                this.headers[k] = v;
            },
            flushHeaders() {},
            write(buf) {
                writes.push(buf);
            },
            end() {
                this.writableEnded = true;
            },
            destroy() {
                this.destroyed = true;
            },
        });
        return { req, res, writes };
    };

    // Subscribe throwing before headers sent leaves res untouched and releases connection slot
    subscribeShouldThrow = true;
    const failRR = makeReqRes();
    assert.throws(() => controller.stream('g1', { id: 10, tokenVersion: 1 }, failRR.req, failRR.res), /Not in voice channel/);
    assert.equal(failRR.res.statusCode, 0);
    assert.equal(failRR.res.writableEnded, false);
    subscribeShouldThrow = false;

    // Happy stream + writing frame + slow consumer check + access revocation
    const okRR = makeReqRes();
    controller.stream('g1', { id: 10, tokenVersion: 1 }, okRR.req, okRR.res);
    assert.equal(okRR.res.statusCode, 200);
    capturedSink.write(Buffer.from([1, 2, 3, 4]));
    assert.equal(okRR.writes.length, 1);

    // Recheck while valid keeps stream open
    intervals.at(-1).fn();
    await new Promise((r) => setImmediate(r));
    assert.equal(okRR.res.writableEnded, false);

    // Recheck when access downgraded closes stream
    accessLevel = 'view';
    intervals.at(-1).fn();
    await new Promise((r) => setImmediate(r));
    assert.equal(okRR.res.writableEnded, true);
    assert.equal(unsubscribed, 1);

    // Recheck when session invalidated closes stream
    accessLevel = 'manage';
    sessionValid = false;
    const okRR2 = makeReqRes();
    controller.stream('g1', { id: 10, tokenVersion: 1 }, okRR2.req, okRR2.res);
    intervals.at(-1).fn();
    await new Promise((r) => setImmediate(r));
    assert.equal(okRR2.res.writableEnded, true);

    // Slow consumer destroys response
    sessionValid = true;
    const slowRR = makeReqRes();
    controller.stream('g1', { id: 10, tokenVersion: 1 }, slowRR.req, slowRR.res);
    slowRR.res.writableLength = 512 * 1024;
    assert.throws(() => capturedSink.write(Buffer.from([0])), /slow consumer/);
    assert.equal(slowRR.res.destroyed, true);
    slowRR.req.emit('close');

    // Enforces MAX_PER_USER = 3
    const rr1 = makeReqRes();
    const rr2 = makeReqRes();
    const rr3 = makeReqRes();
    const rr4 = makeReqRes();
    controller.stream('g1', { id: 11, tokenVersion: 1 }, rr1.req, rr1.res);
    controller.stream('g1', { id: 11, tokenVersion: 1 }, rr2.req, rr2.res);
    controller.stream('g1', { id: 11, tokenVersion: 1 }, rr3.req, rr3.res);
    assert.throws(() => controller.stream('g1', { id: 11, tokenVersion: 1 }, rr4.req, rr4.res));
    rr1.req.emit('close');
    rr2.req.emit('close');
    rr3.req.emit('close');
});

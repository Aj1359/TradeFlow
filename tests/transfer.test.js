'use strict';

process.env.NODE_ENV = 'test';

const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/db/pool');
const migrate = require('../src/db/migrate');

// ─── Setup / Teardown ──────────────────────────────────────────────────────

beforeAll(async () => {
    await migrate();
});

afterAll(async () => {
    await pool.end();
});

afterEach(async () => {
    // Clean up between tests
    await pool.query('DELETE FROM transactions');
    await pool.query('DELETE FROM users');
});

// ─── Helpers ───────────────────────────────────────────────────────────────

async function createUser(name, balance = 1000) {
    const res = await request(app)
        .post('/users')
        .send({ name, initial_balance: balance });
    expect(res.status).toBe(201);
    return res.body.data;
}

// ─── User Endpoints ────────────────────────────────────────────────────────

describe('POST /users', () => {
    it('should create a user with the given balance and return an api_key', async () => {
        const res = await request(app)
            .post('/users')
            .send({ name: 'Alice', initial_balance: 500 });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.name).toBe('Alice');
        expect(parseFloat(res.body.data.balance)).toBe(500);
        expect(res.body.data.api_key).toBeDefined();
    });

    it('should create a user with 0 balance when not specified', async () => {
        const res = await request(app).post('/users').send({ name: 'Bob' });
        expect(res.status).toBe(201);
        expect(parseFloat(res.body.data.balance)).toBe(0);
    });

    it('should reject negative initial balance', async () => {
        const res = await request(app)
            .post('/users')
            .send({ name: 'Bad', initial_balance: -100 });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should reject missing name', async () => {
        const res = await request(app)
            .post('/users')
            .send({ initial_balance: 100 });
        expect(res.status).toBe(400);
    });
});

describe('GET /users/:id/balance', () => {
    it('should return the user balance', async () => {
        const user = await createUser('Charlie', 750);
        const res = await request(app).get(`/users/${user.id}/balance`);
        expect(res.status).toBe(200);
        expect(parseFloat(res.body.data.balance)).toBe(750);
    });

    it('should return 404 for unknown user', async () => {
        const res = await request(app).get(
            '/users/00000000-0000-0000-0000-000000000000/balance'
        );
        expect(res.status).toBe(404);
    });
});

// ─── Transfer Endpoint ─────────────────────────────────────────────────────

describe('POST /transfer', () => {
    it('✅ happy path — transfers money correctly', async () => {
        const alice = await createUser('Alice', 1000);
        const bob = await createUser('Bob', 0);

        const res = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: 250,
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.status).toBe('success');

        // Verify balances updated in DB
        const aliceRes = await request(app).get(`/users/${alice.id}/balance`);
        const bobRes = await request(app).get(`/users/${bob.id}/balance`);
        expect(parseFloat(aliceRes.body.data.balance)).toBe(750);
        expect(parseFloat(bobRes.body.data.balance)).toBe(250);
    });

    it('❌ auth failure — wrong api key returns 401', async () => {
        const alice = await createUser('Alice', 1000);
        const bob = await createUser('Bob', 0);

        const res = await request(app).post('/transfer')
            .set('x-api-key', 'wrong-key-or-someones-else')
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: 250,
            });

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('❌ insufficient funds — returns 400 and logs failed transaction', async () => {
        const alice = await createUser('Alice', 100);
        const bob = await createUser('Bob', 0);

        const res = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: 500,
            });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('INSUFFICIENT_FUNDS');
        expect(res.body.data.status).toBe('failed');

        // Balances must remain unchanged
        const aliceRes = await request(app).get(`/users/${alice.id}/balance`);
        const bobRes = await request(app).get(`/users/${bob.id}/balance`);
        expect(parseFloat(aliceRes.body.data.balance)).toBe(100);
        expect(parseFloat(bobRes.body.data.balance)).toBe(0);
    });

    it('❌ self-transfer — rejected by validation', async () => {
        const alice = await createUser('Alice', 500);

        const res = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: alice.id,
                amount: 100,
            });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('❌ negative amount — rejected by Joi', async () => {
        const alice = await createUser('Alice', 500);
        const bob = await createUser('Bob', 0);

        const res = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: -50,
            });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('❌ zero amount — rejected by Joi', async () => {
        const alice = await createUser('Alice', 500);
        const bob = await createUser('Bob', 0);

        const res = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: 0,
            });

        expect(res.status).toBe(400);
    });

    it('❌ non-existent sender — returns 404', async () => {
        const bob = await createUser('Bob', 0);

        const res = await request(app).post('/transfer')
            .set('x-api-key', 'any-key-here')
            .send({
                sender_id: '00000000-0000-0000-0000-000000000000',
                receiver_id: bob.id,
                amount: 100,
            });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('USER_NOT_FOUND');
    });

    it('✅ idempotency — duplicate key returns cached result', async () => {
        const alice = await createUser('Alice', 1000);
        const bob = await createUser('Bob', 0);
        const idemKey = 'txn-unique-key-abc123';

        // First request
        const res1 = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: 100,
                idempotency_key: idemKey,
            });
        expect(res1.status).toBe(201);

        // Duplicate request with same key
        const res2 = await request(app).post('/transfer')
            .set('x-api-key', alice.api_key)
            .send({
                sender_id: alice.id,
                receiver_id: bob.id,
                amount: 100,
                idempotency_key: idemKey,
            });
        expect(res2.status).toBe(200);
        expect(res2.body.cached).toBe(true);
        expect(res2.body.data.id).toBe(res1.body.data.id);

        // Balance should only have changed ONCE
        const aliceRes = await request(app).get(`/users/${alice.id}/balance`);
        expect(parseFloat(aliceRes.body.data.balance)).toBe(900);
    });

    it('✅ concurrent transfers — no race condition or double spend', async () => {
        const alice = await createUser('Alice', 500);
        const bob = await createUser('Bob', 0);

        // Fire 5 concurrent transfers of 100 each (only 5 should succeed)
        const transfers = Array.from({ length: 5 }, (_, i) =>
            request(app).post('/transfer')
                .set('x-api-key', alice.api_key)
                .send({
                    sender_id: alice.id,
                    receiver_id: bob.id,
                    amount: 100,
                })
        );

        const results = await Promise.all(transfers);
        const successes = results.filter((r) => r.status === 201);
        const failures = results.filter((r) => r.status === 400);

        expect(successes.length).toBe(5);
        expect(failures.length).toBe(0);

        const aliceRes = await request(app).get(`/users/${alice.id}/balance`);
        const bobRes = await request(app).get(`/users/${bob.id}/balance`);
        expect(parseFloat(aliceRes.body.data.balance)).toBe(0);
        expect(parseFloat(bobRes.body.data.balance)).toBe(500);
    });
});

// ─── Health Check ──────────────────────────────────────────────────────────

describe('GET /health', () => {
    it('should return 200 ok', async () => {
        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
    });
});

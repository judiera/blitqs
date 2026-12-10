// A sign-in with a default password gives a token that only allows choosing a new password.
const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config');
const { auth, adminAuth, passwordChangeAuth } = require('../middleware/auth');
const { isDefaultPassword } = require('../routes/auth');

const run = (middleware, payload) => {
    const token = jwt.sign(payload, jwtSecret, { expiresIn: '5m' });
    const req = { header: (name) => (name === 'x-auth-token' ? token : undefined) };
    const res = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        send(body) { this.body = body; return this; },
    };
    let passed = false;
    middleware(req, res, () => { passed = true; });
    return { passed, res, req };
};

test('default passwords: "admin" and the user name, any case', () => {
    expect(isDefaultPassword('admin', 'admin')).toBe(true);
    expect(isDefaultPassword('Marie', 'MARIE')).toBe(true);
    expect(isDefaultPassword('agent1', ' Admin ')).toBe(true);
    expect(isDefaultPassword('admin', 'S3cret!')).toBe(false);
});

test('a restricted token is refused everywhere except the password change', () => {
    const restricted = { agentID: 1, agentName: 'admin', role: 'admin', mustChangePassword: true };
    for (const mw of [auth, adminAuth]) {
        const { passed, res } = run(mw, restricted);
        expect(passed).toBe(false);
        expect(res.statusCode).toBe(403);
        expect(res.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    }
    const { passed, req } = run(passwordChangeAuth, restricted);
    expect(passed).toBe(true);
    expect(req.agent.agentName).toBe('admin');
});

test('a normal token still works', () => {
    expect(run(auth, { agentID: 2, agentName: 'marie', role: 'agent' }).passed).toBe(true);
    expect(run(adminAuth, { agentID: 1, agentName: 'admin', role: 'admin' }).passed).toBe(true);
    expect(run(adminAuth, { agentID: 2, agentName: 'marie', role: 'agent' }).res.statusCode).toBe(403);
});

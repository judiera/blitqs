const jwt = require('jsonwebtoken');
const { jwtSecret, db: dbConfig } = require('../config');

function readToken(req, res, { allowPasswordChange = false } = {}) {
    const token = req.header('x-auth-token');
    if (!token) {
        res.status(401).send('No token, authorization denied');
        return null;
    }
    let decoded;
    try {
        decoded = jwt.verify(token, jwtSecret);
    } catch (err) {
        res.status(401).send('Token is not valid');
        return null;
    }
    // Opened on the other database (demo mode switched on or off since): the agent IDs do not match
    if ((decoded.db || dbConfig.baseName) !== dbConfig.name) {
        res.status(401).send('Session opened in another mode (demo or real), sign in again');
        return null;
    }
    // Signed in with a default password: the token is only good for choosing a new one
    if (decoded.mustChangePassword && !allowPasswordChange) {
        res.status(403).json({
            error: 'Choose a new password first (the default password must be changed).',
            code: 'PASSWORD_CHANGE_REQUIRED',
        });
        return null;
    }
    return decoded;
}

// Any logged-in agent or admin
const auth = (req, res, next) => {
    const decoded = readToken(req, res);
    if (!decoded) return;
    req.agent = decoded;
    next();
};

// Admins only
const adminAuth = (req, res, next) => {
    const decoded = readToken(req, res);
    if (!decoded) return;
    if (decoded.role !== 'admin') {
        return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
    }
    req.agent = decoded;
    next();
};

// Any logged-in user, including one who still has to replace a default password (PUT /auth/password)
const passwordChangeAuth = (req, res, next) => {
    const decoded = readToken(req, res, { allowPasswordChange: true });
    if (!decoded) return;
    req.agent = decoded;
    next();
};

module.exports = { auth, adminAuth, passwordChangeAuth };

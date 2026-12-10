// config.js stops the process without a JWT secret; tests never sign real tokens.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret-0123';
process.env.NODE_ENV = 'production'; // silences Sequelize query logging

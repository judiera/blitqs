const bcrypt = require('bcryptjs');
const db = require('./models');

async function resetAdminPassword() {
    try {
        // Wait for database connection
        await db.sequelize.sync();
        console.log('Database connected');

        // Find admin user
        const agent = await db.Agent.findOne({ 
            where: { agentName: 'admin' } 
        });

        if (!agent) {
            console.log('ERROR: Admin user not found in database');
            console.log('Creating new admin user...');
            
            // Create new admin if not exists
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash('admin', salt);
            
            await db.Agent.create({
                agentName: 'admin',
                password: hashedPassword,
                serviceCodeList: [],
                priorityServiceCodeList: [],
                screenID: '0',
                agentCounter: 'none'
            });
            
            console.log('SUCCESS: New admin user created');
            console.log('Username: admin');
            console.log('Password: admin');
        } else {
            // Reset existing admin password
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash('admin', salt);
            
            agent.password = hashedPassword;
            await agent.save();
            
            console.log('SUCCESS: Admin password has been reset');
            console.log('Username: admin');
            console.log('Password: admin');
        }

        process.exit(0);
    } catch (err) {
        console.error('ERROR resetting password:', err);
        process.exit(1);
    }
}

resetAdminPassword();

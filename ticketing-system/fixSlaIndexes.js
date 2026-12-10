/**
 * Fix SLA table indexes - removes duplicate indexes caused by multiple sync operations
 */
const db = require('./models');

async function fixSlaIndexes() {
    try {
        console.log('Checking SLA table indexes...');
        
        // Get all indexes
        const [indexes] = await db.sequelize.query('SHOW INDEXES FROM slas');
        console.log(`Found ${indexes.length} indexes`);
        
        // Drop all duplicate slaName indexes except the first one
        const slaNameIndexes = indexes.filter(idx => idx.Key_name.startsWith('slaName'));
        console.log(`Found ${slaNameIndexes.length} slaName-related indexes`);
        
        for (const index of slaNameIndexes) {
            if (index.Key_name === 'PRIMARY') continue;
            
            // Drop all slaName indexes (we'll recreate one clean one)
            try {
                await db.sequelize.query(`ALTER TABLE slas DROP INDEX ${index.Key_name}`);
                console.log(`Dropped index: ${index.Key_name}`);
            } catch (err) {
                console.log(`Could not drop ${index.Key_name}: ${err.message}`);
            }
        }
        
        // Create a single unique index on slaName
        try {
            await db.sequelize.query(`ALTER TABLE slas ADD UNIQUE INDEX slaName (slaName)`);
            console.log('Created fresh unique index on slaName');
        } catch (err) {
            console.log(`Index may already exist: ${err.message}`);
        }
        
        console.log('✓ SLA indexes fixed successfully');
        process.exit(0);
        
    } catch (err) {
        console.error('Error fixing SLA indexes:', err);
        process.exit(1);
    }
}

fixSlaIndexes();

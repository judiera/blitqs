/**
 * Add Database Indexes for Performance Optimization
 * 
 * This script adds indexes to frequently queried columns to improve query performance.
 * Run this once after updating the codebase.
 * 
 * Usage: node addIndexes.js
 */

const db = require('./models');

async function addIndexes() {
  try {
    console.log('Adding database indexes for performance optimization...\n');

    // Get query interface
    const queryInterface = db.sequelize.getQueryInterface();

    // Tickets table indexes
    console.log('Adding indexes to Tickets table...');
    await queryInterface.addIndex('Tickets', ['statusID'], {
      name: 'idx_tickets_statusID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_statusID already exists'));

    await queryInterface.addIndex('Tickets', ['serviceID'], {
      name: 'idx_tickets_serviceID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_serviceID already exists'));

    await queryInterface.addIndex('Tickets', ['agentID'], {
      name: 'idx_tickets_agentID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_agentID already exists'));

    await queryInterface.addIndex('Tickets', ['counterID'], {
      name: 'idx_tickets_counterID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_counterID already exists'));

    await queryInterface.addIndex('Tickets', ['createdAt'], {
      name: 'idx_tickets_createdAt',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_createdAt already exists'));

    await queryInterface.addIndex('Tickets', ['statusID', 'serviceID'], {
      name: 'idx_tickets_status_service',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_status_service already exists'));

    await queryInterface.addIndex('Tickets', ['statusID', 'agentID'], {
      name: 'idx_tickets_status_agent',
      concurrently: true
    }).catch(() => console.log('  - idx_tickets_status_agent already exists'));

    // TicketHistory table indexes
    console.log('\nAdding indexes to TicketHistories table...');
    await queryInterface.addIndex('TicketHistories', ['ticketID'], {
      name: 'idx_tickethistories_ticketID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickethistories_ticketID already exists'));

    await queryInterface.addIndex('TicketHistories', ['agentID'], {
      name: 'idx_tickethistories_agentID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickethistories_agentID already exists'));

    await queryInterface.addIndex('TicketHistories', ['statusID'], {
      name: 'idx_tickethistories_statusID',
      concurrently: true
    }).catch(() => console.log('  - idx_tickethistories_statusID already exists'));

    await queryInterface.addIndex('TicketHistories', ['createdAt'], {
      name: 'idx_tickethistories_createdAt',
      concurrently: true
    }).catch(() => console.log('  - idx_tickethistories_createdAt already exists'));

    // Services table indexes
    console.log('\nAdding indexes to Services table...');
    await queryInterface.addIndex('Services', ['parent'], {
      name: 'idx_services_parent',
      concurrently: true
    }).catch(() => console.log('  - idx_services_parent already exists'));

    await queryInterface.addIndex('Services', ['hasChild'], {
      name: 'idx_services_hasChild',
      concurrently: true
    }).catch(() => console.log('  - idx_services_hasChild already exists'));

    // Agents table indexes
    console.log('\nAdding indexes to Agents table...');
    await queryInterface.addIndex('Agents', ['username'], {
      name: 'idx_agents_username',
      unique: true,
      concurrently: true
    }).catch(() => console.log('  - idx_agents_username already exists'));

    await queryInterface.addIndex('Agents', ['counterID'], {
      name: 'idx_agents_counterID',
      concurrently: true
    }).catch(() => console.log('  - idx_agents_counterID already exists'));

    await queryInterface.addIndex('Agents', ['role'], {
      name: 'idx_agents_role',
      concurrently: true
    }).catch(() => console.log('  - idx_agents_role already exists'));

    // EmergencyInfo table indexes
    console.log('\nAdding indexes to EmergencyInfos table...');
    await queryInterface.addIndex('EmergencyInfos', ['enabled'], {
      name: 'idx_emergencyinfos_enabled',
      concurrently: true
    }).catch(() => console.log('  - idx_emergencyinfos_enabled already exists'));

    await queryInterface.addIndex('EmergencyInfos', ['priority'], {
      name: 'idx_emergencyinfos_priority',
      concurrently: true
    }).catch(() => console.log('  - idx_emergencyinfos_priority already exists'));

    await queryInterface.addIndex('EmergencyInfos', ['startAt'], {
      name: 'idx_emergencyinfos_startAt',
      concurrently: true
    }).catch(() => console.log('  - idx_emergencyinfos_startAt already exists'));

    await queryInterface.addIndex('EmergencyInfos', ['endAt'], {
      name: 'idx_emergencyinfos_endAt',
      concurrently: true
    }).catch(() => console.log('  - idx_emergencyinfos_endAt already exists'));

    // BreakingNews table indexes
    console.log('\nAdding indexes to BreakingNews table...');
    await queryInterface.addIndex('BreakingNews', ['enabled'], {
      name: 'idx_breakingnews_enabled',
      concurrently: true
    }).catch(() => console.log('  - idx_breakingnews_enabled already exists'));

    await queryInterface.addIndex('BreakingNews', ['order'], {
      name: 'idx_breakingnews_order',
      concurrently: true
    }).catch(() => console.log('  - idx_breakingnews_order already exists'));

    // SLAs table indexes
    console.log('\nAdding indexes to SLAs table...');
    await queryInterface.addIndex('SLAs', ['serviceID'], {
      name: 'idx_slas_serviceID',
      concurrently: true
    }).catch(() => console.log('  - idx_slas_serviceID already exists'));

    await queryInterface.addIndex('SLAs', ['priority'], {
      name: 'idx_slas_priority',
      concurrently: true
    }).catch(() => console.log('  - idx_slas_priority already exists'));

    // SitePreferences table indexes
    console.log('\nAdding indexes to SitePreferences table...');
    await queryInterface.addIndex('SitePreferences', ['key'], {
      name: 'idx_sitepreferences_key',
      unique: true,
      concurrently: true
    }).catch(() => console.log('  - idx_sitepreferences_key already exists'));

    console.log('\n✅ Database indexes added successfully!');
    console.log('Run ANALYZE TABLE on your database to update statistics.');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error adding indexes:', error);
    process.exit(1);
  }
}

// Run the script
addIndexes();

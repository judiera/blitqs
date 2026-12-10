const db = require('./models');
const bcrypt = require('bcryptjs');

const seedDatabase = async () => {
    const slas = [
        { slaName: 'Standard', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 },
        { slaName: 'Premium', maxWaitingTime: 10, maxResolvingTimeRegular: 20, maxResolvingTimePriority: 15 },
        { slaName: 'VIP', maxWaitingTime: 5, maxResolvingTimeRegular: 15, maxResolvingTimePriority: 10 }
    ];

    const statusCodes = [
        { id: -1, description: 'DRAFT' },
        { id: 0, description: 'NEW' },
        { id: 1, description: 'ASSIGNED' },
        { id: 2, description: 'HOLD' },
        { id: 3, description: 'TRANSFERRED' },
        { id: 4, description: 'CLOSED' },
        { id: 5, description: 'CANCELLED' }
    ];

    const wrapUpCodes = [
        { id: 1, N1: 'TASK 1', N2: 'NA', N3: 'NA' },
        { id: 2, N1: 'TASK 2', N2: 'NA', N3: 'NA' },
        { id: 3, N1: 'TASK 3', N2: 'NA', N3: 'NA' }
    ];

    const services = [
        { 
          serviceCode: 1, 
          description: 'Recharge mobile',
          title_mg: 'Famenoana credit',
          title_fr: 'Recharge mobile',
          title_en: 'Mobile top-up',
          description_mg: 'Famenoana credit Airtel ho an\'ny finday',
          description_fr: 'Rechargez votre compte mobile Airtel',
          description_en: 'Top up your Airtel mobile account',
          parent: null, 
          hasChild: 'no',
          slaID: 1
        },
        { 
          serviceCode: 2, 
          description: 'Forfaits internet',
          title_mg: 'Forfait Internet',
          title_fr: 'Forfaits internet',
          title_en: 'Internet packages',
          description_mg: 'Mividiana forfait internet ho an\'ny finday',
          description_fr: 'Achetez des forfaits internet pour votre mobile',
          description_en: 'Purchase internet packages for your mobile',
          parent: null, 
          hasChild: 'no',
          slaID: 1
        },
        { 
          serviceCode: 3, 
          description: 'Activation SIM',
          title_mg: 'Fandefasana SIM',
          title_fr: 'Activation SIM',
          title_en: 'SIM activation',
          description_mg: 'Alaina sy ampandehanina ny SIM vaovao',
          description_fr: 'Obtenez et activez une nouvelle carte SIM',
          description_en: 'Get and activate a new SIM card',
          parent: null, 
          hasChild: 'no',
          slaID: 2
        },
        { 
          serviceCode: 4, 
          description: 'Airtel Money',
          title_mg: 'Airtel Money',
          title_fr: 'Airtel Money',
          title_en: 'Airtel Money',
          description_mg: 'Serivisy ara-bola Airtel Money',
          description_fr: 'Services financiers Airtel Money',
          description_en: 'Airtel Money financial services',
          parent: null, 
          hasChild: 'no',
          slaID: 2
        },
        { 
          serviceCode: 5, 
          description: 'Service client',
          title_mg: 'Sampan-draharaha mpanjifa',
          title_fr: 'Service client',
          title_en: 'Customer service',
          description_mg: 'Fanampiana sy fanazavana momba ny tolotra',
          description_fr: 'Assistance et renseignements sur nos offres',
          description_en: 'Support and inquiries about our services',
          parent: null, 
          hasChild: 'no',
          slaID: 3
        }
    ];

    const roles = [
      { roleID: 1, name: 'admin', description: 'Administrator' },
      { roleID: 2, name: 'agent', description: 'Agent' }
    ];

    const counters = [
      { id: 1, name: 'Counter 1', screenID: '1', isActive: true },
      { id: 2, name: 'Counter 2', screenID: '2', isActive: true },
      { id: 3, name: 'Counter 3', screenID: '3', isActive: true }
    ];

    const agents = [
      // The only account of a new installation. Its password must be changed at the first sign-in.
      {agentid:0, agentName: 'admin', password:'admin',serviceCodeList:[],priorityServiceCodeList:[], screenID:'0',  agentCounter:'none', treatPriorityAsRegular:'no', role: 'admin', roleId: 1},
    ];

    const sitePreferences = [
        // Only keys that an app actually reads (see admin Preferences page).
        { key: 'company', value: 'BlitQ Solutions' },
        { key: 'location', value: 'Main Office' },
        { key: 'logo', value: '/logo.svg' },
        { key: 'touchscreen_appName', value: 'BLIT QS V2.0 Touchscreen' },
        { key: 'touchscreen_logo', value: '/logo.svg' },
        { key: 'touchscreen_ticketNumberFontSize', value: '48' },
        { key: 'touchscreen_ticketTitleFontSize', value: '18' },
        { key: 'touchscreen_ticketServiceFontSize', value: '20' },
        { key: 'touchscreen_ticketLineSpacing', value: '1.4' },
        { key: 'touchscreen_ticketAutoCloseDelay', value: '5' },
        { key: 'touchscreen_ticketPaperWidth', value: '88' },
        { key: 'touchscreen_ticketAutoPrint', value: 'true' },
        { key: 'touchscreen_ticketShowCompany', value: 'true' },
        { key: 'touchscreen_ticketShowSite', value: 'true' },
        { key: 'touchscreen_ticketShowDateTime', value: 'true' },
        { key: 'touchscreen_ticketShowTitle', value: 'true' },
        { key: 'touchscreen_ticketShowNumber', value: 'true' },
        { key: 'touchscreen_ticketShowService', value: 'true' },
        { key: 'touchscreen_ticketShowThanks', value: 'true' },
        { key: 'touchscreen_ticketThanksText', value: 'Thank you for waiting' },
        { key: 'touchscreen_ticketCompanyFontSize', value: '14' },
        { key: 'touchscreen_ticketSiteFontSize', value: '12' },
        { key: 'touchscreen_ticketDateTimeFontSize', value: '11' },
        { key: 'touchscreen_ticketThanksFontSize', value: '12' },
        // Calling screen: seconds a called ticket stays "showing" before it is marked as shown
        { key: 'screen_display_timeout', value: '20' },
    ];

    try {
        // Default SLA profiles, only on a new installation: afterwards they are managed in the
        // admin (SLA page), and a renamed or deleted profile must not come back at each start.
        if (await db.SLA.count() === 0) {
            await db.SLA.bulkCreate(slas);
        }

        for (const statusCode of statusCodes) {
            await db.StatusCode.findOrCreate({
                where: { id: statusCode.id },
                defaults: statusCode
            });
        }

        // Create roles BEFORE agents (foreign key constraint)
        for (const roleData of roles) {
            await db.Role.findOrCreate({
                where: { roleID: roleData.roleID },
                defaults: roleData
            });
        }

        // Example counters, services and news, and the admin account: only on a new installation.
        // Afterwards they are managed in the admin, and a deleted one must not come back at each start.
        if (await db.Counter.count() === 0) {
          for (const counter of counters) await db.Counter.create(counter);
        }

        if (await db.Agent.count() === 0) {
          for (const agent of agents) {
            // The beforeCreate hook hashes the password
            await db.Agent.create(agent);
          }
        }

        // Example wrap-up codes, only on a new installation: afterwards they are managed in the
        // admin (Wrap-up Codes page), and a deleted code must not come back at each start.
        if (await db.WrapUpCode.count() === 0) {
            // Explicit fields: on an old database isActive is only added later (schemaFixes)
            await db.WrapUpCode.bulkCreate(wrapUpCodes, { fields: ['id', 'N1', 'N2', 'N3'] });
        }

        if (await db.Services.count() === 0) {
            for (const service of services) await db.Services.create(service);
        }

        // Seed site preferences
        for (const pref of sitePreferences) {
            await db.SitePreference.findOrCreate({
                where: { key: pref.key },
                defaults: pref
            });
        }

        // Seed Breaking News items
        const breakingNewsItems = [
          {
            title: 'Info',
            content: 'Welcome to BLIT QS V2.0 — Service counters A–C open.',
            language: 'en',
            displayDurationSec: 8,
            enabled: true,
            order: 1,
          },
          {
            title: 'Promo',
            content: 'January promo: 10% off selected services.',
            language: 'en',
            displayDurationSec: 8,
            enabled: true,
            order: 2,
          },
          {
            title: 'Security',
            content: 'Please keep your belongings safe and be mindful.',
            language: 'en',
            displayDurationSec: 8,
            enabled: true,
            order: 3,
          },
        ];

        if (await db.BreakingNews.count() === 0) {
          for (const item of breakingNewsItems) await db.BreakingNews.create(item);
        }

        console.log('Database seeding completed successfully');
    } catch (error) {
        console.error('Error seeding database:', error);
    }
};

module.exports = {
    seedDatabase
};

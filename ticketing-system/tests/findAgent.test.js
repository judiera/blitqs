const store = require('../helpers/memoryStore');
const { findAgent } = require('../routes/tickets');

describe('findAgent', () => {
    beforeEach(() => {
        store.agents.seed([{
            agentID: 1, agentName: 'John Doe', agentCounter: 'Counter 1', password: 'x', screenID: 1,
            serviceCodeList: [1, 2], priorityServiceCodeList: [3]
        }]);
    });

    it('returns the agent from memory, with parsed service lists', async () => {
        const agent = await findAgent(1);
        expect(agent).toMatchObject({ agentID: 1, agentName: 'John Doe', serviceCodeList: [1, 2], priorityServiceCodeList: [3] });
        expect(await findAgent('1')).toMatchObject({ agentID: 1 }); // route params are strings
    });

    it('throws when the agent does not exist', async () => {
        await expect(findAgent(999)).rejects.toThrow('Agent not found');
    });
});

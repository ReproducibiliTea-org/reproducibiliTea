const test = require('node:test');
const assert = require('node:assert/strict');
const { lookupUser, callKCWorks, collectionSlug } = require('./kcworks');

process.env.KCWORKS_API = 'https://kc.test/api';
process.env.KCWORKS_TOKEN = 'tok';
process.env.KCWORKS_PARENT_ID = '11111111-2222-3333-4444-555555555555';

const ME = { id: '65554', username: 'mdjaquiery', profile: { display_name: 'Jaquiery, Matt' } };

/**
 * Stub global fetch with a route table: { 'GET /users?...': [status, body] }
 * (or a function returning [status, body], for routes whose answer changes).
 * Records every call so tests can assert on what was sent.
 */
function stubFetch(t, routes) {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
        const key = `${opts.method || 'GET'} ${url.replace('https://kc.test/api', '')}`;
        calls.push({ key, body: typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body, contentType: opts.headers?.['Content-Type'], auth: opts.headers?.Authorization });
        const route = routes[key];
        if (!route) throw new Error(`unexpected fetch: ${key}`);
        const [status, body] = typeof route === 'function' ? route() : route;
        return { ok: status < 300, status, statusText: String(status), json: async () => body, text: async () => JSON.stringify(body) };
    });
    return calls;
}

const userSearch = u => `GET /users?q=${encodeURIComponent(`username:"${u}"`)}`;

test('lookupUser returns id and display name for an exact username match', async t => {
    const calls = stubFetch(t, { [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }] });
    assert.deepEqual(await lookupUser('mdjaquiery'), { id: '65554', displayName: 'Jaquiery, Matt' });
    assert.equal(calls[0].auth, 'Bearer tok');
});

test('lookupUser ignores fuzzy matches and returns null when nothing matches exactly', async t => {
    stubFetch(t, { [userSearch('mdj')]: [200, { hits: { hits: [ME] } }] });
    assert.equal(await lookupUser('mdj'), null);
});

test('lookupUser matches usernames case-insensitively', async t => {
    stubFetch(t, { [userSearch('MDJaquiery')]: [200, { hits: { hits: [ME] } }] });
    assert.equal((await lookupUser('MDJaquiery')).id, '65554');
});

test('collectionSlug prefixes the jcid', () => {
    assert.equal(collectionSlug('oxford'), 'reproducibilitea-oxford');
});

test('callKCWorks returns null when no username was given', async () => {
    assert.equal(await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: '' }), null);
});

test('callKCWorks warns and does nothing else when the user cannot be found', async t => {
    const calls = stubFetch(t, { [userSearch('nobody')]: [200, { hits: { hits: [] } }] });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'nobody' });
    assert.equal(out.status, 'Warning');
    assert.equal(out.kcworksSlug, undefined);
    assert.equal(calls.length, 1);
});

test('callKCWorks creates a missing subcollection under the parent, then invites the user as manager', async t => {
    // The slug lookup 404s until the join-request has created the collection.
    let created = false;
    const calls = stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': () => created ? [200, { id: 'child-uuid' }] : [404, {}],
        'POST /communities/11111111-2222-3333-4444-555555555555/actions/join-request': () => { created = true; return [201, {}]; },
        'PUT /communities/child-uuid/logo': [200, {}],
        'POST /communities/child-uuid/invitations': [204, {}]
    });

    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    const logo = calls.find(c => c.key === 'PUT /communities/child-uuid/logo');
    assert.equal(logo.contentType, 'application/octet-stream');
    assert.deepEqual([...logo.body.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'logo is a PNG');

    assert.equal(out.status, 'Okay', out.details.join('\n'));
    assert.equal(out.kcworksSlug, 'reproducibilitea-oxford');
    const join = calls.find(c => c.key.endsWith('/join-request'));
    assert.deepEqual(join.body, { community: { title: 'ReproducibiliTea Oxford', slug: 'reproducibilitea-oxford' } });
    const invite = calls.find(c => c.key.endsWith('/invitations'));
    assert.deepEqual(invite.body.members, [{ type: 'user', id: '65554' }]);
    assert.equal(invite.body.role, 'manager');
});

test('callKCWorks reuses an existing subcollection and only invites', async t => {
    const calls = stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': [200, { id: 'child-uuid' }],
        'POST /communities/child-uuid/invitations': [204, {}]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.equal(out.status, 'Okay');
    assert.equal(out.kcworksSlug, 'reproducibilitea-oxford');
    assert.ok(!calls.some(c => c.key.endsWith('/join-request')));
});

test('callKCWorks reports a failed invite as a warning but keeps the collection slug', async t => {
    stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': [200, { id: 'child-uuid' }],
        'POST /communities/child-uuid/invitations': [403, { message: 'Permission denied.' }]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.equal(out.status, 'Warning');
    assert.equal(out.kcworksSlug, 'reproducibilitea-oxford');
    assert.match(out.details.join(' '), /Permission denied/);
});

test('callKCWorks treats an existing member or pending invite as fine', async t => {
    stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': [200, { id: 'child-uuid' }],
        'POST /communities/child-uuid/invitations': [400, { message: 'A member was already added or invited.' }]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.equal(out.status, 'Okay');
    assert.match(out.details.join(' '), /already a member of it or has a pending invitation/);
});

test('callKCWorks reports a failed collection creation as an error', async t => {
    stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': [404, {}],
        'POST /communities/11111111-2222-3333-4444-555555555555/actions/join-request': [403, { message: 'nope' }]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.equal(out.status, 'Error');
    assert.equal(out.kcworksSlug, undefined);
});

test('callKCWorks includes KCWorks field errors in the report', async t => {
    stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': [404, {}],
        'POST /communities/11111111-2222-3333-4444-555555555555/actions/join-request': [400, {
            message: 'A validation error occurred.',
            errors: [{ field: 'community.slug', messages: ['A community with this identifier already exists.'] }]
        }]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.match(out.details.join(' '), /community\.slug: A community with this identifier already exists\./);
});

test('callKCWorks resolves a parent slug to its UUID before the join-request', async t => {
    process.env.KCWORKS_PARENT_ID = 'reproducibilitea';
    t.after(() => { process.env.KCWORKS_PARENT_ID = '11111111-2222-3333-4444-555555555555'; });
    let created = false;
    const calls = stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea': [200, { id: '11111111-2222-3333-4444-555555555555' }],
        'GET /communities/reproducibilitea-oxford': () => created ? [200, { id: 'child-uuid' }] : [404, {}],
        'POST /communities/11111111-2222-3333-4444-555555555555/actions/join-request': () => { created = true; return [201, {}]; },
        'PUT /communities/child-uuid/logo': [200, {}],
        'POST /communities/child-uuid/invitations': [201, {}]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.equal(out.status, 'Okay');
    assert.equal(out.details.some(d => /picture/.test(d)), false);
    assert.ok(calls.some(c => c.key === 'POST /communities/11111111-2222-3333-4444-555555555555/actions/join-request'));
});

test('callKCWorks still reports success when only the collection picture fails', async t => {
    let created = false;
    stubFetch(t, {
        [userSearch('mdjaquiery')]: [200, { hits: { hits: [ME] } }],
        'GET /communities/reproducibilitea-oxford': () => created ? [200, { id: 'child-uuid' }] : [404, {}],
        'POST /communities/11111111-2222-3333-4444-555555555555/actions/join-request': () => { created = true; return [201, {}]; },
        'PUT /communities/child-uuid/logo': [400, { message: 'File too large.' }],
        'POST /communities/child-uuid/invitations': [204, {}]
    });
    const out = await callKCWorks({ jcid: 'oxford', name: 'Oxford', kcUser: 'mdjaquiery' });
    assert.equal(out.status, 'Okay');
    assert.match(out.details.join(' '), /couldn't set the collection's picture: KCWorks responded 400: File too large/);
});

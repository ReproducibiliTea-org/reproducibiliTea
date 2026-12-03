import 'dotenv/config';
import './lib/runtime-deps.mjs';
import kcworksLib from './lib/kcworks.js';

const { KC_USERNAME_REGEX, lookupUser } = kcworksLib;

// Optional "Check" button on the JC form: lets an organiser confirm their KC
// username before submitting. Returns only id + display name, never the email
// KCWorks includes in its user records.
export default async (req) => {
    const username = (new URL(req.url).searchParams.get('username') || '').trim();
    if (!KC_USERNAME_REGEX.test(username)) {
        return Response.json({ error: 'invalid-username' }, { status: 400 });
    }
    try {
        const user = await lookupUser(username);
        if (!user) return Response.json({ error: 'not-found' }, { status: 404 });
        return Response.json(user);
    } catch (e) {
        console.log(JSON.stringify({ event: 'kc_user_check_failed', error: e.message }));
        return Response.json({ error: 'lookup-failed' }, { status: 502 });
    }
};

export const config = {
    path: '/api/v1/kc-user_check',
    rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip'] }
};

'use strict';

const { renderCollectionLogo } = require('./kc-logo');

/**
 * Knowledge Commons Works (KCWorks, InvenioRDM) integration: each JC gets a
 * subcollection under the main ReproducibiliTea collection, and the organiser
 * is invited to manage it. "Collections" are "communities" in the API.
 *
 * KCWorks currently only links a child under a parent when the token's user
 * owns both, so KCWORKS_TOKEN must belong to the account that owns the main
 * collection (KCWORKS_PARENT_ID), which then owns every JC subcollection too.
 * The parent must have `children.allow` enabled (a one-off PATCH).
 */

// Same rule KCWorks applies to usernames (invenio-accounts ACCOUNTS_USERNAME_REGEX).
const KC_USERNAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_-]{2,255}$/;

const KC_GROUP_URL = 'https://hcommons.org/groups/reproducibilitea/';

function config() {
    // KCWORKS_PARENT_ID may be the main collection's slug or UUID; a slug is
    // resolved to the UUID before use, since join-request only accepts UUIDs.
    const { KCWORKS_API = 'https://works.hcommons.org/api', KCWORKS_TOKEN, KCWORKS_PARENT_ID = 'reproducibilitea' } = process.env;
    return { api: KCWORKS_API, token: KCWORKS_TOKEN, parentId: KCWORKS_PARENT_ID };
}

async function kc(path, { method = 'GET', body, raw } = {}) {
    const { api, token } = config();
    const res = await fetch(`${api}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': raw ? 'application/octet-stream' : 'application/json',
            Accept: 'application/json'
        },
        ...(raw ? { body: raw } : body ? { body: JSON.stringify(body) } : {})
    });
    return res;
}

async function failure(res) {
    let reason = '';
    try {
        const body = await res.json();
        // InvenioRDM puts the useful part of a 400 in `errors`, not `message`.
        const fields = (body.errors || []).map(e => `${e.field}: ${(e.messages || []).join(' ')}`);
        reason = [body.message, ...fields].filter(Boolean).join(' ');
    } catch (e) { /* no JSON body */ }
    return new Error(`KCWorks responded ${res.status}${reason ? `: ${reason}` : ''}`);
}

/**
 * Find a KCWorks user by exact username. Users with private profiles aren't
 * visible to other accounts, so they come back as null too.
 * @param username {string}
 * @return {Promise<{id: string, displayName: string}|null>}
 */
async function lookupUser(username) {
    const q = encodeURIComponent(`username:"${username}"`);
    const res = await kc(`/users?q=${q}`);
    if (!res.ok) throw await failure(res);
    const hits = (await res.json()).hits?.hits || [];
    const user = hits.find(u => (u.username || '').toLowerCase() === username.toLowerCase());
    if (!user) return null;
    return { id: String(user.id), displayName: user.profile?.display_name || user.profile?.full_name || user.username };
}

function collectionSlug(jcid) {
    return `reproducibilitea-${jcid}`;
}

/** @return {Promise<string|null>} the collection's id, or null if no collection has that slug */
async function findCollection(slug) {
    const res = await kc(`/communities/${encodeURIComponent(slug)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw await failure(res);
    return (await res.json()).id;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function parentUuid() {
    const { parentId } = config();
    if (UUID_REGEX.test(parentId)) return parentId;
    const id = await findCollection(parentId);
    if (!id) throw new Error(`Main collection "${parentId}" not found.`);
    return id;
}

/**
 * Get the JC's subcollection, creating it under the main collection if needed.
 * Looking it up first makes this safe to re-run after a partial failure.
 * @return {Promise<{id: string, created: boolean}>}
 */
async function ensureCollection(jcid, name) {
    const slug = collectionSlug(jcid);
    const existing = await findCollection(slug);
    if (existing) return { id: existing, created: false };

    // A join-request carrying a new community creates it and links it in one
    // call; it's auto-accepted because our account owns both sides.
    const parentId = await parentUuid();
    const res = await kc(`/communities/${parentId}/actions/join-request`, {
        method: 'POST',
        body: { community: { title: `ReproducibiliTea ${name}`, slug } }
    });
    if (!res.ok) throw await failure(res);
    const id = await findCollection(slug);
    if (!id) throw new Error('KCWorks accepted the request but the collection could not be found afterwards.');
    return { id, created: true };
}

async function setLogo(collectionId, name) {
    const res = await kc(`/communities/${collectionId}/logo`, { method: 'PUT', raw: await renderCollectionLogo(name) });
    if (!res.ok) throw await failure(res);
}

async function inviteManager(collectionId, userId, name) {
    const res = await kc(`/communities/${collectionId}/invitations`, {
        method: 'POST',
        body: {
            members: [{ type: 'user', id: userId }],
            role: 'manager',
            message: `You've been invited to manage the ReproducibiliTea ${name} collection on Knowledge Commons Works.`
        }
    });
    if (res.ok) return true;
    // Re-submitting an edit with the same username, or inviting the account
    // that owns the collections, lands here: nothing to do.
    const err = await failure(res);
    if (res.status === 400 && /already (added|invited|a member)/i.test(err.message)) return false;
    throw err;
}

/**
 * Make sure the JC has a subcollection and invite `kcUser` to manage it.
 * Nothing is created if the user can't be found, so a collection never exists
 * without someone to manage it.
 * @param data {{jcid: string, name: string, kcUser?: string}}
 * @return {Promise<object|null>} a report in the formatResponses shape, plus
 *   kcworksSlug once the collection exists; null if no username was given
 */
async function callKCWorks(data) {
    if (!data.kcUser) return null;
    const out = { title: 'Knowledge Commons Works', status: 'Okay', details: [] };
    const slug = collectionSlug(data.jcid);
    const link = `https://works.hcommons.org/collections/${slug}`;

    let user;
    try {
        user = await lookupUser(data.kcUser);
    } catch (e) {
        out.status = 'Error';
        out.details.push(`Could not look up the Knowledge Commons user: ${e.message}`);
        return out;
    }
    if (!user) {
        out.status = 'Warning';
        out.details.push(`We couldn't find a Knowledge Commons user called "${data.kcUser}", so no collection was set up. Please check the username and add it again by editing your journal club.`);
        return out;
    }

    try {
        const { id, created } = await ensureCollection(data.jcid, data.name);
        out.kcworksSlug = slug;
        out.details.push(`${created ? 'Created' : 'Found'} your collection at <a href="${link}" target="_blank">${link}</a>.`);
        if (created) {
            // Cosmetic: a failure here is only worth a note, not a warning.
            try {
                await setLogo(id, data.name);
            } catch (e) {
                out.details.push(`(We couldn't set the collection's picture: ${e.message}.)`);
            }
        }
        if (await inviteManager(id, user.id, data.name)) {
            out.details.push(`Invited ${user.displayName} (${data.kcUser}) to manage it. Please accept the invitation from your Knowledge Commons Works requests inbox within 30 days.`);
        } else {
            out.details.push(`${user.displayName} (${data.kcUser}) is already a member of it or has a pending invitation.`);
        }
        out.details.push(`Please also join the <a href="${KC_GROUP_URL}" target="_blank">ReproducibiliTea group on Knowledge Commons</a>.`);
    } catch (e) {
        out.status = out.kcworksSlug ? 'Warning' : 'Error';
        out.details.push(`${out.kcworksSlug ? 'Could not send the invitation' : 'Could not create the collection'}: ${e.message}`);
    }
    return out;
}

module.exports = { KC_USERNAME_REGEX, lookupUser, collectionSlug, callKCWorks };

'use strict';

/** Plain-text alternative so the message isn't HTML-only (spam filters penalise that). */
function htmlToText(html) {
    return html
        .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => `${label} (${href})`)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h\d|li|tr)>/gi, '\n\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Wrap HTML fragments in a full document (filters penalise HTML with no <html> tag). */
function wrapHtml(html) {
    return /<html[\s>]/i.test(html)
        ? html
        : `<!DOCTYPE html>\n<html><head><meta charset="utf-8"></head><body>\n${html}\n</body></html>`;
}

/**
 * Send an email via Mailgun.
 * Reply-To defaults to REPLY_TO_EMAIL, then ADMIN_EMAILS, so replies reach a monitored inbox rather than the sending address.
 * @param {{apiKey: string, domain: string, from: string, to: string, cc?: string, bcc?: string, replyTo?: string, subject: string, html: string}} opts
 */
async function sendEmail(opts) {
    // Dynamic import (not require) so Netlify's bundler traces and ships mailgun.js; see runtime-deps.mjs.
    const { default: Mailgun } = await import('mailgun.js');
    const mailgun = new Mailgun(FormData);
    const mg = mailgun.client({ username: 'api', key: opts.apiKey, url: 'https://api.eu.mailgun.net' });

    const replyTo = opts.replyTo || process.env.REPLY_TO_EMAIL || process.env.ADMIN_EMAILS || opts.from;
    const data = {
        from: opts.from,
        to: opts.to,
        'h:Reply-To': replyTo,
        // Transactional mail only; header exists for deliverability, unsubscribe requests reach an admin by hand.
        'h:List-Unsubscribe': `<mailto:${replyTo.split(',')[0].trim()}?subject=unsubscribe>`,
        subject: opts.subject,
        html: wrapHtml(opts.html),
        text: htmlToText(opts.html)
    };
    if (opts.cc) data.cc = opts.cc;
    if (opts.bcc) data.bcc = opts.bcc;

    await mg.messages.create(opts.domain, data);
}

module.exports = { sendEmail, htmlToText, wrapHtml };

const test = require('node:test');
const assert = require('node:assert/strict');
const { htmlToText, wrapHtml } = require('./mailer');

test('htmlToText keeps link URLs and paragraph breaks', () => {
    const html = '<p>Please confirm:</p>\n<p><a href="https://x.org/c?t=1&amp;u=2">Confirm Test</a></p>\n<p>Tom &amp; Jerry</p>';
    assert.equal(htmlToText(html), 'Please confirm:\n\nConfirm Test (https://x.org/c?t=1&u=2)\n\nTom & Jerry');
});

test('wrapHtml adds an html document only when missing', () => {
    assert.match(wrapHtml('<p>hi</p>'), /^<!DOCTYPE html>\n<html>.*<body>\n<p>hi<\/p>\n<\/body><\/html>$/s);
    assert.equal(wrapHtml('<html><body>x</body></html>'), '<html><body>x</body></html>');
});

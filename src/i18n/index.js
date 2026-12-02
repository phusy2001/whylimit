'use strict';
// All user-facing text. Plain-language first; the technical term is kept as a small note.
const { vi } = require('./vi');
const { en } = require('./en');

module.exports = { vi, en, get: (l) => (l === 'en' ? en : vi) };

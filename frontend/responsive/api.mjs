import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const terms = Array.from({ length: 12 }, (_, index) => ({
  id: `term-${index}`,
  term: ['carry on', 'look up', 'figure out', 'break down'][index % 4] + (index > 3 ? ` ${index}` : ''),
  definition: index === 0 ? 'A long definition explaining how to continue an activity despite difficulties, with enough text to wrap naturally across several lines.' : `Definition for term ${index + 1}`,
  isFavorite: false,
  position: index,
}));
const module = {
  id: 'responsive', title: 'English practice: phrasal verbs and everyday expressions',
  description: 'Practice vocabulary with definitions that remain readable on every screen.',
  author: 'responsive_tester', termCount: terms.length, terms,
  createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z',
};
// Inline-edit tests use unique module IDs so parallel projects never share drafts.
const editableModules = new Map();
let uploadCount = 0;

function getEditableModule(id) {
  if (!editableModules.has(id)) {
    editableModules.set(id, structuredClone({ ...module, id }));
  }
  return editableModules.get(id);
}

async function readJson(req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  try {
    return JSON.parse(body);
  } catch {
    res.statusCode = 400;
    res.end(JSON.stringify({ message: 'Invalid JSON' }));
    return null;
  }
}

createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  if (req.method === 'OPTIONS') return res.end();
  const url = new URL(req.url, 'http://127.0.0.1:3101');
  if (url.pathname.startsWith('/dictcards')) {
    const auth = req.headers.authorization;
    if (auth?.endsWith('.revoked')) {
      res.statusCode = 401;
      return res.end();
    }
    if (auth?.endsWith('.unavailable')) {
      res.statusCode = 503;
      return res.end();
    }
    if (auth?.endsWith('.empty')) return res.end('[]');
  }
  if (url.pathname.startsWith('/uploads/inline-')) {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="200" viewBox="0 0 240 200"><rect width="240" height="200" fill="#6366f1"/><circle cx="120" cy="100" r="60" fill="#fbbf24"/></svg>');
  }
  if (url.pathname === '/upload' && req.method === 'POST') {
    for await (const chunk of req) { /* Consume the uploaded multipart body. */ }
    return res.end(JSON.stringify({ url: `/uploads/inline-${++uploadCount}.svg` }));
  }
  const termRoute = url.pathname.match(/^\/dictcards\/(inline-[^/]+)\/terms\/([^/]+)(\/favorite)?$/);
  if (termRoute && req.method === 'PATCH') {
    const update = await readJson(req, res);
    if (!update) return;
    const targetModule = getEditableModule(termRoute[1]);
    const term = targetModule.terms.find(term => term.id === termRoute[2]);
    if (!term) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ message: 'Term not found' }));
    }
    if (termRoute[3]) {
      if (typeof update.isFavorite !== 'boolean') {
        res.statusCode = 400;
        return res.end(JSON.stringify({ message: 'isFavorite must be boolean' }));
      }
      term.isFavorite = update.isFavorite;
    } else {
      term.term = update.term;
      term.definition = update.definition;
      if ('image' in update) term.image = update.image;
    }
    targetModule.updatedAt = new Date().toISOString();
    return res.end(JSON.stringify(term));
  }
  const moduleRoute = url.pathname.match(/^\/dictcards\/(inline-[^/]+)$/);
  if (moduleRoute && req.method === 'PATCH') {
    const update = await readJson(req, res);
    if (!update) return;
    const targetModule = getEditableModule(moduleRoute[1]);
    if (update.terms) {
      const existing = new Map(targetModule.terms.map(term => [term.id, term]));
      const ids = update.terms.filter(term => term.id).map(term => term.id);
      if (new Set(ids).size !== ids.length || ids.some(id => !existing.has(id))) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ message: 'Invalid term ids' }));
      }
      targetModule.terms = update.terms.map((term, position) => ({
        ...(term.id ? existing.get(term.id) : { id: `term-${randomUUID()}`, isFavorite: false }),
        term: term.term,
        definition: term.definition,
        image: term.image ?? null,
        position,
      }));
      targetModule.termCount = targetModule.terms.length;
    }
    if ('title' in update) targetModule.title = update.title;
    if ('description' in update) targetModule.description = update.description;
    targetModule.updatedAt = new Date().toISOString();
    return res.end(JSON.stringify(targetModule));
  }
  if (url.pathname.startsWith('/dictionary')) {
    return res.end(JSON.stringify({ word: 'test', definitions: [], ipa: {}, audio: {}, cached: true }));
  }
  if (url.pathname === '/dictcards') {
    return res.end(JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ ...module, id: i ? `module-${i}` : module.id }))));
  }
  if (url.pathname.startsWith('/dictcards/')) {
    const id = url.pathname.slice('/dictcards/'.length);
    if (id.startsWith('inline-')) return res.end(JSON.stringify(getEditableModule(id)));
    const stress = url.pathname.endsWith('/stress');
    return res.end(JSON.stringify(stress ? { ...module, id: 'stress', title: 'LongTitle'.repeat(25), description: 'LongDescription'.repeat(30), author: 'LongAuthor'.repeat(12), terms: terms.map(t => ({ ...t, term: 'LongTerm'.repeat(20), definition: 'LongDefinition'.repeat(30) })) } : module));
  }
  res.end(JSON.stringify({ ok: true }));
}).listen(3101, '127.0.0.1');

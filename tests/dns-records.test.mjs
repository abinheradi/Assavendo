/**
 * Règles de validation des enregistrements DNS.
 *
 * Ces règles existent parce qu'un refus du fournisseur arrive trop tard : le client voit une ligne
 * « en attente » sans comprendre, ou pire, une ligne « active » alors que rien n'a été posé. La
 * validation en amont est la seule façon de rendre l'erreur compréhensible.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecord, normalizeRecord, recordFqdn } from '../lib/dns/provider.ts';

test('A : adresse IPv4 exigée', () => {
  assert.equal(validateRecord({ type: 'A', host: '@', content: '76.76.21.21', ttl: 3600 }), null);
  assert.equal(validateRecord({ type: 'A', host: 'www', content: 'exemple.com', ttl: 3600 }), 'content');
  assert.equal(validateRecord({ type: 'A', host: '@', content: '999.1.1.1', ttl: 3600 }), 'content');
});

test('AAAA : adresse IPv6 exigée', () => {
  assert.equal(validateRecord({ type: 'AAAA', host: '@', content: '2606:4700:4700::1111', ttl: 3600 }), null);
  assert.equal(validateRecord({ type: 'AAAA', host: '@', content: '76.76.21.21', ttl: 3600 }), 'content');
});

test('CNAME : jamais sur la racine, valeur = nom d’hôte', () => {
  assert.equal(validateRecord({ type: 'CNAME', host: 'www', content: 'boutique.exemple.com', ttl: 3600 }), null);
  /* Un CNAME sur « @ » est refusé par tous les registres : mieux vaut le dire avant. */
  assert.equal(validateRecord({ type: 'CNAME', host: '@', content: 'boutique.exemple.com', ttl: 3600 }), 'host');
  assert.equal(validateRecord({ type: 'CNAME', host: 'www', content: '76.76.21.21', ttl: 3600 }), 'content');
});

test('MX : priorité obligatoire et cible = nom d’hôte', () => {
  assert.equal(validateRecord({ type: 'MX', host: '@', content: 'mx1.exemple.com', ttl: 3600, priority: 10 }), null);
  assert.equal(validateRecord({ type: 'MX', host: '@', content: 'mx1.exemple.com', ttl: 3600 }), 'priority');
  assert.equal(validateRecord({ type: 'MX', host: '@', content: '76.76.21.21', ttl: 3600, priority: 10 }), 'content');
});

test('TXT et CAA : forme attendue', () => {
  assert.equal(validateRecord({ type: 'TXT', host: '@', content: 'google-site-verification=abc123', ttl: 3600 }), null);
  assert.equal(validateRecord({ type: 'CAA', host: '@', content: '0 issue "letsencrypt.org"', ttl: 3600 }), null);
  assert.equal(validateRecord({ type: 'CAA', host: '@', content: 'letsencrypt', ttl: 3600 }), 'content');
});

test('nom, TTL et type sont bornés', () => {
  assert.equal(validateRecord({ type: 'A', host: 'www.maison', content: '76.76.21.21', ttl: 3600 }), null);
  assert.equal(validateRecord({ type: 'A', host: 'www espace', content: '76.76.21.21', ttl: 3600 }), 'host');
  assert.equal(validateRecord({ type: 'A', host: '@', content: '76.76.21.21', ttl: 30 }), 'ttl');
  assert.equal(validateRecord({ type: 'A', host: '@', content: '76.76.21.21', ttl: 900000 }), 'ttl');
  assert.equal(validateRecord({ type: 'NS', host: '@', content: 'ns1.exemple.com', ttl: 3600 }), 'type');
});

test('normalisation : minuscules, « @ » par défaut, priorité MX par défaut', () => {
  const normalized = normalizeRecord({ type: 'cname', host: ' WWW ', content: ' Boutique.Exemple.com ', ttl: 30 });
  assert.equal(normalized.type, 'CNAME');
  assert.equal(normalized.host, 'www');
  assert.equal(normalized.content, 'Boutique.Exemple.com');
  /* TTL ramené dans les bornes acceptées par les fournisseurs. */
  assert.equal(normalized.ttl, 60);
  const mx = normalizeRecord({ type: 'MX', host: '@', content: 'mx1.exemple.com', ttl: 3600 });
  assert.equal(mx.priority, 10);
});

test('nom complet affiché au client', () => {
  assert.equal(recordFqdn('exemple.com', '@'), 'exemple.com');
  assert.equal(recordFqdn('exemple.com', 'www'), 'www.exemple.com');
});

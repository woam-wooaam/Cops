'use strict';
/*
 * Serveur relais « Cops en ligne » — à faire tourner sur un Raspberry Pi (ou tout serveur Node.js >= 18).
 *
 * Rôle : mettre deux joueurs en relation et faire passer leurs messages. Toute la partie est calculée
 * par l'hôte (comme en LAN) : le serveur ne connaît rien du jeu.
 *
 *  - Présence : liste des joueurs connectés, invitation (« défi ») acceptée ou refusée.
 *  - Code de partie : l'hôte crée une partie (code à 4 lettres), l'invité tape le code.
 *  - Relais : chaque message d'un joueur est transmis à l'autre joueur de sa partie.
 *  - Coupure : une partie reste ouverte 90 s sans joueur ; l'hôte revient avec sa clé, l'invité avec le code.
 *
 * Lancement : `npm install` puis `node relay.js` (port 8787 par défaut, variable PORT pour changer).
 */
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8787;
const MAX_MSG = 64 * 1024;        // taille max d'un message (octets)
const MAX_RATE = 240;             // messages max par seconde et par joueur
const ROOM_TTL = 90 * 1000;       // durée de vie d'une partie sans aucun joueur connecté
const MAX_PLAYERS = 500;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O (confusion avec 1 et 0)

const players = new Map(); // id -> joueur {id, ws, name, v, room, role, peerId, invites:Set}
const rooms = new Map();   // code -> {code, key, host, client, nextPeer, emptySince}
let nextId = 1;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const clean = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Pilote';
function send(p, obj) { if (p && p.ws.readyState === 1) p.ws.send(JSON.stringify(obj)); }

function newCode() {
  for (let k = 0; k < 1000; k++) {
    let c = ''; for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('plus de code libre');
}

/* ---------- présence ---------- */
let listTimer = null;
function broadcastList() { // regroupe les changements rapprochés
  if (listTimer) return;
  listTimer = setTimeout(() => {
    listTimer = null;
    const list = [...players.values()].filter(p => p.name).map(p => ({ id: p.id, name: p.name, v: p.v, busy: !!p.room }));
    for (const p of players.values()) if (p.name && !p.room) send(p, { t: 'list', you: p.id, players: list });
  }, 150);
}

/* ---------- parties ---------- */
function makeRoom(host) {
  const room = { code: newCode(), key: crypto.randomBytes(9).toString('base64url'), host, client: null, nextPeer: 1, emptySince: 0 };
  rooms.set(room.code, room);
  host.room = room; host.role = 'host';
  log('partie', room.code, 'créée par', host.name);
  return room;
}
function attachClient(room, p) {
  if (room.client && room.client !== p) dropClient(room, false);
  room.client = p; room.emptySince = 0;
  p.room = room; p.role = 'client'; p.peerId = room.nextPeer++;
  send(p, { t: 'room', code: room.code, role: 'client', peer: room.host ? room.host.name : '' });
  if (room.host) send(room.host, { t: 'peer', id: p.peerId, name: p.name });
}
function dropClient(room, notify) {
  const c = room.client; if (!c) return;
  room.client = null;
  if (notify && room.host) send(room.host, { t: 'gone', id: c.peerId, code: room.code });
  if (c.room === room) { c.room = null; c.role = null; }
}
function leaveRoom(p, explicit) {
  const room = p.room; if (!room) return;
  if (p.role === 'host') {
    room.host = null;
    if (explicit) { // l'hôte ferme sa partie : l'invité est prévenu, la partie disparaît
      if (room.client) { send(room.client, { t: 'gone', id: 0, code: room.code }); room.client.room = null; room.client.role = null; }
      rooms.delete(room.code); log('partie', room.code, 'fermée');
    } else if (room.client) send(room.client, { t: 'gone', id: 0, code: room.code });
  } else if (room.client === p) dropClient(room, true);
  p.room = null; p.role = null;
  if (!room.host && !room.client && !room.emptySince) room.emptySince = Date.now();
  broadcastList();
}

/* ---------- messages ---------- */
function handle(p, m) {
  switch (m.t) {
    case 'hi': p.name = clean(m.name); p.v = +m.v || 0; send(p, { t: 'you', id: p.id }); broadcastList(); break;
    case 'name': p.name = clean(m.name); broadcastList(); break;

    case 'invite': { // défi : seulement entre joueurs libres
      const q = players.get(+m.to);
      if (!q || q === p || q.room || p.room) return send(p, { t: 'err', msg: 'Joueur indisponible.' });
      p.invites.add(q.id);
      send(q, { t: 'invite', from: p.id, name: p.name, v: p.v });
      break;
    }
    case 'answer': { // réponse au défi : l'inviteur devient l'hôte
      const q = players.get(+m.to);
      if (!q || !q.invites.has(p.id)) return;
      q.invites.delete(p.id);
      if (!m.ok) return send(q, { t: 'declined', name: p.name });
      if (q.room || p.room) return send(p, { t: 'err', msg: 'Ce joueur est déjà en partie.' });
      const room = makeRoom(q);
      send(q, { t: 'room', code: room.code, role: 'host', key: room.key, peer: p.name });
      attachClient(room, p);
      broadcastList();
      break;
    }
    case 'cancel': { const q = players.get(+m.to); if (q) { p.invites.delete(q.id); send(q, { t: 'cancelled', from: p.id }); } break; }

    case 'create': { // partie avec code
      if (p.room) leaveRoom(p, true);
      const room = makeRoom(p);
      send(p, { t: 'room', code: room.code, role: 'host', key: room.key, peer: '' });
      broadcastList();
      break;
    }
    case 'join': {
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return send(p, { t: 'err', msg: 'Code inconnu ou partie terminée.' });
      if (room.client && room.client !== p && room.client.ws.readyState === 1) return send(p, { t: 'err', msg: 'Cette partie est complète.' });
      if (p.room && p.room !== room) leaveRoom(p, true);
      attachClient(room, p);
      broadcastList();
      break;
    }
    case 'rehost': { // l'hôte revient après une coupure
      const room = rooms.get(String(m.code || ''));
      if (!room || room.key !== m.key) return send(p, { t: 'err', msg: 'Partie expirée.' });
      if (room.host && room.host !== p) { room.host.room = null; room.host.role = null; }
      room.host = p; room.emptySince = 0; p.room = room; p.role = 'host';
      send(p, { t: 'room', code: room.code, role: 'host', key: room.key, peer: room.client ? room.client.name : '', back: true });
      if (room.client) { send(p, { t: 'peer', id: room.client.peerId, name: room.client.name }); }
      broadcastList();
      break;
    }
    case 'leave': leaveRoom(p, p.role === 'host'); break;
    case 'kick': if (p.role === 'host' && p.room.client && p.room.client.peerId === +m.id) { send(p.room.client, { t: 'gone', id: 0, code: p.room.code }); dropClient(p.room, false); } break;

    case 'msg': { // relais vers l'autre joueur de la partie
      const room = p.room; if (!room || typeof m.d !== 'string') return;
      if (p.role === 'host') { if (room.client && (m.to === undefined || m.to === null || +m.to === room.client.peerId)) send(room.client, { t: 'msg', d: m.d }); }
      else if (room.client === p) send(room.host, { t: 'msg', from: p.peerId, d: m.d });
      break;
    }
  }
}

/* ---------- serveur ---------- */
const server = http.createServer((req, res) => { // petite page de santé : http://ip:8787/
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(`Cops relais OK — ${players.size} joueur(s), ${rooms.size} partie(s)\n`);
});
const wss = new WebSocketServer({ server, maxPayload: MAX_MSG });

wss.on('connection', (ws, req) => {
  if (players.size >= MAX_PLAYERS) { ws.close(1013, 'complet'); return; }
  const p = { id: nextId++, ws, name: '', v: 0, room: null, role: null, peerId: 0, invites: new Set(), alive: true, rate: 0, rateT: Date.now() };
  players.set(p.id, p);
  ws.on('pong', () => { p.alive = true; });
  ws.on('message', data => {
    const now = Date.now();
    if (now - p.rateT > 1000) { p.rateT = now; p.rate = 0; }
    if (++p.rate > MAX_RATE) return; // trop de messages : ignorés
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (m && typeof m.t === 'string') try { handle(p, m); } catch (e) { log('erreur', e.message); }
  });
  ws.on('close', () => {
    players.delete(p.id);
    for (const q of players.values()) if (q.invites.delete(p.id)) send(q, { t: 'declined', name: p.name });
    leaveRoom(p, false); // coupure : la partie reste ouverte pour une reconnexion
    broadcastList();
  });
});

// connexions mortes (pas de réponse au ping) et parties abandonnées
setInterval(() => {
  for (const p of players.values()) { if (!p.alive) { p.ws.terminate(); continue; } p.alive = false; try { p.ws.ping(); } catch (e) {} }
  const now = Date.now();
  for (const r of rooms.values()) if (r.emptySince && now - r.emptySince > ROOM_TTL) { rooms.delete(r.code); log('partie', r.code, 'expirée'); }
}, 15000);

server.listen(PORT, () => log(`Cops relais à l'écoute sur le port ${PORT}`));

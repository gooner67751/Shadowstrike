// Deathmatch HUD: round timer, alive count, kill feed, countdown/result banner, Tab standings.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const waitHtml = (title, s) => (s.party ? `<small>PARTY CODE</small><b style="letter-spacing:.3em">${esc(s.party)}</b>` : '') + (s.gather
  ? `<small>${title}</small><b>STARTING IN ${s.gather}</b><strong>${s.total} / ${s.max || 6} PLAYERS</strong><small>WAITING FOR MORE PLAYERS TO JOIN (${s.max || 6} MAX) - FREE ROAM</small>`
  : s.party ? `<small>${title}</small><b>WAITING FOR PLAYERS</b><strong>${s.total} / ${s.min}</strong><small>PARTY CODE ${s.party} - IT STARTS WHEN ${s.min} PLAYERS HAVE JOINED</small>`
  : `<small>${title}</small><b>WAITING FOR PLAYERS</b><strong>${s.total} / ${s.min}</strong><small>IT STARTS 15 S AFTER ${s.min} PLAYERS HAVE JOINED - FREE ROAM UNTIL THEN</small>`);
const finalHtml = (won, s, who) => `<b>${won ? 'MATCH WON' : 'MATCH LOST'}</b><small>${won ? 'YOU' : esc(who)} ${s.winsToWin > 1 ? `REACHED ${s.winsToWin} WINS` : 'FINISHED THE LADDER'}</small><small>RETURNING TO THE LOBBY IN ${s.nextIn}</small>`;

import { Streaks } from './Streaks.js';

export class DmHud {
  constructor() {
    this.streaks = new Streaks();
    this.el = { root: $('dm'), timer: $('dm-timer'), alive: $('dm-alive'), round: $('dm-round'), feed: $('killfeed'), banner: $('dm-banner'), board: $('scoreboard') };
    this._cache = {};
    this.feedItems = [];
  }
  _set(k, el, v, html) { if (this._cache[k] !== v) { this._cache[k] = v; html ? (el.innerHTML = v) : (el.textContent = v); } }

  show(on) {
    document.body.classList.toggle('in-dm', on);
    if (!on) { this.el.feed.innerHTML = ''; this.feedItems = []; this.el.banner.className = ''; this._cache = {}; }
  }

  setState(s, myId) {
    this._set('timer', this.el.timer, s.phase === 'live' ? fmt(s.timeLeft) : s.phase === 'waiting' ? '--:--' : fmt(s.timeLeft));
    this._set('alive', this.el.alive, `${s.alive} / ${s.total} ALIVE`);
    this._set('round', this.el.round, `ROUND ${s.round || 1}`);
    let html = '', cls = '';
    if (s.phase === 'countdown') { cls = 'count'; html = `<small>ROUND ${s.round}</small><b>${s.countdown}</b>`; }
    else if (s.phase === 'over') {
      const won = s.winnerId === myId;
      cls = s.winnerId == null ? 'draw' : won ? 'win' : 'lose';
      const why = s.reason === 'time' ? 'TIME UP - MOST ELIMINATIONS' : s.reason === 'last_survivor' ? 'LAST ONE STANDING' : 'NOBODY SURVIVED';
      html = s.final ? `<b>${won ? 'VICTORY' : 'DEFEAT'}</b><small>${esc(why)}</small>` + finalHtml(won, s, s.winnerName) : `<b>${s.winnerId == null ? 'DRAW' : won ? 'VICTORY' : 'DEFEAT'}</b><small>${esc(why)}${s.winnerName && !won ? ' - ' + esc(s.winnerName) + ' wins' : ''}</small><small>NEXT ROUND IN ${s.nextIn}</small>`;
    } else if (s.phase === 'waiting') { cls = 'wait'; html = waitHtml(this.modeName || 'DEATHMATCH', s); }
    if (this._cache.bannerHtml !== html) { this._cache.bannerHtml = html; this.el.banner.innerHTML = html; }
    this.el.banner.className = cls;
    this._board(s, myId);
  }

  _board(s, myId) {
    const key = JSON.stringify(s.standings) + myId;
    if (this._cache.board === key) return;
    this._cache.board = key;
    this.el.board.innerHTML = '<h3>STANDINGS</h3><table><tr><th></th><th>PLAYER</th><th>WINS</th><th>K</th><th>D</th></tr>' +
      s.standings.map((p, i) => `<tr class="${p.id === myId ? 'me' : ''}${p.alive ? '' : ' out'}"><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.wins}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`).join('') + '</table>';
  }

  /** Gun Game: reuses the same bar (title / your level / next weapon), banner and standings. */
  setGunGame(s, myId, names) {
    this._set('round', this.el.round, 'GUN GAME');
    this._set('timer', this.el.timer, `LEVEL ${s.level + 1} / ${s.levels}`);
    this._set('alive', this.el.alive, s.nextWeapon ? `NEXT: ${names[s.nextWeapon]}` : 'FINAL WEAPON - ONE KILL TO WIN');
    let html = '', cls = '';
    if (s.phase === 'countdown') { cls = 'count'; html = `<small>GUN GAME</small><b>${s.countdown}</b>`; }
    else if (s.phase === 'over') {
      const won = s.winnerId === myId; cls = won ? 'win' : 'lose';
      html = `<b>${won ? 'VICTORY' : 'DEFEAT'}</b><small>${won ? 'YOU CLEARED THE LADDER' : esc(s.winnerName) + ' CLEARED THE LADDER'}</small>` + (s.final ? finalHtml(won, s, s.winnerName) : `<small>NEXT MATCH IN ${s.nextIn}</small>`);
    } else if (s.phase === 'waiting') { cls = 'wait'; html = waitHtml('GUN GAME', s); }
    if (this._cache.bannerHtml !== html) { this._cache.bannerHtml = html; this.el.banner.innerHTML = html; }
    this.el.banner.className = cls;
    const key = JSON.stringify(s.standings) + myId;
    if (this._cache.board !== key) {
      this._cache.board = key;
      this.el.board.innerHTML = '<h3>STANDINGS</h3><table><tr><th></th><th>PLAYER</th><th>LEVEL</th><th>K</th><th>D</th></tr>' +
        s.standings.map((p, i) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.level + 1}/${s.levels}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`).join('') + '</table>';
    }
  }

  showBoard(on) { this.el.board.classList.toggle('on', on); }

  feed(e, myId) {
    this.streaks.add(e, myId);
    const d = document.createElement('div');
    const mine = e.killerId === myId, dead = e.victimId === myId;
    d.className = 'kf' + (mine ? ' mine' : dead ? ' dead' : '');
    d.innerHTML = e.killerName
      ? `<b>${esc(e.killerName)}</b> <i>${esc(e.weapon || '')}${e.headshot ? ' &#9679;' : ''}</i> ${esc(e.victimName)}${e.victimDropped ? ' <i>&#9660;</i>' : ''}`
      : `${esc(e.victimName)} ${e.left ? 'left the match' : 'was eliminated'}`;
    this.el.feed.prepend(d);
    this.feedItems.push(d);
    setTimeout(() => { d.remove(); this.feedItems = this.feedItems.filter((x) => x !== d); }, 6000);
    while (this.feedItems.length > 6) this.feedItems.shift().remove();
  }
}

// 協力プレイ：ルーム（部屋）と通信
// Supabase Realtime のブロードキャスト（メッセージ中継）とプレゼンス（参加者一覧）だけを使う。データベースは使わない。
// 動作確認用に、URLに ?coop=local を付けると同じブラウザのタブ同士（BroadcastChannel）でつながる。
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const CFG_KEY = 'zenkai_kiseki_at_supabase';
const SB_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
export const MAX_PLAYERS = 3;

export const isLocalMode = () => new URLSearchParams(location.search).get('coop') === 'local';
export function sbConfig() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); } catch (e) { /* 壊れた設定は無視 */ }
  return { url: (c.url || SUPABASE_URL || '').trim(), key: (c.key || SUPABASE_ANON_KEY || '').trim(), fromFile: !c.url && !!SUPABASE_URL };
}
export function saveSbConfig(url, key) { localStorage.setItem(CFG_KEY, JSON.stringify({ url: url.trim(), key: key.trim() })); }
export const coopReady = () => isLocalMode() || !!(sbConfig().url && sbConfig().key);

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
export const newPid = () => Math.random().toString(36).slice(2, 10);

// ---------- 通信路 ----------
// { send(msg), track(meta), leave() } を返す。onMsg(msg) と onPresence(metaの配列) を呼ぶ
async function localTransport(code, pid, onMsg, onPresence) {
  const bc = new BroadcastChannel('zk-coop-' + code);
  const peers = new Map();
  let meta = null, closed = false;
  const emit = () => onPresence([...(meta ? [meta] : []), ...[...peers.values()].map((p) => p.meta)]);
  bc.onmessage = (e) => {
    const m = e.data;
    if (m.__p === 'hello') {
      const old = peers.get(m.pid);
      peers.set(m.pid, { meta: m.meta, at: performance.now() });
      if (!old) { if (meta) bc.postMessage({ __p: 'hello', pid, meta }); emit(); }
      else if (JSON.stringify(old.meta) !== JSON.stringify(m.meta)) emit();
      return;
    }
    if (m.__p === 'bye') { peers.delete(m.pid); emit(); return; }
    onMsg(m);
  };
  const beat = setInterval(() => {
    if (meta) bc.postMessage({ __p: 'hello', pid, meta });
    let changed = false;
    for (const [k, p] of peers) if (performance.now() - p.at > 12000) { peers.delete(k); changed = true; }
    if (changed) emit();
  }, 700);
  return {
    send: (m) => { if (!closed) bc.postMessage(m); },
    track: async (m) => { meta = m; bc.postMessage({ __p: 'hello', pid, meta }); emit(); },
    leave: () => { closed = true; clearInterval(beat); bc.postMessage({ __p: 'bye', pid }); bc.close(); },
  };
}

let sbClient = null, sbFor = '';
async function supabaseTransport(code, pid, onMsg, onPresence, onDrop) {
  const { url, key } = sbConfig();
  if (!sbClient || sbFor !== url + key) {
    sbFor = url + key;
    const { createClient } = await import(SB_CDN);
    sbClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { params: { eventsPerSecond: 40 } } });
  }
  const ch = sbClient.channel('zk-coop-' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: pid } } });
  ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload));
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState();
    onPresence(Object.values(st).map((a) => a[a.length - 1]).filter(Boolean));
  });
  let joined = false, left = false;
  await new Promise((res, rej) => {
    let to = 0;
    const fail = (e) => { if (left) return; left = true; clearTimeout(to); rej(e); setTimeout(() => sbClient.removeChannel(ch), 0); };
    to = setTimeout(() => fail(new Error('接続がタイムアウトしました')), 12000);
    ch.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') { joined = true; clearTimeout(to); res(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        clearTimeout(to);
        if (!joined) fail(err || new Error(status));
        else if (!left && status !== 'CLOSED') onDrop?.('通信が切れました（' + status + '）');
      }
    });
  });
  return {
    // 切断中は送らない（送ると1通ずつHTTPに切り替わってしまうため）
    send: (m) => { if (ch.state === 'joined') ch.send({ type: 'broadcast', event: 'm', payload: m }); },
    track: (m) => ch.track(m),
    leave: () => { left = true; ch.untrack().catch(() => {}); sbClient.removeChannel(ch); },
  };
}

// ---------- ルーム ----------
// handlers: { update(room), start(msg), battle(msg), closed(reason) }
export class Room {
  constructor({ code, host, name, loadout, power, handlers }) {
    this.code = code; this.isHost = host; this.pid = newPid();
    this.me = { pid: this.pid, name, host, loadout, power, joined: Date.now() };
    this.members = []; this.stage = null; this.handlers = handlers; this.closed = false; this.sawHost = host;
  }
  async open() {
    const mk = isLocalMode() ? localTransport : supabaseTransport;
    this.tr = await mk(this.code, this.pid, (m) => this.onMsg(m), (list) => this.onPresence(list), (why) => this.close(why));
    await this.tr.track(this.me);
    if (this.isHost) this.roomTimer = setInterval(() => this.announce(), 2000);
    else this.hostWait = setTimeout(() => { if (!this.sawHost) this.close('ルームが見つかりませんでした（コードを確認してください）'); }, 7000);
  }
  send(m) { this.tr?.send(m); }
  announce() { if (this.isHost && this.stage) this.send({ t: 'room', stage: this.stage }); }
  setStage(stage) { this.stage = stage; this.announce(); this.handlers.update(this); }
  async updateMe(patch) { Object.assign(this.me, patch); await this.tr.track(this.me); }
  onPresence(list) {
    // 入った順に並べ、4人目以降は入れない
    this.members = [...new Map(list.map((m) => [m.pid, m])).values()].sort((a, b) => (b.host - a.host) || a.joined - b.joined);
    const host = this.members.find((m) => m.host);
    if (host) this.sawHost = true;
    if (!this.isHost && this.sawHost && !host) { this.close('ホストがルームを閉じました'); return; }
    const idx = this.members.findIndex((m) => m.pid === this.pid);
    if (idx >= MAX_PLAYERS) { this.close('ルームが満員です（最大3人）'); return; }
    this.members = this.members.slice(0, MAX_PLAYERS);
    const gone = (this.prev || []).filter((p) => !this.members.some((m) => m.pid === p));
    this.prev = this.members.map((m) => m.pid);
    gone.forEach((pid) => this.handlers.left?.(pid));
    this.handlers.update(this);
  }
  onMsg(m) {
    if (this.closed) return;
    if (m.t === 'room' && !this.isHost) { this.stage = m.stage; this.handlers.update(this); return; }
    if (m.t === 'start' && !this.isHost) { this.handlers.start(m); return; }
    if (m.t === 'close' && !this.isHost) { this.close('ホストがルームを閉じました'); return; }
    this.handlers.battle?.(m);
  }
  close(reason) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.roomTimer); clearTimeout(this.hostWait);
    if (this.isHost) this.send({ t: 'close' });
    try { this.tr?.leave(); } catch (e) { /* すでに切れている */ }
    this.handlers.closed?.(reason);
  }
}

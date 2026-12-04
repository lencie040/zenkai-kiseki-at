// 協力プレイ：ルーム（部屋）と通信
// ・集合（参加者一覧・ステージ選択の共有）と、P2P接続の取り次ぎだけに Supabase Realtime を使う。データベースは使わない。
// ・戦闘中のやり取りは WebRTC のデータチャネルでホストと各ゲストを直接つなぐ（Supabase を通らないので回数の制限がない）。
// ・直接つながらなかった人とだけ、Supabase 経由の中継に自動で切り替える。
// 動作確認用に、URLに ?coop=local を付けると Supabase の代わりに同じブラウザのタブ同士（BroadcastChannel）で集合する（P2Pは本物）。
import { SUPABASE_URL, SUPABASE_ANON_KEY, ICE_SERVERS } from './config.js';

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

// ---------- P2P（WebRTC）----------
// ホストと各ゲストを1本ずつつなぐ星形。接続情報（SDP）は候補を集め終えてから1通にまとめて送るので、取り次ぎは1人2通で済む
const ICE = ICE_SERVERS?.length ? ICE_SERVERS : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
class P2P {
  constructor(room) { this.room = room; this.peers = new Map(); }
  waitIce(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((res) => {
      const t = setTimeout(res, 3000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }
  newPeer(pid) {
    this.drop(pid);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const p = { pc, dc: null, state: 'connecting' };
    this.peers.set(pid, p);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.fail(pid);
      else if (pc.connectionState === 'disconnected') setTimeout(() => { if (pc.connectionState === 'disconnected') this.fail(pid); }, 5000);
    };
    setTimeout(() => { if (p.state === 'connecting') this.fail(pid); }, 15000);
    return p;
  }
  bind(pid, dc) {
    const p = this.peers.get(pid);
    if (!p) return;
    p.dc = dc;
    dc.onopen = () => { p.state = 'open'; this.room.linkChanged(); };
    dc.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } this.room.onMsg(m); };
    dc.onclose = () => this.fail(pid);
  }
  // 直接つながらなかった：以後この人とは Supabase 経由で中継する
  fail(pid, notify = true) {
    let p = this.peers.get(pid);
    if (!p) { p = { state: 'connecting', pc: { close() {} } }; this.peers.set(pid, p); }
    if (p.state === 'relay' || p.state === 'closed') return;
    p.state = 'relay';
    try { p.pc.close(); } catch (e) { /* すでに閉じている */ }
    // 相手にも中継に切り替えたことを知らせる（表示を合わせるため）
    if (notify) this.room.baseSend({ t: 'sig', to: pid, from: this.room.pid, fail: true });
    this.room.linkChanged();
  }
  // ゲスト → ホストへ接続を申し込む
  async connect(hostPid) {
    if (this.peers.has(hostPid)) return;
    try {
      const p = this.newPeer(hostPid);
      this.bind(hostPid, p.pc.createDataChannel('zk', { ordered: true }));
      await p.pc.setLocalDescription(await p.pc.createOffer());
      await this.waitIce(p.pc);
      this.room.baseSend({ t: 'sig', to: hostPid, from: this.room.pid, sdp: p.pc.localDescription.toJSON() });
    } catch (e) { console.warn('[協力] P2Pの準備に失敗', e); this.fail(hostPid); }
  }
  async onSig(m) {
    if (m.fail) { this.fail(m.from, false); return; }
    try {
      if (m.sdp.type === 'offer') {
        if (!this.room.isHost) return;
        const p = this.newPeer(m.from);
        p.pc.ondatachannel = (e) => this.bind(m.from, e.channel);
        await p.pc.setRemoteDescription(m.sdp);
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        await this.waitIce(p.pc);
        this.room.baseSend({ t: 'sig', to: m.from, from: this.room.pid, sdp: p.pc.localDescription.toJSON() });
      } else {
        const p = this.peers.get(m.from);
        if (p && p.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription(m.sdp);
      }
    } catch (e) { console.warn('[協力] P2Pの接続に失敗', e); this.fail(m.from); }
  }
  drop(pid) {
    const p = this.peers.get(pid);
    if (!p) return;
    p.state = 'closed';
    try { p.dc?.close(); p.pc.close(); } catch (e) { /* すでに閉じている */ }
    this.peers.delete(pid);
  }
  sendTo(pid, s) { try { this.peers.get(pid).dc.send(s); } catch (e) { this.fail(pid); } }
  isOpen(pid) { const p = this.peers.get(pid); return p?.state === 'open' && p.dc?.readyState === 'open'; }
  state(pid) { return this.isOpen(pid) ? 'open' : this.peers.get(pid)?.state || 'connecting'; }
  closeAll() { for (const pid of [...this.peers.keys()]) this.drop(pid); }
}

// ---------- ルーム ----------
// handlers: { update(room), start(msg), battle(msg), closed(reason) }
export class Room {
  constructor({ code, host, name, loadout, power, handlers }) {
    this.code = code; this.isHost = host; this.pid = newPid();
    this.me = { pid: this.pid, name, host, loadout, power, joined: Date.now() };
    this.members = []; this.stage = null; this.handlers = handlers; this.closed = false; this.sawHost = host;
    this.p2p = new P2P(this);
  }
  async open() {
    const mk = isLocalMode() ? localTransport : supabaseTransport;
    this.tr = await mk(this.code, this.pid, (m) => this.onBase(m), (list) => this.onPresence(list), (why) => this.close(why));
    await this.tr.track(this.me);
    if (this.isHost) this.roomTimer = setInterval(() => this.announce(), 2000);
    else this.hostWait = setTimeout(() => { if (!this.sawHost) this.close('ルームが見つかりませんでした（コードを確認してください）'); }, 7000);
  }
  hostPid() { return this.members.find((m) => m.host)?.pid; }
  peersOf() { return this.isHost ? this.members.filter((m) => m.pid !== this.pid).map((m) => m.pid) : [this.hostPid()].filter(Boolean); }
  // 送信：P2Pでつながっている相手には直接、まだ／つながらない相手には Supabase で中継（宛先付き）
  send(m) {
    if (!this.tr) return;
    const s = JSON.stringify(m), relay = [];
    for (const pid of this.peersOf()) { if (this.p2p.isOpen(pid)) this.p2p.sendTo(pid, s); else relay.push(pid); }
    if (relay.length) this.tr.send({ ...m, for: relay });
  }
  baseSend(m) { this.tr?.send(m); }
  onBase(m) {
    if (m.t === 'sig') { if (m.to === this.pid) this.p2p.onSig(m); return; }
    if (m.for && !m.for.includes(this.pid)) return;
    this.onMsg(m);
  }
  linkState(pid) { return this.p2p.state(pid); }
  anyRelay() { return this.peersOf().some((pid) => !this.p2p.isOpen(pid)); }
  linkChanged() { if (!this.closed) this.handlers.update(this); }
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
    gone.forEach((pid) => { this.p2p.drop(pid); this.handlers.left?.(pid); });
    if (!this.isHost && host && !this.p2p.peers.has(host.pid)) this.p2p.connect(host.pid);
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
    setTimeout(() => this.p2p.closeAll(), 300);
    try { this.tr?.leave(); } catch (e) { /* すでに切れている */ }
    this.handlers.closed?.(reason);
  }
}

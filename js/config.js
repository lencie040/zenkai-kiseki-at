// 協力プレイ（Supabase Realtime）の接続先。
// Supabase のプロジェクト設定 → API にある「Project URL」と「anon public」キーを入れる。
// anon キーはブラウザに公開される前提のキーなので、ここに書いてかまわない（service_role キーは絶対に書かないこと）。
// 空のままでも、設定画面（協力プレイ画面）から自分のブラウザ用に入力できる。
export const SUPABASE_URL = 'https://ggivuazaaztzvbdwvpsp.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_3MZwhIfxzMKF2CVNUURhgQ_GiVYH-Gg';

// P2P接続に使うICEサーバー（空なら Google の無料STUNを使う）。
// 会社や一部のスマホ回線などで直接つながらない人が多い場合は、TURNサーバーをここに足す。
// 例：[{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:example.com:3478', username: '...', credential: '...' }]
export const ICE_SERVERS = [];

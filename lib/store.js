// data フォルダへの保存（設定・通知の履歴・取得済みデータ）
const fs = require('fs');
const path = require('path');
const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

function read(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DIR, name + '.json'), 'utf8')); } catch { return fallback; }
}
// 書き込み中に止まってもファイルが壊れないよう、別名で書いてから置き換える
function write(name, value) {
  fs.mkdirSync(DIR, { recursive: true });
  const f = path.join(DIR, name + '.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(value, null, name.startsWith('cache') ? 0 : 2));
  fs.renameSync(f + '.tmp', f);
}

const DEFAULTS = {
  watch: [
    { id: 'USDJPY=X', name: 'ドル/円', group: 'fx', news: 'ドル[/・]?円|円相場|NY円|東京円|為替介入', near: '円安|(?<![\\d万千億銭])円高|日銀.*利上げ|FRB.*利[上下]げ' },
    { id: 'EURJPY=X', name: 'ユーロ/円', group: 'fx', news: 'ユーロ[/・]?円', near: '(ECB|欧州中銀).*(利上げ|利下げ|金利)|ユーロ(高|安|買い|売り)' },
    { id: 'GBPJPY=X', name: 'ポンド/円', group: 'fx', news: 'ポンド[/・]?円|ポンド(高|安|買い|売り)', near: '英中銀|イングランド銀行|ポンド' },
    { id: 'AUDJPY=X', name: '豪ドル/円', group: 'fx', news: '豪ドル', near: '豪中銀|RBA' },
    { id: 'EURUSD=X', name: 'ユーロ/ドル', group: 'fx', news: 'ユーロ[/・]?ドル', near: '(ECB|欧州中銀).*(利上げ|利下げ|金利)|ユーロ(高|安|買い|売り)' },
    { id: '^N225', name: '日経平均', group: 'stock', news: '日経平均|東証|東京株|日本株' },
    { id: '^GSPC', name: 'S&P500', group: 'stock', news: 'S&P|米国?株|NY株|ダウ(?!ン)' },
    { id: '^IXIC', name: 'ナスダック', group: 'stock', news: 'ナスダック|米国?株|NY株', near: 'エヌビディア|NVIDIA|半導体' },
    { id: 'BTC-USD', name: 'ビットコイン', group: 'crypto', news: 'ビットコイン|BTC' },
    { id: 'ETH-USD', name: 'イーサリアム', group: 'crypto', news: 'イーサ|ETH' },
    { id: 'GC=F', name: 'ゴールド', group: 'other', news: '金価格|金相場|金先物|ゴールド' },
  ],
  alerts: [],        // 価格アラート { key, id, price, dir }
  fired: [],         // 通知の履歴 { t, title, body }
  seen: {},          // 自動通知の二重送信防止
  mute: [],          // ニュースの除外ワード
  moveRatio: 3,      // 普段の何倍動いたら通知するか（0 = しない）
  eventNotice: true, // 重要イベントの10分前に通知
  ntfy: '',          // スマホ通知(ntfy)のトピック名
  awake: false,      // 起動中はPCをスリープさせない
};
// GitHub版では、設定は環境変数 SETTINGS から受け取り、ファイルには残さない
const CLOUD = !!process.env.SETTINGS;
const settings = { ...structuredClone(DEFAULTS), ...(CLOUD ? JSON.parse(process.env.SETTINGS) : read('settings', {})) };
// 最初から入っている銘柄の検索条件は、保存済みの内容ではなく常に最新のものを使う
settings.watch = settings.watch.map((w) => DEFAULTS.watch.find((d) => d.id === w.id) || w);
const save = () => { if (!CLOUD) write('settings', settings); };

module.exports = { read, write, settings, save, DEFAULTS };

// GitHub に置くデータの暗号化（AES-128-GCM）。形式: 12バイトの初期値 + 暗号文 + 16バイトの認証タグ
// ブラウザ側(public/app.js)は WebCrypto で復号する
const crypto = require('crypto');
const newKey = () => crypto.randomBytes(16).toString('base64url');
const raw = (key) => { const b = Buffer.from(key || '', 'base64url'); if (b.length !== 16) throw new Error('合言葉が正しくありません'); return b; };
function seal(key, value) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-128-gcm', raw(key), iv);
  return Buffer.concat([iv, c.update(JSON.stringify(value), 'utf8'), c.final(), c.getAuthTag()]);
}
function open(key, buf) {
  const d = crypto.createDecipheriv('aes-128-gcm', raw(key), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]).toString('utf8'));
}
// 銘柄名が分からないファイル名にする
const fileName = (key, id) => 'd_' + crypto.createHmac('sha256', raw(key)).update(id).digest('hex').slice(0, 16) + '.bin';
module.exports = { newKey, seal, open, fileName };

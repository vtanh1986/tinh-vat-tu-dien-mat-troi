export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `:root{color-scheme:light dark;--bg:light-dark(#fff,#14110f);--ink:light-dark(#1b1614,#f4ece6);--mute:light-dark(#655a54,#b5a79e);--line:light-dark(#dccfc7,#40352f);--field:light-dark(#fff,#221c19);--pv:light-dark(#133a7c,#1d4f9f);--bad:light-dark(#b3141d,#ff9a94);--ok:light-dark(#17683a,#7fd6a0)}
*{box-sizing:border-box;min-width:0}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 "Be Vietnam Pro",system-ui,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:760px;margin:0 auto;padding:40px 16px}main.login{max-width:440px;padding-top:min(18vh,140px)}
h1{font-size:clamp(28px,4vw,38px);line-height:1.15;margin:0 0 8px;font-weight:800;letter-spacing:-.02em;text-wrap:balance}
h2{font-size:20px;margin:36px 0 8px}p{margin:0 0 14px}.mute{color:var(--mute);font-size:14px}.bad{color:var(--bad)}.ok{color:var(--ok)}
a{color:inherit}label{display:block;font-size:14px;font-weight:500;margin:0 0 14px}
input,textarea{display:block;width:100%;margin-top:4px;min-height:44px;padding:10px;border:1px solid var(--line);border-radius:6px;background:var(--field);color:inherit;font:16px/1.4 inherit;font-family:inherit}
textarea{min-height:76px;resize:vertical}
button{font:500 15px/1.2 inherit;font-family:inherit;min-height:44px;padding:0 16px;border-radius:6px;border:1px solid var(--ink);background:none;color:inherit;cursor:pointer}
button.main{background:var(--pv);border-color:var(--pv);color:#fff}button.x{border:0;color:var(--bad)}
:is(a,button,input,textarea):focus-visible{outline:3px solid var(--pv);outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
ul{list-style:none;margin:0;padding:0}li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;align-items:center;padding:12px 0;border-top:1px solid var(--line)}
li b{display:block;overflow-wrap:anywhere}li span{font-size:14px;color:var(--mute);overflow-wrap:anywhere}#gg{min-height:44px;margin:20px 0}`;

const shell = (title, body) => `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;700;800&display=swap" rel="stylesheet"><style>${CSS}</style></head><body>${body}</body></html>`;

export const loginPage = (clientId, loginNonce, nonce) => shell('Đăng nhập', `<main class="login"><h1>Tính vật tư điện mặt trời</h1>
<p>Đăng nhập bằng Gmail đã được cấp quyền để sử dụng trang.</p>
<div id="gg" data-client="${esc(clientId)}" data-nonce="${esc(loginNonce)}"></div>
<p id="msg" role="status">${clientId ? '' : 'Đăng nhập Google chưa được cài đặt.'}</p>
<script nonce="${nonce}">
const box=document.getElementById('gg'),msg=document.getElementById('msg'),say=(t,c)=>{msg.textContent=t;msg.className=c||''};
// Lỗi lần đầu thì tự làm mới trang một lần, lần sau mới báo lỗi
const mark=v=>{try{v?sessionStorage.setItem('lai',v):sessionStorage.removeItem('lai')}catch(e){}};
let retried=false;try{retried=sessionStorage.getItem('lai')=='1'}catch(e){retried=true}
if(retried){mark('');say('Trang vừa được làm mới. Hãy bấm nút đăng nhập lần nữa.')}
async function done(r){say('Đang đăng nhập…');
 try{const q=await fetch('/api/dang-nhap',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({credential:r.credential})}),d=await q.json();
  if(q.ok)return location.replace('/');
  if(d.again&&!retried){mark('1');return location.reload()}
  say(d.error,'bad')}catch(e){say('Không kết nối được. Hãy thử lại.','bad')}}
function ready(){google.accounts.id.initialize({client_id:box.dataset.client,nonce:box.dataset.nonce,callback:done,auto_select:false});
 google.accounts.id.renderButton(box,{theme:'filled_blue',size:'large',text:'signin_with',locale:'vi',width:Math.min(320,box.clientWidth)})}
</script>${clientId ? `<script nonce="${nonce}">const s=document.createElement('script');s.nonce='${nonce}';s.src='https://accounts.google.com/gsi/client?hl=vi';s.onload=ready;s.onerror=()=>say('Không tải được nút đăng nhập Google. Hãy tắt chặn quảng cáo rồi tải lại trang.','bad');document.head.append(s)</script>` : ''}</main>`);

export const adminPage = (email, nonce) => shell('Quản trị', `<main><div class="row"><h1>Quản trị</h1><a href="/">Về trang tính vật tư</a></div>
<p class="mute">Bạn đang đăng nhập bằng ${esc(email)}. Chỉ tài khoản quản trị mở được trang này.</p>
<h2>Thêm người được vào</h2>
<form id="f"><label>Gmail, có thể dán nhiều địa chỉ<textarea id="emails" required autocomplete="off" spellcheck="false" placeholder="ten@gmail.com"></textarea></label>
<label>Ghi chú<input id="note" maxlength="120" autocomplete="off" placeholder="Ví dụ: Tổ kỹ thuật"></label>
<button class="main">Cấp quyền</button></form><p id="msg" role="status"></p>
<h2 id="count">Người được vào</h2><ul id="list"></ul></main>
<script nonce="${nonce}">
const $=i=>document.getElementById(i),say=(t,c)=>{$('msg').textContent=t;$('msg').className=c||''};let arm='';
const day=t=>t?new Date(t).toLocaleString('vi-VN',{dateStyle:'short',timeStyle:'short'}):'';
const api=async(p,b)=>{const r=await fetch(p,b?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}:{}),d=await r.json();if(r.status==401)location.replace('/');if(!r.ok)throw Error(d.error);return d};
const el=(t,x,c)=>{const e=document.createElement(t);if(x)e.textContent=x;if(c)e.className=c;return e};
let users=[];
function draw(){$('count').textContent='Người được vào ('+users.length+')';$('list').replaceChildren(...users.map(u=>{const li=el('li'),d=el('div');d.append(el('b',u.email),el('span',[u.role=='admin'?'Quản trị':'',u.note,u.last_login?'đăng nhập gần nhất '+day(u.last_login):'chưa đăng nhập'].filter(Boolean).join(' · ')));li.append(d);
 if(u.role!='admin'){const b=el('button',arm==u.key?'Bấm lần nữa để xóa':'Xóa quyền','x');b.type='button';b.setAttribute('aria-label',(arm==u.key?'Xác nhận xóa quyền ':'Xóa quyền ')+u.email);b.dataset.key=u.key;li.append(b)}return li}))}
const load=async()=>{users=(await api('/api/nguoi-dung')).users;draw()};
$('f').onsubmit=async e=>{e.preventDefault();try{const d=await api('/api/nguoi-dung',{emails:$('emails').value,note:$('note').value});users=d.users;draw();say([d.added?'Đã cấp quyền cho '+d.added+' Gmail.':'',d.existed?d.existed+' địa chỉ đã có trong danh sách.':'',d.bad.length?'Không đúng dạng email: '+d.bad.join(', '):''].filter(Boolean).join(' '),d.bad.length?'bad':'ok');if(!d.bad.length)$('f').reset();else $('emails').value=d.bad.join('\\n')}catch(x){say(x.message||'Không kết nối được.','bad')}};
$('list').onclick=async e=>{const k=e.target.dataset.key;if(!k)return;if(arm!=k){arm=k;draw();$('list').querySelector('[data-key="'+CSS.escape(k)+'"]').focus();setTimeout(()=>{if(arm==k){arm='';draw()}},4000);return}
 arm='';try{const d=await api('/api/xoa-quyen',{key:k});users=d.users;draw();say('Đã xóa quyền. Người này bị đăng xuất ngay.','ok')}catch(x){draw();say(x.message||'Không kết nối được.','bad')}};
load().catch(x=>say(x.message||'Không tải được danh sách.','bad'));
</script>`);

/** Thanh nhỏ chèn vào đầu trang tính vật tư. */
export const topBar = (user) => `<div class="noprint" style="display:flex;flex-wrap:wrap;gap:4px 20px;align-items:center;justify-content:flex-end;padding:8px max(16px,calc((100vw - 1240px)/2));border-bottom:1px solid var(--line);font-size:14px"><span style="margin-right:auto;color:var(--mute);overflow-wrap:anywhere">${esc(user.email)}</span>${user.role === 'admin' ? '<a href="/quan-tri" style="color:inherit;padding:10px 0">Quản trị</a>' : ''}<form method="post" action="/dang-xuat" style="margin:0"><button class="x" style="color:inherit;text-decoration:underline;padding:0;font-size:14px;min-height:44px">Đăng xuất</button></form></div>`;

import {
  html,
  useState,
  useEffect,
  useRef,
  useApp,
  state,
  update,
  db,
  seat,
  Icon,
  Btn,
  Page,
  Seg,
  Switch,
  go,
  toast,
  copy,
  ask,
  Logo,
  findServer,
} from './lib.js';
import { APP } from '../shared/config.js';
import { OnlineRoom } from './driver.js';

export async function joinRoom({ code, name, role }) {
  update({ busy: 'ندخلك الغرفة' });
  try {
    const r = new OnlineRoom();
    await r.connect();
    await r.join(code, name, role);
    if (name) db.set('name', name);
    update({ busy: null });
    go('room');
  } catch (e) {
    update({ busy: null });
    toast(e.message, true);
  }
}
export async function resumeRoom() {
  const c = seat.get();
  if (!c) return;
  update({ busy: 'نرجعك للغرفة' });
  try {
    const r = new OnlineRoom();
    await r.connect();
    await r.rejoin(c);
    update({ busy: null });
    go('room');
  } catch (e) {
    update({ busy: null });
    if (e.gone) seat.del(); // انتهت فعلًا. أما ضعف الشبكة فلا يضيّع مكانك
    toast(e.message, true);
  }
}
export function Join() {
  const app = useApp(),
    [code, setCode] = useState(app.params.code || ''),
    [name, setName] = useState(db.get('name', '')),
    [role, setRole] = useState('player');
  useEffect(() => {
    if (state.server) return;
    update({ wake: true });
    Promise.resolve(findServer(6)).then(() => update({ wake: false }));
  }, []);
  const submit = e => {
    e.preventDefault();
    const c = code.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
    if (c.length !== 6) return toast('الرمز 6 أرقام', true);
    if (role === 'player' && !name.trim()) return toast('اكتب اسمك', true);
    joinRoom({ code: c, name: role === 'screen' ? '' : name.trim(), role }); // الخادم يسمي الشاشة «شاشة العرض»
  };
  if (!app.server && app.wake)
    return html`<${Page} title="انضمام برمز"><div class="empty"><${Logo} s=${60}/><h2>نصحّي الخادم</h2><p>أول مرة في اليوم ممكن تاخذ دقيقة.</p></div><//>`;
  if (!app.server)
    return html`<${Page} title="انضمام برمز"><div class="empty"><${Icon} n="wifi-slash" s=${44}/><h2>اللعب من عدة أجهزة يحتاج نسخة الخادم</h2><p>هذه النسخة تعمل على جهاز واحد.</p></div><//>`;
  return html`<${Page} title="انضمام برمز"><form class="block joinform" onSubmit=${submit}><label class="field"><span>رمز الغرفة</span><input class="code" inputmode="numeric" maxlength="6" value=${code} onInput=${e => setCode(e.target.value)} placeholder="000000" autocomplete="off"/></label>
    <${Seg} label="كيف تدخل" value=${role} options=${[
      ['player', 'لاعب'],
      ['screen', 'شاشة عرض أو تلفزيون'],
      ['viewer', 'مشاهد'],
    ]} on=${setRole}/>${role !== 'screen' && html`<label class="field"><span>اسمك</span><input value=${name} maxlength="20" onInput=${e => setName(e.target.value)}/></label>`}<${Btn} kind="main big" type="submit" icon="sign-out">ادخل<//></form><//>`;
}
export function Lobby({ r }) {
  useApp();
  const R = r.room,
    me = R.me,
    host = me.role === 'host',
    link = `${location.origin}${location.pathname}?room=${R.code}`,
    qr = `api/qr?text=${encodeURIComponent(link)}`,
    team = me.team;
  const isCap = m => m.team && R.caps?.[m.team] === m.pid,
    mayCap = m => m.team && !isCap(m) && (host || R.caps?.[m.team] === me.pid);
  const P = m =>
    html`<li key=${m.pid} class=${(m.on ? '' : 'off') + (m.pid === me.pid ? ' me' : '')}><${Icon} n=${m.role === 'host' ? 'crown' : 'user'} s=${18}/><span>${m.name}</span>${isCap(m) && html`<small class="capt"><${Icon} n="star" s=${12}/>كابتن</small>`}${!m.on && html`<small>غير متصل</small>`}${host && m.pid !== me.pid && html`<button type="button" class="link" onClick=${async () => (await ask({ title: `إخراج ${m.name}؟`, yes: 'أخرجه', danger: true })) && r.lobby('kick', { pid: m.pid })}>إخراج</button>`}${
      host &&
      m.role === 'player' &&
      R.assign !== 'random' &&
      html`<button type="button" class="link" onClick=${() => {
        const i = R.teams.findIndex(t => t.id === m.team);
        r.lobby('move', { pid: m.pid, team: R.teams[(i + 1) % R.teams.length].id });
      }}>انقله</button>`
    }${mayCap(m) && html`<button type="button" class="link" onClick=${() => r.lobby('captain', { pid: m.pid })}>خله كابتن</button>`}</li>`;
  const players = R.members.filter(m => m.team),
    loose = R.members.filter(m => !m.team);
  return html`<main class="page wide lobby"><header class="top"><button class="iconbtn" type="button" aria-label="خروج" onClick=${async () => {
    if (await ask({ title: 'تطلع من الغرفة؟', text: host ? 'الغرفة تبقى مفتوحة، وتقدر ترجع لها من الرئيسية خلال ساعات.' : '', yes: 'اطلع' })) {
      r.leave(host);
      go('home');
    }
  }}><${Icon} n="arrow-right"/></button><h1>غرفة الانتظار</h1></header>
    ${r.off && html`<div class="offline"><${Icon} n="wifi-slash" s=${18}/>انقطع الاتصال، نحاول نرجعكم</div>`}
    <section class="invite"><div><p>رمز الغرفة</p><output class="bigcode" aria-label=${'رمز الغرفة ' + R.code.split('').join(' ')}>${R.code}</output><div class="row"><a class="btn main" target="_blank" rel="noopener" href=${'https://wa.me/?text=' + encodeURIComponent(`تعالوا نلعب ${APP.name}! ادخلوا من هنا:\n${link}\nالرمز: ${R.code}`)}><${Icon} n="whatsapp-logo"/><span>أرسل الدعوة</span></a><${Btn} icon="link-simple" on=${() => copy(link)}>انسخ الرابط<//></div><small>للتلفزيون: افتحوا الرابط واختاروا «شاشة عرض».</small></div><img src=${qr} alt="رمز QR للدخول" width="180" height="180"/></section>
    <p class="hintline">كابتن كل فريق هو اللي يختار السؤال ويجاوب عن فريقه.</p>
    <section class="lteams">${R.teams.map(t => html`<div class="lteam" key=${t.id} style=${`--c:${t.color}`}><h2>${t.name}</h2><ul>${players.filter(m => m.team === t.id).map(P)}${!players.some(m => m.team === t.id) && html`<li class="none">ما فيه لاعبين بعد</li>`}</ul>${(me.role === 'player' || (host && R.hostMode === 'auto')) && team !== t.id && R.assign !== 'random' && html`<${Btn} on=${() => r.lobby('team', { team: t.id })}>أنضم لهذا الفريق<//>`}</div>`)}</section>
    ${host && (R.assign === 'random' || players.length > 1) && html`<div class="row center"><${Btn} icon="shuffle" on=${() => r.lobby('shuffle')}>وزّع الفرق عشوائي<//></div>`}
    ${host && html`<section class="block"><${Switch} label="أقفل الغرفة" hint=${R.locked ? 'ما يقدر أحد جديد يدخل. الموجودون يرجعون عادي لو انقطعوا.' : 'لما يكتمل العدد أقفلها حتى ما يدخل غريب.'} value=${R.locked} on=${x => r.lobby('lock', { on: x })}/></section>`}
    ${loose.length > 0 && html`<section class="block"><h2>${loose.some(m => m.role === 'player') ? 'المقدم ومن لم يختر فريقه' : 'المقدم والشاشات'}</h2><ul class="loose">${loose.map(P)}</ul></section>`}
    <div class="sticky">${host ? html`<div class="row center"><${Btn} kind="main big" icon="play" on=${() => r.lobby('start')}>ابدؤوا المباراة<//></div>` : html`<p class="hintline big">${me.role === 'player' && !team ? (R.assign === 'random' ? 'المنشئ يوزّع الفرق' : 'اختر فريقك') : 'بانتظار منشئ الغرفة يبدأ'}</p>${R.canClaim && html`<${Btn} icon="crown" on=${() => r.lobby('claim')}>المنشئ غايب، أستلم مكانه<//>`}`}</div></main>`;
}

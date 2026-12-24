import { html, render, useApp, state, update, db, seat, go, applyPrefs, Dialog, Icon, toast, ask, Logo, findServer } from './ui/lib.js';
import { LocalMatch, flushOutbox } from './ui/driver.js';
import { Play, Over } from './ui/play.js';
import { Setup, startLocal, randomCats } from './ui/setup.js';
import { Join, Lobby, resumeRoom } from './ui/room.js';
import { Home, Bank, History, Stats, Settings, Help, Tours, NewTour, Tour, finishFixture } from './ui/pages.js';

function Match() {
  const { match: m, room } = useApp();
  if (!m) {
    return html`<${Home}/>`;
  }
  const online = m === room,
    tour = m.view?.tournament;
  const exit = async () => {
    if (
      m.view.phase !== 'over' &&
      !(await ask({
        title: 'تطلع من المباراة؟',
        text: online ? 'المباراة تكمل عند الباقين، وتقدر ترجع من الرئيسية.' : 'تنحفظ وتكملونها من الرئيسية.',
        yes: 'اطلع',
      }))
    )
      return;
    m.leave(online && m.view.phase !== 'over');
    go(tour ? 'tour' : 'home', tour ? { id: tour.id } : {});
  };
  const again = online
    ? m.role === 'host'
      ? () => m.lobby('again')
      : null
    : tour
      ? null
      : () => {
          const s = m.setup || db.get('lastSetup');
          m.leave();
          if (s) startLocal({ ...s, cats: s.mode === 'classic' ? s.cats : s.cats });
          else go('setup');
        };
  return html`<${Play} m=${m} exit=${exit} over=${html`<${Over} v=${m.view} onAgain=${again} onHome=${exit} extra=${
    tour &&
    html`<button type="button" class="btn main big" onClick=${() => {
      m.leave();
      go('tour', { id: tour.id });
    }}><${Icon} n="trophy"/><span>جدول البطولة</span></button>`
  }/>`}/>`;
}
const Room = () => {
  const { room } = useApp();
  if (!room?.room) return html`<${Home}/>`;
  return room.room.phase === 'lobby' ? html`<${Lobby} r=${room}/>` : room.view ? html`<${Match}/>` : null;
};
const S = {
  home: Home,
  setup: Setup,
  match: Match,
  room: Room,
  join: Join,
  bank: Bank,
  history: History,
  stats: Stats,
  settings: Settings,
  help: Help,
  tours: Tours,
  newtour: NewTour,
  tour: Tour,
};

function App() {
  const a = useApp();
  const C = S[a.screen] || Home;
  return html`<${C} key=${a.screen}/><${Dialog}/>${a.toast && html`<div class=${'toast' + (a.toast.bad ? ' bad' : '')} role="status">${a.toast.text}</div>`}${a.busy && html`<div class="veil"><div class="busy"><${Logo} s=${60}/><p>${a.busy}</p></div></div>`}`;
}
addEventListener('popstate', e => {
  const s = e.state?.screen;
  if (state.dialog) return update({ dialog: null });
  if (['match', 'room'].includes(state.screen) && state.match?.view?.phase !== 'over' && (state.match || state.room)) {
    history.pushState({ screen: state.screen }, '', '#' + state.screen);
    toast('للخروج استخدموا زر الخيارات');
    return;
  }
  update({ screen: ['match', 'room'].includes(s) ? 'home' : s || 'home', params: e.state?.params || {} });
});
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  update({ installer: e });
});
addEventListener('unhandledrejection', e => console.error(e.reason));

applyPrefs();
(async () => {
  const root = document.getElementById('app');
  try {
    const data = await (await fetch('bank.json')).json();
    const cats = [...data.categories].sort((a, b) => a.order - b.order),
      on = new Set(cats.filter(c => c.active !== false).map(c => c.id));
    Object.assign(state, {
      cats,
      bank: new Map(data.questions.filter(q => q.status === 'approved' && on.has(q.cat)).map(q => [q.id, q])),
      rules: data.rules || null,
    });
    // إعادة ربط نتيجة مباراة بطولة استُكملت بعد إعادة فتح المتصفح
    const base = LocalMatch.prototype.emit;
    LocalMatch.prototype.emit = function () {
      this.onOver ||= finishFixture;
      base.call(this);
    };
    root.textContent = '';
    render(html`<${App}/>`, root);
    const code = new URLSearchParams(location.search).get('room'),
      invited = /^\d{6}$/.test(code || ''),
      was = location.hash.slice(1),
      mine = seat.get();
    // تحديث الصفحة وسط اللعب يرجّعك لنفس مكانك
    if (!invited && was === 'match') {
      const m = LocalMatch.resume();
      if (m) go('match');
    }
    // نفس المكان مفتوح في نافذة ثانية: هذه النافذة جهاز جديد (شاشة عرض مثلًا)، فلا تسحب المكان منها
    const other = mine && (invited || was === 'room' || was === 'match') && (await seat.busy(mine));
    const back =
      mine && !other && Date.now() - mine.at < 12 * 36e5 && (invited ? mine.code === code : was === 'room' || (was === 'match' && !state.match));
    if (invited || back) update({ busy: back ? 'نرجعك للغرفة' : 'نوصلك بالغرفة' });
    Promise.resolve(findServer(invited || back ? 6 : 2)).then(async on => {
      if (on) flushOutbox();
      if (!invited && !back) return;
      update({ busy: null });
      if (invited) history.replaceState({}, '', location.pathname);
      if (!on) return toast('ما قدرنا نوصل للخادم. جرّبوا مرة ثانية بعد شوي', true);
      if (back) await resumeRoom();
      if (invited && !state.room) go('join', { code });
    });
    addEventListener('online', async () => (await findServer(3)) && flushOutbox());
  } catch (e) {
    console.error(e);
    root.innerHTML = '<p class="boot">تعذّر تحميل الأسئلة. تأكدوا من الاتصال ثم أعيدوا فتح الصفحة.</p>';
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // نسخة جديدة وصلت وأنت في الرئيسية: نحدّث الصفحة. أما وسط اللعب فتنتظر الزيارة القادمة
    if (navigator.serviceWorker.controller)
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => state.screen === 'home' && !state.dialog && !state.busy && location.reload(),
        { once: true },
      );
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

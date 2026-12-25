import { html, useState, useApp, state, update, db, Icon, Btn, Switch, Seg, Step, Page, go, toast, play, ask } from './lib.js';
import { TEAM_COLORS, LIFELINES, SEGMENTS, PLANY, TYPES, cleanRules, mergeRules } from '../shared/config.js';
import { usable } from '../shared/engine.js';
import { LocalMatch, OnlineRoom } from './driver.js';

const NAMES = ['فريق البر', 'فريق البحر', 'فريق الجبل', 'فريق النخيل', 'فريق الواحة', 'فريق السيل', 'فريق النجوم', 'فريق الربيع'];
export const defTeams = n => Array.from({ length: n }, (_, i) => ({ name: NAMES[i], color: TEAM_COLORS[i], players: [] }));
export const catCount = (id, opt) => {
  let n = 0;
  for (const [cat, type, , opts, c] of state.index) if (cat === id && usable({ status: 'approved', type, opts: opts ? [1] : null }, opt)) n += c;
  return n;
};
export const randomCats = (n = 6, opt = {}) =>
  state.cats
    .filter(c => c.active !== false && catCount(c.id, opt) >= 5)
    .map(c => [Math.random(), c.id])
    .sort((a, b) => a[0] - b[0])
    .slice(0, n)
    .map(x => x[1]);
export const blank = (mode = 'classic') => ({
  mode,
  teams: defTeams(2),
  cats: [],
  difficulty: 'mixed',
  kids: false,
  noSound: false,
  noMime: false,
  hostMode: 'presenter',
  simul: false,
  segments: Object.keys(SEGMENTS),
  rules: cleanRules(state.rules || {}),
  assign: 'choose',
});

export async function startLocal(setup, onOver) {
  if (state.busy) return;
  try {
    const m = await LocalMatch.create(setup);
    update({ busy: null });
    m.setup = setup;
    if (onOver) m.onOver = onOver;
    db.set('lastSetup', { ...setup, tournament: null });
    play('start');
    go('match');
    return m;
  } catch (e) {
    update({ busy: null });
    toast(e.message, true);
  }
}
export async function startOnline(setup, name, playAs) {
  update({ busy: 'نفتح الغرفة. أول مرة ممكن تاخذ دقيقة' });
  try {
    const r = new OnlineRoom();
    r.setup = setup;
    await r.connect();
    await r.create({ ...setup, playAs }, name);
    db.set('name', name);
    db.set('lastSetup', { ...setup, tournament: null });
    update({ busy: null });
    go('room');
  } catch (e) {
    update({ busy: null });
    toast(e.message, true);
  }
}

function TeamsEditor({ s, set, max }) {
  const ch = (i, p) => set({ teams: s.teams.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const free = i => {
    const used = s.teams.map(t => t.color);
    const k = TEAM_COLORS.indexOf(s.teams[i].color);
    for (let n = 1; n <= 8; n++) {
      const c = TEAM_COLORS[(k + n) % 8];
      if (!used.includes(c)) return c;
    }
    return s.teams[i].color;
  };
  return html`<div class="tedit">${s.teams.map(
    (
      t,
      i,
    ) => html`<div class="tcard" style=${`--c:${t.color}`} key=${i}><button type="button" class="swatch" aria-label=${`غيّر لون ${t.name}`} onClick=${() => ch(i, { color: free(i) })}></button><input aria-label=${`اسم الفريق ${i + 1}`} value=${t.name} maxlength="24" onInput=${e => ch(i, { name: e.target.value })} onFocus=${e => e.target.select()}/>${s.teams.length > 2 && html`<button type="button" class="iconbtn" aria-label=${`احذف ${t.name}`} onClick=${() => set({ teams: s.teams.filter((_, j) => j !== i) })}><${Icon} n="x" s=${18}/></button>`}
    ${
      s.where !== 'online' &&
      html`<input class="plin" aria-label=${`لاعبو ${t.name}`} placeholder="أسماء اللاعبين، بينها فاصلة (اختياري)" value=${t.players.join('، ')} onChange=${e =>
        ch(i, {
          players: e.target.value
            .split(/[،,]/)
            .map(x => x.trim())
            .filter(Boolean)
            .slice(0, 12),
        })}/>`
    }</div>`,
  )}
    ${
      s.teams.length < max &&
      html`<${Btn} icon="plus" on=${() => {
        const i = NAMES.findIndex(n => !s.teams.some(t => t.name === n)),
          c = TEAM_COLORS.find(c => !s.teams.some(t => t.color === c));
        set({ teams: [...s.teams, { name: NAMES[Math.max(0, i)], color: c || TEAM_COLORS[0], players: [] }] });
      }}>أضف فريق<//>`
    }</div>`;
}

export function CatPicker({ value, on, max = 8, opt = {} }) {
  return html`<div class="cats">${state.cats
    .filter(c => c.active !== false)
    .map(c => {
      const n = catCount(c.id, opt),
        sel = value.includes(c.id);
      return html`<button type="button" key=${c.id} class=${'catbtn' + (sel ? ' on' : '')} style=${`--k:${c.color}`} aria-pressed=${sel} disabled=${n < 5 && !sel} onClick=${() => {
        play('tap');
        if (sel) on(value.filter(x => x !== c.id));
        else if (value.length >= max) toast(`الحد الأعلى ${max} فئات`, true);
        else on([...value, c.id]);
      }}>${c.image ? html`<img src=${c.image} alt=""/>` : html`<${Icon} n=${c.icon} s=${30}/>`}<b>${c.name}</b><small>${n} سؤال</small></button>`;
    })}</div>`;
}

export function RulesEditor({ r, set, mode = 'classic', admin }) {
  const line = (k, v) => set({ ...r, lifelines: { ...r.lifelines, [k]: v } });
  return html`<div class="opts">
    ${
      mode === 'quick'
        ? html`<${Step} label="عدد الأسئلة" value=${r.quick.questions} min=${4} max=${40} step=${2} on=${v => set({ ...r, quick: { ...r.quick, questions: v } })}/><${Step} label="وقت السؤال" value=${r.quick.time} min=${5} max=${60} step=${5} fmt=${v => v + ' ث'} on=${v => set({ ...r, quick: { ...r.quick, time: v } })}/><${Step} label="نقاط السؤال" value=${r.quick.points} min=${50} max=${500} step=${50} on=${v => set({ ...r, quick: { ...r.quick, points: v } })}/><${Step} label="مكافأة السرعة" value=${r.quick.speedBonus} min=${0} max=${200} step=${10} on=${v => set({ ...r, quick: { ...r.quick, speedBonus: v } })}/>`
        : html`<${Step} label="وقت أسئلة الخيارات" value=${r.choiceTime} min=${5} max=${120} step=${5} fmt=${v => v + ' ث'} on=${v => set({ ...r, choiceTime: v })}/><${Step} label="وقت باقي الأسئلة" value=${r.time} min=${10} max=${180} step=${5} fmt=${v => v + ' ث'} on=${v => set({ ...r, time: v })}/>`
    }
    ${mode === 'party' && html`<${Step} label="مدة الجلسة" value=${r.party.minutes} min=${5} max=${120} step=${5} fmt=${v => v + ' د'} on=${v => set({ ...r, party: { ...r.party, minutes: v } })}/><${Step} label="سؤال مفاجأة كل" value=${r.party.surpriseEvery} min=${0} max=${10} fmt=${v => (v ? v + ' دورات' : 'بدون')} on=${v => set({ ...r, party: { ...r.party, surpriseEvery: v } })}/>`}
    ${mode === 'classic' && html`<${Step} label="عدد الجولات" value=${r.rounds} min=${0} max=${20} fmt=${v => v || 'كل اللوحة'} on=${v => set({ ...r, rounds: v })}/>`}
    ${
      mode !== 'quick' &&
      html`<div class="vals"><b>قيم الأسئلة</b><div>${r.values.map((v, i) => html`<input type="number" inputmode="numeric" aria-label=${`قيمة المستوى ${i + 1}`} value=${v} min="10" max="5000" onChange=${e => set({ ...r, values: r.values.map((x, j) => (j === i ? Math.max(10, Math.min(5000, +e.target.value || x)) : x)) })}/>`)}</div></div>
    <${Switch} label="فرصة الخصم" hint="إذا أخطأ الفريق، الخصم يجاوب بجزء من النقاط" value=${r.steal} on=${v => set({ ...r, steal: v })}/>
    ${r.steal && html`<${Step} label="نقاط فرصة الخصم" value=${Math.round(r.stealFactor * 100)} min=${10} max=${100} step=${10} fmt=${v => v + '%'} on=${v => set({ ...r, stealFactor: v / 100 })}/><${Step} label="وقت فرصة الخصم" value=${r.stealTime} min=${5} max=${60} step=${5} fmt=${v => v + ' ث'} on=${v => set({ ...r, stealTime: v })}/>`}
    <${Step} label="خصم الإجابة الخاطئة" value=${Math.round(r.wrongPenalty * 100)} min=${0} max=${100} step=${25} fmt=${v => (v ? v + '%' : 'بدون')} on=${v => set({ ...r, wrongPenalty: v / 100 })}/>
    <${Switch} label="السماح بالنقاط السالبة" value=${r.allowNegative} on=${v => set({ ...r, allowNegative: v })}/>`
    }
    <${Switch} label="سؤال فاصل عند التعادل" hint="إذا أوقفته تنتهي المباراة بالتعادل" value=${r.tie === 'break'} on=${v => set({ ...r, tie: v ? 'break' : 'allow' })}/>
    ${
      mode !== 'quick' &&
      html`<h3>وسائل المساعدة لكل فريق</h3>${Object.entries(LIFELINES).map(([k, L]) => html`<${Step} key=${k} label=${L.name} value=${r.lifelines[k]} max=${5} fmt=${v => v || 'موقوفة'} on=${v => line(k, v)}/>`)}
    <${Step} label="الحد في السؤال الواحد" value=${r.lifelinesPerQuestion} min=${1} max=${6} on=${v => set({ ...r, lifelinesPerQuestion: v })}/><${Step} label="وقت «قوقلها»" value=${r.googleTime} min=${10} max=${120} step=${5} fmt=${v => v + ' ث'} on=${v => set({ ...r, googleTime: v })}/>
    <${Step} label="«دبلها» خلال أول" value=${r.doubleWithin} min=${0} max=${60} step=${5} fmt=${v => (v ? v + ' ث' : 'أي وقت')} on=${v => set({ ...r, doubleWithin: v })}/><${Step} label="خصم «خذوه» على الخصم" value=${Math.round(r.passPenalty * 100)} min=${0} max=${100} step=${25} fmt=${v => v + '%'} on=${v => set({ ...r, passPenalty: v / 100 })}/>
    <${Switch} label="الدور يرجع بعد «خذوه»" hint="إذا ما جاوب الخصم" value=${r.passTurnBack} on=${v => set({ ...r, passTurnBack: v })}/>
    <h3>تأثيرات «الخطة ي»</h3><div class="chips">${Object.entries(PLANY).map(([k, p]) => html`<button type="button" class=${'chip ' + (p.good ? 'good' : 'bad') + (r.planY[k] ? ' on' : '')} aria-pressed=${r.planY[k]} title=${p.text} onClick=${() => set({ ...r, planY: { ...r.planY, [k]: !r.planY[k] } })}>${p.name}</button>`)}</div>`
    }
    ${
      admin &&
      html`<h3>قيم إضافية</h3><${Step} label="تكلفة التلميح" value=${Math.round(r.hintCost * 100)} max=${40} step=${5} fmt=${v => v + '%'} on=${v => set({ ...r, hintCost: v / 100 })}/><${Step} label="محاولات الكتابة" value=${r.typedTries} min=${1} max=${10} on=${v => set({ ...r, typedTries: v })}/><${Step} label="مضاعف «دبلها»" value=${r.doubleFactor} min=${1.5} max=${5} step=${0.5} fmt=${v => '×' + v} on=${v => set({ ...r, doubleFactor: v })}/><${Step} label="مدة عرض النتيجة (تلقائي)" value=${r.revealTime} min=${3} max=${30} fmt=${v => v + ' ث'} on=${v => set({ ...r, revealTime: v })}/><${Step} label="مدة حفظ الذاكرة" value=${r.memoryShow} min=${3} max=${30} fmt=${v => v + ' ث'} on=${v => set({ ...r, memoryShow: v })}/>
      ${Object.entries({ time: 'وقت إضافي (ثانية)', bonus: 'نقاط زيادة', steal: 'خطف نقاط', lose: 'خصم', gift: 'هدية للخصم' }).map(([k, l]) => html`<${Step} label=${'الخطة ي: ' + l} value=${r.planYAmount[k]} min=${10} max=${500} step=${10} on=${v => set({ ...r, planYAmount: { ...r.planYAmount, [k]: v } })}/>`)}
      <h3>الوقت حسب نوع السؤال</h3>${Object.entries(TYPES).map(([k, t]) => html`<${Step} label=${t.name} value=${r.timeByType[k] || (k === 'mc' || k === 'tf' ? r.choiceTime : r.time)} min=${5} max=${240} step=${5} fmt=${v => v + ' ث'} on=${v => set({ ...r, timeByType: { ...r.timeByType, [k]: v } })}/>`)}`
    }
  </div>`;
}

export function Setup() {
  const app = useApp(),
    P = app.params,
    [s, setS] = useState(() => {
      const b = { ...blank(P.mode), where: P.online ? 'online' : 'local', ...(P.preset || {}) };
      if (!b.cats.length && b.mode === 'classic') b.cats = [];
      return b;
    }),
    set = p => setS(x => ({ ...x, ...p }));
  const [name, setName] = useState(db.get('name', '')),
    [playAs, setPlayAs] = useState('presenter');
  const opt = { noSound: s.noSound, noMime: s.noMime },
    online = s.where === 'online',
    maxT = s.mode === 'classic' ? 4 : 8;
  const start = () => {
    if (s.mode === 'classic' && !s.cats.length) return toast('اختاروا فئة واحدة على الأقل', true);
    const names = s.teams.map(t => t.name.trim());
    if (names.some(n => !n)) return toast('فيه فريق بدون اسم', true);
    if (new Set(names).size !== names.length) return toast('فيه اسمين متطابقين', true);
    const out = { ...s, hostMode: online && playAs === 'player' ? 'auto' : 'presenter', simul: s.mode === 'quick' && online };
    if (!online) return startLocal(out);
    if (!name.trim()) return toast('اكتب اسمك أول', true);
    startOnline(out, name.trim(), playAs);
  };
  return html`<${Page} title=${P.online ? 'مباراة خاصة أونلاين' : 'مباراة جديدة'} wide>
    <section class="block"><${Seg} label="وضع اللعب" value=${s.mode} options=${[
      ['classic', 'لوحة الفئات'],
      ['party', 'جلسة وتحديات'],
      ['quick', 'سريعة'],
    ]} on=${m => set({ mode: m, teams: s.teams.slice(0, m === 'classic' ? 4 : 8) })}/>
      <p class="lead">${{ classic: 'كل فريق يختار فئة وقيمة، ومعاه وسائل مساعدة تقلب المباراة.', party: 'فقرات متنوعة بالدور لين يخلص الوقت: تمثيل، صور، ذاكرة، وأصوات.', quick: 'أسئلة خيارات قصيرة بمؤقت سريع. أونلاين يجاوب الكل مع بعض.' }[s.mode]}</p>
      ${
        app.server &&
        html`<${Seg} label="مكان اللعب" value=${s.where} options=${[
          ['local', 'على جهاز واحد'],
          ['online', 'من عدة أجهزة'],
        ]} on=${w => set({ where: w })}/>`
      }</section>
    <section class="block"><h2>الفرق</h2><${TeamsEditor} s=${s} set=${set} max=${maxT}/></section>
    ${
      online &&
      html`<section class="block"><h2>أنت في المباراة</h2><label class="field"><span>اسمك</span><input value=${name} maxlength="20" onInput=${e => setName(e.target.value)} placeholder="مثال: أبو عبدالرحمن"/></label><${Seg} label="دورك" value=${playAs} options=${[
        ['presenter', 'مقدم أحكم الإجابات'],
        ['player', 'ألعب مع فريق'],
      ]} on=${setPlayAs}/><p class="lead">${playAs === 'player' ? 'اللعبة تصحح وتنتقل تلقائيًا، وأنت تلعب مثل غيرك.' : 'تشوف الإجابات على جهازك وتحكم صح أو خطأ.'}</p><${Seg} label="توزيع الفرق" value=${s.assign} options=${[
        ['choose', 'كل لاعب يختار فريقه'],
        ['random', 'توزيع عشوائي'],
      ]} on=${v => set({ assign: v })}/></section>`
    }
    <section class="block"><div class="hrow"><h2>${s.mode === 'classic' ? `الفئات (${s.cats.length})` : 'الفئات (الكل إذا ما اخترتوا)'}</h2><${Btn} icon="shuffle" on=${() => {
      play('pick');
      set({ cats: randomCats(6, opt) });
    }}>اختيار عشوائي<//>${s.cats.length > 0 && html`<button type="button" class="link" onClick=${() => set({ cats: [] })}>مسح</button>`}</div><${CatPicker} value=${s.cats} on=${v => set({ cats: v })} max=${s.mode === 'classic' ? 8 : 30} opt=${opt}/></section>
    ${
      s.mode === 'party' &&
      html`<section class="block"><h2>الفقرات</h2><div class="chips">${Object.entries(SEGMENTS).map(
        ([k, g]) =>
          html`<button type="button" class=${'chip' + (s.segments.includes(k) ? ' on' : '')} aria-pressed=${s.segments.includes(k)} onClick=${() => {
            const n = s.segments.includes(k) ? s.segments.filter(x => x !== k) : [...s.segments, k];
            if (n.length) set({ segments: n });
            else toast('لازم فقرة وحدة على الأقل', true);
          }}>${g.name}</button>`,
      )}</div></section>`
    }
    <section class="block"><h2>الصعوبة</h2><${Seg} label="الصعوبة" value=${s.difficulty} options=${[
      ['easy', 'سهلة'],
      ['mixed', 'متدرجة'],
      ['hard', 'صعبة'],
    ]} on=${d => set({ difficulty: d })}/>
      <${Switch} label="وضع الأطفال" hint="أسئلة أسهل ووقت أطول" value=${s.kids} on=${v => set({ kids: v })}/><${Switch} label="بدون أسئلة صوتية" value=${s.noSound} on=${v => set({ noSound: v })}/><${Switch} label="بدون تمثيل" hint="مناسب إذا كنتم بعيدين عن بعض" value=${s.noMime} on=${v => set({ noMime: v })}/></section>
    <details class="block"><summary><h2>القواعد والوسائل</h2><${Icon} n="caret-down"/></summary><${RulesEditor} r=${s.rules} set=${r => set({ rules: r })} mode=${s.mode}/><button type="button" class="link" onClick=${() => set({ rules: cleanRules(state.rules || {}) })}>رجّع القواعد الافتراضية</button></details>
    <div class="sticky"><${Btn} kind="main big" icon=${online ? 'globe-simple' : 'play'} on=${start}>${online ? 'أنشئ الغرفة' : 'ابدؤوا المباراة'}<//></div><//>`;
}

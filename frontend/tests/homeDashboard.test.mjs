import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('Home dashboard categorization, forms, refreshes, results and initial priorities', async (t) => {
    const dir = await mkdtemp(resolve('node_modules', '.home-test-'));
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
    dom.window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    dom.window.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
    const { createRoot } = await import('react-dom/client');
    const { MemoryRouter, Routes, Route, useNavigate } = await import('react-router-dom');
    function HistoryNavigation() {
        const navigate = useNavigate();
        return React.createElement(React.Fragment, null,
            React.createElement('button', {'data-history':'back', onClick:()=>navigate(-1)}, 'Test back'),
            React.createElement('button', {'data-history':'forward', onClick:()=>navigate(1)}, 'Test forward'));
    }
    const player = { id: 1, username: 'france', country: 'FRA', country_name: 'Francie' };
    const make = (id, status, extra = {}) => ({ id, name: `Game ${id}`, status, creator: 'france', players: [player],
        max_players: 7, is_public: true, movement_duration_minutes: 1440, retreat_duration_minutes: 720,
        adjustment_duration_minutes: 720, ...extra });
    const active = make(1, 'active', { pending_action: 'movement', current_phase: { season_name: 'Jaro', year: 1902, phase_type_name: 'Pohyby', deadline: '2026-10-22T12:00:00Z' } });
    const waiting = make(2, 'waiting', { is_public: false, invite_code: 'private-code' });
    const solo = make(3, 'finished', { result_type: 'solo', winner: player, finished_at: '2026-10-19T12:00:00Z' });
    const draw = make(4, 'finished', { result_type: 'draw', draw_participants: [player, { country_name: 'Anglie' }], finished_at: '2026-10-20T12:00:00Z' });
    const publicGame = make(5, 'waiting', { creator: 'other', players: [], invite_code: 'must-not-be-shown' });
    let own = [active, waiting, solo, draw], joinable = [publicGame], failCreate = false, createGate = null, createDetail = '';
    const calls = [];
    let wallet = {available: 1000, frozen: 200, total: 1200, minimum: 300, refill_due_at: null};
    let nextWallet;
    const preferences = Object.fromEntries(['email_phase_started', 'email_deadline_reminder', 'email_chat_message', 'email_draw_events', 'email_game_finished'].map((field) => [field, true]));
    globalThis.__homeTest = {user: {username:'france', account_type:'basic'}, logout() {}, api: {
        async get(url) {
            calls.push(['GET', url]);
            if (url === 'feedback/counts/') return { data: { mine: 1 } };
            if (url === 'games/') return { data: [...own] };
            if (url === 'games/maps/') return {data: [{key:'standard', name:'Standard Diplomacy', max_players:7, can_create:true},
                {key:'cold_war', name:'Cold War', max_players:2, can_create:globalThis.__homeTest.user.account_type === 'premium'},
                {key:'known_world_901', name:'Known World 901', max_players:15, can_create:globalThis.__homeTest.user.account_type === 'premium'}]};
            if (url === 'games/public/') return { data: [...joinable] };
            if (url === 'users/tokens/') return { data: {...wallet} };
            if (url === 'users/ranking/') return { data: [
                {rank: 1, username: 'england', available: 200, frozen: 1800, total: 2000},
                {rank: 2, username: 'france', available: 700, frozen: 300, total: 1000},
            ] };
            if (url === 'notifications/preferences/') return { data: preferences };
            throw new Error(url);
        },
        async post(url, payload) {
            calls.push(['POST', url, payload]);
            if (url === 'users/guest/email/') return { data: {} };
            if (url === 'users/premium/checkout/') return { data: { url: 'https://other.example/checkout' } };
            if (url === 'games/5/join/') { own = [...own, { ...publicGame, players: [player] }]; joinable = []; }
            else if (url === 'games/join-by-code/') own = [...own, make(6, 'waiting', { is_public: false, invite_code: payload.invite_code })];
            else if (url === 'games/') {
                if (createGate) await createGate;
                if (createDetail) throw { response: { status: 429, data: { detail: createDetail } } };
                if (failCreate) throw { response: { data: { name: ['Tento název nelze použít.'] } } };
                own = [...own, make(Math.max(...own.map((game) => game.id), 0) + 1, 'waiting', { ...payload, invite_code: 'created-private-code' })];
                if (nextWallet) { wallet = nextWallet; nextWallet = null; }
            } else throw new Error(url);
            return { data: {} };
        },
        async patch(url, payload) { calls.push(['PATCH', url, payload]); return { data: payload }; },
    } };
    let root;
    const originalError = console.error;
    try {
        const entry = resolve(dir, 'entry.jsx');
        await writeFile(entry, 'export { default } from "../../src/pages/home.jsx"; export { default as FeedbackPage } from "../../src/feedback/FeedbackPage.jsx"; export { default as GameStatusBadge } from "../../src/components/game/GameStatusBadge.jsx"; export { default as formatDuration } from "../../src/components/game/formatDuration.js"; export { default as Ranking } from "../../src/pages/Ranking.jsx"; export { refillWait } from "../../src/components/tokens/tokenRules.js";');
        const bundle = await build({ logLevel: 'silent', plugins: [{ name: 'home-boundaries', enforce: 'pre', load(id) {
            const path = id.replaceAll('\\', '/');
            if (path.endsWith('/services/api.js')) return 'export default globalThis.__homeTest.api; export const getSessionVersion = () => 1;';
            if (path.endsWith('/context/AuthContext.jsx')) return 'export const useAuth = () => globalThis.__homeTest;';
        } }], build: { write: false, minify: false, lib: { entry, formats: ['es'] },
            rolldownOptions: { external: (id) => /^(react|react-dom|react-router-dom)(\/|$)/.test(id) } } });
        const file = resolve(dir, 'home.mjs');
        await writeFile(file, (Array.isArray(bundle) ? bundle[0] : bundle).output.find((item) => item.type === 'chunk' && item.isEntry).code);
        const { default: Home, FeedbackPage, GameStatusBadge, formatDuration, Ranking, refillWait } = await import(pathToFileURL(file).href);
        root = createRoot(document.getElementById('root'));
        let key = 0;
        const render = (entry = '/') => act(async () => root.render(React.createElement(MemoryRouter, { key: ++key, initialEntries: [entry] },
            React.createElement(Routes, null,
                React.createElement(Route, {path:'/', element:React.createElement(Home)}),
                React.createElement(Route, {path:'/feedback/*', element:React.createElement(FeedbackPage)}),
                React.createElement(Route, {path:'/ranking', element:React.createElement(Ranking)})),
            React.createElement(HistoryNavigation))));
        const tab = (id) => document.getElementById(`home-nav-${id}`);
        const panel = (id) => document.getElementById(`home-panel-${id}`);
        const click = (node) => act(async () => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
        const selectGame = (view, name) => click([...panel(view).querySelectorAll('.hq-list button')]
            .find(row => row.querySelector('strong').textContent === name));
        const submit = (form) => act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
        const input = async (id, value) => act(async () => {
            const node = document.getElementById(id);
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(node, value);
            node.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const select = async (id, value) => act(async () => {
            const node = document.getElementById(id); node.value = value;
            node.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        const gameGets = () => calls.filter(([method, url]) => method === 'GET' && ['games/', 'games/public/'].includes(url)).length;
        await render();
        await t.test('sidebar, profile, game tabs, keyboard navigation and no filter fetches', async () => {
            assert.equal(document.querySelectorAll('[role=tab]').length, 0);
            assert.deepEqual([...document.querySelectorAll('.dashboard-navigation a span')].map(node => node.textContent), ['Moje hry', 'Veřejné hry', 'Žebříček', 'Ovládání', 'Pravidla', 'Zpětná vazba']);
            assert.equal(tab('feedback').querySelector('.hq-count').textContent, '1');
            assert.equal(document.querySelectorAll('.dashboard-navigation [aria-current=page]').length, 1);
            const navbar = document.querySelector('.dashboard-navbar');
            assert.match(navbar.textContent, /Diplomacie/);
            assert.match(navbar.textContent, /france/);
            assert.equal(navbar.querySelector('.hq-logout').textContent, 'Odhlásit se');
            assert.ok(navbar.querySelector('img'));
            assert.equal(navbar.querySelector('.dashboard-brand img').getAttribute('src'), '/diplomacie-mark.svg');
            assert.equal(document.querySelector('h1').textContent, 'Moje hry');
            const sidebar = document.querySelector('.hq-sidebar');
            await click(sidebar.querySelector('.hq-toggle'));
            assert.equal(sidebar.dataset.expanded, 'true');
            await click(sidebar.querySelector('.hq-toggle'));
            assert.equal(sidebar.dataset.expanded, 'false');
            assert.equal(tab('feedback').getAttribute('href'), '/feedback');
            assert.equal(tab('moderation'), null);
            assert.equal(tab('controls').getAttribute('href'), '/controls');
            assert.equal(tab('rules').getAttribute('href'), '/rules');
            await click(navbar.querySelector('.hq-avatar'));
            assert.equal(document.querySelector('#hq-profile-menu').hidden, false);
            await click(document.querySelector('#hq-profile-menu > button'));
            const notifications = document.querySelector('.notification-settings').closest('dialog');
            assert.equal(notifications.open, true);
            assert.equal(document.querySelector('#hq-profile-menu').hidden, true);
            await click(notifications.querySelector('header button'));
            assert.equal(notifications.open, false);
            assert.equal(panel('public').hidden, true);
            assert.equal(document.querySelectorAll('#game-name').length, 1);
            assert.equal(document.querySelectorAll('#invite-code').length, 1);
            assert.equal(panel('public').querySelector('code'), null);
            assert.equal(tab('active').getAttribute('aria-current'), 'page');
            for (const [id, count, names] of [['active', 1, ['Game 1']], ['waiting', 1, ['Game 2']], ['finished', 2, ['Game 4', 'Game 3']]]) {
                assert.equal(panel(id).querySelectorAll('.hq-list button').length, count);
                assert.deepEqual([...panel(id).querySelectorAll('.hq-row-title strong')].map((node) => node.textContent), names);
            }
            assert.match(panel('active').textContent, /Francie/);
            assert.match(panel('active').textContent, /Jaro 1902/);
            assert.match(panel('active').textContent, /Termín/);
            assert.equal(panel('active').querySelector('time').dateTime, active.current_phase.deadline);
            assert.equal(panel('active').querySelector('.hq-order').textContent.trim(), 'Zadat rozkazy');
            assert.equal(panel('active').querySelector('.hq-flag').getAttribute('aria-label'), 'Francie');
            await click(panel('active').querySelector('summary'));
            assert.ok(panel('active').querySelector('details').open);
            assert.equal(panel('active').querySelector('.home-game-modes').textContent, 'Classic');
            assert.equal(panel('active').querySelector('.home-game-card__map').textContent, 'Classic Europe');
            assert.equal(panel('active').querySelector('a').getAttribute('href'), '/games/1');
            assert.match(panel('waiting').textContent, /24 hodin/);
            assert.match(panel('public').textContent, /Game 5/);
            assert.equal(panel('public').getAttribute('aria-labelledby'), 'home-nav-public');
            assert.equal(panel('public').querySelector('a'), null);
            assert.equal(gameGets(), 2);
            assert.equal(panel('waiting').querySelector('code').textContent, 'private-code');
            assert.match(panel('finished').textContent, /Sdílené vítězství: Francie, Anglie/);
            const before = gameGets();
            await click(tab('finished'));
            assert.equal(panel('finished').querySelectorAll('.hq-detail').length, 1);
            assert.equal(panel('finished').querySelector('.hq-detail a').getAttribute('href'), '/games/4');
            await selectGame('finished', 'Game 3');
            assert.match(panel('finished').textContent, /Vítěz: Francie — france/);
            assert.equal(panel('finished').querySelector('.hq-detail a').getAttribute('href'), '/games/3');
            await click(tab('waiting'));
            assert.match(panel('waiting').textContent, /6 volných míst/);
            await click(tab('finished'));
            assert.equal(panel('finished').querySelector('h3').textContent, 'Game 3');
            await click(tab('active'));
            await act(async () => tab('active').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
            assert.equal(document.activeElement, tab('waiting'));
            assert.equal(tab('waiting').getAttribute('aria-current'), 'page');
            assert.equal(gameGets(), before);
        });
        await t.test('all five views and browser history preserve quick-action drafts without game refetches', async () => {
            const before = gameGets();
            const form = document.getElementById('game-name').closest('form');
            await click(document.querySelector('.hq-create'));
            await input('game-name', 'Rozpracovaná hra');
            await input('invite-code', 'draft-invitation');
            await select('max-players', '3');
            form.closest('dialog').close();
            await click(tab('public'));
            await click(tab('ranking'));
            assert.equal(document.querySelector('h1').textContent, 'Žebříček hráčů');
            assert.ok(document.querySelector('.token-ranking'));
            assert.equal(document.getElementById('game-name').closest('form'), form);
            assert.equal(form.closest('dialog').open, false);
            await click(document.querySelector('[data-history=back]'));
            assert.equal(tab('public').getAttribute('aria-current'), 'page');
            await click(document.querySelector('[data-history=forward]'));
            assert.equal(tab('ranking').getAttribute('aria-current'), 'page');
            for (const view of ['active', 'finished', 'waiting']) await click(tab(view));
            assert.equal(document.getElementById('game-name').value, 'Rozpracovaná hra');
            assert.equal(document.getElementById('invite-code').value, 'draft-invitation');
            assert.equal(document.getElementById('max-players').value, '3');
            assert.equal(document.getElementById('game-name').closest('form'), form);
            assert.equal(gameGets(), before);
            assert.equal(document.querySelectorAll('#game-name').length, 1);
            await input('game-name', ''); await input('invite-code', ''); await select('max-players', '7');
            form.closest('dialog').open = false;
        });
        await t.test('public join reloads both lists and preserves public view', async () => {
            await click(tab('public'));
            assert.equal(panel('public').hidden, false);
            assert.equal(panel('waiting').hidden, true);
            const before = gameGets();
            await click(panel('public').querySelector('.home-game-card__action button'));
            assert.ok(calls.some(([method, url]) => method === 'POST' && url === 'games/5/join/'));
            assert.equal(gameGets() - before, 2);
            assert.equal(tab('public').getAttribute('aria-current'), 'page');
            assert.match(panel('public').textContent, /Momentálně nejsou žádné veřejné hry/);
            assert.match(panel('waiting').textContent, /Game 5/);
        });
        await t.test('private invite, complete creation form, errors and notification preferences preserved', async () => {
            await click(document.querySelector('.hq-join'));
            await input('invite-code', '  invite-test  ');
            await submit(document.getElementById('invite-code').closest('form'));
            assert.deepEqual(calls.find(([, url]) => url === 'games/join-by-code/')[2], { invite_code: 'invite-test' });
            assert.equal(document.getElementById('invite-code').value, '');
            assert.match(panel('waiting').textContent, /Game 6/);
            await click(document.querySelector('.hq-create'));
            await input('game-name', 'Private creation');
            const stake = document.getElementById('token-stake');
            assert.equal(stake.value, '200');
            assert.equal([...stake.options].some(option => option.value === '100'), false);
            await select('max-players', '3'); await select('visibility', 'false');
            await select('movement_duration_minutes', '360'); await select('retreat_duration_minutes', '60'); await select('adjustment_duration_minutes', '1440');
            const form = document.getElementById('game-name').closest('form');
            failCreate = true;
            console.error = () => {};
            await submit(form);
            console.error = originalError;
            assert.ok(form.closest('dialog').open);
            assert.match(document.querySelector('[role="alert"]').textContent, /Název hry: Tento název/);
            failCreate = false;
            await submit(form);
            assert.deepEqual(calls.filter(([method, url]) => method === 'POST' && url === 'games/').at(-1)[2], {
                name: 'Private creation', map_key: 'standard', max_players: 3, is_public: false,
                token_stake: 200, scoring: 'dss', gunboat: false, country_draft: false,
                movement_duration_minutes: 360, retreat_duration_minutes: 60, adjustment_duration_minutes: 1440,
            });
            assert.equal(form.closest('dialog').open, false);
            await selectGame('waiting', 'Private creation');
            assert.match(panel('waiting').textContent, /created-private-code/);
            await selectGame('waiting', 'Game 5');
            assert.equal(panel('waiting').querySelector('code'), null);
            await input('game-name', 'Public creation');
            await submit(form);
            assert.equal(calls.filter(([method, url]) => method === 'POST' && url === 'games/').at(-1)[2].is_public, true);
            await click(document.querySelector('.hq-avatar'));
            await click(document.querySelector('#hq-profile-menu > button'));
            await submit(document.querySelector('.notification-settings form'));
            await click(document.querySelector('.notification-settings').closest('dialog').querySelector('header button'));
            assert.ok(calls.some(([method, url]) => method === 'PATCH' && url === 'notifications/preferences/'));
        });
        await t.test('status badges and duration formatting', () => {
            for (const [status, emoji, label] of [['waiting', '⏳', 'Čeká'], ['active', '⚔️', 'Probíhá'], ['finished', '✅', 'Dokončeno'], ['future', '❔', 'Neznámý stav'], ['__proto__', '❔', 'Neznámý stav']]) {
                const markup = renderToStaticMarkup(React.createElement(GameStatusBadge, { status }));
                assert.ok(markup.includes(emoji));
                assert.ok(markup.includes(label));
            }
            for (const [minutes, label] of [[60, '1 hodina'], [120, '2 hodiny'], [360, '6 hodin'], [720, '12 hodin'], [1440, '24 hodin'], [2880, '48 hodin'], [4320, '72 hodin'], [90, '90 min'], [null, '—']]) {
                assert.equal(formatDuration(minutes), label);
            }
        });
        await t.test('mode checkboxes default off, persist across views, submit and reset; view subtitles', async () => {
            const gunboat = document.getElementById('gunboat');
            const draft = document.getElementById('country-draft');
            assert.equal(gunboat.checked, false);
            assert.equal(draft.checked, false);
            await click(gunboat); await click(draft);
            for (const view of ['waiting', 'finished', 'ranking']) {
                await click(tab(view));
                assert.equal(document.querySelector('h1').textContent, view === 'ranking' ? 'Žebříček hráčů' : 'Moje hry');
                assert.equal(document.getElementById('gunboat'), gunboat);
                assert.equal(gunboat.checked, true);
                assert.equal(draft.checked, true);
            }
            await input('game-name', 'Gunboat draft');
            await submit(gunboat.closest('form'));
            const payload = calls.filter(([method, url]) => method === 'POST' && url === 'games/').at(-1)[2];
            assert.equal(payload.gunboat, true);
            assert.equal(payload.country_draft, true);
            await selectGame('waiting', 'Gunboat draft');
            const modeCard = panel('waiting').querySelector('.home-game-card');
            assert.deepEqual([...modeCard.querySelectorAll('.home-game-modes span')].map((badge) => badge.textContent),
                ['Gunboat', 'Draft národů']);
            assert.equal(gunboat.checked, false);
            assert.equal(draft.checked, false);
        });
        await t.test('creation blocks duplicate in-flight submits and displays backend limits', async () => {
            const field=document.getElementById('game-name');
            assert.equal(field.maxLength,100);
            await input('game-name','One request');
            const form=field.closest('form');
            let release;
            createGate=new Promise((resolve)=>{release=resolve;});
            const before=calls.filter(([method,url])=>method==='POST' && url==='games/').length;
            await submit(form);
            assert.equal(form.querySelector('button[type="submit"]').disabled,true);
            await submit(form);
            assert.equal(calls.filter(([method,url])=>method==='POST' && url==='games/').length,before+1);
            await act(async()=>release());
            createGate=null;
            assert.equal(form.querySelector('button[type="submit"]').disabled,false);
            await input('game-name','Too soon');
            createDetail='Další hru zatím nelze vytvořit. Počkejte 10 sekund.';
            console.error=()=>{};
            await submit(form);
            console.error=originalError;
            assert.match(document.querySelector('[role="alert"]').textContent,/Počkejte 10 sekund/);
            assert.equal(field.value,'Too soon');
            assert.equal(form.querySelector('button[type="submit"]').disabled,false);
            createDetail='';
        });
        await t.test('initial priority and all empty states', async () => {
            for (const [games, publicGames] of [[[waiting, solo], [publicGame]], [[solo], [publicGame]], [[solo], []], [[], []]]) {
                own = games; joinable = publicGames;
                await render();
                assert.equal(tab('public').getAttribute('aria-current'), 'page');
            }
            assert.ok(panel('public').querySelector('.home-empty-state'));
            for (const id of ['active', 'waiting', 'finished']) {
                await click(tab(id));
                assert.ok(panel(id).querySelector('.home-empty-state'));
                assert.equal(panel(id).hidden, false);
            }
        });
        await t.test('direct URLs select the requested view and invalid values safely fall back', async () => {
            own = [active, waiting]; joinable = [publicGame];
            for (const [url, view] of [['/?view=active','active'], ['/?view=waiting','waiting'],
                ['/?view=finished','finished'], ['/?view=public','public'], ['/ranking','ranking'], ['/ranking/','ranking'],
                ['/?view=__proto__','active'], ['/?view=unknown','active']]) {
                await render(url);
                assert.equal(tab(view).getAttribute('aria-current'), 'page');
                assert.equal(panel(view).hidden, false);
                assert.equal(document.querySelectorAll('.dashboard-navigation [aria-current=page]').length, 1);
                for (const other of ['active','waiting','finished','public','ranking'].filter(id=>id!==view)) {
                    assert.equal(panel(other).hidden, true);
                }
            }
        });
        await t.test('wallet, affordable stake choices, scoring payload and refreshed balances', async () => {
            wallet = {available: 200, frozen: 100, total: 300, minimum: 300, refill_due_at: null};
            joinable = [make(99, 'waiting', {creator: 'other', token_stake: 500, scoring: 'sos', token_pot: 500})];
            await render();
            assert.match(document.querySelector('.token-wallet').textContent, /200Dostupné100Zmražené/);
            assert.ok(document.querySelector('.token-amount--frozen img'));
            assert.deepEqual([...document.getElementById('token-stake').options].map(option => Number(option.value)), [200, 300, 500, 800, 1000, 1500]);
            assert.equal(document.querySelector('#token-stake option[value="500"]').disabled, true);
            assert.equal(panel('public').querySelector('.home-game-card__action button').disabled, true);
            const before = calls.filter(([method, url]) => method === 'POST' && url === 'games/').length;
            await input('game-name', 'Too expensive');
            await select('token-stake', '500');
            const form = document.getElementById('game-name').closest('form');
            assert.equal(form.querySelector('button[type="submit"]').disabled, true);
            await submit(form);
            assert.equal(calls.filter(([method, url]) => method === 'POST' && url === 'games/').length, before);
            await select('token-stake', '200');
            await select('scoring', 'sos');
            nextWallet = {available: 0, frozen: 300, total: 300, minimum: 300, refill_due_at: null};
            await submit(form);
            const payload = calls.filter(([method, url]) => method === 'POST' && url === 'games/').at(-1)[2];
            assert.equal(payload.token_stake, 200);
            assert.equal(payload.scoring, 'sos');
            assert.match(document.querySelector('.token-wallet').textContent, /0Dostupné300Zmražené/);
            assert.equal(form.querySelector('button[type="submit"]').disabled, true);
        });
        await t.test('minimum refill countdown, hourly delay, and top-ten ranking view', async () => {
            const due = Date.now() + 26 * 3_600_000;
            wallet = {available: 150, frozen: 100, total: 250, minimum: 300, refill_due_at: new Date(due).toISOString()};
            await render();
            assert.match(document.querySelector('.token-refill').textContent, /1 d 2 h/);
            assert.match(document.querySelector('.token-refill').textContent, /48 hodin/);
            assert.deepEqual(refillWait(new Date(due).toISOString(), due - 26 * 3_600_000), {days: 1, hours: 2, ready: false});
            wallet = {...wallet, refill_due_at: new Date(Date.now() - 1000).toISOString()};
            await act(async () => root.render(React.createElement(MemoryRouter, {key: 'ranking', initialEntries: ['/ranking']}, React.createElement(Ranking))));
            assert.equal(document.querySelector('h1').textContent, 'Žebříček hráčů');
            assert.match(document.querySelector('.token-refill').textContent, /hodinovou kontrolu/);
            const rows = document.querySelectorAll('.token-ranking tbody tr');
            assert.equal(rows.length, 2);
            assert.match(rows[0].textContent, /england/);
            assert.match(rows[1].textContent, /france \(Ty\)/);
            assert.equal(rows[1].className, 'ranking-current');
            assert.equal(document.querySelector('nav a[href="/ranking"]').getAttribute('aria-current'), 'page');
        });
        await t.test('premium map selection changes player capacity, submits selected map and resets; basic sees double stake', async () => {
            wallet = {available:1000, frozen:0, total:1000, minimum:500, refill_due_at:null};
            globalThis.__homeTest.user = {username:'france', account_type:'premium'};
            await render();
            assert.equal(document.querySelector('#map-key option[value="known_world_901"]').disabled, false);
            await select('map-key', 'known_world_901');
            assert.equal(document.getElementById('max-players').value, '15');
            assert.equal(document.querySelectorAll('#max-players option').length, 14);
            await select('map-key', 'cold_war');
            assert.equal(document.getElementById('max-players').value, '2');
            assert.equal(document.querySelectorAll('#max-players option').length, 1);
            await input('game-name', 'Variant creation');
            await submit(document.getElementById('game-name').closest('form'));
            const payload = calls.filter(([method,url]) => method === 'POST' && url === 'games/').at(-1)[2];
            assert.equal(payload.map_key, 'cold_war');
            assert.equal(payload.max_players, 2);
            assert.equal(document.getElementById('map-key').value, 'standard');
            assert.equal(document.getElementById('max-players').value, '7');
            globalThis.__homeTest.user = {username:'france', account_type:'basic'};
            wallet = {...wallet, available:300, total:300, minimum:300};
            joinable = [make(301,'waiting',{creator:'other',players:[],map_key:'cold_war',map_info:{name:'Cold War'},country_draft:true,token_stake:200,join_token_stake:400})];
            await render('/?view=public');
            assert.equal(document.querySelector('#map-key option[value="cold_war"]').disabled, true);
            assert.equal(document.querySelector('#home-panel-public .home-game-card__action button').disabled, true);
            assert.match(panel('public').textContent, /400 tokenů/);
            assert.match(panel('public').textContent, /dvojnásobný vklad/);
            assert.equal(panel('public').querySelector('.home-game-card__map').textContent, 'Cold War');
            assert.deepEqual([...panel('public').querySelectorAll('.home-game-modes span')].map((badge) => badge.textContent),
                ['Draft národů', 'Premium']);
        });
        await t.test('lobbies sort by occupancy and active games prioritize pending orders', async () => {
            const phase = (deadline) => ({ ...active.current_phase, deadline });
            own = [
                make(21, 'active', { current_phase: phase('2026-10-22T09:00:00Z'), unread_count: 7 }),
                make(22, 'active', { current_phase: phase('2026-10-22T11:00:00Z'), pending_action: 'build' }),
                make(23, 'active', { current_phase: phase('2026-10-22T12:15:00Z'), pending_action: 'movement' }),
                make(24, 'active', { current_phase: phase('2026-10-22T12:25:00Z'), pending_action: 'retreat' }),
                make(25, 'active', { current_phase: phase('2026-10-22T13:00:00Z'), pending_action: 'disband' }),
                make(26, 'active', { current_phase: phase('2026-10-22T10:00:00Z') }),
                make(31, 'waiting', { players: [player, player, player], max_players: 7 }),
                make(32, 'waiting', { players: [player], max_players: 2 }),
                solo, draw,
            ];
            window.localStorage.setItem('diplomacy:game-visits:france', JSON.stringify({ 21: 200, 23: 100 }));
            joinable = [
                make(41, 'waiting', { players: [player, player, player], max_players: 10 }),
                make(42, 'waiting', { players: [player], max_players: 2 }),
            ];
            await render('/?view=active');
            const names = (id) => [...panel(id).querySelectorAll('.hq-row-title strong')].map((name) => name.textContent);
            assert.deepEqual(names('active'), ['Game 24', 'Game 23', 'Game 25', 'Game 22', 'Game 26', 'Game 21']);
            assert.deepEqual(names('waiting'), ['Game 32', 'Game 31']);
            assert.deepEqual(names('public'), ['Game 42', 'Game 41']);
            assert.deepEqual(names('finished'), ['Game 4', 'Game 3']);
            assert.equal(panel('active').querySelectorAll('.tab-badge').length, 1);
            assert.equal(panel('active').querySelector('.tab-badge').textContent, '7');
            assert.equal(panel('active').querySelector('.home-game-card__unread').textContent.trim(), 'Nepřečtené zprávy: 7');
            assert.equal(panel('active').querySelector('.home-game-card__creator strong').textContent, 'france');
            const filter = document.querySelector('.hq-tabs input');
            const before = gameGets();
            await click(panel('active').querySelector('.hq-list button:last-child'));
            assert.equal(panel('active').querySelector('.hq-open').textContent.trim(), 'Otevřít hru');
            assert.equal(panel('active').querySelector('.hq-open').getAttribute('href'), '/games/21');
            await click(filter);
            assert.deepEqual(names('active'), ['Game 24', 'Game 23', 'Game 25', 'Game 22']);
            assert.equal(panel('active').querySelector('.hq-order').getAttribute('href'), '/games/24');
            assert.equal(gameGets(), before);
            await click(filter);
            assert.equal(panel('active').querySelector('.hq-open').getAttribute('href'), '/games/21');
        });
        await t.test('unread counts update without reloading the dashboard', async () => {
            const originalInterval = window.setInterval;
            let refresh;
            window.setInterval = (callback, delay, ...args) => {
                if (delay === 5000) refresh = callback;
                return originalInterval.call(window, callback, delay, ...args);
            };
            try {
                own = [active];
                await render('/?view=active');
                assert.equal(panel('active').querySelector('.home-game-card__unread'), null);
                assert.equal(typeof refresh, 'function');

                own = [{ ...active, unread_count: 2 }];
                await act(refresh);
                assert.equal(panel('active').querySelector('.home-game-card__unread').textContent.trim(), 'Nepřečtené zprávy: 2');

                own = [{ ...active, pending_action: null }];
                await act(refresh);
                assert.ok(panel('active').querySelector('.hq-open'));
                await click(document.querySelector('.hq-tabs input'));
                assert.ok(panel('active').querySelector('.home-empty-state'));
                own = [active];
                await act(async () => document.dispatchEvent(new window.Event('visibilitychange')));
                assert.equal(panel('active').querySelector('.home-game-card__unread'), null);
            } finally {
                window.setInterval = originalInterval;
            }
        });
        await t.test('a surrendered game is finished for its former player only', async () => {
            const surrenderedPlayer = { ...player, surrendered_at: '2026-10-25T10:00:00Z' };
            const other = { id: 2, username: 'england', country: 'ENG', country_name: 'Anglie' };
            own = [{ ...active, players: [surrenderedPlayer, other] }, solo];
            await render();
            assert.equal(tab('public').getAttribute('aria-current'), 'page');
            assert.equal(panel('active').querySelector('.home-game-card'), null);
            assert.match(panel('finished').querySelector('.home-game-card').textContent, /Game 1.*Prohra vzdáním/);
            globalThis.__homeTest.user = { username: 'england', account_type: 'basic' };
            await render();
            assert.equal(tab('active').getAttribute('aria-current'), 'page');
            assert.match(panel('active').querySelector('.home-game-card').textContent, /Game 1.*Čeká na tvoje rozkazy/);
        });
        await t.test('Premium checkout is opt-in and a return URL never grants Premium', async () => {
            const checkout = () => document.querySelector('.premium-checkout');
            await render('/?premium=returned');
            assert.equal(checkout(), null);

            globalThis.__homeTest.user = { username: 'england', account_type: 'basic', premium_test_price_czk: 79 };
            await render('/?premium=returned');
            assert.match(checkout().querySelector('[role=status]').textContent, /potvrzení platby/);
            assert.match(checkout().querySelector('button').textContent, /79/);
            await click(checkout().querySelector('button'));
            assert.deepEqual(calls.at(-1), ['POST', 'users/premium/checkout/', {}]);
            assert.ok(checkout().querySelector('[role=alert]'));

            globalThis.__homeTest.user.account_type = 'premium';
            await render('/?premium=returned');
            assert.match(checkout().querySelector('[role=status]').textContent, /Premium je aktivní/);
            assert.equal(checkout().querySelector('button'), null);
        });
        await t.test('Guest has one open-games view, no creation or archive, and a guest-only profile', async () => {
            globalThis.__homeTest.user = { username: 'france', account_type: 'guest', guest_code: '123456789' };
            wallet = { available: 300, frozen: 200, total: 500, minimum: 0 };
            own = [waiting, solo, active];
            joinable = [publicGame];
            calls.length = 0;
            await render();
            assert.equal(tab('games').getAttribute('aria-current'), 'page');
            assert.equal(document.querySelector('.hq-tabs, .hq-create, .dashboard-create-form, .hq-premium'), null);
            assert.equal(panel('finished'), null);
            assert.deepEqual([...panel('games').querySelectorAll('.hq-row-title strong')].map(n => n.textContent),
                ['Game 1', 'Game 2']);
            assert.equal(panel('games').querySelector('.hq-order').getAttribute('href'), '/games/1');
            await selectGame('games', 'Game 2');
            assert.match(panel('games').querySelector('.hq-detail').textContent, /private-code/);
            assert.equal(panel('games').querySelector('.hq-order').getAttribute('href'), '/games/2');
            assert.equal(document.querySelector('.hq-join').disabled, true);
            await click(tab('public'));
            assert.equal(panel('public').querySelector('.home-game-card__action button').disabled, true);
            await click(document.querySelector('.hq-avatar'));
            const profile = document.querySelector('#hq-profile-menu');
            assert.equal(profile.hidden, false);
            assert.equal(profile.querySelector('strong').textContent, '123456789');
            assert.ok(profile.querySelector('.language-switcher__trigger'));
            assert.equal(profile.querySelector('.notification-settings, .account-login'), null);
            assert.ok(profile.querySelector('.hq-logout'));
            assert.equal(calls.some(([,url]) => ['games/maps/', 'notifications/preferences/', 'users/oauth/identities/'].includes(url)), false);
            own = [waiting];
            await render();
            assert.equal(panel('games').hidden, false);
            assert.equal(document.querySelector('.hq-join').disabled, false);
            await render('/?view=finished');
            assert.equal(panel('games').hidden, false);
            assert.equal(panel('finished'), null);
            own = [];
            await render();
            assert.equal(panel('public').hidden, false);
            assert.equal(panel('public').querySelector('.home-game-card__action button').disabled, false);
            await click(tab('games'));
            assert.equal(panel('games').hidden, false);
        });

        await t.test('Invitation link prefills the dialog without spending tokens', async () => {
            const code = '71c8ebae-dbc0-4f43-a5cf-0db0435246da';
            calls.length = 0;
            await render('/#invite=' + code);
            const field = document.getElementById('invite-code');
            assert.equal(field.closest('dialog').open, true);
            assert.equal(field.value, code);
            assert.equal(calls.some(([method]) => method === 'POST'), false);
        });

        await t.test('Guest can send private feedback, only staff can open the management tab', async () => {
            const api = globalThis.__homeTest.api;
            const original = {...api};
            const data = {id: 7, title: 'Map', kind: 'bug', category: 'map', state: 'new', priority: 'normal',
                description: 'Map issue', screenshots: [], entries: [], diagnostics: {}, updated: new Date().toISOString()};
            api.get = async url => {
                if (url === 'feedback/admin/overview/') return {data: {players: 45, overdue: 2}};
                if (url === 'feedback/admin/players/') return {data: {total: 1, items: [
                    {id: 42, username: 'admin-search-result', account_type: 'basic', is_active: true, active_games: 1}
                ]}};
                if (url === 'feedback/admin/games/') return {data: {total: 1, items: [
                    {id: 8, name: 'admin-game-result', status: 'active', players: [{id: 42, name: 'admin-search-result'}]}
                ]}};
                if (url === 'feedback/7/') return {data};
                if (url === 'feedback/admin/7/') return {data: {...data, author: 'secretname', notes: 'secretmemo',
                    github: {configured: true, repository: 'toustovac007/diplomacy', labels: ['bug']}}};
                if (url === 'feedback/admin/') return {data: {items:[data], more:false}};
                return original.get(url);
            };
            let sent, review, published, command, deleted;
            api.post = async (url, body) => {
                if (url === 'feedback/admin/delete/') deleted = body;
                if (url === 'feedback/admin/players/42/') command = body;
                if (url === 'feedback/') sent = body;
                if (url === 'feedback/admin/7/') review = body;
                if (url === 'feedback/admin/7/github/') {
                    published = body;
                    return {data: {...data, github: {configured: true, repository: 'toustovac007/diplomacy', number: 31}}};
                }
                return {data};
            };
            await render('/feedback/admin');
            assert.equal(tab('moderation'), null);
            assert.ok(document.querySelector('.fb-options'));
            await click(document.querySelector('.fb-options button'));
            const form = document.querySelector('.fb-form');
            form.elements.namedItem('title').value = data.title;
            form.elements.category.value = data.category;
            form.elements.description.value = data.description;
            await submit(form);
            assert.equal(sent.get('kind'), 'bug');
            assert.equal(sent.get('description'), data.description);
            assert.equal(sent.has('guest_code'), false);
            assert.ok(document.querySelector('.fb-thread'));
            assert.equal(document.querySelector('[name=notes]'), null);
            assert.equal(document.querySelector('.fb-github'), null);
            globalThis.__homeTest.user = {username:'moderator', account_type:'basic', is_staff:true};
            await render('/feedback/admin/overview');
            assert.equal(document.querySelector('.admin-stats .late strong').textContent, '2');
            await click(document.querySelector('.admin-stats a'));
            assert.match(document.querySelector('.admin-record').textContent, /admin-search-result/);
            const actions = document.querySelector('.admin-action form');
            const selector = actions.querySelector('select');
            await act(async () => {
                selector.value = 'tokens';
                selector.dispatchEvent(new window.Event('change', { bubbles: true }));
            });
            actions.elements.namedItem('amount').value = '50';
            actions.elements.namedItem('reason').value = 'Correction';
            actions.querySelector('[type=checkbox]').checked = true;
            await submit(actions);
            assert.equal(command.amount, 50);
            assert.equal(command.reason, 'Correction');
            assert.ok(command.request_id);
            await click(document.querySelector('.admin-record a'));
            assert.match(document.querySelector('.admin-record').textContent, /admin-game-result/);
            await render('/feedback/admin');
            assert.equal(tab('moderation').getAttribute('aria-current'), 'page');
            const confirm = window.confirm;
            await click(document.querySelector('.fb-row input'));
            window.confirm = () => false;
            await click(document.querySelector('.fb-delete'));
            assert.equal(deleted, undefined);
            window.confirm = message => message.includes('#7');
            await click(document.querySelector('.fb-delete'));
            assert.deepEqual(deleted, {ids: [7]});
            assert.equal(document.querySelector('.fb-delete'), null);
            window.confirm = confirm;
            await click(document.querySelector('.fb-row a'));
            await click(document.querySelector('.fb-gh-actions button'));
            const preview = document.querySelector('.fb-github form');
            assert.equal(preview.querySelector('button').disabled, true);
            assert.match(preview.querySelector('textarea').value, /Map issue/);
            await click(preview.querySelector('[type=checkbox]'));
            assert.equal(preview.querySelector('button').disabled, false);
            await submit(preview);
            assert.equal(published.approved, true);
            assert.equal(published.action, 'create');
            assert.doesNotMatch(JSON.stringify(published), /secretname|secretmemo/);
            assert.equal(document.querySelector('.fb-github a').href, 'https://github.com/toustovac007/diplomacy/issues/31');
            const editor = document.querySelector('.fb-form');
            editor.elements.notes.value = 'private';
            editor.elements.state.value = 'planned';
            await submit(editor);
            assert.equal(review.notes, 'private');
            assert.equal(review.state, 'planned');
            assert.equal(review.updated, data.updated);
            Object.assign(api, original);
            globalThis.__homeTest.user = { username: 'france', account_type: 'guest', guest_code: '123456789' };
        });

        await t.test('Guest words, temporary switch and verified registration', async () => {
            const words = 'vlak strom auto kosa';
            let recovery, registration;
            Object.assign(globalThis.__homeTest, {
                issueGuestWords: async () => words,
                loginAsGuest: async data => { recovery = data; },
                registerGuest: async data => { registration = data; },
            });
            await render();
            const openAction = async selector => {
                const menu = document.querySelector('#hq-profile-menu');
                if (menu.hidden) await click(document.querySelector('.hq-avatar'));
                await click(menu.querySelector(selector));
                return document.querySelector('.guest-dialog form');
            };
            const phrase = await openAction('.hq-guest-code + button');
            assert.equal(phrase.querySelector('output'), null);
            await submit(phrase);
            assert.equal(phrase.querySelector('output').textContent, words);
            await click(document.querySelector('.guest-dialog header button'));
            assert.equal(document.querySelector('.guest-dialog'), null);

            const restore = await openAction('.guest-recover');
            restore.elements.credential.value = words;
            assert.equal(restore.querySelector('[type=checkbox]').checked, false);
            await submit(restore);
            assert.deepEqual(recovery, { words, remember: false });

            const form = await openAction('.guest-recover + button');
            const email = 'player@example.org';
            form.elements.email.value = email;
            await submit(form);
            assert.deepEqual(calls.at(-1), ['POST', 'users/guest/email/', { email }]);
            assert.ok(form.textContent.includes(email));
            form.elements.pin.value = '12345678';
            form.elements.username.id = 'registration-name';
            await input('registration-name', 'player');
            form.elements.password.value = 'one strong password';
            await submit(form);
            assert.ok(form.querySelector('[role=alert]'));
            assert.equal(registration, undefined);
            form.elements.repeat.value = form.elements.password.value;
            await submit(form);
            assert.deepEqual(registration, { email, username: 'player', password: 'one strong password', pin: '12345678' });
            assert.equal(document.querySelector('.guest-dialog'), null);
        });
    } finally {
        console.error = originalError;
        if (root) await act(async () => root.unmount());
        delete globalThis.__homeTest;
        dom.window.close();
        assert.ok(dir.startsWith(resolve('node_modules') + sep));
        await rm(dir, { recursive: true, force: true });
    }
});

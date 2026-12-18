import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import React, { act } from 'react';

// Render the real page/chat/draw/history components. Only network/auth and the
// unrelated SVG loader are replaced; polling uses the real phase refresh path.
test('one chat and polling owner survives phase transitions and navigation', async () => {
    const dir = await mkdtemp(resolve('node_modules', '.chat-test-'));
    const diagnostics = [];
    const warnings = [];
    const originalLog = console.log;
    const originalError = console.error;
    const originalInterval = globalThis.setInterval;
    const originalClear = globalThis.clearInterval;
    const timers = new Map();
    let timerId = 0;
    let root;
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/games/1', pretendToBeVisual: true });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
    dom.window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    dom.window.HTMLDialogElement.prototype.close ??= function () {
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };
    let report;
    const { createRoot } = await import('react-dom/client');
    const { MemoryRouter, Routes, Route, Link } = await import('react-router-dom');
    globalThis.setInterval = (callback, ms) => { timers.set(++timerId, { callback, ms }); return timerId; };
    globalThis.clearInterval = (id) => timers.delete(id);
    const player = { id: 1, username: 'france', country: 'FRA', country_name: 'Francie' };
    let phase = 1;
    let finished = false;
    let waiting = false;
    let isPublic = false;
    let inviteCode = '71c8ebae-dbc0-4f43-a5cf-0db0435246da';
    let players = [player];
    let units = [], supplyCenters = [];
    let countsRequests = 0;
    let gameRequest;
    let startRequest;
    let rejectStart = false;
    let deleteRequest;
    let rejectDelete = false;
    let gunboat = false, countryDraft = false, countryPreferences = null, rejectPreferences = false, preferenceRequest;
    const preferencePayloads = [];
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const setClipboard = (value) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
    let proposal = null;
    let unread = 3;
    let finishMessage;
    const requests = [];
    const game = () => ({ id: 1, name: 'Lifecycle regression', creator: 'france', status: waiting ? 'waiting' : finished ? 'finished' : 'active',
        geography: { provinces: { PAR: { name: 'Paris' }, BUR: { name: 'Burgundy' }, MUN: { name: 'Munich' } } },
        is_public: isPublic, invite_code: inviteCode, players, units, supply_centers: supplyCenters, max_players: 7,
        gunboat, country_draft: countryDraft, country_preferences: countryPreferences,
        current_phase: finished ? null : { id: phase, sequence: phase, year: 1901, season: 'spring', season_name: 'Jaro', phase_type: 'movement', phase_type_name: 'Pohyby', status: 'open' } });
    globalThis.__chatTest = {
        user: { username: 'france' },
        record: (...entry) => diagnostics.push(entry),
        api: {
            async put(url, payload) {
                requests.push(`PUT ${url}`);
                assert.equal(url, 'games/1/country-preferences/');
                preferencePayloads.push(payload);
                if (rejectPreferences) throw { response: { data: { detail: 'Uložení selhalo.' } } };
                await new Promise(resolve => { preferenceRequest = resolve; });
                countryPreferences = payload.preferences;
                players = players.map(player => player.username === globalThis.__chatTest.user.username
                    ? {...player, preferences_submitted:true} : player);
                return {data:{preferences:countryPreferences, submitted:true}};
            },
            async delete(url) {
                requests.push(`DELETE ${url}`);
                await new Promise((resolve) => { deleteRequest = resolve; });
                if (rejectDelete) throw { response: { data: { detail: 'Smazání selhalo.' } } };
                return { data: {} };
            },
            async get(url, config) {
                requests.push(config?.params?.include === 'counts' ? url + '?include=counts' : url);
                if (url === 'games/1/' && gameRequest) return gameRequest(config);
                if (url === 'games/1/') return { data: game() };
                if (url.endsWith('/readiness/')) return { data: { game_status: finished ? 'finished' : 'active', phase: finished ? null : { id: phase }, readiness_supported: true, is_required: false, is_ready: false, ready_count: 0, required_count: 0 } };
                if (url.endsWith('/chats/')) return { data: [{ id: 1, conversation_type: 'direct', participants: [player, { id: 2, username: 'england', country_name: 'Anglie' }], unread_count: unread }] };
                if (url.endsWith('/messages/')) return { data: { results: [{ id: 1, sender: 2, sender_username: 'england',
                    text: '<script>alert(1)</script> [[PAR]] [[PAR>BUR,MUN>BUR]] [[BAD]]', created_at: '2026-01-01T12:00:00Z' }], next: null } };
                if (url.includes('draw-proposals')) return { data: { game_status: finished ? 'finished' : 'active', proposal, surviving_players: [] } };
                if (url.endsWith('/history/')) {
                    if (config?.params?.include === 'counts') {
                        countsRequests += 1;
                        return { data: { phases: [
                            { id: 98, season: 'spring', year: 1900, phase_type: 'movement', counts: {} },
                            { id: 99, season: 'fall', year: 1900, phase_type: 'movement', counts: null },
                            { id: 100, season: 'spring', year: 1901, phase_type: 'movement', counts: { FRA: {units: 2, centers: 4} } },
                            { id: 101, sequence: 4, season: 'winter', year: 1901, phase_type: 'adjustment', counts: {} },
                            { id: 102, sequence: 5, season: 'spring', year: 1902, phase_type: 'movement', counts: {} },
                            { id: 103, sequence: 6, season: 'fall', year: 1902, phase_type: 'retreat', counts: {} },
                            { id: 104, sequence: 7, season: 'spring', year: 1903, phase_type: 'movement', counts: {} },
                        ] } };
                    }
                    return { data: { phases: [{ id: 99, season_name: 'Podzim', year: 1900, phase_type_name: 'Pohyby' }] } };
                }
                if (url.endsWith('/history/99/')) return { data: { phase: { id: 99, season_name: 'Podzim', year: 1900, phase_type_name: 'Pohyby' }, orders: [], orders_available: true, state_available: false } };
                if (url === 'orders/games/1/') return { data: [] };
                throw new Error(`Unexpected GET ${url}`);
            },
            async post(url, payload) {
                requests.push(url);
                if (url === 'feedback/') {
                    report = payload;
                    return { data: { id: 47 } };
                }
                if (url.endsWith('/messages/')) {
                    await new Promise((resolve, reject) => { finishMessage = { resolve, reject }; });
                    return { data: { id: 2, sender: player.id, text: payload.text, created_at: '2026-01-01T12:01:00Z' } };
                }
                if (url === 'games/1/start/') {
                    await new Promise((resolve) => { startRequest = resolve; });
                    if (rejectStart) throw { response: { data: { detail: 'Start selhal.' } } };
                    waiting = false;
                    return { data: game() };
                }
                if (url.endsWith('/read/')) unread = 0;
                else throw new Error(`Unexpected POST ${url}`);
                return { data: {} };
            },
        },
    };
    try {
        const bundle = await build({ logLevel: 'silent', plugins: [{
            name: 'chat-test-boundaries', enforce: 'pre',
            async load(id) {
                const path = id.replaceAll('\\', '/');
                if (path.endsWith('/services/api.js')) return 'export default globalThis.__chatTest.api;';
                if (path.endsWith('/context/AuthContext.jsx')) return 'export const useAuth = () => ({ user: globalThis.__chatTest.user });';
                if (path.endsWith('/GameMap.jsx')) return `
                    export default function GameMap({draftOrderType, onProvinceClick, orders, selectedTarget}) {
                        if (draftOrderType !== "plan" && !orders?.some(o => o.id === 0) && !selectedTarget) return null;
                        return <div data-plan={orders?.length} data-point={selectedTarget}>
                            {["PAR","BUR","MUN"].map(code => <button key={code} onClick={() => onProvinceClick(code)}>Pick {code}</button>)}
                        </div>;
                    }`;
                for (const name of ['GameDetail', 'GameChat']) {
                    if (path.toLowerCase().endsWith(`/${name.toLowerCase()}.jsx`)) {
                        const source = await readFile(id, "utf8");
                        const signature = source.match(new RegExp('function ' + name + '\\([^]*?\\) \\{'))[0];
                        return source.replace(signature, `${signature}\nuseEffect(() => { const id = crypto.randomUUID(); globalThis.__chatTest.record('${name}', 'MOUNT', id); return () => globalThis.__chatTest.record('${name}', 'UNMOUNT', id); }, []);`);
                    }
                }
            },
        }], build: { write: false, minify: false, lib: { entry: resolve('src/pages/gameDetail.jsx'), formats: ['es'] },
            rolldownOptions: { external: (id) => /^(react|react-dom|react-router-dom)(\/|$)/.test(id) } } });
        const file = resolve(dir, 'page.mjs');
        await writeFile(file, (Array.isArray(bundle) ? bundle[0] : bundle).output.find((item) => item.type === 'chunk' && item.isEntry).code);
        const { default: GameDetail } = await import(pathToFileURL(file).href);
        console.log = () => {};
        console.error = (...args) => warnings.push(args.join(' '));
        const h = React.createElement;
        root = createRoot(document.getElementById('root'));
        await act(async () => root.render(h(React.StrictMode, null, h(MemoryRouter, { initialEntries: ['/games/1'] },
            h(Routes, null, h(Route, { path: '/games/:gameId', element: h(GameDetail) }),
                h(Route, { path: '/', element: h(Link, { to: '/games/1' }, 'Return to game') }))))));
        const click = async (text) => {
            const button = [...document.querySelectorAll('button,a')].find((node) => !node.closest('[hidden]') && node.textContent.includes(text));
            assert.ok(button, `Missing control ${text}`);
            await act(async () => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));
        };
        assert.equal(document.querySelector('.game-lobby-invitation'), null);
        assert.ok(!document.body.textContent.includes(inviteCode));
        await click('Nahlásit chybu');
        const reportDialog = document.querySelector('.fb-dialog');
        assert.equal(reportDialog.open, true);
        const reportForm = reportDialog.querySelector('form');
        reportForm.elements.namedItem('title').value = 'Test';
        reportForm.elements.category.value = 'map';
        reportForm.elements.description.value = 'Bug';
        const paste = async files => {
            const event = new window.Event('paste', {bubbles:true, cancelable:true});
            Object.defineProperty(event, 'clipboardData', { value: { files } });
            await act(async () => reportForm.elements.description.dispatchEvent(event));
            return event.defaultPrevented;
        };
        const screenshot = new window.File(['image'], 'screen.png', {type:'image/png'});
        assert.equal(await paste([]), false);
        assert.equal(await paste([screenshot]), true);
        await paste([screenshot, screenshot, screenshot]);
        assert.ok(reportForm.querySelector('[role=alert]'));
        assert.equal(reportForm.querySelectorAll('.fb-attachment').length, 1);
        await act(async () => reportForm.querySelector('.fb-attachment button').click());
        assert.equal(reportForm.querySelectorAll('.fb-attachment').length, 0);
        await paste([screenshot]);
        await act(async () => reportForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
        assert.equal(report.getAll('images').length, 1);
        assert.equal(report.get('kind'), 'bug');
        assert.equal(report.get('game_id'), '1');
        assert.equal(report.has('invite_code'), false);
        assert.equal(reportDialog.querySelector('a').getAttribute('href'), '/feedback/mine/47');
        await act(async () => reportDialog.close());
        await click('Navrhnout vylepšení');
        const idea = reportDialog.querySelector('form');
        assert.equal(idea.elements.steps, undefined);
        idea.elements.namedItem('title').value = 'Test idea';
        idea.elements.category.value = 'interface';
        idea.elements.description.value = 'Idea';
        await act(async () => idea.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
        assert.equal(report.get('kind'), 'idea');
        assert.equal(report.get('game_id'), '1');
        assert.equal(report.has('images'), false);
        await act(async () => reportDialog.close());
        const counts = [document.querySelectorAll('.game-chat').length];
        const tab = (name) => [...document.querySelectorAll('[role="tab"]')].find((node) => node.textContent.startsWith(name));
        const panel = (name) => document.getElementById(tab(name).getAttribute('aria-controls'));
        assert.equal(tab('Rozkazy').getAttribute('aria-selected'), 'true');
        assert.equal(panel('Zprávy').hidden, true);
        assert.equal(document.querySelector('.tab-badge').textContent, '3');
        const chatMounts = () => diagnostics.filter((e) => e[0] === 'GameChat' && e[1] === 'MOUNT').length;
        const chatMountCount = chatMounts();
        await click('Zprávy');
        assert.equal(panel('Zprávy').hidden, false);
        await click('Anglie');
        assert.match(document.querySelector('.chat-history').textContent, /<script>alert\(1\)<\/script>/);
        assert.equal(document.querySelector('.game-chat script'), null);
        const textarea = document.querySelector('.chat-compose textarea');
        const typeMessage = (text) => act(async () => {
            Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, text);
            textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const submitMessage = () => act(async () => textarea.form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
        const press = async node => act(async () => node.click());
        const pin = document.querySelector('.chat-pin');
        await press(pin);
        assert.equal(pin.getAttribute('aria-pressed'), 'true');
        await press(pin);
        const links = document.querySelectorAll('.chat-map-link');
        assert.equal(links.length, 2);
        await press(links[0]);
        assert.equal(document.querySelector('.chat-map-dialog [data-point]').dataset.point, 'PAR');
        await press(document.querySelector('.chat-map-dialog header button'));
        await press(links[1]);
        assert.equal(document.querySelector('.chat-map-dialog [data-plan]').dataset.plan, '2');
        await press(document.querySelector('.chat-map-dialog header button'));
        await typeMessage('Plan');
        const beforeDraw = requests.length;
        await press(document.querySelector('.chat-draw'));
        for (const code of ['PAR', 'BUR', 'MUN', 'BUR']) await click('Pick ' + code);
        await click('Vložit do zprávy');
        assert.equal(textarea.value, 'Plan [[PAR>BUR,MUN>BUR]]');
        assert.equal(requests.length, beforeDraw);
        await typeMessage('First message');
        await submitMessage();
        assert.equal(textarea.value, '');
        assert.equal(textarea.disabled, false);
        assert.ok(document.activeElement === textarea);
        await typeMessage('Second message');
        await act(async () => finishMessage.resolve());
        assert.equal(textarea.value, 'Second message');
        assert.match(document.querySelector('.chat-history').textContent, /First message/);
        await submitMessage();
        await typeMessage('Third message');
        await act(async () => finishMessage.reject(new Error('offline')));
        assert.equal(textarea.value, 'Third message');
        assert.match(document.querySelector('.chat-send-error').textContent, /Second message/);
        await typeMessage('');
        await click('Vrátit zprávu do pole');
        assert.equal(textarea.value, 'Second message');
        await typeMessage('Unsent draft');
        assert.match(document.querySelector('.chat-compose span').textContent, /12 \/ 4000/);
        assert.equal(document.querySelector('.tab-badge'), null);
        await click('Rozkazy');
        unread = 4;
        const hiddenRequests = requests.length;
        await act(async () => { for (const timer of timers.values()) timer.callback(); });
        assert.equal(requests.slice(hiddenRequests).filter((url) => url.endsWith('/read/')).length, 0);
        assert.equal(document.querySelector('.tab-badge').textContent, '4');
        await click('Zprávy');
        assert.equal(document.querySelector('.chat-compose textarea'), textarea);
        assert.equal(textarea.value, 'Unsent draft');
        await click('Historie');
        assert.equal(panel('Historie').hidden, false);
        assert.match(panel('Historie').textContent, /Podzim 1900/);
        assert.equal([...panel('Historie').querySelectorAll('button')].some((button) => button.textContent === 'Historie hry'), false);
        const gameRequests = requests.filter((url) => url === 'games/1/').length;
        await click('Rozkazy');
        await click('Zprávy');
        await click('Rozkazy');
        assert.equal(requests.filter((url) => url === 'games/1/').length, gameRequests);
        assert.equal(chatMounts(), chatMountCount);
        assert.equal(document.querySelectorAll('.game-chat').length, 1);
        // The same chat/draft and timers survive repeated focus entry/exit.
        document.body.style.overflow = 'auto';
        document.documentElement.style.overflow = 'scroll';
        const focusEntry = [...document.querySelectorAll('button')].find((node) => node.textContent === 'Mapa na celou obrazovku');
        await click('Mapa na celou obrazovku');
        assert.equal(document.querySelector('[role="dialog"]').getAttribute('aria-modal'), 'true');
        assert.equal(document.activeElement.textContent, 'Ukončit herní režim');
        assert.equal(panel('Zprávy').hidden, true);
        await click('Zprávy');
        assert.equal(panel('Zprávy').hidden, false);
        assert.equal(document.querySelector('.chat-compose textarea'), textarea);
        assert.equal(textarea.value, 'Unsent draft');
        assert.equal(document.querySelectorAll('.game-chat').length, 1);
        assert.equal(document.body.style.overflow, 'hidden');
        await click('Zprávy');
        await click('Ukončit herní režim');
        assert.equal(document.querySelector('[role="dialog"]'), null);
        assert.equal(document.activeElement, focusEntry);
        assert.equal(document.body.style.overflow, 'auto');
        assert.equal(document.documentElement.style.overflow, 'scroll');
        assert.equal(tab('Rozkazy').getAttribute('aria-selected'), 'true');
        assert.equal(panel('Zprávy').hidden, true);
        await click('Mapa na celou obrazovku');
        await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
        assert.equal(document.querySelector('[role="dialog"]'), null);
        await click('Zprávy');
        assert.equal(document.querySelector('.chat-compose textarea'), textarea);
        assert.equal(textarea.value, 'Unsent draft');
        await click('Rozkazy');
        assert.equal(chatMounts(), chatMountCount);
        const other = { id: 2, username: 'england', country_name: 'Anglie' };
        await act(async () => {
            tab('Rozkazy').focus();
            tab('Rozkazy').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        });
        assert.equal(document.activeElement, tab('Zprávy'));
        assert.equal(tab('Zprávy').getAttribute('aria-selected'), 'true');
        await act(async () => tab('Zprávy').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
        assert.equal(document.activeElement, tab('Rozkazy'));
        assert.equal(tab('Rozkazy').getAttribute('aria-selected'), 'true');
        proposal = { id: 1, status: 'open', proposer: player, participants: [player, other], voters: [{ player, vote: 'accept' }, { player: other, vote: null }] };
        await act(async () => { for (const timer of timers.values()) if (timer.ms === 10000) timer.callback(); });
        const drawButtons = () => [...document.querySelectorAll('.draw-actions button')].map((node) => node.textContent);
        assert.deepEqual(drawButtons(), ['Zrušit návrh']);
        assert.match(document.querySelector('.draw-panel').textContent, /souhlasí/);
        proposal = { ...proposal, proposer: other };
        await act(async () => { for (const timer of timers.values()) if (timer.ms === 10000) timer.callback(); });
        assert.deepEqual(drawButtons(), ['Souhlasím', 'Nesouhlasím']);
        proposal = null;
        units = [{id: 20, country: 'FRA', owner_username: 'france', is_dislodged: true}, {id: 21, country: null}];
        supplyCenters = [{owner_country: 'FRA'}, {owner_country: 'FRA'}, {owner_country: null}];
        const initialMounts = diagnostics.filter((e) => e[1] === 'MOUNT').length;
        for (let i = 0; i < 3; i++) {
            const beforePhaseChange = requests.length;
            phase += 1;
            await act(async () => { for (const timer of timers.values()) if (timer.ms === 10000) timer.callback(); });
            assert.ok(requests.slice(beforePhaseChange).includes('games/1/'));
            counts.push(document.querySelectorAll('.game-chat').length);
        }
        originalLog('Phase DOM counts:', counts, 'root children:', document.querySelector('#root').children.length);
        originalLog('Mount/unmount diagnostics:', JSON.stringify(diagnostics));
        originalLog('Active polling timers:', [...timers.values()].map((t) => t.ms));
        originalLog('Duplicate key warnings:', warnings.filter((w) => w.includes('same key')).length);
        assert.deepEqual(counts, [1, 1, 1, 1]);
        assert.equal(diagnostics.filter((e) => e[1] === 'MOUNT').length, initialMounts);
        assert.equal(document.querySelector('#root').children.length, 1);
        const totals = (selector) => [...document.querySelectorAll(`${selector} tbody td`)].map(node => node.textContent);
        assert.deepEqual(totals('.game-live-counts'), ['1', '2']);
        assert.ok(countsRequests > 0);
        assert.equal(document.querySelectorAll('.game-trends-plot').length, 2);
        assert.deepEqual(totals('.game-trends'), ['1', '2']);
        const before = requests.length;
        await act(async () => { for (const timer of timers.values()) timer.callback(); });
        assert.equal(requests.slice(before).filter((url) => url.endsWith('/chats/')).length, 1);
        assert.equal(requests.slice(before).filter((url) => url.endsWith('/messages/')).length, 1);
        assert.equal([...timers.values()].filter((timer) => timer.ms === 5000).length, 1);
        assert.equal([...timers.values()].filter((timer) => timer.ms === 10000).length, 3); // chat + draw + readiness
        await click('Mapa na celou obrazovku');
        finished = true;
        await act(async () => { for (const timer of timers.values()) timer.callback(); });
        assert.equal(document.querySelectorAll('.game-chat').length, 1);
        assert.equal(document.querySelector('[role="dialog"]'), null);
        assert.equal(document.body.style.overflow, 'auto');
        assert.equal([...document.querySelectorAll('button')].some((node) => node.textContent === 'Mapa na celou obrazovku'), false);
        assert.match(document.querySelector('.game-chat').textContent, /pouze ke čtení/);
        assert.equal(document.querySelector('.chat-compose'), null);
        assert.equal(document.querySelector('.game-lobby-invitation'), null);
        assert.ok(!document.body.textContent.includes(inviteCode));
        assert.equal(tab('Výsledek').getAttribute('aria-selected'), 'true');
        assert.ok(countsRequests > 0);
        assert.deepEqual(totals('.game-trends'), ['1', '2']);
        const [, phaseSelect] = document.querySelectorAll('.game-trends select');
        const change = (element, value) => act(async () => {
            element.value = value;
            element.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        const [centersPath, unitsPath] = [...document.querySelectorAll('.game-trends-plot path')]
            .map(path => path.getAttribute('d'));
        assert.equal(centersPath.match(/M/g).length, 2, 'missing phase breaks the plot line');
        assert.equal(unitsPath.match(/M/g).length, 2);
        assert.notEqual(unitsPath, centersPath);
        for (const plot of document.querySelectorAll('.game-trends-plot')) {
            assert.deepEqual([...plot.querySelectorAll('.game-trends-year text')].map(node => node.textContent), ['1902', '1903']);
        }
        await change(phaseSelect, '2');
        assert.deepEqual(totals('.game-trends'), ['2', '4']);
        await change(phaseSelect, '1');
        assert.equal(totals('.game-trends').length, 0);
        assert.match(document.querySelector('.game-trends').textContent, /Pro tuto fázi nejsou počty k dispozici/);
        units = []; supplyCenters = [];
        assert.equal(panel('Diplomacie').hidden, true);
        await click('Diplomacie');
        assert.equal(panel('Diplomacie').hidden, false);
        assert.equal(chatMounts(), chatMountCount);
        await click('Zpět na moje hry');
        assert.equal(document.querySelectorAll('.game-chat').length, 0);
        assert.equal(timers.size, 0);
        await click('Return to game');
        assert.equal(document.querySelectorAll('.game-chat').length, 1);
        assert.equal(document.querySelector('.game-lobby-invitation'), null);
        assert.ok(!document.body.textContent.includes(inviteCode));
        assert.equal(tab('Výsledek').getAttribute('aria-selected'), 'true');
        await click('Zpět na moje hry');
        // Gunboat never mounts/polls chat, skips the disabled tab and expands fullscreen.
        finished = false; gunboat = true;
        const beforeGunboat = requests.length;
        await click('Return to game');
        assert.equal(tab('Zprávy').disabled, true);
        assert.equal(document.querySelector('.game-chat'), null);
        assert.equal(document.getElementById('game-panel-diplomacy'), null);
        await act(async () => tab('Rozkazy').dispatchEvent(new window.KeyboardEvent('keydown', {key:'ArrowRight',bubbles:true})));
        assert.equal(document.activeElement, tab('Přehled'));
        await click('Rozkazy');
        await click('Mapa na celou obrazovku');
        assert.ok(document.querySelector('.focus-mode.gunboat-game'));
        assert.equal(document.querySelector('.game-chat'), null);
        await act(async () => { for (const timer of [...timers.values()]) timer.callback(); });
        assert.equal(requests.slice(beforeGunboat).filter(url => url.includes('/chats/')).length, 0);
        await click('Ukončit herní režim');
        await click('Zpět na moje hry');
        finished = true;
        await click('Return to game');
        assert.equal(tab('Diplomacie').disabled, true);
        assert.equal(document.querySelector('.game-chat'), null);
        await click('Zpět na moje hry');
        gunboat = false; finished = false; waiting = true;
        await click('Return to game');
        assert.equal(document.querySelector('[role=tablist]'), null);
        assert.equal(document.querySelector('.game-chat'), null);
        assert.match(document.body.textContent, /Lobby/);
        const invitation = () => document.querySelector('.game-lobby-invitation');
        assert.equal(invitation().querySelector('code').textContent, inviteCode);
        assert.equal(document.querySelectorAll('code.game-invite-code').length, 1);
        assert.match(invitation().textContent, /Sdílej tento kód/);
        assert.ok(document.querySelector('.dashboard-navbar'));
        assert.match(document.querySelector('.waiting-lobby__players').textContent, /Zakladatel/);
        assert.match(document.querySelector('.waiting-lobby__players').textContent, /Ty/);
        let copied;
        setClipboard({ writeText: async (value) => { copied = value; } });
        assert.equal(document.querySelectorAll('.lobby-seats i').length, 7);
        assert.equal(document.querySelectorAll('.lobby-seats .occupied').length, 1);
        assert.match(document.querySelector('.waiting-lobby__summary').textContent, /6 volných míst/);
        assert.equal(document.querySelector('.lobby-map img').getAttribute('src'), '/maps/standard.svg');
        await click('Zkopírovat odkaz');
        assert.equal(copied, window.location.origin + '/#invite=' + inviteCode);
        await click('Zkopírovat kód');
        assert.equal(copied, inviteCode);
        assert.equal(invitation().querySelector('[role=status]').textContent, 'Kód zkopírován.');
        setClipboard({ writeText: async () => { throw new Error('Denied'); } });
        await click('Zkopírovat kód');
        assert.match(invitation().querySelector('[role=status]').textContent, /Označ ho a zkopíruj ručně/);
        setClipboard(undefined);
        await click('Zkopírovat kód');
        assert.match(invitation().querySelector('[role=status]').textContent, /Označ ho a zkopíruj ručně/);
        assert.ok([...document.querySelectorAll('button')].find((node) => node.textContent.includes('Spustit hru')).disabled);
        assert.equal(timers.size, 1);
        const lobbyTimer = [...timers.values()][0];
        assert.equal(lobbyTimer.ms, 5000);
        gameRequest = async () => { throw new Error('Offline'); };
        await act(async () => lobbyTimer.callback());
        assert.match(document.body.textContent, /Lobby se nepodařilo aktualizovat/);
        assert.ok(document.querySelector('.waiting-lobby'));
        let finishRefresh;
        let refreshSignal;
        gameRequest = (config) => {
            refreshSignal = config.signal;
            return new Promise((resolve) => { finishRefresh = resolve; });
        };
        const requestsBeforeRefresh = requests.length;
        await act(async () => { void lobbyTimer.callback(); void lobbyTimer.callback(); });
        assert.equal(requests.length - requestsBeforeRefresh, 1);
        players = [player, { id: 2, username: 'england' }];
        await act(async () => finishRefresh({ data: game() }));
        assert.match(document.querySelector('.waiting-lobby__summary').textContent, /2 \/ 7/);
        assert.equal(document.querySelectorAll('.waiting-lobby__players li').length, 2);
        assert.ok(!document.body.textContent.includes('Lobby se nepodařilo aktualizovat'));
        assert.equal([...document.querySelectorAll('button')].find((node) => node.textContent === 'Spustit hru').disabled, false);
        // An outstanding refresh is cancelled when navigating out of the lobby.
        await act(async () => { void lobbyTimer.callback(); });
        await click('Zpět na moje hry');
        assert.equal(timers.size, 0);

        assert.equal(refreshSignal.aborted, true);
        await act(async () => finishRefresh({ data: game() }));
        assert.equal(document.querySelector('.waiting-lobby'), null);
        gameRequest = undefined;
        isPublic = true;
        globalThis.__chatTest.user = { username: 'england' };
        await click('Return to game');
        assert.equal(invitation().querySelector('code').textContent, inviteCode);
        assert.equal(invitation().querySelector('[role=status]').textContent, '');
        assert.match(document.body.textContent, /Čeká se, až zakladatel/);
        assert.equal([...document.querySelectorAll('button')].some((node) => node.textContent.includes('Spustit hru')), false);
        assert.equal([...document.querySelectorAll('button')].some((node) => node.textContent === 'Smazat hru'), false);
        const memberLobbyTimer = [...timers.values()][0];
        const memberMounts = diagnostics.filter((entry) => entry[0] === 'GameDetail' && entry[1] === 'MOUNT').length;
        waiting = false;
        await act(async () => memberLobbyTimer.callback());
        assert.equal(document.querySelector('.waiting-lobby'), null);
        assert.equal(document.querySelector('.dashboard-shell'), null);
        assert.equal(document.querySelectorAll('.game-chat').length, 1);
        assert.equal(tab('Rozkazy').getAttribute('aria-selected'), 'true');
        assert.equal([...timers.values()].includes(memberLobbyTimer), false);
        assert.equal(diagnostics.filter((entry) => entry[0] === 'GameDetail' && entry[1] === 'MOUNT').length, memberMounts);
        await click('Zpět na moje hry');
        waiting = true;
        inviteCode = undefined;
        await click('Return to game');
        assert.equal(invitation(), null);
        assert.equal([...document.querySelectorAll('button')].some((node) => node.textContent === 'Mapa na celou obrazovku'), false);
        await click('Zpět na moje hry');
        players = [player, { id: 2, username: 'england' }];
        globalThis.__chatTest.user = { username: 'france' };
        inviteCode = 'changed-code';
        await click('Return to game');
        assert.equal(invitation().querySelector('[role=status]').textContent, '');
        const detailMounts = diagnostics.filter((entry) => entry[0] === 'GameDetail' && entry[1] === 'MOUNT').length;
        const startCount = () => requests.filter((url) => url === 'games/1/start/').length;
        rejectStart = true;
        await click('Spustit hru');
        const busy = [...document.querySelectorAll('button')].find((node) => node.textContent === 'Spouštím…');
        assert.ok(busy.disabled);
        await act(async () => busy.click());
        assert.equal(startCount(), 1);
        await act(async () => startRequest());
        assert.match(document.querySelector('[role=alert]').textContent, /Start selhal/);
        rejectStart = false;
        // Even a transport that returns after cancellation cannot undo local start.
        const lateWaitingGame = game();
        gameRequest = (config) => {
            refreshSignal = config.signal;
            return new Promise((resolve) => { finishRefresh = resolve; });
        };
        await act(async () => { void [...timers.values()][0].callback(); });
        await click('Spustit hru');
        assert.equal(refreshSignal.aborted, true);
        gameRequest = undefined;
        await act(async () => startRequest());
        await act(async () => finishRefresh({ data: lateWaitingGame }));
        assert.equal(startCount(), 2);
        assert.equal(document.querySelector('.dashboard-shell'), null);
        assert.equal(invitation(), null);
        assert.equal(document.querySelectorAll('.game-chat').length, 1);
        assert.equal(tab('Rozkazy').getAttribute('aria-selected'), 'true');
        assert.equal(diagnostics.filter((entry) => entry[0] === 'GameDetail' && entry[1] === 'MOUNT').length, detailMounts);
        await click('Zprávy');
        await click('Anglie');
        assert.equal([...timers.values()].filter((timer) => timer.ms === 5000).length, 1);
        assert.equal(warnings.filter((w) => w.includes('same key')).length, 0);
        await click('Zpět na moje hry');
        waiting = true;
        await click('Return to game');
        gameRequest = async () => { throw { response: { status: 404 } }; };
        await act(async () => [...timers.values()].find((timer) => timer.ms === 5000).callback());
        assert.equal(document.querySelector('.waiting-lobby'), null);
        assert.equal(timers.size, 0);
        gameRequest = undefined;
        await click('Return to game');
        const deletes = () => requests.filter((request) => request === 'DELETE games/1/').length;
        [...document.querySelectorAll('button')].find((button) => button.textContent === 'Smazat hru').focus();
        await click('Smazat hru');
        let dialog = document.querySelector('[role="alertdialog"]');
        assert.ok(dialog);
        assert.equal(dialog.getAttribute('aria-modal'), 'true');
        assert.match(dialog.textContent, /sázka vrátí/);
        assert.equal(document.activeElement.textContent, 'Ponechat hru');
        await act(async () => dialog.dispatchEvent(new window.KeyboardEvent('keydown', {key:'Escape',bubbles:true})));
        assert.equal(document.querySelector('[role="alertdialog"]'), null);
        assert.equal(document.activeElement.textContent, 'Smazat hru');
        assert.equal(deletes(), 0);
        await click('Smazat hru');
        dialog = document.querySelector('[role="alertdialog"]');
        await act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {key:'Tab',shiftKey:true,bubbles:true,cancelable:true})));
        assert.equal(document.activeElement.textContent, 'Ano, smazat hru');
        await click('Ponechat hru');
        assert.equal(deletes(), 0);
        await click('Smazat hru');
        rejectDelete = true;
        await click('Ano, smazat hru');
        dialog = document.querySelector('[role="alertdialog"]');
        assert.equal(dialog.getAttribute('aria-busy'), 'true');
        assert.ok([...dialog.querySelectorAll('button')].every((button) => button.disabled));
        assert.equal(timers.size, 0);
        await act(async () => dialog.querySelectorAll('button')[1].click());
        assert.equal(deletes(), 1);
        await act(async () => deleteRequest());
        assert.match(dialog.querySelector('[role="alert"]').textContent, /Smazání selhalo/);
        assert.ok([...dialog.querySelectorAll('button')].every((button) => !button.disabled));
        rejectDelete = false;
        await click('Ano, smazat hru');
        await act(async () => deleteRequest());
        assert.equal(deletes(), 2);
        assert.equal(document.querySelector('.waiting-lobby'), null);
        assert.equal(document.querySelector('[role="alertdialog"]'), null);
        assert.equal(timers.size, 0);
        // Draft ordering survives lobby polling, supports keyboard/drag and saves exactly once.
        countryDraft = true;
        globalThis.__chatTest.user = {username:'france'};
        players = [{...player, preferences_submitted:false}, {id:2,username:'england',preferences_submitted:true}];
        await click('Return to game');
        const draftForm = document.querySelector('.country-draft');
        const draftOrder = () => [...draftForm.querySelectorAll('li')].map(li => li.dataset.country);
        const start = () => [...document.querySelectorAll('button')].find(button => button.textContent === 'Spustit hru');
        assert.ok(draftForm);
        assert.equal(start().disabled, true);
        assert.deepEqual(draftOrder(), ['AUS','ENG','FRA','GER','ITA','RUS','TUR']);
        await act(async () => draftForm.querySelector('.country-draft-handle').dispatchEvent(new window.KeyboardEvent('keydown', {key:'ArrowRight',bubbles:true})));
        assert.deepEqual(draftOrder().slice(0,2), ['ENG','AUS']);
        const actions = document.querySelectorAll('.waiting-lobby__header .fb-report');
        assert.equal(actions.length, 2);
        await act(async () => actions[1].click());
        const draftReport = document.querySelector('.fb-dialog[open]');
        assert.ok(draftReport.querySelector('form'));
        await act(async () => draftReport.close());
        assert.deepEqual(draftOrder().slice(0,2), ['ENG','AUS']);
        const transfer = {setData(){}, effectAllowed:'', dropEffect:''};
        const drag = async (node,type) => act(async () => {
            const event = new window.Event(type,{bubbles:true,cancelable:true});
            Object.defineProperty(event,'dataTransfer',{value:transfer}); node.dispatchEvent(event);
        });
        await drag(draftForm.querySelector('[data-country="TUR"]'),'dragstart');
        await drag(draftForm.querySelector('[data-country="ENG"]'),'dragover');
        await drag(draftForm.querySelector('[data-country="ENG"]'),'drop');
        assert.equal(draftOrder()[0], 'TUR');
        await act(async () => [...timers.values()].find(timer => timer.ms===5000).callback());
        assert.equal(document.querySelector('.country-draft'), draftForm);
        assert.equal(draftOrder()[0], 'TUR');
        const saveDraft = () => draftForm.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
        rejectPreferences = true;
        await act(async () => saveDraft());
        assert.match(draftForm.querySelector('[role="alert"]').textContent,/Uložení selhalo/);
        rejectPreferences = false;
        const puts = preferencePayloads.length;
        await act(async () => { saveDraft(); saveDraft(); });
        assert.equal(preferencePayloads.length,puts+1);
        assert.equal(start().disabled,true);
        assert.ok([...draftForm.querySelectorAll('button')].every(button=>button.disabled));
        await act(async () => preferenceRequest());
        assert.deepEqual(preferencePayloads.at(-1).preferences,draftOrder());
        assert.equal(start().disabled,false);
        assert.match(draftForm.textContent,/Preference jsou uložené/);
        await act(async () => [...timers.values()].find(timer=>timer.ms===5000).callback());
        assert.equal(document.querySelector('.country-draft'),draftForm);
        await click('Spustit hru');
        await act(async () => startRequest());
        assert.equal(document.querySelector('.country-draft'),null);
        assert.ok(document.querySelector('.game-detail-page'));
    } finally {
        if (root) await act(async () => root.unmount());
        console.log = originalLog;
        console.error = originalError;
        globalThis.setInterval = originalInterval;
        globalThis.clearInterval = originalClear;
        if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
        else delete navigator.clipboard;
        delete globalThis.__chatTest;
        dom.window.close();
        assert.ok(dir.startsWith(resolve("node_modules") + sep));
        await rm(dir, { recursive: true, force: true });
    }
});


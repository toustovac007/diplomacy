import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import React, { act } from 'react';

test('readiness locks real map/text/Winter controls and keeps chat alive across transitions', async () => {
    const css = await readFile(resolve('src/index.css'), 'utf8');
    assert.match(css, /\.game-secondary-panels\s*>\s*:only-child\s*\{\s*grid-column:\s*1\s*\/\s*-1\s*;/);
    const dir = await mkdtemp(resolve('node_modules', '.readiness-test-'));
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/games/1', pretendToBeVisual: true });
    const originals = { fetch: globalThis.fetch, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser,
        XMLSerializer: dom.window.XMLSerializer, IS_REACT_ACT_ENVIRONMENT: true });
    let mediaListener;
    window.matchMedia = () => ({ matches: false, addEventListener: (_, callback) => { mediaListener = callback; }, removeEventListener() {} });
    const { createRoot } = await import('react-dom/client');
    const { MemoryRouter, Routes, Route } = await import('react-router-dom');
    const svg = await readFile(resolve('public/maps/standard.svg'), 'utf8');
    globalThis.fetch = async () => ({ ok: true, text: async () => svg });
    let timerId = 0;
    const timers = new Map();
    globalThis.setInterval = (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; };
    globalThis.clearInterval = (id) => timers.delete(id);
    const player = { id: 1, username: 'france', country: 'FRA', country_name: 'Francie' };
    const unit = { id: 1, country: 'FRA', owner_username: 'france', unit_type: 'army', province_code: 'PAR', province_name: 'Paříž', province_type: 'inland' };
    let extraUnits = [];
    let phaseId = 1, phaseType = 'movement', ready = false, lastReady = false;
    let disbands = 0, builds = 0, required = true, failPost = false;
    let pendingGet = null;
    let delayGameResponse, delayRetreatResponse;
    const calls = [];
    const savedMovement = [{ id: 1, saved_unit_id: 1, unit: 1, order_type: 'move', origin: 'PAR', target_code: 'BUR', result: 'pending' }];
    const pastPhase = { id: 50, year: 1900, season: 'fall', season_name: 'Fall', phase_type: 'movement', phase_type_name: 'Moves' };
    const pastOrder = { id: 2, order_type: 'move', unit_type: 'army', origin: 'PAR', target_code: 'BUR',
        country: 'FRA', result: 'failed', result_reason: 'standoff' };
    const pastMessage = { id: 5, sender: 1, sender_country: 'FRA', sender_country_name: 'Francie',
        sender_username: 'france', text: 'Tuhle zprávu neměnit.', created_at: '2026-12-01T10:00:00Z', phase: pastPhase };
    const savedWinter = [{ id: 2, order_type: 'build', unit_type: 'army', province_code: 'MAR' }];
    const center = { code: 'BRE', name: 'Brest', army_allowed: true, fleet_allowed: true, fleet_coast_codes: [] };
    const status = () => ({ game_status: 'active', phase: { id: phaseId, phase_type: phaseType },
        readiness_supported: phaseType !== 'retreat', is_required: required, is_ready: ready,
        ready_count: ready ? 1 : 0, required_count: 3, missing_order_count: phaseType === 'movement' ? 1 : 0,
        builds_remaining: builds, disbands_remaining: disbands, phase_resolved: false });
    const gameName = 'Readiness UI with a very long game name '.repeat(12);
    const game = () => ({ id: 1, name: gameName, creator: 'france', status: 'active',
        players: [player], units: [{ ...unit, is_dislodged: phaseType === 'retreat' }, ...extraUnits], supply_centers: [{ province_code: 'PAR', owner_country: 'FRA' }],
        current_phase: { id: phaseId, sequence: phaseId, year: 1901, season: 'spring', season_name: 'Jaro', phase_type: phaseType, phase_type_name: phaseType, status: 'open' } });
    globalThis.__readinessTest = { api: {
        async get(url, config) {
            calls.push(['GET', url]);
            if (url === 'games/1/') {
                const data = game();
                const pending = delayGameResponse;
                delayGameResponse = null;
                if (pending) await pending;
                return { data };
            }
            if (url.endsWith('/readiness/')) {
                if (pendingGet) await pendingGet;
                if (config?.signal.aborted) throw new Error('aborted');
                return { data: status() };
            }
            if (url.endsWith('/chats/')) return { data: [{ id: 1, conversation_type: 'public', participants: [player], unread_count: 0 }] };
            if (url.endsWith('/messages/')) return { data: { results: [pastMessage], next: null } };
            if (url === 'orders/games/1/previous/') return { data: {
                history_available: true,
                earlier_phases: [
                    { phase: pastPhase, orders: [pastOrder] },
                    { phase: {...pastPhase, id: 51, phase_type: 'retreat'}, orders: [
                        {id: 3, country: 'FRA', unit_type: 'army', order_type: 'retreat', origin: 'BUR', target_code: 'GAS', result: 'success'},
                    ] },
                ],
                phase: {...pastPhase, id: 52, season: 'winter', phase_type: 'adjustment'},
                orders: [{id: 2, country: 'FRA', unit_type: 'fleet', origin: 'BRE', order_type: 'build', result: 'success'}],
            }};
            if (url === 'games/1/history/') return { data: { phases: [{ ...pastPhase, id: 49, year: 1899 }, pastPhase] } };
            if (url === 'games/1/history/49/') return { data: { phase: { ...pastPhase, id: 49, year: 1899 },
                state_available: false, orders_available: true, orders: [] } };
            if (url === 'games/1/history/50/') return { data: { phase: pastPhase, state_available: false,
                centers: { before: { FRA: { centers: 3 } }, after: { FRA: { centers: 4 } },
                    changes: [{ name: 'Berlin', before: 'GER', after: 'FRA' }] },
                orders_available: true, orders: [pastOrder, { ...pastOrder, id: 3, result_reason: 'legacy_reason' }] } };
            if (url.includes('draw-proposals')) return { data: { game_status: 'active', proposal: null, surviving_players: [] } };
            if (url.endsWith('/adjustment-status/')) return { data: { delta: disbands ? -1 : 2, disband_count: 1, build_count: 2,
                disbands_remaining: disbands, builds_remaining: builds, buildable_home_centers: [center] } };
            if (url.endsWith('/adjustments/')) return { data: savedWinter };
            if (url.endsWith('/retreats/')) return { data: [] };
            if (url === 'orders/games/1/') return { data: savedMovement };
            throw new Error(`Unexpected GET ${url}`);
        },
        async post(url, payload) {
            calls.push(['POST', url, payload]);
            if (url.endsWith('/readiness/')) {
                if (failPost) throw { response: { data: { detail: 'Zkus to znovu.' } } };
                ready = payload.ready;
                const data = status();
                if (lastReady) { data.phase_resolved = true; phaseId++; ready = false; }
                return { data };
            }
            if (url.endsWith('/read/')) return { data: {} };
            if (url.endsWith('/retreats/')) {
                phaseId++; phaseType = 'adjustment'; builds = 2;
                await delayRetreatResponse;
                return { data: { phase_resolved: true } };
            }
            if (url === 'orders/games/1/') {
                if (payload.order_type === 'support') throw { response: { data: { support_target: ['Neplatná podpora.'] } } };
                if (payload.target_coast_code === 'nc') throw { response: { data: { detail: 'Nedostupné pobřeží.' } } };
                if (payload.target === 'MOS') throw { response: { data: { detail: 'Neplatný pohyb do MOS.' } } };
                return { data: { ...savedMovement[0], target_code: payload.target } };
            }
            throw new Error(`Unexpected POST ${url}`);
        },
        async delete(url) {
            calls.push(['DELETE', url]);
            if (url === 'orders/games/1/1/') {
                savedMovement.length = 0;
                return;
            }
            assert.equal(url, 'orders/games/1/adjustments/2/');
            savedWinter.length = 0;
        },
    } };
    let root;
    try {
        const bundle = await build({ logLevel: 'silent',
            plugins: [{ name: 'readiness-network', enforce: 'pre', load(id) {
            const path = id.replaceAll('\\', '/');
            if (path.endsWith('/services/api.js')) return 'export default globalThis.__readinessTest.api;';
            if (path.endsWith('/context/AuthContext.jsx')) return 'export const useAuth = () => ({ user: {username: "france"} });';
        } }], build: { write: false, minify: false, lib: { entry: resolve('src/pages/gameDetail.jsx'), formats: ['es'] },
            rolldownOptions: { external: (id) => /^(react|react-dom|react-router-dom)(\/|$)/.test(id) } } });
        const file = resolve(dir, 'page.mjs');
        await writeFile(file, (Array.isArray(bundle) ? bundle[0] : bundle).output.find((item) => item.type === 'chunk' && item.isEntry).code);
        const { default: Page } = await import(pathToFileURL(file).href);
        root = createRoot(document.getElementById('root'));
        const h = React.createElement;
        await act(async () => root.render(h(MemoryRouter, { initialEntries: ['/games/1'] }, h(Routes, null,
            h(Route, { path: '/games/:gameId', element: h(Page) })))));
        const button = (text) => [...document.querySelectorAll('button')].find((node) => !node.closest('[hidden]') && node.textContent.includes(text));
        const click = async (node) => { assert.ok(node); await act(async () => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))); };
        const poll = async () => { await act(async () => { for (const timer of [...timers.values()]) timer.fn(); }); };
        const mapClick = (code = 'par') => click(document.querySelector(`#MouseLayer #${code}`));
        const stroke = code => document.querySelector(`#_${code}`).style.stroke;
        const wheel = title => click(document.querySelector(`#ReactUiLayer [aria-label="${title}"]`));
        const draft = () => document.querySelector('.order-draft-bar');
        const escape = (target = document) => act(async () => target.dispatchEvent(
            new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
        const assertDraftCleared = () => {
            assert.equal(draft(), null);
            assert.equal(document.querySelector('#ReactCoastSelector, #ReactOrderWheel, #ReactSupportModeWheel, #ReactBuildWheel'), null);
        };
        const countGets = () => calls.filter(([method, url]) => method === 'GET' && url === 'games/1/').length;
        const chat = document.querySelector('.game-chat');
        assert.ok(chat);
        assert.match(document.querySelector('.phase-readiness').textContent, /0 \/ 3 připraveno/);
        assert.match(document.querySelector('.phase-readiness').textContent, /HOLD/);
        assert.equal(button('Vyhodnotit fázi nyní'), undefined);
        const manualOrders = document.querySelector('.game-manual-orders');
        const allUnits = document.querySelector('.game-all-units');
        const myUnits = document.querySelector('.game-unit-details');
        const gameInfo = document.querySelector('.game-info-details');
        const secondaryPanels = document.querySelector('.game-secondary-panels');
        assert.ok(manualOrders);
        assert.ok(allUnits);
        assert.deepEqual([...secondaryPanels.children], [allUnits, myUnits, gameInfo]);
        assert.ok(manualOrders.closest('#game-panel-game'));
        assert.ok(secondaryPanels.closest('#game-panel-overview'));
        assert.match(document.querySelector('.desk-unit').textContent, /Paříž/);
        assert.ok(manualOrders.classList.contains('game-secondary-panel'));
        assert.ok(allUnits.classList.contains('game-secondary-panel'));
        assert.equal(manualOrders.open, false);
        assert.equal(allUnits.open, false);
        assert.match(manualOrders.querySelector('summary').textContent, /Ruční zadávání rozkazů \(1\)/);
        const manualForm = manualOrders.querySelector('form');
        const initialForms = manualOrders.innerHTML;
        const initialArrows = document.querySelector('#ReactOrderLayer').innerHTML;
        const initialCalls = calls.length;
        await click(manualOrders.querySelector('summary'));
        assert.equal(manualOrders.open, true);
        assert.equal(manualOrders.querySelector('form'), manualForm);
        await click(manualOrders.querySelector('summary'));
        assert.equal(manualOrders.open, false);
        assert.equal(manualOrders.innerHTML, initialForms);
        assert.equal(document.querySelector('#ReactOrderLayer').innerHTML, initialArrows);
        assert.equal(calls.length, initialCalls);
        await click(allUnits.querySelector('summary'));
        assert.equal(allUnits.open, true);
        assert.equal(manualOrders.open, false);
        assert.equal(allUnits.querySelectorAll('li').length, game().units.length);
        assert.match(allUnits.querySelector('li').textContent, /Paříž/);
        await click(allUnits.querySelector('summary'));
        assert.equal(allUnits.open, false);
        assert.equal(calls.length, initialCalls);
        const mapArea = document.querySelector('.focus-map-area');
        const mapCanvas = mapArea.querySelector('.game-map-canvas');
        const mapToolbar = mapArea.querySelector('.game-map-toolbar');
        const sidebar = document.querySelector('.desk-panel');
        const boardPanels = secondaryPanels.parentElement;
        assert.equal(sidebar, mapArea.nextElementSibling);
        assert.equal(boardPanels.firstElementChild, document.querySelector('.game-live-counts'));
        assert.ok(document.querySelector('.desk-status .phase-readiness'));
        const menu = document.querySelector('.desk-menu');
        assert.ok(menu.querySelector('.draw-panel'));
        await click(menu.querySelector('summary'));
        const surrenderDialog = menu.querySelector('.surrender-panel dialog');
        surrenderDialog.showModal = () => { surrenderDialog.open = true; };
        surrenderDialog.close = () => { surrenderDialog.open = false; };
        await click(button('Vzdát se'));
        assert.equal(surrenderDialog.open, true);
        assert.match(surrenderDialog.textContent, /Ano, vzdát se a přijmout prohru/);
        await click(surrenderDialog.querySelector('button'));
        assert.equal(surrenderDialog.open, false);
        assert.equal(calls.length, initialCalls);
        const before = (earlier, later) => Boolean(
            earlier.compareDocumentPosition(later) & window.Node.DOCUMENT_POSITION_FOLLOWING);
        assert.ok(mapArea.closest('.desk-stage'));
        assert.ok(before(document.querySelector('.game-tabs'), mapCanvas));
        assert.ok(before(mapCanvas, mapToolbar));
        assert.ok(before(mapToolbar, document.querySelector('.phase-readiness')));
        assert.ok(before(mapToolbar, document.querySelector('.game-info-details')));
        assert.equal(document.querySelector('.game-header .game-phase-facts'), null);
        assert.equal(button('Zobrazit poslední rozkazy').closest('.game-map-toolbar'), mapToolbar);
        await mapClick();
        assert.ok(document.querySelector('#ReactOrderWheel'));
        const originalMap = document.querySelector('.game-map');
        const originalSvg = document.querySelector('.game-map svg');
        await click(button('Zobrazit poslední rozkazy'));
        const preview = document.querySelector('#game-previous-orders');
        assert.equal(preview.querySelectorAll('details').length, 3);
        assert.ok(originalSvg.querySelector('#ReactOrderLayer line[stroke="#dc2626"]'));
        assert.ok(originalSvg.querySelector('#ReactOrderLayer line[stroke="#b45309"][stroke-dasharray]'));
        assert.ok(originalSvg.querySelector('#ReactOrderLayer circle[stroke="#7e22ce"]'));
        assert.equal(originalSvg.querySelector('#ReactOrderWheel'), null);
        await click(button('Skrýt poslední rozkazy'));
        assert.ok(originalSvg.querySelector('#ReactOrderWheel'));
        assert.equal(originalSvg.querySelector('#ReactOrderLayer circle[stroke="#7e22ce"]'), null);
        // The inline bar must overlay the board even before the page is scrolled.
        const styles = document.createElement('style');
        styles.textContent = await readFile(resolve('src/pages/gameDetail.css'), 'utf8');
        document.head.append(styles);
        assert.equal(window.getComputedStyle(mapArea).display, 'grid');
        assert.equal(window.getComputedStyle(draft()).position, 'sticky');
        assert.equal(window.getComputedStyle(draft()).gridArea, '1 / 1');
        assert.equal(window.getComputedStyle(originalMap).gridArea, '1 / 1');
        styles.remove();
        await click([...document.querySelectorAll('#ReactOrderWheel title')].find((node) => node.textContent === 'MOVE').parentElement);
        assert.match(document.querySelector('.focus-map-area').textContent, /Klikni na cílovou provincii/);
        await click(button('Mapa na celou obrazovku'));
        assert.equal(document.querySelectorAll('.game-map').length, 1);
        assert.equal(document.querySelector('.game-map'), originalMap);
        assert.match(draft().textContent, /Klikni na cílovou provincii/);
        const floatingBar = draft();
        assert.equal(floatingBar.parentElement, mapArea);
        const slider = originalMap.querySelector('input[type="range"]');
        await act(async () => {
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(slider, '175');
            slider.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        assert.equal(slider.getAttribute('aria-valuetext'), '175 %');
        assert.equal(draft(), floatingBar);
        assert.equal(originalSvg.contains(draft()), false);
        const beforePan = originalSvg.getAttribute('viewBox');
        const canvas = originalSvg.parentElement;
        originalSvg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 900, height: 700 });
        canvas.setPointerCapture = () => {};
        const pointer = (type, button, buttons, clientX) => {
            const event = new window.MouseEvent(type, { button, buttons, clientX, clientY: 210, bubbles: true, cancelable: true });
            Object.assign(event, { isPrimary: true, pointerId: 1, pointerType: 'mouse' });
            canvas.dispatchEvent(event);
        };
        await act(async () => {
            pointer('pointerdown', 2, 2, 400);
            pointer('pointermove', -1, 2, 340);
            pointer('pointerup', 2, 0, 340);
        });
        const viewBox = originalSvg.getAttribute('viewBox');
        assert.notEqual(viewBox, beforePan);
        assert.equal(draft(), floatingBar);
        assert.match(draft().textContent, /Klikni na cílovou provincii/);
        const callsBeforeLanguageChange = calls.length;
        const focusLanguage = document.querySelector('.focus-toolbar .language-switcher__trigger');
        await click(focusLanguage);
        await click(document.querySelector('.focus-toolbar .language-switcher__option[lang="en"]'));
        assert.equal(document.documentElement.lang, 'en');
        assert.equal(document.querySelector('.game-map svg'), originalSvg);
        assert.equal(document.querySelector('.game-chat'), chat);
        assert.equal(slider.value, '175');
        assert.equal(slider.getAttribute('aria-valuetext'), '175%');
        assert.equal(originalSvg.getAttribute('viewBox'), viewBox);
        assert.match(draft().textContent, /Select the target province/);
        assert.match(document.querySelector('.focus-title').textContent, /France$/);
        assert.match(document.querySelector('.focus-toolbar').textContent, /Spring 1901 — Moves/);
        assert.match(document.querySelector('#ReactUnitLayer > g').getAttribute('aria-label'), /^Army /);
        await click(focusLanguage);
        await click(document.querySelector('.focus-toolbar .language-switcher__option[lang="cs"]'));
        assert.equal(document.documentElement.lang, 'cs');
        assert.equal(calls.length, callsBeforeLanguageChange);
        await click(button('Celá mapa'));
        const finger = (type, id, x) => {
            const event = new window.MouseEvent(type, {clientX: x, clientY: 210, bubbles: true});
            Object.assign(event, {isPrimary: id === 1, pointerId: id, pointerType: 'touch'});
            canvas.dispatchEvent(event);
        };
        await act(async () => {
            finger('pointerdown', 1, 200);
            finger('pointerdown', 2, 300);
            finger('pointermove', 2, 400);
            finger('pointerup', 2, 400);
            finger('pointerup', 1, 200);
        });
        assert.equal(slider.value, '200');
        const unitScale = () => Number(canvas.style.getPropertyValue('--map-unit-scale'));
        assert.equal(unitScale(), 1);
        assert.match(document.querySelector('#ReactUnitLayer > g').style.transform, /--map-unit-scale/);
        for (const [percent, factor] of [[300, 1 - 50 / 199], [399, 0.5], [400, 0.4], [175, 1]]) {
            await act(async () => {
                Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(slider, String(percent));
                slider.dispatchEvent(new window.Event('input', { bubbles: true }));
            });
            assert.equal(unitScale(), factor);
        }
        await click(button('Celá mapa'));
        const assertStableMap = () => {
            assert.equal(document.querySelector('.game-map'), originalMap);
            assert.equal(document.querySelector('.game-map svg'), originalSvg);
            assert.equal(document.querySelectorAll('.game-map').length, 1);
            assert.equal(document.querySelectorAll('.game-chat').length, 1);
            assert.equal(document.querySelector('.game-chat'), chat);
            assert.deepEqual([...mapArea.children], draft() ? [draft(), originalMap] : [originalMap]);
            assert.doesNotMatch(document.querySelector('.focus-map-area').textContent,
                /Neplatný pohyb|Rozkaz byl uložen/);
        };
        assertStableMap();
        assert.equal(document.querySelector('.game-map svg'), originalSvg);
        assert.equal(document.querySelector('.focus-title strong').title, gameName);
        assert.ok(manualOrders.closest('.desk-panel').hidden && allUnits.closest('.desk-panel').hidden);

        assert.equal(sidebar.hidden, true);
        assert.ok(document.querySelector('#ReactOrderWheel'));
        await click(button('Ukončit herní režim'));
        assert.ok(document.querySelector('#ReactOrderWheel'));
        assert.equal(document.querySelector('.game-map'), originalMap);
        assert.equal(document.querySelector('.game-map svg'), originalSvg);
        assert.ok(!manualOrders.closest('.desk-panel').hidden && allUnits.closest('[role=tabpanel]').hidden);

        assert.equal(sidebar.hidden, false);
        assert.equal(manualOrders.querySelector('form'), manualForm);
        assert.equal(manualOrders.innerHTML, initialForms);
        // Real map input still reaches the order API after entering focus mode.
        await click(button('Mapa na celou obrazovku'));
        const previousError = console.error;
        try {
            console.error = () => {};
            await click(document.querySelector('#MouseLayer #mos'));
        } finally { console.error = previousError; }
        const statusPanel = document.querySelector('.focus-status-panel');
        assert.match(statusPanel.textContent, /Neplatný pohyb do MOS/);
        assertDraftCleared();
        assert.equal(stroke('mos'), '#ef4444');
        assert.equal(document.querySelector('#ReactOrderLayer').innerHTML, initialArrows);
        assert.ok(statusPanel.querySelector('[role="alert"]'));
        assertStableMap();
        const orderPosts = () => calls.filter(([method, url]) => method === 'POST' && url === 'orders/games/1/');
        const beforeRetry = orderPosts().length;
        await mapClick('bur');
        assert.equal(orderPosts().length, beforeRetry);
        await mapClick();
        assert.equal(stroke('mos'), '', 'selecting another unit clears the old error');
        await wheel('MOVE');
        await mapClick('bur');
        assert.deepEqual(calls.findLast(([method, url]) => method === 'POST' && url === 'orders/games/1/'),
            ['POST', 'orders/games/1/', { unit_id: 1, order_type: 'move', target: 'BUR' }]);
        assert.match(document.querySelector('.focus-status-panel').textContent, /Rozkaz byl uložen/);
        assertDraftCleared();
        assert.equal(stroke('bur'), '#f59e0b');
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
        assert.equal(stroke('bur'), '', 'the result highlight expires without another click');
        assert.match(statusPanel.textContent, /Rozkaz byl uložen/);
        assertStableMap();
        assert.equal(document.querySelector('.game-map svg'), originalSvg);
        await click(button('Ukončit herní režim'));
        assert.match(document.querySelector('.game-map-feedback').textContent, /Rozkaz byl uložen/);

        const savedArrows = document.querySelector('#ReactOrderLayer').innerHTML;
        const centerFill = document.querySelector('#_par').style.fill;
        await click(button('Označit rozkazy'));
        assert.ok(button('Znovu upravovat'));
        assert.ok(document.querySelector('fieldset').disabled);
        await click(manualOrders.querySelector('summary'));
        assert.equal(manualOrders.open, true);
        assert.ok(manualOrders.querySelector('fieldset').disabled);
        await click(button('Mapa na celou obrazovku'));
        await mapClick();
        assert.equal(document.querySelector('#ReactOrderWheel'), null);
        assert.equal(document.querySelectorAll('.game-map').length, 1);
        assert.equal(document.querySelector('.game-map'), originalMap);
        const readyPanel = document.querySelector('.phase-readiness');
        const readyVisible = () => !readyPanel.closest('[hidden]');
        assert.ok(sidebar.contains(readyPanel));
        assert.equal(readyVisible(), false);
        await click(document.getElementById('game-tab-game'));
        assert.equal(readyVisible(), true);
        await click(sidebar.querySelector('.desk-tools button:last-child'));
        assert.equal(readyVisible(), false);
        // Narrow-screen toggles keep both component owners mounted.
        await act(async () => mediaListener({ matches: true }));
        assert.equal(sidebar.hidden, true);
        assert.equal(readyVisible(), false);
        await click(document.getElementById('game-tab-game'));
        assert.equal(readyVisible(), true);
        await click(document.getElementById('game-tab-overview'));
        assert.equal(readyVisible(), false);
        assert.ok(document.querySelector('.phase-readiness') === readyPanel);
        assertStableMap();
        await click(document.getElementById('game-tab-diplomacy'));

        assert.equal(document.querySelector('.focus-map-area').hidden, true);
        assert.equal(document.getElementById('game-panel-diplomacy').hidden, false);
        assert.equal(document.querySelector('.game-chat'), chat);
        await click(document.getElementById('game-tab-diplomacy'));
        assert.equal(document.querySelector('.focus-map-area').hidden, false);
        assert.equal(document.getElementById('game-panel-diplomacy').hidden, true);
        await act(async () => mediaListener({ matches: false }));
        await click(button('Ukončit herní režim'));

        assert.match(document.body.textContent, /Rozkazy jsou uzamčené/);
        assert.equal(document.querySelector('#ReactOrderWheel'), null);
        assert.equal(document.querySelector('#ReactOrderLayer').innerHTML, savedArrows);
        assert.equal(document.querySelector('#_par').style.fill, centerFill);
        await mapClick();
        assert.equal(document.querySelector('#ReactOrderWheel'), null);
        const posts = calls.filter(([method]) => method === 'POST').length;
        await act(async () => document.querySelector('fieldset').closest('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
        assert.equal(calls.filter(([method]) => method === 'POST').length, posts);
        await click(document.getElementById('game-tab-diplomacy'));
        assert.equal(document.querySelector('.game-chat'), chat);
        await click(document.querySelector('.game-chat button[aria-pressed]'));
        const composer = document.querySelector('.chat-compose textarea');
        assert.equal(chat.querySelector('.chat-text').textContent, pastMessage.text);
        await act(async () => {
            Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(composer, 'Rozepsaná zpráva');
            composer.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const header = document.querySelector('.game-header');
        const switchHeaderLanguage = async (code) => {
            await click(header.querySelector('.language-switcher__trigger'));
            await click(header.querySelector(`.language-switcher__option[lang="${code}"]`));
        };
        const chatRequests = calls.length;
        await switchHeaderLanguage('en');
        assert.equal(document.querySelector('.chat-compose textarea'), composer);
        assert.equal(composer.value, 'Rozepsaná zpráva');
        assert.equal(chat.querySelector('.chat-text').textContent, pastMessage.text);
        assert.match(chat.querySelector('.chat-message strong').textContent, /France — france/);
        assert.match(chat.querySelector('.chat-phase').textContent, /Fall 1900 · Moves/);
        assert.equal(calls.length, chatRequests);
        await click(document.getElementById('game-tab-history'));
        const history = document.getElementById('game-panel-history');
        assert.match(history.querySelector('select').selectedOptions[0].textContent, /Fall 1900 — Moves/);
        assert.match(history.textContent, /France: A PAR → BUR \(Standoff\)/);
        assert.match(history.textContent, /legacy_reason/);
        assert.match(history.querySelector('.phase-summary').textContent, /3 → 4/);
        assert.match(history.querySelector('.gain').textContent, /Berlin/);
        const expand = history.querySelector(".history-switch button");
        await click(expand);
        assert.ok(history.querySelector(".replay-expanded"));
        await act(async () => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })));
        assert.equal(history.querySelector(".replay-expanded"), null);
        const stats = history.querySelector(".replay-trends");
        await act(async () => {
            stats.open = true;
            stats.dispatchEvent(new window.Event("toggle"));
        });
        const point = () => history.querySelectorAll(".replay-trends select")[1];
        assert.equal(point().value, "1");
        await act(async () => {
            point().value = "0";
            point().dispatchEvent(new window.Event("change", { bubbles: true }));
        });
        assert.equal(history.querySelector("select").value, "49");
        await act(async () => {
            point().value = "1";
            point().dispatchEvent(new window.Event("change", { bubbles: true }));
        });
        const speed = history.querySelector('select[aria-label="Playback speed"]');
        await act(async () => {
            speed.value = '500';
            speed.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        await click(history.querySelector('.history-play'));
        assert.equal(history.querySelector('select').value, '49');
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 650)); });
        assert.equal(history.querySelector('select').value, '50');
        assert.equal(history.querySelector('.history-play').textContent, 'Play');
        await switchHeaderLanguage('cs');
        assert.match(history.querySelector('select').selectedOptions[0].textContent, /Podzim 1900 — Pohyby/);
        await click(document.querySelector('.desk-return'));
        assert.ok(button('Znovu upravovat'));
        await click(button('Znovu upravovat'));
        assert.equal(document.querySelector('fieldset').disabled, false);
        await mapClick();
        assert.ok(document.querySelector('#ReactOrderWheel'));
        failPost = true;
        await click(button('Označit rozkazy'));
        assert.match(document.querySelector('.phase-readiness').textContent, /Zkus to znovu/);
        assert.equal(button('Označit rozkazy').disabled, false);
        assert.equal(document.querySelector('fieldset').disabled, false);
        failPost = false;

        // A slow GET cannot overlap the next polling tick.
        let release;
        pendingGet = new Promise((resolve) => { release = resolve; });
        await poll();
        const gets = calls.filter(([, url]) => url.endsWith('/readiness/')).length;
        await poll();
        assert.equal(calls.filter(([, url]) => url.endsWith('/readiness/')).length, gets);
        await click(button('Označit rozkazy'));
        assert.ok(document.querySelector('fieldset').disabled);
        await act(async () => { pendingGet = null; release(); });
        assert.ok(button('Znovu upravovat'));
        await click(button('Znovu upravovat'));

        let previousGets = countGets();
        await click(button('Mapa na celou obrazovku'));
        extraUnits = [{ ...unit, id: 2, unit_type: 'fleet', province_code: 'BOT', province_name: 'Botnický záliv', province_type: 'sea' }];
        phaseId++;
        await poll();
        assert.ok(document.querySelector('[role="dialog"]'));
        assert.equal(document.querySelector('.game-map'), originalMap);
        assert.equal(document.querySelectorAll('.game-map').length, 1);
        assert.equal(document.querySelector('.game-chat'), chat);
        await click(button('Ukončit herní režim'));
        assert.ok(countGets() > previousGets);
        const missing = document.querySelector('.desk-filter button:last-child');
        await click(missing);
        assert.equal(document.querySelectorAll('.desk-unit').length, 1);
        assert.match(document.querySelector('.desk-unit').textContent, /Botnický záliv/);
        await click(document.querySelector('.desk-next'));
        assert.equal(slider.value, '160');
        const fleetHeader = document.querySelector('.desk-unit > button');
        assert.equal(document.querySelectorAll('.desk-types button svg').length, 4);
        await click(document.querySelector('.desk-types button:last-child'));
        assert.match(draft().textContent, /Klikni na armádu/);
        await click(fleetHeader);
        assert.equal(fleetHeader.getAttribute('aria-expanded'), 'false');
        assert.equal(document.querySelector('.desk-types'), null);
        assert.equal(draft(), null);
        await click(fleetHeader.querySelector('span'));
        assert.equal(fleetHeader.getAttribute('aria-expanded'), 'true');
        await click(document.getElementById('game-tab-overview'));
        assert.ok(!document.getElementById('game-panel-overview').hidden);
        await click(document.getElementById('game-tab-game'));
        assert.ok(document.querySelector('.game-map') === originalMap);
        await click(draft().querySelector('[aria-keyshortcuts=Escape]'));
        await click(button('Celá mapa'));
        await click(document.querySelector('.desk-filter button'));
        const savedHeader = document.querySelector('.desk-unit > button');
        const savedLabel = savedHeader.querySelector('small').textContent;
        const callsBeforeCollapse = calls.length;
        await click(savedHeader);
        await click(savedHeader);
        assert.equal(savedHeader.getAttribute('aria-expanded'), 'false');
        assert.equal(savedHeader.querySelector('small').textContent, savedLabel);
        assert.equal(calls.length, callsBeforeCollapse);
        // Real SVG wheels: a rejected split-coast move or support must not trap later clicks.
        const arrows = document.querySelector('#ReactOrderLayer').innerHTML;
        const chooseNorth = () => click([...document.querySelectorAll('#ReactCoastSelector [role=button]')]
            .find(node => node.querySelector('text').textContent === 'NC'));
        const back = () => click(draft().querySelector('button:first-child'));
        await mapClick('bot');
        await wheel('MOVE');
        await mapClick('stp');
        assert.match(draft().textContent, /Vyber cílové pobřeží/);
        await back();
        assert.equal(document.querySelector('#ReactCoastSelector'), null);
        assert.match(draft().textContent, /Klikni na cílovou provincii/);
        await mapClick('stp');
        await chooseNorth();
        assert.equal(orderPosts().at(-1)[2].target_coast_code, 'nc');
        assertDraftCleared();
        assert.match(document.querySelector(".game-map-feedback").textContent, /Nedostupné pobřeží/);
        assert.equal(stroke('stp'), '#ef4444');
        await mapClick();
        await wheel('SUPPORT');
        await mapClick('bot');
        await wheel('SUPPORT MOVE');
        await mapClick('stp');
        await back();
        await back();
        assert.ok(document.querySelector('#ReactSupportModeWheel'));
        await wheel('SUPPORT MOVE');
        await mapClick('stp');
        await chooseNorth();
        assert.deepEqual(orderPosts().at(-1)[2], { unit_id: 1, order_type: 'support', supported_unit_id: 2,
            support_target: 'STP', support_target_coast_code: 'nc' });
        assertDraftCleared();
        assert.match(document.querySelector(".game-map-feedback").textContent, /Neplatná podpora/);
        assert.equal(stroke('stp'), '#ef4444');
        const beforeCancel = orderPosts().length;
        await mapClick();
        await wheel('SUPPORT');
        await mapClick();
        assertDraftCleared();
        assert.match(document.querySelector(".game-map-feedback").textContent, /nemůže podporovat sama sebe/);
        assert.equal(stroke('par'), '#ef4444');
        await mapClick('bot');
        await wheel('CONVOY – přeprava armády');
        await mapClick();
        assert.match(draft().textContent, /F BOT → A PAR/);
        await back();
        assert.match(draft().textContent, /Klikni na armádu/);
        await mapClick('bur');
        assertDraftCleared();
        assert.match(document.querySelector(".game-map-feedback").textContent, /Pro CONVOY klikni na armádu/);
        assert.equal(stroke('bur'), '#ef4444');
        await mapClick('bot');
        await wheel('MOVE');
        await mapClick('stp');
        await click(draft().querySelector('[aria-keyshortcuts=Escape]'));
        assertDraftCleared();
        await click(button('Mapa na celou obrazovku'));
        await mapClick();
        await wheel('SUPPORT');
        await escape(slider);
        assertDraftCleared();
        assert.ok(document.querySelector('.focus-mode'));
        await escape();
        assert.equal(document.querySelector('.focus-mode'), null);
        assert.equal(orderPosts().length, beforeCancel);
        assert.equal(document.querySelector('#ReactOrderLayer').innerHTML, arrows);
        extraUnits = [{ ...unit, id: 3, province_code: 'BRE', province_name: 'Brest', province_type: 'coastal' }];
        phaseId++;
        await poll();
        await click(document.querySelector('.desk-next'));
        const viaConvoy = document.querySelector('.desk-via-convoy');
        assert.equal(viaConvoy.textContent, 'Pohyb\npřes konvoj');
        assert.ok(viaConvoy.parentElement.querySelector('svg'));
        await click(viaConvoy);
        assert.ok(draft());
        await click(document.querySelector('.desk-unit[data-open=true] > button'));
        assert.equal(draft(), null);
        await click(document.querySelector('.desk-remove'));
        assert.ok(calls.some(([method, url]) => method === 'DELETE' && url === 'orders/games/1/1/'));
        assert.equal(document.querySelector('.desk-remove'), null);
        assert.equal(document.querySelector('#ReactOrderLayer line[marker-end]'), null);
        extraUnits = [];
        previousGets = countGets();
        lastReady = true;
        await click(button('Označit rozkazy'));
        assert.ok(countGets() > previousGets);
        assert.ok(button('Označit rozkazy'));
        assert.equal(document.querySelector('fieldset').disabled, false);
        lastReady = false;

        phaseId++; phaseType = 'retreat';
        await poll();
        assert.equal(document.querySelector('.game-manual-orders'), null);
        assert.ok(document.querySelector('.game-all-units'));
        assert.deepEqual([...document.querySelector('.game-secondary-panels').children], [allUnits, myUnits, gameInfo]);
        assert.match(document.querySelector('.phase-readiness').textContent, /Ústupová fáze se ukončí automaticky/);
        assert.equal(button('Označit rozkazy'), undefined);
        await click(document.querySelector('#ReactUnitLayer > g'));
        assert.match(document.querySelector('#ReactOrderWheel').textContent, /RETREAT/);

        // The polling refresh and the last retreat can both load the same winter phase.
        let finishRetreat, finishPoll;
        delayRetreatResponse = new Promise((resolve) => { finishRetreat = resolve; });
        await click(document.querySelector('#ReactOrderWheel [role="button"]'));
        await click(document.querySelector('#MouseLayer #bur'));
        assert.ok(calls.some(([method, url]) => method === 'POST' && url.endsWith('/retreats/')));
        delayGameResponse = new Promise((resolve) => { finishPoll = resolve; });
        await poll();
        await act(async () => finishRetreat());
        assert.equal(document.querySelector('#_bre').style.stroke, '#22c55e');
        await act(async () => finishPoll());
        assert.equal(document.querySelector('#_bre').style.stroke, '#22c55e',
            'a delayed refresh must not clear the accepted winter build targets');
        await click(document.querySelector('#MouseLayer #bre'));
        assert.ok(document.querySelector('#ReactBuildWheel'));

        phaseId++; phaseType = 'adjustment'; disbands = 1; builds = 0;
        await poll();
        assert.equal(document.querySelector('.game-manual-orders'), null);
        assert.ok(document.querySelector('.game-all-units'));
        assert.deepEqual([...document.querySelector('.game-secondary-panels').children], [allUnits, myUnits, gameInfo]);
        assert.ok(button('Označit rozkazy').disabled);
        assert.match(document.querySelector('.phase-readiness').textContent, /povinné DISBAND/);
        disbands = 0;
        await poll();
        assert.equal(button('Označit rozkazy').disabled, false);
        await click(button('Označit rozkazy'));
        assert.ok(button('Zrušit').disabled);
        assert.equal(document.querySelector('#ReactOrderLayer [role="button"]'), null);
        await mapClick();
        assert.equal(document.querySelector('#ReactOrderWheel'), null);
        await click(button('Znovu upravovat'));
        assert.equal(button('Zrušit').disabled, false);

        phaseId++; builds = 2;
        await poll();
        assert.match(document.querySelector('.phase-readiness').textContent, /nevyužité stavby propadnou/);
        await click(button('Brest'));
        assert.ok(document.querySelector('#ReactBuildWheel'));
        await click(button('Označit rozkazy'));
        assert.equal(document.querySelector('#ReactBuildWheel'), null);
        assert.ok(button('Brest').disabled);
        assert.ok(button('Zrušit').disabled);
        await click(button('Znovu upravovat'));
        assert.equal(button('Brest').disabled, false);
        const cancelBuild = document.querySelector('#ReactOrderLayer [aria-label="Zrušit stavbu A v MAR"]');
        assert.ok(cancelBuild);
        assert.equal(cancelBuild.parentElement.querySelector('text').textContent, 'A');
        await click(cancelBuild);
        assert.ok(calls.some(([method, url]) => method === 'DELETE' && url.endsWith('/adjustments/2/')));
        assert.equal(document.querySelector('#ReactOrderLayer [role="button"]'), null);
        required = false;
        await poll();
        assert.equal(button('Označit rozkazy'), undefined);
        assert.match(document.querySelector('.phase-readiness').textContent, /nemáš žádné rozkazy/);
        assert.equal(document.querySelector('.game-chat'), chat);
        await click(button('Mapa na celou obrazovku'));
        await act(async () => root.unmount());
        root = null;
        assert.equal(timers.size, 0);
        assert.equal(document.body.style.overflow, '');
        assert.equal(document.documentElement.style.overflow, '');
    } finally {
        if (root) await act(async () => root.unmount());
        Object.assign(globalThis, originals);
        delete globalThis.__readinessTest;
        dom.window.close();
        assert.ok(dir.startsWith(resolve('node_modules') + sep));
        await rm(dir, { recursive: true, force: true });
    }
});

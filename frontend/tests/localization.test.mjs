import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import axios from 'axios';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { build } from 'vite';

const storageKey = 'diplomacie.language';
const csTitle = 'Diplomacie – online strategická hra';
const enTitle = 'Diplomacy – online strategy game';

test('English catalogues cover the frontend and preserve interpolation', async () => {
    const load = async (language, namespace) => JSON.parse(await readFile(
        new URL(`../src/i18n/locales/${language}/${namespace}.json`, import.meta.url), 'utf8',
    ));
    const flatten = (node, prefix = '') => Object.entries(node).flatMap(([key, value]) =>
        typeof value === 'string' ? [[prefix + key, value]] : flatten(value, `${prefix}${key}.`));
    const baseKey = (key) => key.replace(/_(one|few|many|other)$/, '');
    const slots = (text) => [...text.matchAll(/\{\{\w+\}\}|<\w+\/>|\$t\([^)]+\)/g)].map(([slot]) => slot).sort();
    for (const namespace of ['auth', 'common', 'dashboard', 'maps', 'game', 'orders', 'feedback']) {
        const cs = new Map(flatten(await load('cs', namespace)));
        const en = new Map(flatten(await load('en', namespace)));
        const sharedEn = (key) => {
            if (namespace === 'maps') return !key.startsWith('neutralUnits.') &&
                (!key.startsWith('countries.') || cs.has(key));
            if (namespace === 'orders') return !key.startsWith('resultReasons.');
            return true;
        };
        const bases = (catalogue, shared) => [...new Set([...catalogue.keys()].filter(shared).map(baseKey))].sort();
        assert.deepEqual(bases(en, sharedEn), bases(cs, () => true), namespace);
        for (const [key, value] of en) {
            if (!sharedEn(key)) continue;
            const source = cs.get(key) ?? cs.get(baseKey(key)) ?? cs.get(`${baseKey(key)}_other`);
            assert.deepEqual(slots(value), slots(source), `${namespace}:${key}`);
        }
    }
});

test('the production build changes language live and keeps the choice across reload and logout', async () => {
    const directory = await mkdtemp(resolve('node_modules', '.language-test-'));
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
    const { window } = dom;
    window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    window.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
    const originalFetch = globalThis.fetch;
    const svg = await readFile(resolve('public/maps/standard.svg'), 'utf8');
    globalThis.fetch = async () => ({ ok: true, text: async () => svg });
    const storage = window.localStorage;
    const { sessionStorage } = window;
    Object.assign(globalThis, { window, document: window.document, Event: window.Event, localStorage: storage, sessionStorage,
        DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer,
        IS_REACT_ACT_ENVIRONMENT: true });
    const { createRoot } = await import('react-dom/client');
    const { BrowserRouter } = await import('react-router-dom');
    const player = { id: 1, username: 'test-player', country: 'FRA', country_name: 'Francie' };
    const game = {
        id: 1, status: 'active', name: 'Neměnit jméno hry', creator: player.username, players: [player],
        movement_duration_minutes: 60, retreat_duration_minutes: 120, unread_count: 7, max_players: 7,
        current_phase: { id: 2, year: 1901, season: 'fall', season_name: 'Podzim', phase_type: 'movement', phase_type_name: 'Pohyby' },
    };
    const endpoints = new Map([
        ['get users/public-stats/', { games: 12, online: 0, maps: 6, max_players: 15 }],
        ['post users/presence/', {}],
        ['get users/oauth/providers/', { google: true }],
        ['post token/', { access: 'test-access', refresh: 'test-refresh' }],
        ['get feedback/counts/', { mine: 0 }],
        ['get users/tokens/', { available: 1000, frozen: 100, total: 1100, minimum: 300 }],
        ['get users/ranking/', [{ rank: 1, username: player.username, available: 1000, frozen: 100, total: 1100 }]],
        ['get games/', [game]],
        ['get games/public/', []],
        ['get games/2/', { ...game, id: 2, status: 'waiting', current_phase: null, country_draft: true,
            map_info: { key: 'standard', name: 'Standard Diplomacy', solo_centers: 18, initial_year: 1901 } }],
        ['get games/3/', { ...game, id: 3, status: 'finished', gunboat: true, current_phase: null,
            result_type: 'solo', winner: player, winner_supply_center_count: 18 }],
        ['get games/maps/', [{ key: 'standard', name: 'Standard Diplomacy', max_players: 7 }]],
        ['get notifications/preferences/', {}],
        ['post users/logout/', {}],
        ['post users/email/verification/request/', { detail: 'Pokud adresa patří účtu čekajícímu na ověření.' }],
        ['post users/email/verification/confirm/', { detail: 'email_verified' }],
    ]);
    let profile = { username: player.username, account_type: 'basic', preferred_language: null };
    let rejectPreference = false;
    let pausePreference = null;
    const requests = [];
    const originalAdapter = axios.defaults.adapter;
    axios.defaults.adapter = async (request) => {
        const endpoint = `${request.method} ${request.url}`;
        requests.push({ endpoint, data: request.data, language: request.headers.get('Accept-Language') });
        if (endpoint === 'post games/') {
            throw new axios.AxiosError('Invalid game', undefined, request, undefined, {
                status: 400, data: { detail: 'Tuto hru zatím nelze vytvořit.' }, config: request,
            });
        }
        if (endpoint === 'patch users/me/') {
            const pause = pausePreference;
            pausePreference = null;
            if (pause) await pause;
            if (rejectPreference) throw new Error('Offline');
            profile = { ...profile, ...JSON.parse(request.data) };
        }
        if (endpoint === 'get users/me/' || endpoint === 'patch users/me/') {
            return { config: request, status: 200, statusText: 'OK', headers: {}, data: profile };
        }
        assert.ok(endpoints.has(endpoint), endpoint);
        return { config: request, status: 200, statusText: 'OK', headers: {}, data: endpoints.get(endpoint) };
    };

    let root;
    const importApp = (filename) => import(pathToFileURL(filename).href);
    async function bundle() {
        const entry = resolve(directory, 'entry.jsx');
        await writeFile(entry, [
            'export { default } from "../../src/App.jsx";',
            'export { AuthProvider } from "../../src/context/AuthContext.jsx";',
            'export { default as i18n } from "../../src/i18n";',
        ].join('\n'));
        const result = await build({
            logLevel: 'silent',
            mode: 'production',
            build: {
                write: false, minify: false, lib: { entry, formats: ['es'] },
                rolldownOptions: { external: (id) => /^(react|react-dom|react-router-dom|axios)(\/|$)/.test(id) },
            },
        });
        const chunks = (Array.isArray(result) ? result[0] : result).output.filter((item) => item.type === 'chunk');
        const outputDirectory = resolve(directory, 'production');
        await mkdir(outputDirectory);
        await Promise.all(chunks.map(({ fileName, code }) => writeFile(resolve(outputDirectory, fileName), code)));
        return chunks.find((chunk) => chunk.isEntry).fileName;
    }
    async function unmount() {
        if (root) await act(async () => root.unmount());
        root = null;
    }
    async function mount({ default: App, AuthProvider }, path = '/') {
        await unmount();
        window.history.replaceState({}, '', path);
        root = createRoot(document.getElementById('root'));
        const h = React.createElement;
        await act(async () => root.render(h(React.StrictMode, null, h(BrowserRouter, null, h(AuthProvider, null, h(App))))));
    }
    async function click(node) {
        assert.ok(node, 'Expected a clickable element');
        await act(async () => node.click());
    }
    const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text);
    const languageTrigger = () => document.querySelector('.language-switcher__trigger');
    const languageOptions = () => document.getElementById(languageTrigger().getAttribute('aria-controls'));
    const language = (code) => document.querySelector(`.language-switcher__option[lang="${code}"]`);
    async function switchLanguage(code) {
        await click(languageTrigger());
        assert.equal(languageOptions().hidden, false);
        await click(language(code));
        assert.equal(languageOptions().hidden, true);
    }
    async function input(id, value) {
        const field = document.getElementById(id);
        await act(async () => {
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value);
            field.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        return field;
    }

    try {
        const entryFile = await bundle();
        const production = resolve(directory, 'production', entryFile);
        storage.setItem(storageKey, 'fr');
        const application = await importApp(production);
        const hourLabels = () => [1, 2, 5].map((count) => application.i18n.t('common:duration.hours', { count }));
        assert.equal(document.documentElement.lang, 'cs');
        assert.deepEqual(hourLabels(), ['1 hodina', '2 hodiny', '5 hodin']);
        assert.equal(document.title, csTitle);
        await mount(application);
        assert.ok(document.querySelector('.landing-hero img'));
        assert.deepEqual([...document.querySelectorAll('.landing-stats dd')].map(el => el.textContent), ['12', '0']);
        assert.equal(document.querySelectorAll('.landing-features img').length, 3);
        assert.equal(document.querySelector('.landing-capacity').textContent,
            'Vyber si ze 6 propracovaných map a hraj až se 14 dalšími hráči.');
        assert.equal(document.querySelector('.landing-hero__play').getAttribute('href'), '/login');
        assert.deepEqual([...document.querySelectorAll('.public-bar__nav a')].map((link) => link.getAttribute('href')),
            ['https://en.wikipedia.org/wiki/Diplomacy_(game)', '/controls', '/rules', '/ranking']);
        await click(button('Menu'));
        assert.equal(button('Menu').getAttribute('aria-expanded'), 'true');
        const beforePublicRanking = requests.length;
        await click(document.querySelector('.public-bar__nav a[href="/ranking"]'));
        assert.equal(window.location.pathname, '/ranking');
        assert.ok(document.querySelector('.public-shell .public-ranking .token-ranking'));
        assert.equal(document.querySelector('.token-ranking .ranking-current'), null);
        assert.deepEqual([...new Set(requests.slice(beforePublicRanking).map(({ endpoint }) => endpoint))],
            ['get users/ranking/']);
        await click(document.querySelector('.public-bar__login'));
        assert.equal(window.location.pathname, '/login');
        const username = await input('login-username', player.username);
        const password = await input('login-password', 'test-password');
        assert.equal(languageTrigger().textContent.trim(), 'Čeština');
        assert.equal(languageOptions().hidden, true);
        await click(languageTrigger().querySelector('span'));
        assert.equal(languageTrigger().getAttribute('aria-expanded'), 'true');
        assert.deepEqual([...languageOptions().querySelectorAll('button')].map((item) => item.textContent.trim()), ['Čeština', 'English']);
        assert.notEqual(language('cs').querySelector('img').src, language('en').querySelector('img').src);
        await act(async () => language('en').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
        assert.equal(languageOptions().hidden, true);
        assert.equal(document.activeElement, languageTrigger());
        await click(languageTrigger());
        await act(async () => document.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true })));
        assert.equal(languageOptions().hidden, true);
        const beforeSwitch = requests.length;
        await switchLanguage('en');
        assert.equal(document.documentElement.lang, 'en');
        assert.deepEqual(hourLabels(), ['1 hour', '2 hours', '5 hours']);
        assert.equal(document.title, enTitle);
        assert.equal(languageTrigger().textContent.trim(), 'English');
        assert.equal(storage.getItem(storageKey), 'en');
        assert.equal(language('en').getAttribute('aria-pressed'), 'true');
        assert.equal(document.getElementById(username.id), username);
        assert.equal(username.value, player.username);
        assert.equal(password.value, 'test-password');
        assert.equal(requests.length, beforeSwitch);
        assert.ok(button('Continue with Google'));

        await click(button('Verify email'));
        const verificationEmail = await input('verification-email', 'test@example.test');
        await click(button('Send verification email'));
        assert.match(document.querySelector('[role="status"]').textContent, /If this address belongs to an account/);
        assert.equal(requests.at(-1).language, 'en');
        await switchLanguage('cs');
        assert.match(document.querySelector('[role="status"]').textContent, /Pokud adresa patří účtu/);
        assert.equal(verificationEmail.value, 'test@example.test');
        await switchLanguage('en');
        await click(button('Sign up'));
        assert.ok(button('Create account'));
        const email = await input('register-email', 'test@example.test');
        await switchLanguage('cs');
        assert.ok(button('Vytvořit účet'));
        assert.equal(email.value, 'test@example.test');
        await click(button('Přihlásit se'));
        await input('login-username', player.username);
        await input('login-password', 'test-password');
        await click(button('Přihlásit'));
        assert.ok(requests.some(({ endpoint }) => endpoint === 'post users/presence/'));
        assert.equal(document.querySelector('h1').textContent, 'Moje hry');
        assert.equal(document.querySelector('.dashboard-brand').textContent.trim(), 'Diplomacie');

        await click(document.querySelector('.hq-create'));
        const draft = await input('game-name', 'Rozpracovaná nová hra');
        assert.ok(draft.closest('dialog').open);
        await click(draft.form.querySelector('button[type="submit"]'));
        assert.match(document.querySelector('dialog[open] [role="alert"]').textContent, /Tuto hru zatím nelze vytvořit/);
        await click(draft.closest('dialog').querySelector('header button'));
        await click(document.querySelector('.hq-avatar'));
        const authenticatedCalls = requests.length;
        const currentUrl = window.location.href;
        await switchLanguage('en');
        assert.equal(document.querySelector('h1').textContent, 'My games');
        assert.match(document.querySelector('.home-game-card').textContent, /Neměnit jméno hry.*France.*Fall 1901 — Moves.*1 hour.*2 hours/);
        assert.match(document.querySelector('.hq-list').textContent, /Unread messages: 7/);
        assert.equal(draft.value, 'Rozpracovaná nová hra');
        assert.equal(draft.closest('dialog').open, false);
        assert.deepEqual(requests.slice(authenticatedCalls), [
            { endpoint: 'patch users/me/', data: JSON.stringify({ preferred_language: 'en' }), language: 'en' },
        ]);
        assert.equal(window.location.href, currentUrl);
        assert.equal(sessionStorage.getItem('access_token'), 'test-access');

        await mount(application, '/games/2');
        assert.match(document.querySelector('.waiting-lobby').textContent, /France/);
        assert.match(document.querySelector('.map-rules').textContent, /Solo victory requires 18 supply centers/);
        assert.match(document.querySelector('.country-draft').textContent, /Save preferences/);
        await click(button('Delete game'));
        const dialog = document.querySelector('[role="alertdialog"]');
        assert.match(dialog.textContent, /will be permanently deleted/);
        const beforeDialogSwitch = requests.length;
        await switchLanguage('cs');
        assert.equal(document.querySelector('[role="alertdialog"]'), dialog);
        assert.match(dialog.textContent, /bude trvale odstraněna/);
        assert.deepEqual(requests.slice(beforeDialogSwitch).map(({ endpoint }) => endpoint), ['patch users/me/']);
        await switchLanguage('en');
        await click(button('Keep game'));

        await mount(application, '/games/3');
        assert.equal(document.querySelector('.victory-country').textContent, 'France');
        assert.match(document.querySelector('.final-standings').textContent, /Final standings/);
        await mount(application);
        const rapidSwitchStart = requests.length;
        let resumePreference;
        pausePreference = new Promise((resolve) => { resumePreference = resolve; });
        await switchLanguage('cs');
        await switchLanguage('en');
        assert.equal(document.querySelector('h1').textContent, 'My games');
        assert.deepEqual(requests.slice(rapidSwitchStart).map(({ language }) => language), ['cs']);
        await act(async () => resumePreference());
        assert.deepEqual(requests.slice(rapidSwitchStart).map(({ language }) => language), ['cs', 'en']);
        assert.equal(profile.preferred_language, 'en');

        rejectPreference = true;
        await switchLanguage('cs');
        assert.equal(storage.getItem(storageKey), 'cs');
        assert.match(document.querySelector('.language-switcher__status').textContent, /Volba platí v tomto prohlížeči/);
        assert.equal(profile.preferred_language, 'en');
        rejectPreference = false;
        const newSessionStart = requests.length;
        await mount(application);
        assert.equal(document.querySelector('h1').textContent, 'My games');
        assert.ok(!document.querySelector('.language-switcher__status'));
        assert.ok(!requests.slice(newSessionStart).some(({ endpoint }) => endpoint === 'patch users/me/'));
        await click(document.querySelector('.dashboard-navigation a[href="/ranking"]'));
        assert.ok(document.querySelector('.dashboard-shell .token-ranking .ranking-current'));
        await click(document.querySelector('.hq-avatar'));
        await click(button('Sign out'));
        assert.ok(document.querySelector('.public-shell .public-ranking .token-ranking'));
        assert.equal(document.querySelector('.token-ranking .ranking-current'), null);
        assert.equal(storage.getItem(storageKey), 'en');

        await cp(resolve(directory, 'production'), resolve(directory, 'reload'), { recursive: true });
        await unmount();
        document.documentElement.lang = 'cs';
        document.title = csTitle;
        const reloaded = await importApp(resolve(directory, 'reload', entryFile));
        assert.equal(document.documentElement.lang, 'en');
        assert.equal(document.title, enTitle);
        await mount(reloaded, '/verify-email#token=test-proof');
        assert.equal(window.location.hash, '');
        await switchLanguage('cs');
        await switchLanguage('en');
        await click(button('Verify email address'));
        assert.equal(window.location.pathname, '/verify-email');
        assert.match(document.querySelector('[role="status"]').textContent, /Your email is verified/);
        assert.deepEqual(JSON.parse(requests.at(-1).data), { token: 'test-proof' });

        await unmount();
        await cp(resolve(directory, 'production'), resolve(directory, 'blocked'), { recursive: true });
        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true, get() { throw new window.DOMException('Storage disabled', 'SecurityError'); },
        });
        const withoutStorage = await importApp(resolve(directory, 'blocked', entryFile));
        await mount(withoutStorage, '/login');
        assert.ok(button('Přihlásit'));
        await switchLanguage('en');
        assert.ok(button('Sign in'));
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage });

        assert.equal(storage.getItem(storageKey), 'en');
    } finally {
        await unmount();
        axios.defaults.adapter = originalAdapter;
        globalThis.fetch = originalFetch;
        delete globalThis.localStorage;
        window.close();
        await rm(directory, { recursive: true, force: true });
    }
});

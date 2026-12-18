import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import React, {act} from 'react';
import {JSDOM} from 'jsdom';
import {build} from 'vite';

const unitPosition = marker => marker.style.transform
    .match(/translate\(([\d.]+)px,\s*([\d.]+)px\)/).slice(1).map(Number);

test('real variant assets, map selection, orders, coast callbacks and fifteen-country draft', async t => {
    const dir = await mkdtemp(resolve('node_modules', '.variant-test-'));
    const dom = new JSDOM('<div id="root"></div>', {url:'http://localhost/', pretendToBeVisual:true});
    Object.assign(globalThis, {
        window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser,
        XMLSerializer: dom.window.XMLSerializer, IS_REACT_ACT_ENVIRONMENT: true,
    });
    const {createRoot} = await import('react-dom/client');
    const originalFetch = globalThis.fetch;
    let pending = [];
    globalThis.fetch = (url, options) => {
        const [path, query] = url.split('?');
        assert.match(path, /^\/maps\/variants\/[a-z_0-9]+\.svg$/);
        assert.match(query, /^v=[0-9a-f]{12}$/);
        assert.equal(options.cache, 'no-cache');
        const request = readFile(resolve('public' + path), 'utf8').then(text => ({ok:true, text:async()=>text}));
        pending.push(request);
        return request;
    };
    const saved = [];
    globalThis.__variantAPI = {put:async (url, payload) => {saved.push({url,payload}); return {data:payload};}};
    let root;
    try {
        const entry = resolve(dir,'entry.jsx');
        await writeFile(entry, 'export {default as GameBoard} from "../../src/components/game/GameBoard.jsx"; export {default as CountryDraft} from "../../src/components/game/CountryDraft.jsx";');
        const bundle = await build({logLevel:'silent', plugins:[{name:'variant-api',enforce:'pre',load(id) {
            if (id.replaceAll('\\','/').endsWith('/services/api.js')) return 'export default globalThis.__variantAPI;';
        }}], build:{write:false,minify:false,lib:{entry,formats:['es']},rolldownOptions:{external:id=>/^(react|react-dom)(\/|$)/.test(id)}}});
        const file=resolve(dir,'variant.mjs');
        await writeFile(file,(Array.isArray(bundle)?bundle[0]:bundle).output.find(item=>item.type==='chunk'&&item.isEntry).code);
        const {GameBoard,CountryDraft}=await import(pathToFileURL(file).href);
        root=createRoot(document.getElementById('root'));
        const click=node=>act(async()=>node.dispatchEvent(new window.MouseEvent('click',{bubbles:true,cancelable:true})));
        const englishMaps = JSON.parse(await readFile(resolve('src/i18n/locales/en/maps.json'), 'utf8'));
        for (const key of ['ancient_mediterranean','cold_war','empire4','known_world_901','modern2']) {
            await t.test(key, async()=>{
                const {map}=JSON.parse(await readFile(resolve('public/maps/variants',`${key}.json`),'utf8'));
                for (const [code] of map.countries) assert.ok(englishMaps.countries[code], code);
                assert.match(await readFile(resolve('public/maps/variants', `${key}-rules.html`), 'utf8'), /<(p|h[1-6])\b/i);
                const units=map.starting_units.map(([country,unit_type,province,coast],index)=>({id:index+1,country,unit_type,province,province_code:province,coast,
                    province_type:map.provinces.find(row=>row[0]===province)[2],province_name:province,country_name:country??'Neutrální armáda'}));
                const myUnits=units.filter(unit=>unit.country===map.countries[0][0]);
                const calls=[];
                let props={mapKey:key,mapInfo:{name:map.name,...map.rules},phaseType:'movement',units,myUnits,
                    onSelectUnit:unit=>calls.push(['select',unit.id]),onProvinceClick:(province,unit)=>calls.push(['province',province,unit?.id]),
                    onOrderTypeSelect:kind=>calls.push(['order',kind]),onCoastSelect:coast=>calls.push(['coast',coast]),
                    onSupportModeSelect:mode=>calls.push(['support',mode]),onBuildTypeSelect:kind=>calls.push(['build',kind])};
                const render=async extra=>{
                    props={...props,...extra};
                    await act(async()=>root.render(React.createElement(GameBoard,{key,...props})));
                };
                pending=[];
                await render({});
                await act(async()=>{await Promise.all(pending); await new Promise(resolve=>setTimeout(resolve,10));});
                assert.equal(document.querySelector('[role=alert]'),null);
                const svg = document.querySelector('.game-map-canvas > svg');
                const targets = [...svg.querySelectorAll('#ProvinceLayer > path[data-province]')];
                assert.deepEqual(new Set(targets.map(node => node.dataset.province)), new Set(map.provinces.map(([code]) => code)));
                assert.equal(targets.length, map.provinces.length);
                assert.equal(svg.querySelector('image'), null);
                if (key === 'ancient_mediterranean') {
                    svg.getBoundingClientRect = () => ({left: 0, top: 0, width: 1920, height: 945});
                    const provinces = Object.fromEntries(map.provinces.map(([code, name, type]) =>
                        [code, {name, type, army: [], fleet: []}]));
                    for (const [a, b, mode] of map.edges) {
                        for (const [from, to] of [[a, b], [b, a]]) {
                            if (mode.includes('A')) provinces[from].army.push(to);
                            if (mode.includes('F')) provinces[from].fleet.push([to, null, null]);
                        }
                    }
                    const alexandria = units.find(u => u.province_code === 'ALEXANDRIA');
                    const memphis = units.find(u => u.province_code === 'MEMPHIS');
                    const green = () => targets.filter(p => p.style.stroke === '#059669').map(p => p.dataset.province).sort();
                    await render({geography: {provinces}, selectedUnit: alexandria, supportedUnit: memphis,
                        myUnits: [alexandria], draftOrderType: 'support-target'});
                    assert.deepEqual(green(), ['CYRENE', 'THEBES']);
                    const cyrene = {...memphis, province_code: 'CYRENE'};
                    const convoy = ['LIBYAN_SEA', 'EGYPTIAN_SEA', 'GULF_OF_PELUSIUM'].map((province_code, i) =>
                        ({...alexandria, id: 100 + i, province_code}));
                    await render({supportedUnit: cyrene, units: [alexandria, cyrene, ...convoy]});
                    assert.deepEqual(green(), ['MEMPHIS', 'SINAI', 'THEBES']);
                    await render({units: [alexandria, cyrene, convoy[0], convoy[2]]});
                    assert.deepEqual(green(), ['MEMPHIS']);
                    // A fleet supporting the move cannot simultaneously convoy it.
                    await render({selectedUnit: convoy[2], myUnits: [convoy[2]], units: [cyrene, ...convoy]});
                    assert.deepEqual(green(), ['ALEXANDRIA']);
                    await render({units, myUnits, geography: null, selectedUnit: null, supportedUnit: null, draftOrderType: null});
                    const nile = svg.querySelector('#BorderLayer [data-river="nile"]');
                    assert.equal(nile.getAttribute('pointer-events'), 'none');
                    assert.match(nile.querySelector('path').getAttribute('d'), /1045 614.*1050 637.*1073 777.*1048 835/);
                }
                const centers = [...svg.querySelectorAll('#SupplyCenterLayer > [data-center-marker]')];
                assert.deepEqual(new Set(centers.map(marker => marker.dataset.centerMarker)),
                    new Set(map.provinces.filter(row => row[3]).map(([code]) => code)));
                assert.ok(centers.every(marker => marker.children.length === 2 &&
                    marker.querySelector('circle[fill="#14110f"]') && marker.querySelector('circle[fill="none"][stroke="#14110f"]')));
                const frame = svg.querySelector('[data-map-sheet]');
                assert.equal(frame.querySelectorAll('rect[stroke]').length, 3);
                assert.equal(frame.getAttribute('pointer-events'), 'none');
                const parchment = svg.querySelector('[data-map-parchment]');
                const hatching = svg.querySelector(`pattern[id="${key}-outside-playable-area"]`);
                assert.equal(parchment.getAttribute('fill'), `url(#${hatching.id})`);
                assert.equal(hatching.querySelector('rect').getAttribute('fill'), '#e6dfb3');
                assert.ok(hatching.querySelector('path[stroke]'));
                assert.equal(parchment.getAttribute('pointer-events'), 'none');
                const decoration = svg.querySelector('[data-map-decoration]');
                if (key === 'known_world_901') {
                    // The generator traces shared shorelines in both province paths.
                    const outline = code => svg.querySelector(`#ProvinceLayer [data-province="${code}"]`).getAttribute('d');
                    const vertices = code => new Set(outline(code).match(/[\d.]+ [\d.]+/g));
                    const shared = (a, b) => {
                        const points = vertices(a);
                        return [...vertices(b)].filter(point => points.has(point)).length;
                    };
                    assert.equal(outline('ALEXANDRIA').split('M').length, 2, 'one continuous province');
                    assert.equal(shared('AL_QATTA_I', 'MECCA'), 0);
                    assert.equal(shared('EGYPTIAN_SEA', 'NORTH_RED_SEA'), 0);
                    for (const shore of ['ALEXANDRIA', 'AL_QATTA_I', 'MECCA']) {
                        assert.ok(shared(shore, 'NORTH_RED_SEA') >= 2, shore);
                    }
                    assert.equal(decoration.getAttribute('pointer-events'), 'none');
                    assert.ok(decoration.querySelector('[data-compass-rose]'));
                    assert.equal(decoration.querySelector('[data-map-wordmark] text').textContent, 'DIPLOMACY');
                } else {
                    assert.equal(decoration, null);
                }
                assert.match(svg.querySelector('#BorderLayer path[data-border="sea"]').getAttribute('d'), /Q/, 'shared maritime curves');
                assert.equal(svg.querySelector('#ProvinceLayer').hasAttribute('stroke'), false, 'fills do not each stroke their own border');

                const ordinary = targets.find(node => node.dataset.center === 'false' && node.dataset.terrain !== 'sea');
                const supply = targets.find(node => node.dataset.center === 'true');
                const neutral = targets.find(node => node.dataset.center === 'true' && node.getAttribute('fill') === '#e6dfb3');
                assert.ok(neutral && ordinary.getAttribute('fill') === '#f8ebd7', 'neutral centers and land have distinct shades');
                await render({supplyCenters: [
                    {province_code: ordinary.dataset.province, owner_country: map.countries[0][0]},
                    {province_code: supply.dataset.province, owner_country: map.countries[0][0]},
                ]});
                assert.equal(ordinary.style.fill, '', 'only a supply center can take the owner color');
                assert.ok(supply.style.fill);
                assert.equal(svg.querySelectorAll('#ReactUnitLayer > g').length, units.length);

                const [x, y, width, height] = svg.getAttribute('data-full-view').split(' ').map(Number);
                const canvas = svg.parentElement;
                svg.getBoundingClientRect = () => ({left:30, top:50, width:900, height:700});
                const view = () => svg.getAttribute('viewBox').split(' ').map(Number);
                const viewCenter = () => {
                    const [left, top, w, h] = view();
                    return [left + w / 2, top + h / 2];
                };
                const assertNear = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < .001));
                const slider = document.querySelector('.game-map-toolbar input');
                assert.equal(slider.value, '108');
                assert.equal(canvas.hasAttribute('data-map-overview'), false);
                assertNear(view().slice(2), [width / 1.08, height / 1.08]);
                assertNear(viewCenter(), [x + width / 2, y + height / 2]);
                const zoomTo = async (value) => {
                    await act(async () => {
                        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(slider, value);
                        slider.dispatchEvent(new window.Event('input', {bubbles:true}));
                        slider.dispatchEvent(new window.Event('change', {bubbles:true}));
                    });
                };
                if (key === 'known_world_901') {
                    Object.defineProperty(svg, 'clientWidth', { configurable: true, value: 900 });
                    await zoomTo('200');
                    assertNear(view().slice(2), [width / 2, height / 2]);
                    assertNear(viewCenter(), [x + width / 2, y + height / 2]);
                    const actionDiameter = () => 46 * Number(canvas.style.getPropertyValue('--map-action-scale')) * 900 / view()[2];
                    assertNear([actionDiameter()], [36]);
                    await zoomTo('400');
                    assertNear([actionDiameter()], [36]);
                    await zoomTo('200');
                    await click(document.querySelector('.game-map-toolbar button'));

                    assert.equal(canvas.hasAttribute('data-map-overview'), true);

                    const coordinatesAtCursor = () => {
                        const [, , w, h] = view();
                        const pixels = Math.min(900 / w, 700 / h);
                        const [cx, cy] = viewCenter();
                        return [cx + (240 - 480) / pixels, cy + (480 - 400) / pixels];
                    };
                    const beforeZoom = coordinatesAtCursor();
                    await act(async () => canvas.dispatchEvent(new window.WheelEvent('wheel', {
                        deltaY:-240, clientX:240, clientY:480, bubbles:true, cancelable:true,
                    })));
                    assert.ok(view()[2] < width);
                    assertNear(coordinatesAtCursor(), beforeZoom);
                    assert.equal(canvas.hasAttribute('data-map-overview'), false);
                    await click(document.querySelector('.game-map-toolbar button'));

                    canvas.setPointerCapture = () => {};
                    const pointer = (type, button, buttons, clientX, clientY) => {
                        const event = new window.MouseEvent(type, {button, buttons, clientX, clientY, bubbles:true, cancelable:true});
                        Object.defineProperties(event, {
                            isPrimary:{value:true}, pointerId:{value:1}, pointerType:{value:'mouse'},
                        });
                        canvas.dispatchEvent(event);
                    };
                    await act(async () => {
                        pointer('pointerdown', 0, 1, 200, 200);
                        pointer('pointermove', -1, 1, 300, 300);
                        pointer('pointerup', 0, 0, 300, 300);
                    });
                    assertNear(view(), [x, y, width, height]);
                    await act(async () => {
                        pointer('pointerdown', 2, 2, 200, 200);
                        pointer('pointermove', -1, 2, 100000, 100000);
                    });
                    assertNear(view(), [x - width * .065, y - height * .065, width, height]);
                    const context = new window.MouseEvent('contextmenu', {button:2, bubbles:true, cancelable:true});
                    canvas.dispatchEvent(context);
                    assert.ok(context.defaultPrevented);
                    await act(async () => pointer('pointerup', 2, 0, 100000, 100000));
                    assert.equal(canvas.hasAttribute('data-panning'), false);
                    await click(document.querySelector('.game-map-toolbar button'));
                    assertNear(view(), [x, y, width, height]);
                }

                const unit = myUnits[0];
                await click(svg.querySelector(`#ReactUnitLayer [data-unit-id="${unit.id}"]`));
                assert.deepEqual(calls.at(-1), ['select', unit.id]);
                await render({selectedUnit: unit, draftOrderType: 'move'});
                if (key === 'known_world_901') {
                    const marker = svg.querySelector(`#ReactUnitLayer [data-unit-id="${unit.id}"]`);
                    const button = svg.querySelector('#ReactOrderWheel [aria-label="MOVE"]');
                    const diameter = (circle) => 2 * Number(circle.getAttribute('r')) + Number(circle.getAttribute('stroke-width'));
                    const cap = Number(button.style.transform.match(/scale\(min\(var\(--map-action-scale, 1\), ([\d.]+)\)\)/)[1]);
                    assertNear([diameter(button.querySelector('circle')) * cap / diameter(marker.querySelector('circle'))], [1.2]);
                    const position = unitPosition(marker);
                    await zoomTo('225');
                    assertNear(viewCenter(), position);
                }
                await click(svg.querySelector('#ReactOrderWheel [aria-label="HOLD"]'));
                assert.deepEqual(calls.at(-1), ['order', 'hold']);

                const target = targets.find(node => node.dataset.province !== unit.province_code);
                const press = new window.MouseEvent('mousedown', {button:0, bubbles:true, cancelable:true});
                target.dispatchEvent(press);
                assert.equal(press.defaultPrevented, true, 'mouse press does not focus the province bounding box');
                await click(target);
                assert.equal(calls.at(-1)[1], target.dataset.province);
                const order = {origin: unit.province_code, origin_coast_code: unit.coast, order_type: 'move',
                    target_code: target.dataset.province, saved_unit_id: unit.id};
                await render({orders: [order], selectedTarget: target.dataset.province});
                assert.ok(svg.querySelector('#ReactOrderLayer [marker-end^="url(#move-arrow-"]'));
                assert.equal(target.style.stroke, '#ef4444');
                if (key === 'cold_war') {
                    await render({selectedUnit: null, selectedTarget: ''});
                    await zoomTo('147');
                    const beforeFeedback = view();
                    const province = svg.querySelector('[data-province="MANCHURIA"]');
                    for (const accepted of [true, false]) {
                        await render({targetFeedback: {code: 'MANCHURIA', accepted}});
                        assert.equal(province.style.stroke, accepted ? '#f59e0b' : '#ef4444');
                        assertNear(view(), beforeFeedback);
                    }
                    await render({targetFeedback: null});
                    assert.equal(province.style.stroke, '');
                    assertNear(view(), beforeFeedback);
                }
                if (key === 'known_world_901') {
                    await render({coastSelection:{provinceCode:target.dataset.province, options:['nc']}});
                    const position = svg.querySelector('#ReactCoastSelector').getAttribute('transform')
                        .match(/translate\((.*)\)/)[1].split(' ').map(Number);
                    await zoomTo('260');
                    assertNear(viewCenter(), position);
                    await render({coastSelection:null});
                    await click(document.querySelector('.game-map-toolbar button'));
                    assertNear(view(), [x, y, width, height]);

                    // A widescreen focus viewport follows its own aspect ratio
                    // instead of retaining letterbox strips around the SVG.
                    Object.defineProperties(svg, {clientWidth: {value: 1600}, clientHeight: {value: 900}});
                    await render({selectedUnit: null, selectedTarget: null});
                    await zoomTo('250');
                    const [left, top, visibleWidth, visibleHeight] = view();
                    assertNear([visibleWidth / visibleHeight], [1600 / 900]);
                    const sheet = frame.querySelector('rect');
                    const paperLeft = Number(sheet.getAttribute('x'));
                    const paperTop = Number(sheet.getAttribute('y'));
                    assert.ok(left > paperLeft && top > paperTop);
                    assert.ok(left + visibleWidth < paperLeft + Number(sheet.getAttribute('width')));
                    assert.ok(top + visibleHeight < paperTop + Number(sheet.getAttribute('height')));
                }
                assert.equal(svg.querySelector(`[data-unit-id="${unit.id}"] > circle`).getAttribute('stroke'), '#ffffff');

                await render({draftOrderType: 'support-mode', supportedUnit: units.find(other => other.id !== unit.id)});
                await click(svg.querySelector('#ReactSupportModeWheel [aria-label="SUPPORT MOVE"]'));
                assert.deepEqual(calls.at(-1), ['support', 'move']);

                if (key === 'known_world_901') {
                    const fleet = (id, province) => ({ id, province, province_code: province, unit_type: 'fleet',
                        country: unit.country, province_type: province === 'NORTH_RED_SEA' ? 'sea' : 'coastal' });
                    const alQattai = fleet(301, 'AL_QATTA_I');
                    const redSea = fleet(302, 'NORTH_RED_SEA');
                    const mecca = fleet(303, 'MECCA');
                    const nearbyUnits = [alQattai, redSea, mecca];
                    const ownUnits = [alQattai, redSea];
                    const translation = (group) => group.getAttribute('transform').match(/translate\((.*)\)/)[1].split(' ').map(Number);
                    const radius = (circle) => Number(circle.getAttribute('r')) + Number(circle.getAttribute('stroke-width')) / 2;
                    const assertClearOfMecca = (selector) => {
                        const button = svg.querySelector(selector);
                        const [x, y] = translation(button.parentElement);
                        const [dx, dy, cap] = button.style.transform.match(
                            /translate\(([-.\de+]+)px, ([-.\de+]+)px\) scale\(min\(var\(--map-action-scale, 1\), ([\d.]+)\)\)/,
                        ).slice(1).map(Number);
                        const marker = svg.querySelector('[data-unit-id="303"]');
                        const [mx, my] = unitPosition(marker);
                        assert.ok(Math.hypot(x + dx - mx, y + dy - my) >
                            cap * radius(button.querySelector('circle')) + radius(marker.querySelector('circle')));
                    };
                    await render({ units: nearbyUnits, myUnits: ownUnits, selectedUnit: redSea,
                        supportedUnit: null, draftOrderType: null });
                    assertClearOfMecca('#ReactOrderWheel [aria-label="MOVE"]');
                    await click(svg.querySelector('#ReactOrderWheel [aria-label="MOVE"]'));
                    assert.deepEqual(calls.at(-1), ['order', 'move']);

                    await render({ units: nearbyUnits, myUnits: ownUnits,
                        selectedUnit: alQattai, supportedUnit: redSea, draftOrderType: 'support-mode' });
                    assert.equal(svg.querySelector('#ReactOrderWheel'), null, 'nearby radial menus must not stack');
                    assertClearOfMecca('#ReactSupportModeWheel [aria-label="SUPPORT MOVE"]');
                    await click(svg.querySelector('#ReactSupportModeWheel [aria-label="SUPPORT HOLD"]'));
                    assert.deepEqual(calls.at(-1), ['support', 'hold']);
                    await click(svg.querySelector('[data-unit-id="301"]'));
                    assert.deepEqual(calls.at(-1), ['select', 301]);

                    await render({ units, myUnits, supportedUnit: null, draftOrderType: null,
                        coastSelection: { provinceCode: 'JORVIK', options: ['ec', 'wc'] } });
                    const coastButtons = [...svg.querySelectorAll('#ReactCoastSelector [role="button"]')];
                    assert.deepEqual(coastButtons.map((node) => node.querySelector('text').textContent), ['WC', 'EC']);
                    assert.match(coastButtons[0].style.transform, /^translate\(-/);
                    assert.match(coastButtons[1].style.transform, /^translate\(\d/);
                    assert.deepEqual(coastButtons.map(node => node.getAttribute('aria-label')), ['Západní pobřeží', 'Východní pobřeží']);
                    for (const [index, code] of ['wc', 'ec'].entries()) {
                        await click(coastButtons[index]);
                        assert.deepEqual(calls.at(-1), ['coast', code]);
                    }
                }

                if (map.coasts.length) {
                    const [provinceCode, coast] = map.coasts[0];
                    await render({coastSelection:{provinceCode, options:[coast]}});
                    await click(svg.querySelector('#ReactCoastSelector [role="button"]'));
                    assert.deepEqual(calls.at(-1), ['coast', coast]);
                }

                const [center, name] = map.provinces.find(row => row[3] && units.every(unit => unit.province_code !== row[0]))
                    ?? map.provinces.find(row => row[3]);
                await render({phaseType:'adjustment', draftOrderType:null, coastSelection:null, selectedUnit:null,
                    units:units.filter(unit => unit.province_code !== center), selectedTarget: center,
                    buildableCenters:[{code: center, name, army_allowed:true, fleet_allowed:false}]});
                await click(svg.querySelector('#ReactBuildWheel [role="button"]'));
                assert.deepEqual(calls.at(-1), ['build', 'army']);

                await render({ordersLocked:true});
                const before = calls.length;
                await click(target);
                assert.equal(calls.length, before);
                assert.equal(svg.querySelector('#ReactBuildWheel'), null);

                await render({phaseType:'finished', showHistoricalOrders:true, historicalOrders:[{...order, result:'failed'}]});
                const failed = svg.querySelector('#ReactOrderLayer [marker-end^="url(#failed-arrow-"]');
                assert.equal(failed?.getAttribute('stroke'), '#dc2626');
                assert.equal(svg.querySelector('#ReactOrderWheel'), null);
            });
        }
        await t.test('Known World country labels, keyboard ordering and drag autoscroll',async()=>{
            const {map}=JSON.parse(await readFile(resolve('public/maps/variants/known_world_901.json'),'utf8'));
            await act(async()=>root.render(React.createElement(CountryDraft,{game:{id:99,map_key:'known_world_901',map_info:{countries:map.countries.map(([code,name])=>({code,name}))}}})));
            assert.equal(document.querySelectorAll('.country-draft-list li').length,15);
            const first=document.querySelector('.country-draft-handle');
            assert.deepEqual([...first.children].map(node => node.textContent), ['Arabia', 'Arábie']);
            await act(async()=>first.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true})));
            let actual=[...document.querySelectorAll('.country-draft-list li')].map(node=>node.dataset.country);
            assert.equal(actual[1],map.countries[0][0]);
            await act(async()=>first.dispatchEvent(new window.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true})));
            actual=[...document.querySelectorAll('.country-draft-list li')].map(node=>node.dataset.country);
            assert.equal(actual[14],map.countries[0][0]);
            const list = document.querySelector('.country-draft-list');
            list.getBoundingClientRect = () => ({left:0, right:500, top:0, bottom:120, width:500, height:120});
            Object.defineProperties(list, {clientWidth:{value:500}, scrollWidth:{value:1600}});
            list.scrollLeft = 1000;
            const dataTransfer = {setData(){}, effectAllowed:'', dropEffect:''};
            const dragEvent = (type, x = 0) => {
                const event = new window.MouseEvent(type, {clientX:x, clientY:50, bubbles:true, cancelable:true});
                Object.defineProperty(event, 'dataTransfer', {value:dataTransfer});
                return event;
            };
            await act(async () => {
                list.lastElementChild.dispatchEvent(dragEvent('dragstart'));
                list.firstElementChild.dispatchEvent(dragEvent('dragover', 5));
                await new Promise(resolve => setTimeout(resolve, 110));
            });
            assert.ok(list.scrollLeft < 975, 'holding the pointer at the left edge scrolls more than one frame');
            await act(async () => list.firstElementChild.dispatchEvent(dragEvent('drop', 5)));
            const settledScroll = list.scrollLeft;
            await new Promise(resolve => setTimeout(resolve, 50));
            assert.equal(list.scrollLeft, settledScroll, 'drop ends autoscroll');
            actual = [...list.children].map(node => node.dataset.country);
            assert.equal(actual[0], map.countries[0][0]);
            await act(async()=>document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));
            assert.deepEqual(saved.at(-1),{url:'games/99/country-preferences/',payload:{preferences:actual}});
        });
    } finally {
        if(root) await act(async()=>root.unmount());
        globalThis.fetch=originalFetch;
        delete globalThis.__variantAPI;
        dom.window.close();
        assert.ok(dir.startsWith(resolve('node_modules')+sep));
        await rm(dir,{recursive:true,force:true});
    }
});

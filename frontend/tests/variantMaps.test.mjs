import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import React, {act} from 'react';
import {JSDOM} from 'jsdom';
import {build} from 'vite';

test('real variant assets, map selection, orders, coast callbacks and fifteen-country draft', async t => {
    const dir = await mkdtemp(resolve('node_modules', '.variant-test-'));
    const dom = new JSDOM('<div id="root"></div>', {url:'http://localhost/', pretendToBeVisual:true});
    Object.assign(globalThis, {window:dom.window, document:dom.window.document, IS_REACT_ACT_ENVIRONMENT:true});
    const {createRoot} = await import('react-dom/client');
    const originalFetch = globalThis.fetch;
    let pending = [];
    globalThis.fetch = (url) => {
        assert.match(url, /^\/maps\/variants\/[a-z_0-9]+\.(json|svg)$/);
        const request = readFile(resolve('public' + url), 'utf8').then(text => ({ok:true, text:async()=>text, json:async()=>JSON.parse(text)}));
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
        for (const key of ['ancient_mediterranean','cold_war','empire4','known_world_901','modern2']) {
            await t.test(key, async()=>{
                const {map}=JSON.parse(await readFile(resolve('public/maps/variants',`${key}.json`),'utf8'));
                const units=map.starting_units.map(([country,unit_type,province,coast],index)=>({id:index+1,country,unit_type,province,coast,
                    province_type:map.provinces.find(row=>row[0]===province)[2],province_name:province,country_name:country??'Neutrální armáda'}));
                const myUnits=units.filter(unit=>unit.country===map.countries[0][0]);
                const calls=[];
                let props={mapKey:key,mapInfo:{name:map.name,...map.rules},phaseType:'movement',units,myUnits,
                    onSelectUnit:unit=>calls.push(['select',unit.id]),onProvinceClick:(province,unit)=>calls.push(['province',province,unit?.id]),
                    onOrderTypeSelect:kind=>calls.push(['order',kind]),onCoastSelect:coast=>calls.push(['coast',coast])};
                const render=async extra=>{
                    props={...props,...extra};
                    await act(async()=>root.render(React.createElement(GameBoard,{key,...props})));
                };
                pending=[];
                await render({});
                await act(async()=>{await Promise.all(pending); await new Promise(resolve=>setTimeout(resolve,10));});
                assert.equal(document.querySelector('[role=alert]'),null);
                const background=document.querySelector('.variant-map-viewport > svg > g');
                assert.ok(background, 'map must load its real SVG');
                const targets=[...background.querySelectorAll('path[data-province],circle[data-province]')];
                assert.equal(targets.length,map.provinces.length);
                assert.equal(new Set(targets.map(node=>node.dataset.province)).size,map.provinces.length);
                assert.equal(document.querySelectorAll('.variant-map-unit').length,units.length);
                await click(document.querySelector(`.variant-map-unit[data-unit-id="${myUnits[0].id}"]`));
                assert.deepEqual(calls.at(-1),['select',myUnits[0].id]);
                await render({selectedUnit:myUnits[0],draftOrderType:'move'});
                const target=targets.find(node=>node.dataset.province!==myUnits[0].province);
                await click(target);
                assert.equal(calls.at(-1)[1],target.dataset.province);
                const hold=[...document.querySelectorAll('.variant-map-controls button')].find(button=>button.textContent==='HOLD');
                await click(hold);
                assert.deepEqual(calls.at(-1),['order','hold']);
                if (map.coasts.length) {
                    await render({coastSelection:{options:[map.coasts[0][1]]}});
                    await click([...document.querySelectorAll('.variant-map-controls button')].find(button=>button.textContent.startsWith('Pobřeží')));
                    assert.deepEqual(calls.at(-1),['coast',map.coasts[0][1]]);
                }
                await render({ordersLocked:true});
                const before=calls.length;
                await click(target);
                assert.equal(calls.length,before);
                assert.ok([...document.querySelectorAll('.variant-map-controls button')].every(button=>button.disabled));
                await render({phaseType:'finished'});
                assert.equal(document.querySelector('.variant-map-controls'),null);
            });
        }
        await t.test('Known World preference keyboard ordering saves all fifteen countries',async()=>{
            const {map}=JSON.parse(await readFile(resolve('public/maps/variants/known_world_901.json'),'utf8'));
            await act(async()=>root.render(React.createElement(CountryDraft,{game:{id:99,map_info:{countries:map.countries.map(([code,name])=>({code,name}))}}})));
            assert.equal(document.querySelectorAll('.country-draft-list li').length,15);
            const first=document.querySelector('.country-draft-handle');
            await act(async()=>first.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true})));
            let actual=[...document.querySelectorAll('.country-draft-list li')].map(node=>node.dataset.country);
            assert.equal(actual[1],map.countries[0][0]);
            await act(async()=>first.dispatchEvent(new window.KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true})));
            actual=[...document.querySelectorAll('.country-draft-list li')].map(node=>node.dataset.country);
            assert.equal(actual[14],map.countries[0][0]);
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

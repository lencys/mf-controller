import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOverrides } from '../src/core/overrides.js';

test('legacy overrides remain separate from the current page until a reload', async () => {
    const values = new Map([
        ['import-map-override:@demo/notes', '/dev/notes.js'],
        ['import-map-override:mfe-parcels', 'http://localhost:4301/parcels.js'],
        ['import-map-overrides-disabled', '["@demo/notes"]'],
        ['import-map-override:invalid', 'javascript:void(0)'],
        ['unrelated', 'preserve']
    ]);
    const storage = {
        get length() { return values.size; },
        key: index => [...values.keys()][index],
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key)
    };
    let changes = 0;
    const init = () => createOverrides(storage, 'https://demo.test/', () => changes++);
    const api = init();
    assert.deepEqual(Object.keys(api.applied), ['mfe-parcels']);
    assert.equal(api.getOverrideMap(true).imports['@demo/notes'], '/dev/notes.js');
    assert.equal(api.hasPendingChanges(), false);
    api.enableOverride('@demo/notes');
    assert.equal(api.applied['@demo/notes'], undefined);
    assert.equal(api.hasPendingChanges(), true);
    assert.equal(init().applied['@demo/notes'], '/dev/notes.js');
    api.disableOverride('@demo/notes');
    assert.equal(api.isDisabled('@demo/notes'), true);
    assert.equal(api.hasPendingChanges(), false);
    api.addOverride('mfe-parcels', '../other.js');
    assert.equal(api.hasPendingChanges(), true);
    api.removeOverride('@demo/notes');
    assert.equal(api.isDisabled('@demo/notes'), false);
    assert.throws(() => api.addOverride('bad', 'data:text/html,test'), TypeError);
    assert.equal(values.get('unrelated'), 'preserve');
    await Promise.resolve();
    assert.equal(changes, 1);
    values.set('import-map-overrides-disabled', '{');
    assert.deepEqual(init().getDisabledOverrides(), []);
});

test('profiles and per-tab overrides never publish private edits to other tabs', async () => {
    const store = () => {
        const values = new Map();
        return {
            get length() { return values.size; },
            key: index => [...values.keys()][index],
            getItem: key => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value),
            removeItem: key => values.delete(key)
        };
    };
    const shared = store();
    const tab = store();
    let changes = 0;
    const init = session => createOverrides(shared, 'https://demo.test/', () => changes++, session);
    const api = init(tab);
    shared.setItem('unrelated', 'preserve');
    api.replaceOverrides({ notes: '/local.js', parcels: '/off.js' }, ['parcels', 'missing', 'parcels']);
    assert.throws(() => api.replaceOverrides({ test: 'javascript:noop()' }), TypeError);
    assert.deepEqual(api.getDisabledOverrides(), ['parcels']);
    assert.equal(api.sessionOnly, false);
    api.setSessionOnly(true);
    assert.equal(api.sessionOnly, true);
    assert.deepEqual({ ...api.getOverrideMap().imports }, { notes: '/local.js' });
    api.replaceOverrides({ parcel: '/temp.js', extra: '/temporary.js' }, ['extra']);
    assert.deepEqual({ ...init(tab).applied }, { parcel: '/temp.js' });
    assert.deepEqual({ ...init(store()).applied }, { notes: '/local.js' });
    api.setSessionOnly(false);
    assert.deepEqual({ ...api.getOverrideMap(true).imports }, { notes: '/local.js', parcels: '/off.js' });
    assert.equal(init(tab).sessionOnly, false);
    api.setSessionOnly(true);
    assert.equal(api.getOverrideMap().imports.parcel, '/temp.js');
    assert.equal(init().sessionAvailable, false);
    assert.equal(shared.getItem('unrelated'), 'preserve');
    await Promise.resolve();
    assert.equal(changes, 1);
});

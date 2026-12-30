/**
 * Seeds the Sensi module with the initial admin presets:
 *   - RAM categories + DPI recommendations (dpiRecommendations)
 *   - Default/Low-End/Mid-Range/High-End/Pro presets (sensitivityPresets)
 *   - global app settings (appSettings/global)
 *
 * Randomized scope values are generated ONCE here (trusted backend) and saved,
 * so users always see consistent recommendations. Re-running the script only
 * fills missing documents and never overwrites admin edits.
 *
 * Usage: node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/seed_sensi.ts
 */
import { FieldValue } from 'firebase-admin/firestore';
import { firestore } from '../lib/firebase.js';
import { createPreset, generateScopeValues, getPreset, listPresets, listRamCategories, createRamCategory, } from '../services/sensi_service.js';
import { DEFAULT_RANGE } from '../services/sensi_service.js';
const RAM_SEED = [
    { ramCategory: '2GB', ramGb: 2, label: '2 GB', dpi: 400, order: 1 },
    { ramCategory: '3GB', ramGb: 3, label: '3 GB', dpi: 420, order: 2 },
    { ramCategory: '4GB', ramGb: 4, label: '4 GB', dpi: 450, order: 3 },
    { ramCategory: '6GB', ramGb: 6, label: '6 GB', dpi: 480, order: 4 },
    { ramCategory: '8GB', ramGb: 8, label: '8 GB', dpi: 480, order: 5 },
    { ramCategory: '12GB', ramGb: 12, label: '12 GB', dpi: 460, order: 6 },
];
/** General sensitivity by RAM category (from the product spec). */
const GENERAL_BY_RAM = {
    '2GB': 195,
    '3GB': 190,
    '4GB': 188,
    '6GB': 185,
    '8GB': 185,
    '12GB': 182,
};
const CATEGORY_BY_RAM = {
    '2GB': 'Low-End',
    '3GB': 'Low-End',
    '4GB': 'Mid-Range',
    '6GB': 'Mid-Range',
    '8GB': 'High-End',
    '12GB': 'Pro',
};
async function main() {
    const db = firestore();
    // 1. Global settings
    const settingsRef = db.collection('appSettings').doc('global');
    const settingsSnap = await settingsRef.get();
    if (!settingsSnap.exists) {
        await settingsRef.set({
            sensitivityRange: { ...DEFAULT_RANGE },
            storeEnabled: true,
            announcement: '',
            updatedAt: FieldValue.serverTimestamp(),
        });
        console.log('appSettings/global created');
    }
    else {
        console.log('appSettings/global already exists — kept');
    }
    // 2. RAM categories + DPI
    const existingRam = await listRamCategories(true);
    for (const seed of RAM_SEED) {
        if (existingRam.some((c) => c.ramCategory === seed.ramCategory))
            continue;
        await createRamCategory({ ...seed, isActive: true });
        console.log(`RAM category ${seed.ramCategory} created (DPI ${seed.dpi})`);
    }
    // 3. Presets: one per RAM category for its matching category, plus the
    //    remaining categories with values tuned slightly per tier.
    const existingPresets = await listPresets(true);
    let created = 0;
    for (const seed of RAM_SEED) {
        const category = CATEGORY_BY_RAM[seed.ramCategory];
        if (existingPresets.some((p) => p.ramCategory === seed.ramCategory && p.category === category)) {
            continue;
        }
        const scope = generateScopeValues(DEFAULT_RANGE);
        const sensitivity = {
            general: GENERAL_BY_RAM[seed.ramCategory] ?? 185,
            ...scope,
        };
        await createPreset({
            name: `${category} · ${seed.ramCategory}`,
            category,
            ramCategory: seed.ramCategory,
            dpi: seed.dpi,
            sensitivity,
            isActive: true,
            randomRange: DEFAULT_RANGE,
        });
        created += 1;
        console.log(`Preset ${category} · ${seed.ramCategory} created`, sensitivity);
    }
    // 4. A standalone "Default" preset for 4GB so every category has an entry.
    if (!existingPresets.some((p) => p.category === 'Default')) {
        const scope = generateScopeValues(DEFAULT_RANGE);
        await createPreset({
            name: 'Default · 4GB',
            category: 'Default',
            ramCategory: '4GB',
            dpi: 450,
            sensitivity: { general: 188, ...scope },
            isActive: true,
            randomRange: DEFAULT_RANGE,
        });
        created += 1;
        console.log('Preset Default · 4GB created');
    }
    // 5. Product categories (store filters)
    const categoriesRef = db.collection('productCategories');
    const names = [
        'Free sensitivity',
        'Premium sensitivity',
        'Regedit files',
        'Free Fire tools',
        'Custom HUD',
        'Guides',
    ];
    for (let i = 0; i < names.length; i += 1) {
        const name = names[i];
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const doc = categoriesRef.doc(id);
        const snap = await doc.get();
        if (!snap.exists) {
            await doc.set({ name, order: i, isActive: true, updatedAt: FieldValue.serverTimestamp() });
            console.log(`productCategory ${name} created`);
        }
    }
    const finalPresets = await listPresets(true);
    console.log(`\nDone. Created ${created} presets. Total presets: ${finalPresets.length}.`);
    void getPreset;
}
main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed_sensi.js.map
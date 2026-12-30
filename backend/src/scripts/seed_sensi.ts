/**
 * Seeds the Sensi module with:
 *   - RAM categories + DPI recommendations (dpiRecommendations)
 *   - global app settings (appSettings/global)
 *   - product categories (productCategories)
 *
 * Sensitivity values are derived deterministically on the backend from the
 * admin-controlled random range, so no preset documents are needed.
 * Re-running the script only fills missing documents and never overwrites edits.
 *
 * Usage: node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/seed_sensi.ts
 */
import { FieldValue } from 'firebase-admin/firestore';

import { firestore } from '../lib/firebase.js';
import { listRamCategories, createRamCategory, DEFAULT_RANGE } from '../services/sensi_service.js';

const RAM_SEED = [
  { ramCategory: '2GB', ramGb: 2, label: '2 GB', dpi: 400, order: 1 },
  { ramCategory: '3GB', ramGb: 3, label: '3 GB', dpi: 420, order: 2 },
  { ramCategory: '4GB', ramGb: 4, label: '4 GB', dpi: 450, order: 3 },
  { ramCategory: '6GB', ramGb: 6, label: '6 GB', dpi: 480, order: 4 },
  { ramCategory: '8GB', ramGb: 8, label: '8 GB', dpi: 480, order: 5 },
  { ramCategory: '12GB', ramGb: 12, label: '12 GB', dpi: 460, order: 6 },
] as const;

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
  } else {
    console.log('appSettings/global already exists — kept');
  }

  // 2. RAM categories + DPI
  const existingRam = await listRamCategories(true);
  for (const seed of RAM_SEED) {
    if (existingRam.some((c) => c.ramCategory === seed.ramCategory)) continue;
    await createRamCategory({ ...seed, isActive: true });
    console.log(`RAM category ${seed.ramCategory} created (DPI ${seed.dpi})`);
  }

  // 3. Product categories (store filters)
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
    const name = names[i]!;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const doc = categoriesRef.doc(id);
    const snap = await doc.get();
    if (!snap.exists) {
      await doc.set({ name, order: i, isActive: true, updatedAt: FieldValue.serverTimestamp() });
      console.log(`productCategory ${name} created`);
    }
  }

  console.log('\nDone seeding Sensi module.');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

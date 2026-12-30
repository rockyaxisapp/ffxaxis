/**
 * Seeds a few sample marketplace products (2 free, 2 premium) so the Sensi
 * store is populated during development. Safe to re-run: skips products whose
 * title already exists.
 *
 * Usage: node --env-file=.env node_modules/tsx/dist/cli.mjs src/scripts/seed_store.ts
 */
import { createProduct, listProducts } from '../services/sensi_service.js';
const PRODUCTS = [
    {
        title: 'Free Headshot Sensitivity Config',
        description: 'A balanced sensitivity config for low-end Android devices. Tuned for steady red-dot tracking and clean drag headshots.',
        category: 'Free sensitivity',
        tier: 'free',
        price: 0,
        currency: 'INR',
        coverImageUrl: '',
        previewVideoUrl: '',
        downloadUrl: 'https://example.com/downloads/free-headshot-sensi',
        purchaseUrl: '',
        compatibility: 'Free Fire · Android 8+',
        version: '1.2.0',
        creator: 'FFx Axis',
        instructions: 'Open Settings → Sensitivity and enter the values from the image. Restart Free Fire after applying.',
        tags: ['sensitivity', 'headshot', 'free'],
        isPublished: true,
    },
    {
        title: 'Free Regedit Lite Pack',
        description: 'Gentle performance tweaks that reduce frame drops on 4 GB devices without risky system changes.',
        category: 'Regedit files',
        tier: 'free',
        price: 0,
        currency: 'INR',
        coverImageUrl: '',
        previewVideoUrl: '',
        downloadUrl: 'https://example.com/downloads/regedit-lite',
        purchaseUrl: '',
        compatibility: 'Free Fire · Android 9+',
        version: '1.0.3',
        creator: 'FFx Axis',
        instructions: 'Import the .reg file with the recommended editor, apply, and reboot the device.',
        tags: ['regedit', 'performance', 'free'],
        isPublished: true,
    },
    {
        title: 'Pro Drag Headshot Bundle',
        description: 'Premium sensitivity presets for 6–8 GB devices plus a custom HUD layout and a full 4-finger claw guide.',
        category: 'Premium sensitivity',
        tier: 'premium',
        price: 149,
        currency: 'INR',
        coverImageUrl: '',
        previewVideoUrl: '',
        downloadUrl: 'https://example.com/downloads/pro-drag-bundle',
        purchaseUrl: 'https://example.com/store/pro-drag-headshot-bundle',
        compatibility: 'Free Fire · Android 10+ · 6 GB RAM+',
        version: '2.1.0',
        creator: 'FFx Axis',
        instructions: 'After purchase, download the bundle, import the HUD layout and enter the sensitivity values manually.',
        tags: ['premium', 'headshot', 'bundle', 'hud'],
        isPublished: true,
    },
    {
        title: 'Ultra Smooth FPS Regedit (Pro)',
        description: 'Advanced regedit profile for high-refresh-rate devices, with a detailed rollback guide.',
        category: 'Regedit files',
        tier: 'premium',
        price: 199,
        currency: 'INR',
        coverImageUrl: '',
        previewVideoUrl: '',
        downloadUrl: 'https://example.com/downloads/ultra-smooth-regedit',
        purchaseUrl: 'https://example.com/store/ultra-smooth-fps-regedit',
        compatibility: 'Free Fire · Android 11+ · 8 GB RAM+',
        version: '1.4.2',
        creator: 'FFx Axis',
        instructions: 'Back up your current settings first. Apply the regedit, reboot, then verify FPS in a training match.',
        tags: ['premium', 'regedit', 'fps'],
        isPublished: true,
    },
];
async function main() {
    const existing = await listProducts(true);
    let created = 0;
    for (const product of PRODUCTS) {
        if (existing.some((p) => p.title === product.title))
            continue;
        await createProduct(product);
        created += 1;
        console.log(`Product "${product.title}" created`);
    }
    console.log(`\nDone. Created ${created} products.`);
}
main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed_store.js.map
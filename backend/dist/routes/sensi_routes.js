import { Router } from 'express';
import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireSession } from '../middleware/auth.js';
import { buildRecommendation, getAppSettings, getProduct, listPresets, listProducts, listRamCategories, recordDeviceProfile, } from '../services/sensi_service.js';
import { listCustomHuds } from '../services/custom_hud_service.js';
export const sensiRouter = Router();
/**
 * Small validation helper — the client-reported device data is untrusted and
 * only used to pick a recommendation (never for authorization).
 */
function parseDevice(body) {
    const input = (body ?? {});
    const num = (value) => {
        const parsed = typeof value === 'string' ? Number(value) : value;
        return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
    };
    const str = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : null);
    return {
        manufacturer: str(input.manufacturer),
        model: str(input.model),
        brand: str(input.brand),
        ramGb: num(input.ramGb),
        processor: str(input.processor),
        gpu: str(input.gpu),
        resolution: str(input.resolution),
        refreshRateHz: num(input.refreshRateHz),
        androidVersion: str(input.androidVersion),
        screenDensityDpi: num(input.screenDensityDpi),
    };
}
/**
 * GET /api/sensi/catalog
 *
 * Everything the Sensi screen needs in one request: active RAM categories,
 * published presets, app settings and published products. Cached server-side.
 */
sensiRouter.get('/catalog', requireSession, asyncHandler(async (_req, res) => {
    const [ramCategories, presets, settings, products] = await Promise.all([
        listRamCategories(false),
        listPresets(false),
        getAppSettings(),
        listProducts(false),
    ]);
    res.json({
        ok: true,
        data: {
            ramCategories,
            presets,
            settings,
            products,
            serverTime: new Date().toISOString(),
        },
    });
}));
/** GET /api/sensi/custom-huds — published creator HUD codes. */
sensiRouter.get('/custom-huds', requireSession, asyncHandler(async (_req, res) => {
    const customHuds = await listCustomHuds(false);
    res.json({ ok: true, data: { customHuds } });
}));
/**
 * POST /api/sensi/recommendation
 *
 * Body: detected device info. Returns the full recommendation (DPI + all
 * sensitivity values) for the device's RAM category and active preset.
 */
sensiRouter.post('/recommendation', requireSession, asyncHandler(async (req, res) => {
    const device = parseDevice(req.body);
    const { recommendation, settings } = await buildRecommendation(device);
    // Record anonymous device stats (non-blocking, never throws).
    void recordDeviceProfile(device);
    res.json({
        ok: true,
        data: {
            recommendation,
            settings,
            serverTime: new Date().toISOString(),
        },
    });
}));
/** GET /api/sensi/products — published marketplace products. */
sensiRouter.get('/products', requireSession, asyncHandler(async (_req, res) => {
    const products = await listProducts(false);
    res.json({ ok: true, data: { products } });
}));
/** GET /api/sensi/products/:id — product detail (published only for users). */
sensiRouter.get('/products/:id', requireSession, asyncHandler(async (req, res) => {
    const product = await getProduct(req.params.id ?? '');
    if (!product || !product.isPublished) {
        throw new ApiError(404, 'product_not_found', 'Product not found');
    }
    res.json({ ok: true, data: { product } });
}));
//# sourceMappingURL=sensi_routes.js.map
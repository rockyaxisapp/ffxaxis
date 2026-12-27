import assert from 'node:assert/strict';
import test from 'node:test';

import { ProductInputSchema, ProductPatchSchema } from '../src/schemas/sensi_schemas.js';

test('admin product schema accepts a preview video URL', () => {
  const product = ProductInputSchema.parse({
    title: 'Preview pack',
    description: 'A sample product',
    category: 'Free Fire tools',
    tier: 'free',
    previewVideoUrl: 'https://cdn.example.com/preview.mp4',
  });

  assert.equal(product.previewVideoUrl, 'https://cdn.example.com/preview.mp4');
});

test('admin product patch schema accepts clearing a preview video URL', () => {
  assert.deepEqual(ProductPatchSchema.parse({ previewVideoUrl: '' }), {
    previewVideoUrl: '',
  });
});

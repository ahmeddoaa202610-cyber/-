import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTargetInputDimensions } from './imageResize';

test('computeTargetInputDimensions downscales large images within 256..1024 multiples of 16', () => {
  const wide = computeTargetInputDimensions(4000, 2000);
  assert.equal(wide.width, 1024);
  assert.equal(wide.height, 512);
  assert.equal(wide.width % 16, 0);
  assert.equal(wide.height % 16, 0);

  const tall = computeTargetInputDimensions(1200, 2400);
  assert.equal(tall.width, 512);
  assert.equal(tall.height, 1024);

  const square = computeTargetInputDimensions(3000, 3000);
  assert.equal(square.width, 1024);
  assert.equal(square.height, 1024);
});

test('computeTargetInputDimensions upscales tiny images to at least 256', () => {
  const tiny = computeTargetInputDimensions(64, 64);
  assert.equal(tiny.width, 256);
  assert.equal(tiny.height, 256);
});

import { expect, it } from 'vitest';
// @ts-expect-error: a plain script
import { imageTags } from '../scripts/release-tags.mjs';

it('names a release’s image, and never moves latest or 1.2 back', () => {
  expect(imageTags('v1.0.0', ['v1.0.0'])).toEqual({ tags: ['1.0.0', '1.0', 'latest'], latest: true });
  expect(imageTags('v1.10.0', ['v1.9.3', 'v1.10.0', 'v2.0.0-beta', ''])).toEqual({ tags: ['1.10.0', '1.10', 'latest'], latest: true });
  expect(imageTags('v1.2.4', ['v1.2.3', 'v1.2.4', 'v2.0.0'])).toEqual({ tags: ['1.2.4', '1.2'], latest: false });
  expect(imageTags('v1.2.4', ['v1.2.10', 'v1.2.4'])).toEqual({ tags: ['1.2.4'], latest: false });
  for (const bad of ['1.2.3', 'v1.2', 'v1.2.3-rc1', 'v01.2.3']) expect(() => imageTags(bad, [])).toThrow();
});

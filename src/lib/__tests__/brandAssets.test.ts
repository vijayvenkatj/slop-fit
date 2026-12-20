import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { BRAND, C, F } from '../../theme';

const ROOT = join(__dirname, '../../..');
const BRAND_DIR = join(ROOT, 'assets/brand');
const PNG_DIR = join(BRAND_DIR, 'png');
const SVG_DIR = join(BRAND_DIR, 'svg');

function pngHeader(path: string): { width: number; height: number; colorType: number; bitDepth: number } {
  const buf = readFileSync(path);
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
  };
}

describe('SlopFit brand system', () => {
  it('keeps brand identity tokens centralized in the theme', () => {
    expect(BRAND.name).toBe('SlopFit');
    expect(C.bgCanvas).toBe('#F2F2F0');
    expect(C.bgCard).toBe('#FFFFFF');
    expect(C.ink1).toBe('#111111');
    expect(C.ink2).toBe('#6E6E69');
    expect(C.bgTrack).toBe('#E6E6E2');
    expect(C.ember).toBe('#F25C05');
    expect(F.bold).toBe('InterTight_700Bold');
  });

  it('points app metadata at the new SlopFit icon, adaptive icon and splash', () => {
    const appJson = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'));
    expect(appJson.expo.name).toBe('SlopFit');
    expect(appJson.expo.slug).toBe('slopfit');
    expect(appJson.expo.scheme).toBe('slopfit');
    for (const file of [
      appJson.expo.icon,
      appJson.expo.android.adaptiveIcon.foregroundImage,
      appJson.expo.splash.image,
      appJson.expo.plugins[2][1].image,
    ]) {
      expect(existsSync(join(ROOT, file))).toBe(true);
      expect(file).toContain('assets/brand/');
    }
    expect(appJson.expo.android.adaptiveIcon.backgroundColor).toBe('#111111');
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('slopfit');
  });

  it('ships every required vector deliverable', () => {
    const required = [
      'slopfit-primary.svg',
      'slopfit-primary-dark-bg.svg',
      'slopfit-symbol.svg',
      'slopfit-symbol-light-bg.svg',
      'slopfit-symbol-dark-bg.svg',
      'slopfit-symbol-monochrome.svg',
      'slopfit-wordmark.svg',
      'slopfit-wordmark-dark-bg.svg',
      'slopfit-app-icon-light.svg',
      'slopfit-app-icon-dark.svg',
      'slopfit-adaptive-foreground.svg',
      'slopfit-splash.svg',
      'slopfit-splash-dark-bg.svg',
    ];
    for (const file of required) {
      const path = join(SVG_DIR, file);
      expect(existsSync(path)).toBe(true);
      const text = readFileSync(path, 'utf8');
      expect(text.trim().startsWith('<svg')).toBe(true);
      expect(text.trim().endsWith('</svg>')).toBe(true);
      expect(text).not.toMatch(/Fitness|fitness-health/i);
    }
    expect(readFileSync(join(SVG_DIR, 'slopfit-symbol.svg'), 'utf8')).toContain('#F25C05');
    expect(readFileSync(join(SVG_DIR, 'slopfit-symbol-monochrome.svg'), 'utf8')).not.toContain('#F25C05');
  });

  it('ships app icon PNGs at all required sizes in light and dark variants', () => {
    for (const variant of ['light', 'dark']) {
      for (const size of [1024, 512, 192, 96, 48]) {
        const header = pngHeader(join(PNG_DIR, `slopfit-app-icon-${variant}-${size}.png`));
        expect(header.width).toBe(size);
        expect(header.height).toBe(size);
        expect(header.bitDepth).toBe(8);
        expect(header.colorType).toBe(6);
      }
    }
  });

  it('ships transparent adaptive foreground, notification and splash assets', () => {
    const adaptive = pngHeader(join(PNG_DIR, 'slopfit-adaptive-foreground.png'));
    expect(adaptive).toMatchObject({ width: 512, height: 512, bitDepth: 8, colorType: 6 });
    const notification = pngHeader(join(PNG_DIR, 'slopfit-notification-monochrome.png'));
    expect(notification).toMatchObject({ width: 96, height: 96, bitDepth: 8, colorType: 6 });
    const notification2x = pngHeader(join(PNG_DIR, 'slopfit-notification-monochrome-192.png'));
    expect(notification2x).toMatchObject({ width: 192, height: 192, bitDepth: 8, colorType: 6 });
    for (const file of ['slopfit-splash-light.png', 'slopfit-splash-dark.png']) {
      const splash = pngHeader(join(PNG_DIR, file));
      expect(splash).toMatchObject({ width: 512, height: 512, bitDepth: 8, colorType: 6 });
    }
  });
});

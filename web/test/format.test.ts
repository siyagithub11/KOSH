import { actionLabel, ago, browserLabel, bytes, duration, pct } from '../src/lib/format';

describe('format', () => {
  it('formats bytes in decimal units', () => {
    expect(bytes(512)).toBe('512 B');
    expect(bytes(476_000_000_000)).toBe('476 GB');
    expect(bytes(1_100_000_000)).toBe('1.1 GB');
    expect(bytes(null)).toBe('—');
  });
  it('formats durations and percentages', () => {
    expect(duration(7500)).toBe('2h 05m');
    expect(duration(300)).toBe('5m');
    expect(duration(0)).toBe('0m');
    expect(pct(447, 476)).toBe(94);
    expect(pct(1, 0)).toBe(0);
  });
  it('describes times relative to now', () => {
    const now = Date.parse('2026-11-14T12:00:00Z');
    expect(ago('2026-11-14T11:59:30Z', now)).toBe('just now');
    expect(ago('2026-11-14T11:48:00Z', now)).toBe('12 minutes ago');
    expect(ago(null, now)).toBe('never');
  });
  it('turns audit actions into plain language', () => {
    expect(actionLabel('device.viewed')).toBe('Viewed device');
    expect(actionLabel('consent.apps.withdrawn')).toBe('Stopped installed apps');
    expect(actionLabel('something.new')).toBe('something.new');
  });
  it('summarises user agents', () => {
    expect(browserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe('Chrome on Windows');
    expect(browserLabel('Kosh-Android/1.0.0')).toBe('Android agent');
    expect(browserLabel(null)).toBe('—');
  });
});

import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../config/settingsDefaults.js';
import { parseSettingArgs } from './settingsArgs.js';

describe('npm run settings arguments', () => {
  it('after-hours demo: both close times', () => {
    expect(parseSettingArgs(['opdCloseTime=23:59', 'registrationCloseTime=23:00'])).toEqual({
      opdCloseTime: '23:59',
      registrationCloseTime: '23:00',
    });
  });
  it('numbers, objects (JSON) and key=default', () => {
    expect(
      parseSettingArgs([
        'maxWaitMinutes=120',
        'bandPoints={"URGENT":50,"PRIORITY":20,"ROUTINE":0}',
        'opdCloseTime=default',
      ]),
    ).toEqual({
      maxWaitMinutes: 120,
      bandPoints: { URGENT: 50, PRIORITY: 20, ROUTINE: 0 },
      opdCloseTime: SETTINGS_DEFAULTS.opdCloseTime,
    });
  });
  it.each([
    ['opdCloseTime=25:00', /HH:MM/],
    ['opdCloseTime=4pm', /HH:MM/],
    ['maxWaitMinutes=soon', /number/],
    ['nope=1', /Unknown setting/],
    ['opdCloseTime', /key=value/],
    ['bandPoints={oops', /JSON/],
  ])('%s → error', (arg, msg) => {
    expect(() => parseSettingArgs([arg])).toThrow(msg);
  });
});

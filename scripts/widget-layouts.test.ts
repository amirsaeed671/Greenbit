// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Home-screen widget layouts (the picker previews and the loading layout) are inflated by the
 * launcher through RemoteViews, which only allows a fixed set of view classes. Anything else,
 * even a plain <View> used as a divider, makes the launcher show "Can't load widget".
 */
const ALLOWED = new Set([
  'FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout',
  'TextView', 'ImageView', 'Button', 'ImageButton', 'ProgressBar', 'Chronometer', 'AnalogClock', 'TextClock',
  'ListView', 'GridView', 'StackView', 'AdapterViewFlipper', 'ViewFlipper', 'ViewStub', 'CheckBox', 'Switch', 'RadioButton', 'RadioGroup',
]);
const dir = join(__dirname, '../android/app/src/main/res/layout');

describe('widget layouts', () => {
  const files = readdirSync(dir).filter((f) => f.startsWith('widget_'));
  it.each(files)('%s uses only views RemoteViews allows', (f) => {
    const tags = [...readFileSync(join(dir, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '').matchAll(/<([A-Za-z][\w.]*)[\s/>]/g)].map((m) => m[1]);
    expect(tags.filter((t) => !ALLOWED.has(t))).toEqual([]);
  });
});

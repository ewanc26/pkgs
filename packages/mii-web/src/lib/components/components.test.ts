import { mount, unmount, flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMii, setPath } from '../editor/state.ts';
import { gridFor } from '../editor/grids.ts';
import ColourPicker from './ColourPicker.svelte';
import MiiHead from './MiiHead.svelte';
import MiiSketch from './MiiSketch.svelte';
import { EYE_LOOKS, BROW_LOOKS, FACE_LOOKS, HAIR_LOOKS, MOUTH_LOOKS, NOSE_LOOKS } from '../preview/styles.ts';
import { PALETTES } from '../preview/palette.ts';
import { RANGES } from '@ewanc26/mii';
import RangeSlider from './RangeSlider.svelte';
import StyleGrid from './StyleGrid.svelte';

let mounted: ReturnType<typeof mount>[] = [];
function render<P extends Record<string, unknown>>(component: any, props: P) {
	const target = document.createElement('div');
	document.body.appendChild(target);
	const instance = mount(component, { target, props });
	mounted.push(instance);
	flushSync();
	return target;
}
afterEach(() => {
	mounted.forEach((m) => unmount(m));
	mounted = [];
	document.body.innerHTML = '';
});

describe('StyleGrid', () => {
	const grid = gridFor('eyes', 'wiiu');
	it('shows one page of radios, marks the current one, and reports a pick', () => {
		const onpick = vi.fn();
		const el = render(StyleGrid, { label: 'Eyes style', grid, value: 0x02, onpick });
		const radios = el.querySelectorAll<HTMLButtonElement>('[role=radio]');
		expect(radios).toHaveLength(12);
		expect(el.querySelector('[role=radiogroup]')?.getAttribute('aria-labelledby')).toBeTruthy();
		expect(el.querySelector('[aria-checked=true]')?.textContent?.trim()).toBe('2');
		radios[1].click();
		expect(onpick).toHaveBeenCalledWith(0x04);
	});

	it('uses roving tabindex: only the selected radio is in the tab order', () => {
		const el = render(StyleGrid, { label: 'Eyes style', grid, value: 0x04, onpick: () => {} });
		const tabbable = [...el.querySelectorAll<HTMLButtonElement>('[role=radio]')].filter((b) => b.tabIndex === 0);
		expect(tabbable).toHaveLength(1);
		expect(tabbable[0].textContent?.trim()).toBe('4');
	});

	it('moves focus with the arrow keys', () => {
		const el = render(StyleGrid, { label: 'Eyes style', grid, value: 0x02, onpick: () => {} });
		const radios = el.querySelectorAll<HTMLButtonElement>('[role=radio]');
		radios[0].focus();
		radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(document.activeElement).toBe(radios[1]);
		radios[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
		expect(document.activeElement).toBe(radios[4]);
	});

	it('greys out styles the format cannot store and never picks them', () => {
		const onpick = vi.fn();
		// Start on a page that holds styles above the limit.
		const last = grid.pages[grid.pages.length - 1];
		const el = render(StyleGrid, { label: 'Eyes style', grid, value: last[0].id, disabledAbove: 0x2f, onpick });
		const high = [...el.querySelectorAll<HTMLButtonElement>('[role=radio]')].filter((b) => Number(b.textContent) > 0x2f);
		expect(high.length).toBeGreaterThan(0);
		high.forEach((b) => {
			expect(b.disabled).toBe(true);
			expect(b.getAttribute('aria-label')).toContain('not available');
			b.click();
		});
		expect(onpick).not.toHaveBeenCalled();
	});

	it('explains numeric order for the Wii, where the editor order is not documented', () => {
		const el = render(StyleGrid, { label: 'Eyes style', grid: gridFor('eyes', 'wii'), value: 0, onpick: () => {} });
		expect(el.textContent).toContain('numeric order');
	});

	it('pages through the styles', () => {
		const el = render(StyleGrid, { label: 'Eyes style', grid, value: 0x02, onpick: () => {} });
		el.querySelector<HTMLButtonElement>('[aria-label="Eyes style: next page"]')!.click();
		flushSync();
		expect(el.textContent).toContain('Page 2 of 5');
	});
});

describe('ColourPicker', () => {
	it('offers exactly the valid palette indices and reports a pick', () => {
		const onpick = vi.fn();
		const el = render(ColourPicker, { label: 'Hair colour', value: 1, max: 7, onpick });
		expect(el.querySelectorAll('[role=radio]')).toHaveLength(8);
		el.querySelectorAll<HTMLButtonElement>('[role=radio]')[5].click();
		expect(onpick).toHaveBeenCalledWith(5);
	});

	it('names its swatches', () => {
		const el = render(ColourPicker, { label: 'Hair colour', value: 7, max: 7, swatches: PALETTES['hair.colour'], onpick: () => {} });
		expect(el.querySelector('[aria-checked=true]')?.getAttribute('aria-label')).toBe('Hair colour: Blond');
	});

	it('arrow keys step through the palette and stop at the ends', () => {
		const onpick = vi.fn();
		const el = render(ColourPicker, { label: 'Hair colour', value: 7, max: 7, onpick });
		const last = el.querySelectorAll<HTMLButtonElement>('[role=radio]')[7];
		last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(onpick).not.toHaveBeenCalled();
		last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		expect(onpick).toHaveBeenCalledWith(6);
	});
});

describe('RangeSlider', () => {
	it('uses the true range and reports changes', () => {
		const oninput = vi.fn();
		const el = render(RangeSlider, { label: 'Size', value: 4, min: 0, max: 7, oninput });
		const input = el.querySelector<HTMLInputElement>('input[type=range]')!;
		expect([input.min, input.max, input.value]).toEqual(['0', '7', '4']);
		input.value = '6';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		expect(oninput).toHaveBeenCalledWith(6);
		expect(el.querySelector('label')?.getAttribute('for')).toBe(input.id);
	});

	it('offers a reset to the documented default only when the value differs', () => {
		const oninput = vi.fn();
		const el = render(RangeSlider, { label: 'Size', value: 6, min: 0, max: 8, fallback: 4, oninput });
		el.querySelector<HTMLButtonElement>('button.reset')!.click();
		expect(oninput).toHaveBeenCalledWith(4);
		const same = render(RangeSlider, { label: 'Size', value: 4, min: 0, max: 8, fallback: 4, oninput });
		expect(same.querySelector('button.reset')).toBeNull();
	});

	it('is disabled, dashed and explained when the format lacks the field', () => {
		const el = render(RangeSlider, { label: 'Thickness', value: undefined, min: 0, max: 1, disabled: true, note: 'Not in the Wii format.', oninput: () => {} });
		expect(el.querySelector<HTMLInputElement>('input')!.disabled).toBe(true);
		expect(el.querySelector('output')?.textContent).toBe('—');
		expect(el.textContent).toContain('Not in the Wii format.');
	});
});

describe('MiiSketch', () => {
	const draw = (edit: (mii: ReturnType<typeof defaultMii>) => void, label?: string) => {
		const mii = defaultMii('wiiu');
		edit(mii);
		return render(MiiSketch, { mii, label });
	};

	it('is an image with a name when labelled, and decorative otherwise', () => {
		expect(draw(() => {}, 'Preview of Mii').querySelector('svg')?.getAttribute('role')).toBe('img');
		expect(draw(() => {}).querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
	});

	it('changes the body with height and weight, and raises the figure with height only', () => {
		const at = (height: number, weight: number) => {
			const el = draw((mii) => Object.assign(mii, { height, weight }));
			return [el.querySelector('[data-part=body]')?.innerHTML, el.querySelector('[data-part=figure]')?.getAttribute('transform')];
		};
		const [body, figure] = at(64, 64);
		const [tallBody, tallFigure] = at(127, 64);
		const [wideBody, wideFigure] = at(64, 127);
		expect(tallBody).not.toBe(body);
		expect(tallFigure).not.toBe(figure);
		expect(wideBody).not.toBe(body);
		expect(wideFigure).toBe(figure);
	});

	it('describes every style and colour the formats allow', () => {
		const max = (path: string) => RANGES.wiiu[path].max + 1;
		expect([HAIR_LOOKS, EYE_LOOKS, BROW_LOOKS, MOUTH_LOOKS, NOSE_LOOKS, FACE_LOOKS]).toEqual(
			['hair.style', 'eyes.style', 'eyebrows.style', 'mouth.style', 'nose.style', 'face.shape'].map(max)
		);
		for (const [path, swatches] of Object.entries(PALETTES)) expect(swatches, path).toHaveLength(max(path));
	});

	it('draws optional parts only when the Mii has them', () => {
		for (const [part, edit] of [
			['mole', (m) => (m.mole.enabled = true)],
			['glasses', (m) => (m.glasses.style = 1)],
			['mustache', (m) => (m.facialHair.mustache = 1)]
		] as [string, (m: ReturnType<typeof defaultMii>) => void][]) {
			expect(draw(() => {}).querySelector(`[data-part=${part}]`), part).toBeNull();
			expect(draw(edit).querySelector(`[data-part=${part}]`), part).not.toBeNull();
		}
	});

	it('changes with every field it claims to show', () => {
		const plain = draw(() => {}).innerHTML;
		for (const path of ['face.shape', 'face.skin', 'hair.style', 'hair.colour', 'eyes.scale', 'eyes.rotation', 'eyes.xSpacing', 'eyes.yScale', 'eyebrows.colour', 'eyebrows.rotation', 'nose.style', 'mouth.yPosition', 'favouriteColour', 'height', 'weight']) {
			expect(draw((m) => setPath(m, path, RANGES.wiiu[path].max)).innerHTML, path).not.toBe(plain);
		}
	});
});

describe('MiiHead', () => {
	const none = { offset: 0, uncompressedSize: 0, compressedSize: 0, tag: 0 };
	const empty = { bytes: new Uint8Array(0), textures: Array(317).fill(none), shapes: Array(857).fill(none) };

	it('keeps the whole sketch when the library has nothing to draw', async () => {
		const el = render(MiiHead, { archive: empty, mii: defaultMii('wiiu'), label: 'Preview', sizes: [8] });
		await new Promise((done) => setTimeout(done, 50));
		flushSync();
		expect(el.querySelector('canvas')).toBeNull();
		expect(el.querySelector('[data-part=mouth]')).not.toBeNull();
	});

	it('leaves only the body of the sketch under a real head', () => {
		const el = render(MiiSketch, { mii: defaultMii('wiiu'), headless: true });
		expect(el.querySelectorAll('[data-part=body]')).toHaveLength(1);
		expect(el.querySelectorAll('[data-part=mouth], [data-part=eye], [data-part=hair-back], [data-part=hair-front]')).toHaveLength(0);
	});
});

describe('MiiSketch body', () => {
	it('grows taller with height and wider with weight, and the whole view keeps the feet on the ground', async () => {
		const { bodyOf, liftOf } = await import('./MiiSketch.svelte');
		const at = (height: number, weight: number) => {
			const mii = defaultMii('wiiu');
			mii.height = height;
			mii.weight = weight;
			return mii;
		};
		expect(bodyOf(at(127, 64)).feet).toBeGreaterThan(bodyOf(at(0, 64)).feet);
		expect(bodyOf(at(64, 127)).shoulder).toBeGreaterThan(bodyOf(at(64, 0)).shoulder);
		expect(bodyOf(at(64, 0)).feet).toBe(bodyOf(at(64, 127)).feet);
		for (const mii of [at(0, 0), at(127, 127)]) expect(bodyOf(mii).feet - liftOf(mii, true)).toBeCloseTo(bodyOf(at(64, 64)).feet - liftOf(at(64, 64), true));
	});

	it('draws a whole figure, with arms, legs and shoes, only when asked', () => {
		const whole = render(MiiSketch, { mii: defaultMii('wiiu'), whole: true });
		expect(whole.querySelector('svg')?.getAttribute('viewBox')).not.toBe(render(MiiSketch, { mii: defaultMii('wiiu') }).querySelector('svg')?.getAttribute('viewBox'));
		expect(whole.querySelectorAll('[data-part="body"] ellipse')).toHaveLength(2);
	});
});

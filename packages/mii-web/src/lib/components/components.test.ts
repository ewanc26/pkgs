import { mount, unmount, flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMii } from '../editor/state.ts';
import { gridFor } from '../editor/grids.ts';
import ColourPicker from './ColourPicker.svelte';
import Placeholder from './Placeholder.svelte';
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

describe('Placeholder', () => {
	it('says plainly that it is a sketch, and shows a mole only when enabled', () => {
		const mii = defaultMii('wiiu');
		const el = render(Placeholder, { mii });
		expect(el.querySelector('figcaption')?.textContent).toContain('Placeholder sketch');
		expect(el.querySelector('svg')?.getAttribute('role')).toBe('img');
		const without = el.querySelectorAll('circle').length;
		const withMole = render(Placeholder, { mii: { ...mii, mole: { ...mii.mole, enabled: true } } });
		expect(withMole.querySelectorAll('circle').length).toBe(without + 1);
	});
});

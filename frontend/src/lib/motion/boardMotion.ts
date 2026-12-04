/**
 * The board's motion (ADR 0005): short and purposeful. Each animation answers a question:
 * where did the new tile go (enter), where did the others move (re-layout), which price just
 * moved (number change and tint; plain CSS keyframes in InstrumentTile.svelte, because they run
 * on every tick). With `prefers-reduced-motion`, nothing moves: durations drop to zero; only the
 * brief color tint on a price change remains, because it carries information and involves no
 * movement.
 */
import { cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { TransitionConfig } from 'svelte/transition';

/** Tiles gliding to their new places after an add, a remove or a view switch. */
export const LAYOUT_TRANSITION_MILLISECONDS = 240;
/** How long the layout transition stays enabled after a board change. */
export const LAYOUT_ANIMATION_WINDOW_MILLISECONDS = LAYOUT_TRANSITION_MILLISECONDS + 160;

/** Whether the viewer asked the system for reduced motion (reactive). */
export function isReducedMotionPreferred(): boolean {
	return prefersReducedMotion.current;
}

/**
 * A tile joining the board: it grows in place once the others have started making room, so
 * the eye lands on it.
 */
export function tileEnterTransition(
	_node: Element,
	options: { enabled: boolean }
): TransitionConfig {
	if (!options.enabled || isReducedMotionPreferred()) return { duration: 0 };
	return {
		delay: LAYOUT_TRANSITION_MILLISECONDS * 0.5,
		duration: LAYOUT_TRANSITION_MILLISECONDS,
		easing: cubicOut,
		css: (progress) => `opacity: ${progress}; scale: ${0.9 + 0.1 * progress};`
	};
}

/** A tile leaving: it fades where it stood while its neighbours take the space. */
export function tileExitTransition(
	_node: Element,
	options: { enabled: boolean }
): TransitionConfig {
	if (!options.enabled || isReducedMotionPreferred()) return { duration: 0 };
	return {
		duration: LAYOUT_TRANSITION_MILLISECONDS * 0.7,
		easing: cubicOut,
		css: (progress) => `opacity: ${progress};`
	};
}

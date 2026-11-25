/**
 * Fábrica widget plugin, node half: the widget is pure browser UI over the
 * host Fábrica IA status route, so this half has no host-side contribution. The
 * browser half ships via exports["./client"], discovered through the
 * package.json dsh.client declaration.
 */

/** No host-side registration; kept for the client-plugin entry contract. */
export function apply(): void {}

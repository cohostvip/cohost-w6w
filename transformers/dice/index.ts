import type { AppDefinition } from "@w6w/types";
import diceToCohost from "./actions/dice-to-cohost.ts";

/**
 * The DICE ⇄ Cohost transformer app.
 *
 * A pure, offline transformer: no auth and no network egress (`w6w.network.allow` is empty).
 * A workflow reads orders with the DICE app (`io.w6w.dice`), converts them here, and writes
 * them with the Cohost app's Upsert Order.
 *
 * Orders first; events and ticket types follow.
 */
export default {
  actions: [diceToCohost],
} satisfies AppDefinition;

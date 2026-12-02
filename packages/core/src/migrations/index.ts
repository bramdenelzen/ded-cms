/**
 * Content migrations: how developers rename or reshape components and code collection fields
 * without losing content that marketers already stored.
 *
 * Each migration is its own file in the app's `migrations/` folder, made with
 * `pnpm ded-cms migration:new <name>`. The file name is its permanent id and its timestamp
 * prefix sets the order. `ded-cms migrate` runs every pending migration in the build, in one
 * transaction: if one fails, nothing changes and the build fails.
 *
 * ```ts
 * // migrations/20261202-221530-cta-to-button.ts
 * import { defineMigration } from "@bramdenelzen/ded-cms/migrations";
 *
 * export default defineMigration({
 *   description: "Rename cta to button",
 *   up(m) {
 *     m.renameComponent("cta", "button");
 *     m.renameProp("button", "title", "label");
 *   },
 *   down(m) {
 *     m.renameProp("button", "label", "title");
 *     m.renameComponent("button", "cta");
 *   },
 * });
 * ```
 *
 * This module has no server code, so it is safe to import from `cms.config.ts`.
 */
import type { Node } from "../shared/config";

export type Props = Record<string, unknown>;
export type EntryData = Record<string, unknown>;

/** One step of a migration. Built by the methods of `MigrationBuilder`, applied in order. */
export type MigrationOp =
  | { kind: "renameComponent"; from: string; to: string }
  | { kind: "renameProp"; component: string; from: string; to: string; keepOld: boolean }
  | { kind: "removeProp"; component: string; prop: string }
  | { kind: "renameSlot"; component: string; from: string; to: string }
  | { kind: "transformProps"; component: string; fn: (props: Props, node: Readonly<Node>) => Props }
  | { kind: "transformNodes"; fn: (node: Node) => Node | null | undefined }
  | { kind: "renameField"; collection: string; from: string; to: string }
  | { kind: "removeField"; collection: string; key: string }
  | { kind: "transformEntries"; collection: string; fn: (data: EntryData) => EntryData };

/**
 * What a migration can do. Component steps change every page, template and the site layout, in
 * both the draft and the published version, at any depth. Collection steps change every entry
 * (draft and published data) of a collection defined in code.
 */
export interface MigrationBuilder {
  /** Rename a component. Every placed instance keeps its props, slots and position. */
  renameComponent(from: string, to: string): void;
  /**
   * Rename a prop (a field key) of a component. An existing value under `to` is replaced.
   * `keepOld: true` copies instead, so code from before the deploy still finds the old key; remove it
   * in a later migration with `removeProp`.
   */
  renameProp(component: string, from: string, to: string, opts?: { keepOld?: boolean }): void;
  /** Delete a prop's stored value from every instance of a component. */
  removeProp(component: string, prop: string): void;
  /** Rename a slot. Components already in a slot named `to` stay first. */
  renameSlot(component: string, from: string, to: string): void;
  /**
   * Change the props of every instance of a component. Gets a copy of the stored props (they may
   * be incomplete or from an older shape: check what you read) and returns the new props.
   */
  transformProps(component: string, fn: (props: Props, node: Readonly<Node>) => Props): void;
  /**
   * The general form: called for every node of every tree, parents before children. Return the
   * (changed) node, or `null` to remove it with everything in its slots. Not called for the site
   * layout's built-in page content block.
   */
  transformNodes(fn: (node: Node) => Node | null | undefined): void;
  /**
   * Rename a field of a collection defined in code, in every entry. Encrypted values are
   * re-encrypted under the new key. Rename the field in `cms.config.ts` in the same deploy.
   */
  renameField(collection: string, from: string, to: string): void;
  /** Delete a field's stored value from every entry of a code collection. */
  removeField(collection: string, key: string): void;
  /**
   * Change the data of every entry of a code collection. Gets a copy with encrypted values
   * decrypted, and returns the new data; keys that were encrypted are encrypted again.
   */
  transformEntries(collection: string, fn: (data: EntryData) => EntryData): void;
}

export interface MigrationDefinition {
  /** One line on what it does, shown by `ded-cms migrate`. */
  description?: string;
  up(m: MigrationBuilder): void;
  /** The exact reverse of `up`, for `ded-cms migrate:down`. Optional. */
  down?(m: MigrationBuilder): void;
}

export interface Migration extends MigrationDefinition {
  readonly __dedMigration: true;
}

/** Every migration of an app by id (file name without `.ts`). `migrations/index.ts` exports this. */
export type MigrationMap = Record<string, Migration>;

/** Define a content migration. Default-export it from its own file in `migrations/`. */
export function defineMigration(def: MigrationDefinition): Migration {
  if (typeof def?.up !== "function") throw new Error("ded-cms: a migration needs an up(m) function");
  return { ...def, __dedMigration: true };
}

export function isMigration(v: unknown): v is Migration {
  return !!v && typeof v === "object" && (v as Migration).__dedMigration === true && typeof (v as Migration).up === "function";
}

const NAME = /^[a-z][a-z0-9-]*$/;
const KEY = /^[A-Za-z_$][A-Za-z0-9_$-]*$/;

function check(value: string, what: string, re: RegExp) {
  if (typeof value !== "string" || !re.test(value)) throw new Error(`ded-cms migration: invalid ${what} "${value}"`);
}

/** Run `up` or `down` and return the steps it describes. Nothing touches the database here. */
export function collectOps(fn: (m: MigrationBuilder) => void): MigrationOp[] {
  const ops: MigrationOp[] = [];
  const m: MigrationBuilder = {
    renameComponent(from, to) {
      check(from, "component name", NAME);
      check(to, "component name", NAME);
      ops.push({ kind: "renameComponent", from, to });
    },
    renameProp(component, from, to, opts) {
      check(component, "component name", NAME);
      check(from, "prop", KEY);
      check(to, "prop", KEY);
      ops.push({ kind: "renameProp", component, from, to, keepOld: !!opts?.keepOld });
    },
    removeProp(component, prop) {
      check(component, "component name", NAME);
      check(prop, "prop", KEY);
      ops.push({ kind: "removeProp", component, prop });
    },
    renameSlot(component, from, to) {
      check(component, "component name", NAME);
      check(from, "slot", KEY);
      check(to, "slot", KEY);
      ops.push({ kind: "renameSlot", component, from, to });
    },
    transformProps(component, fn) {
      check(component, "component name", NAME);
      if (typeof fn !== "function") throw new Error("ded-cms migration: transformProps needs a function");
      ops.push({ kind: "transformProps", component, fn });
    },
    transformNodes(fn) {
      if (typeof fn !== "function") throw new Error("ded-cms migration: transformNodes needs a function");
      ops.push({ kind: "transformNodes", fn });
    },
    renameField(collection, from, to) {
      check(collection, "collection slug", NAME);
      check(from, "field key", KEY);
      check(to, "field key", KEY);
      ops.push({ kind: "renameField", collection, from, to });
    },
    removeField(collection, key) {
      check(collection, "collection slug", NAME);
      check(key, "field key", KEY);
      ops.push({ kind: "removeField", collection, key });
    },
    transformEntries(collection, fn) {
      check(collection, "collection slug", NAME);
      if (typeof fn !== "function") throw new Error("ded-cms migration: transformEntries needs a function");
      ops.push({ kind: "transformEntries", collection, fn });
    },
  };
  fn(m);
  return ops;
}

export { applyTreeOps, isTreeOp, isEntryOp } from "./tree-ops";

// Where household details are read and written. Tiny and import-free on
// purpose, so public pages that only need a helper from life-lib.js don't load
// the vault.
//
// - No private lock set up: this is plain localStorage, as before.
// - Lock set up and unlocked in this tab: an in-memory copy that the vault
//   encrypts into IndexedDB (vault-core.js).
// - Lock set up but locked, or not opened yet in this tab: every read and write
//   throws VaultLocked. Nothing falls back to plaintext.

export const VAULT_MARKER = "vault"; // localStorage: the vault id, nothing personal
export const SCHEMA_KEY = "vaultSchema"; // localStorage: storage schema barrier

// Every key the household workspace (For My Life and its Family feed) keeps.
// Inside the vault these live only in the encrypted payload.
export const PRIVATE_KEYS = Object.freeze([
  "household",
  "lifeSeen",
  "lifeHidden",
  "lifeActions",
  "lifeWatch",
  "lifeDates",
  "lifeBills",
  "lifeHistory",
  "lifeShare",
  "lifeVoiceLang",
  "lifeIntroDone",
  "familyWatch",
  "familySeen",
  "familyHidden",
  "familySaved",
  "healthConditions",
  "healthSeen",
]);

export class VaultLocked extends Error {
  constructor(message = "Your household details are locked.") {
    super(message);
    this.name = "VaultLocked";
  }
}

let bound = null;
// vault-core.js binds its storage here once the vault is open in this tab.
export function bindVault(storage) {
  bound = storage;
}
export const isBound = () => !!bound;

export function vaultMarked(local = globalThis.localStorage) {
  try {
    return local?.getItem(VAULT_MARKER) != null;
  } catch {
    return false;
  }
}

function backend() {
  if (bound) return bound;
  if (vaultMarked()) throw new VaultLocked();
  return globalThis.localStorage;
}

export const privateStorage = {
  getItem: (k) => backend().getItem(k),
  setItem: (k, v) => backend().setItem(k, v),
  removeItem: (k) => backend().removeItem(k),
};

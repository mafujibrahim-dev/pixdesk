import "server-only";
import { messages } from "@/lib/i18n";
import { serverEnv } from "@/lib/server-env";
import { parseVaultKey, type VaultKey } from "@/lib/vault-crypto";
import { UserError } from "./core";

/**
 * VAULT_KEY and, during a rotation, the previous key. They encrypt vault secrets, webhook
 * signing secrets and authenticator keys, and sign the session cookie.
 */
export function vaultKeys(): VaultKey[] {
  if (!serverEnv.VAULT_KEY) throw new UserError(messages.vault.noKey);
  const keys = [parseVaultKey(serverEnv.VAULT_KEY, serverEnv.VAULT_KEY_VERSION)];
  if (serverEnv.VAULT_KEY_OLD && serverEnv.VAULT_KEY_OLD_VERSION) {
    keys.push(parseVaultKey(serverEnv.VAULT_KEY_OLD, serverEnv.VAULT_KEY_OLD_VERSION));
  }
  return keys;
}

export const vaultReady = () => Boolean(serverEnv.VAULT_KEY);

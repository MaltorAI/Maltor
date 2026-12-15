import { safeStorage } from "electron";

export interface SafeStorageAdapter {
  isAsyncEncryptionAvailable: () => Promise<boolean>;
  encryptStringAsync: (plaintext: string) => Promise<Buffer>;
  decryptStringAsync: (
    encrypted: Buffer
  ) => Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export interface SecretStore {
  isAvailable: () => Promise<boolean>;
  encrypt: (plaintext: string) => Promise<string>;
  decrypt: (encoded: string) => Promise<string>;
}

const defaultAdapter: SafeStorageAdapter = {
  isAsyncEncryptionAvailable: async () =>
    await safeStorage.isAsyncEncryptionAvailable(),
  encryptStringAsync: async (plaintext) =>
    await safeStorage.encryptStringAsync(plaintext),
  decryptStringAsync: async (encrypted) =>
    await safeStorage.decryptStringAsync(encrypted),
};

export const createSecretStore = (
  adapter: SafeStorageAdapter = defaultAdapter
): SecretStore => ({
  isAvailable: async () => await adapter.isAsyncEncryptionAvailable(),
  encrypt: async (plaintext) => {
    const available = await adapter.isAsyncEncryptionAvailable();
    if (!available) {
      throw new Error("OS keychain encryption is not available");
    }
    const encrypted = await adapter.encryptStringAsync(plaintext);
    return encrypted.toString("base64");
  },
  decrypt: async (encoded) => {
    const available = await adapter.isAsyncEncryptionAvailable();
    if (!available) {
      throw new Error("OS keychain encryption is not available");
    }
    const decrypted = await adapter.decryptStringAsync(
      Buffer.from(encoded, "base64")
    );
    return decrypted.result;
  },
});

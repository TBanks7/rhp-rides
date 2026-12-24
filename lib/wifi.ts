/**
 * This computer's own address on the Wi-Fi, for trying the app on a real phone.
 * Used only in development. next.config.ts loads this file, so keep it plain.
 */
import { networkInterfaces } from "node:os";

export const wifiAddresses = (): string[] =>
  Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === "IPv4" && !address.internal)
    .map((address) => address.address);

/** On a phone, "localhost" means the phone itself, so links need the real address. */
export const phoneFriendlyHost = (host: string, wifiAddress: string | undefined): string =>
  wifiAddress ? host.replace(/^(localhost|127\.0\.0\.1)(?=:|$)/, wifiAddress) : host;

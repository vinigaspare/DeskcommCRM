import { describe, expect, it } from "vitest";
import { pareceCelular } from "./parece-celular";

const cab = (c: Record<string, string>) => ({ get: (n: string) => c[n] ?? null });
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const TABLET_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

describe("pareceCelular", () => {
  it("acredita na dica do navegador quando ela existe", () => {
    expect(pareceCelular(cab({ "sec-ch-ua-mobile": "?1", "user-agent": MAC }))).toBe(true);
    expect(pareceCelular(cab({ "sec-ch-ua-mobile": "?0", "user-agent": ANDROID }))).toBe(false);
  });
  it("sem a dica, lê o User-Agent", () => {
    expect(pareceCelular(cab({ "user-agent": IPHONE }))).toBe(true);
    expect(pareceCelular(cab({ "user-agent": ANDROID }))).toBe(true);
  });
  it("tablet e computador não são celular", () => {
    expect(pareceCelular(cab({ "user-agent": IPAD }))).toBe(false);
    expect(pareceCelular(cab({ "user-agent": TABLET_ANDROID }))).toBe(false);
    expect(pareceCelular(cab({ "user-agent": MAC }))).toBe(false);
  });
  it("sem cabeçalho nenhum, não é celular", () => {
    expect(pareceCelular(cab({}))).toBe(false);
  });
});

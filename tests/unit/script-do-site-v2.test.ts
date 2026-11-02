// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInContext } from "node:vm";
import { CookieJar, JSDOM } from "jsdom";
import { afterEach, describe, expect, it } from "vitest";

const source = readFileSync("public/rastreio/v2.js", "utf8");
const windows: JSDOM[] = [];
interface ApiDoRastreio {
  consentir: (aceito: boolean) => void;
  toques: () => unknown;
  eventoDoLead: () => string;
  ultimoEventoDoLead: () => string;
}
const WHATSAPP = `<a id="target" href="https://wa.me/5511999999999?text=original">WhatsApp</a>`;

function site({
  url = "https://www.loja.com.br/",
  attrs = 'data-google-whatsapp="5511999999999" data-meta-whatsapp="5511999999999"',
  body = WHATSAPP,
  jar = new CookieJar(),
  referrer,
  antes,
}: {
  url?: string;
  attrs?: string;
  body?: string;
  jar?: CookieJar;
  referrer?: string;
  antes?: string;
} = {}) {
  const dom = new JSDOM(
    `${body}<script src="https://crm.example/rastreio/v2.js" data-org="loja" ${attrs}></script>`,
    { url, cookieJar: jar, runScripts: "outside-only", referrer },
  );
  windows.push(dom);
  const { window } = dom;
  Object.defineProperty(window.document, "currentScript", {
    value: window.document.querySelector("script"),
  });
  if (antes) runInContext(antes, dom.getInternalVMContext());
  runInContext(source, dom.getInternalVMContext());
  const api = (window as unknown as { NautilusRastreio: ApiDoRastreio }).NautilusRastreio;
  const $ = <T extends Element = HTMLInputElement>(sel: string) =>
    window.document.querySelector(sel) as unknown as T;
  return { dom, window, jar, api, $ };
}
function cookieDoRastreio(jar: CookieJar, url = "https://www.loja.com.br/") {
  return jar.getCookiesSync(url).find((c) => c.key === "_nautilus_rastreio");
}
function decodificar(valor: string) {
  return JSON.parse(Buffer.from(valor, "base64url").toString("utf8"));
}
afterEach(() => {
  windows.splice(0).forEach((dom) => dom.window.close());
});

describe("script v2: toques", () => {
  it("grava o primeiro toque em cookie do domínio, por 90 dias, e no navegador", () => {
    const { jar, window, $ } = site({ url: "https://www.loja.com.br/oferta?gclid=abc&utm_source=google&utm_campaign=natal&email=privado" });
    const cookie = cookieDoRastreio(jar)!;
    expect(cookie.domain).toBe("loja.com.br");
    expect(cookie.maxAge).toBe(90 * 86400);
    const toques = decodificar(cookie.value);
    expect(toques.primeiro).toEqual(toques.ultimo);
    expect(toques.ultimo).toMatchObject({
      gclid: "abc",
      utm_source: "google",
      utm_campaign: "natal",
      pagina_de_entrada: "https://www.loja.com.br/oferta",
    });
    expect(JSON.stringify(toques)).not.toContain("privado");
    expect(window.localStorage.getItem("nautilus:rastreio:v2")).toContain("natal");
    // O link do WhatsApp continua indo para a captura do Google, como no v1.
    expect($<HTMLAnchorElement>("#target").href).toBe(
      "https://crm.example/api/v1/anuncios/google/loja?utm_source=google&utm_campaign=natal&gclid=abc",
    );
  });

  it("guarda primeiro e último toque entre visitas, e o fbclid vira fbc", () => {
    const jar = new CookieJar();
    site({ jar, url: "https://www.loja.com.br/?gclid=primeiro&utm_source=google" });
    site({ jar, url: "https://loja.com.br/blog" }); // visita direta não muda nada
    const antes = Date.now();
    site({ jar, url: "https://www.loja.com.br/?fbclid=IwAR123&utm_source=facebook" });
    const toques = decodificar(cookieDoRastreio(jar)!.value);
    expect(toques.primeiro).toMatchObject({ gclid: "primeiro", utm_source: "google" });
    expect(toques.ultimo.gclid).toBeUndefined();
    expect(toques.ultimo.fbclid).toBe("IwAR123");
    const [, , ts, clique] = toques.ultimo.fbc.split(".");
    expect(clique).toBe("IwAR123");
    expect(Number(ts)).toBeGreaterThanOrEqual(antes);
  });

  it("visita vinda de outro site vira toque com o site de origem; o próprio site não", () => {
    const jar = new CookieJar();
    site({ jar, url: "https://www.loja.com.br/?utm_source=google", referrer: "https://www.google.com/" });
    site({ jar, url: "https://www.loja.com.br/produto", referrer: "https://loja.com.br/" });
    let toques = decodificar(cookieDoRastreio(jar)!.value);
    expect(toques.ultimo).toMatchObject({ utm_source: "google", site_de_origem: "google.com" });
    site({ jar, url: "https://www.loja.com.br/", referrer: "https://www.instagram.com/" });
    toques = decodificar(cookieDoRastreio(jar)!.value);
    expect(toques.ultimo.site_de_origem).toBe("instagram.com");
    expect(toques.ultimo.utm_source).toBeUndefined();
    expect(toques.primeiro.utm_source).toBe("google");
  });

  it("cookie corrompido cai para a cópia do navegador; os dois corrompidos começam do zero", () => {
    const guardado = JSON.stringify({ v: 2, ultimo: { utm_campaign: "guardada" } });
    const jar = new CookieJar();
    jar.setCookieSync("_nautilus_rastreio=lixo; Path=/", "https://www.loja.com.br/");
    const { api } = site({
      jar,
      antes: `localStorage.setItem("nautilus:rastreio:v2", ${JSON.stringify(guardado)})`,
    });
    const toques = api.toques() as { primeiro: { utm_campaign: string }; ultimo: { utm_campaign: string } };
    expect(toques.ultimo.utm_campaign).toBe("guardada");
    expect(toques.primeiro.utm_campaign).toBe("guardada");
    const zerado = site({ jar: new CookieJar(), antes: `localStorage.setItem("nautilus:rastreio:v2", "{")` });
    expect((zerado.api.toques() as { ultimo: Record<string, string> }).ultimo).toMatchObject({
      pagina_de_entrada: "https://www.loja.com.br/",
    });
  });
});

describe("script v2: formulários", () => {
  const FORM = `
    <form id="elementor"><input type="hidden" name="form_fields[utm_source]" id="form-field-utm_source">
      <input type="hidden" name="form_fields[gclid]"><input type="hidden" name="form_fields[event_id]">
      <input type="hidden" name="form_fields[fbp]"><input type="hidden" name="form_fields[fbc]">
      <input type="text" name="utm_campaign" id="visivel"></form>
    <form id="rd"><input type="hidden" name="cf_utm_campaign"><input type="hidden" name="nautilus_toques"></form>
    <form id="crm" action="https://crm.example/api/v1/webhooks/in/token123"><input name="nome"></form>
    <iframe id="respondi" src="https://form.respondi.app/AbC123"></iframe>`;

  it("preenche Elementor, RD e campo comum, sem tocar em campo visível", () => {
    const jar = new CookieJar();
    jar.setCookieSync("_fbp=fb.1.1730000000000.123456789", "https://www.loja.com.br/");
    jar.setCookieSync("_fbc=fb.1.1730000000000.IwARpixel", "https://www.loja.com.br/");
    const { $, api } = site({ jar, body: FORM, url: "https://www.loja.com.br/?gclid=g1&utm_source=google&utm_campaign=natal" });
    expect($('[name="form_fields[utm_source]"]').value).toBe("google");
    expect($('[name="form_fields[gclid]"]').value).toBe("g1");
    expect($('[name="form_fields[fbp]"]').value).toBe("fb.1.1730000000000.123456789");
    expect($('[name="form_fields[fbc]"]').value).toBe("fb.1.1730000000000.IwARpixel");
    expect($('[name="form_fields[event_id]"]').value).toBe(api.eventoDoLead());
    expect($("#visivel").value).toBe("");
    expect($('[name="cf_utm_campaign"]').value).toBe("natal");
    expect(JSON.parse($('[name="nautilus_toques"]').value).ultimo.gclid).toBe("g1");
    const respondi = new URL($<HTMLIFrameElement>("#respondi").src);
    expect(respondi.searchParams.get("gclid")).toBe("g1");
    expect(respondi.searchParams.get("event_id")).toBe(api.eventoDoLead());
    expect(respondi.searchParams.has("nautilus_toques")).toBe(false);
  });

  it("não sobrescreve valor que o site pôs no campo", () => {
    const { $ } = site({
      body: `<form><input type="hidden" name="utm_source" value="do-site"></form>`,
      url: "https://www.loja.com.br/?utm_source=google",
    });
    expect($('[name="utm_source"]').value).toBe("do-site");
  });

  it("no envio, o formulário do CRM ganha os campos, e o event_id vira o último do lead", async () => {
    const { $, api, window } = site({ body: FORM, url: "https://www.loja.com.br/?gclid=g1" });
    const enviado = api.eventoDoLead();
    let avisado: unknown = null;
    window.addEventListener("nautilus:lead", (e) => (avisado = (e as CustomEvent).detail));
    const form = $<HTMLFormElement>("#crm");
    form.addEventListener("submit", (e) => e.preventDefault());
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    expect($('#crm [name="event_id"]').value).toBe(enviado);
    expect($('#crm [name="gclid"]').value).toBe("g1");
    expect($('#crm [name="pagina_de_entrada"]').value).toBe("https://www.loja.com.br/");
    expect(api.ultimoEventoDoLead()).toBe(enviado);
    expect(api.eventoDoLead()).not.toBe(enviado);
    expect(window.sessionStorage.getItem("nautilus:rastreio:lead")).toBe(enviado);
    await new Promise((r) => setTimeout(r, 0));
    expect(avisado).toEqual({ event_id: enviado });
  });

  it("site sem número de WhatsApp configurado ainda preenche formulário", () => {
    const { $ } = site({ attrs: "", body: FORM, url: "https://www.loja.com.br/?utm_source=x" });
    expect($('[name="form_fields[utm_source]"]').value).toBe("x");
  });

  it("campo que aparece depois (popup) também é preenchido", async () => {
    const { window, $ } = site({ body: "<div id='popup'></div>", url: "https://www.loja.com.br/?utm_source=x" });
    $<HTMLDivElement>("#popup").innerHTML = `<form><input type="hidden" name="utm_source"></form>`;
    await new Promise((r) => setTimeout(r, 0));
    expect(window.document.querySelector<HTMLInputElement>('[name="utm_source"]')!.value).toBe("x");
  });
});

describe("script v2: consentimento (P6)", () => {
  const FORM = `<form><input type="hidden" name="gclid"><input type="hidden" name="utm_source">
    <input type="hidden" name="fbp"><input type="hidden" name="consentimento_marketing">
    <input type="hidden" name="nautilus_toques"></form>${WHATSAPP}`;
  const NEGADO = `window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{ad_storage:'denied'});`;

  it("modo de consentimento do Google negado: nada gravado e nenhum identificador sai", () => {
    const jar = new CookieJar();
    jar.setCookieSync("_fbp=fb.1.1730000000000.123", "https://www.loja.com.br/");
    const { $, window, api } = site({ jar, body: FORM, antes: NEGADO, url: "https://www.loja.com.br/?gclid=g1&utm_source=google" });
    expect(cookieDoRastreio(jar)).toBeUndefined();
    expect(window.localStorage.getItem("nautilus:rastreio:v2")).toBeNull();
    expect($('[name="gclid"]').value).toBe("");
    expect($('[name="fbp"]').value).toBe("");
    expect($('[name="nautilus_toques"]').value).toBe("");
    expect($('[name="utm_source"]').value).toBe("google");
    expect($('[name="consentimento_marketing"]').value).toBe("nao");
    expect(api.toques()).toBeNull();
    // Só as UTMs vão para o link, sem o clique.
    expect($<HTMLAnchorElement>("#target").href).toBe(
      "https://crm.example/api/v1/anuncios/meta/loja?utm_source=google",
    );
  });

  it("aceite depois (consent update ou NautilusRastreio.consentir) passa a gravar", () => {
    const jar = new CookieJar();
    const { $, api, window } = site({ jar, body: FORM, antes: NEGADO, url: "https://www.loja.com.br/?gclid=g1" });
    api.consentir(true);
    expect(decodificar(cookieDoRastreio(jar)!.value).ultimo.gclid).toBe("g1");
    expect($('[name="gclid"]').value).toBe("g1");
    expect($('[name="consentimento_marketing"]').value).toBe("sim");
    api.consentir(false);
    expect(cookieDoRastreio(jar)).toBeUndefined();
    expect(window.localStorage.getItem("nautilus:rastreio:v2")).toBeNull();
    expect($('[name="gclid"]').value).toBe("");
  });

  it("recusa apaga o que estava guardado de uma visita anterior", () => {
    const jar = new CookieJar();
    site({ jar, url: "https://www.loja.com.br/?gclid=antigo" });
    expect(cookieDoRastreio(jar)).toBeDefined();
    site({ jar, antes: NEGADO });
    expect(cookieDoRastreio(jar)).toBeUndefined();
  });

  it('data-consentimento="exigir" sem aceite não grava; "livre" grava sem perguntar', () => {
    const exigir = site({ attrs: 'data-consentimento="exigir"', url: "https://www.loja.com.br/?gclid=g1" });
    expect(cookieDoRastreio(exigir.jar)).toBeUndefined();
    const livre = site({ attrs: 'data-consentimento="livre"', antes: NEGADO, url: "https://www.loja.com.br/?gclid=g1" });
    expect(cookieDoRastreio(livre.jar)).toBeDefined();
  });

  it("sem sinal nenhum do site (modo auto), grava e não declara consentimento", () => {
    const { $, jar } = site({ body: FORM, url: "https://www.loja.com.br/?gclid=g1" });
    expect(cookieDoRastreio(jar)).toBeDefined();
    expect($('[name="consentimento_marketing"]').value).toBe("");
  });
});

describe("script v2: compatível com o v1", () => {
  it("link nomeado e data-storage=none continuam valendo", () => {
    const id = "11223344-1111-4111-8111-112233445566";
    const { $, jar } = site({
      attrs: `data-link-id="${id}" data-whatsapp="5511999999999" data-storage="none"`,
      url: "https://www.loja.com.br/?gbraid=abc&utm_campaign=teste",
    });
    expect($<HTMLAnchorElement>("#target").href).toBe(
      `https://crm.example/api/v1/rastreio/${id}?utm_campaign=teste&gbraid=abc`,
    );
    expect(cookieDoRastreio(jar)).toBeUndefined();
  });

  it("macro não resolvida na URL não vira identificador", () => {
    const { $ } = site({ url: "https://www.loja.com.br/?gclid=%7Bgclid%7D" });
    expect($<HTMLAnchorElement>("#target").href).toBe("https://wa.me/5511999999999?text=original");
  });
});

/**
 * Rastreio de origem v2 (Nautilus). Sem dependências ou credenciais.
 *
 * O que muda do v1, que só lembrava a aba aberta e só trocava o link do WhatsApp:
 * - primeiro e último toque num cookie próprio do domínio (90 dias), com cópia no
 *   navegador (localStorage), sobrevivendo a fechar a aba e a trocar de página;
 * - todos os identificadores: UTMs, gclid, gbraid, wbraid, fbclid (vira fbc),
 *   _fbc, _fbp, ttclid, _ttp, msclkid, li_fat_id, página de entrada e site de origem;
 * - preenche os campos ocultos dos formulários (Elementor, RD Station, Respondi e
 *   formulário comum) e cria o event_id do lead, para pixel e servidor contarem
 *   o mesmo lead uma vez só;
 * - respeita o consentimento (P6): sem aceite de marketing, nada é gravado e
 *   nenhum identificador de anúncio sai da página, só as UTMs.
 *
 * Os atributos do v1 continuam valendo (data-org, data-link-id, data-whatsapp,
 * data-google-whatsapp, data-meta-whatsapp, data-storage). Novos:
 * - data-consentimento="auto" (padrão): segue o modo de consentimento do Google
 *   (dataLayer) ou `NautilusRastreio.consentir()`; sem nenhum dos dois, grava;
 * - data-consentimento="exigir": só grava depois de um aceite explícito;
 * - data-consentimento="livre": grava sempre (o site cuida do consentimento antes
 *   de carregar o script);
 * - data-dominio: domínio do cookie, quando a detecção automática não serve.
 */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script) return;
  var org = script.getAttribute("data-org") || "";
  var linkId = script.getAttribute("data-link-id") || "";
  if (linkId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(linkId))
    return;
  if (!linkId && !/^[a-zA-Z0-9_-]{1,100}$/.test(org)) return;
  var base;
  try {
    base = new URL(script.src);
    if (!/^https?:$/.test(base.protocol)) return;
  } catch {
    return;
  }
  function phone(value) {
    var digits = (value || "").replace(/\D/g, "");
    return /^[1-9][0-9]{7,14}$/.test(digits) ? digits : "";
  }
  var google = phone(script.getAttribute("data-google-whatsapp"));
  var meta = phone(script.getAttribute("data-meta-whatsapp"));
  var namedPhone = phone(script.getAttribute("data-whatsapp"));
  var installed = window.__rastreioCaptureV2 || (window.__rastreioCaptureV2 = {});
  var installKey = base.origin + ":" + (linkId || org);
  if (installed[installKey]) return;
  installed[installKey] = true;

  var COOKIE = "_nautilus_rastreio";
  var LOCAL = "nautilus:rastreio:v2";
  var LEAD = "nautilus:rastreio:lead";
  var DIAS = 90;
  var persistir = script.getAttribute("data-storage") !== "none";
  var modo = script.getAttribute("data-consentimento") || "auto";
  var UTMS = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "utm_adset",
    "utm_ad",
    "utm_placement",
  ];
  var CLIQUES = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid", "li_fat_id"];
  var GOOGLE = ["gclid", "gbraid", "wbraid"];
  // O que identifica a pessoa numa plataforma. Sem consentimento, nada disto sai.
  var IDENTIFICADORES = CLIQUES.concat(["fbc", "fbp", "ttp"]);
  var CONTEXTO = ["pagina_de_entrada", "site_de_origem"];
  var CAMPOS = UTMS.concat(IDENTIFICADORES, CONTEXTO, [
    "event_id",
    "consentimento_marketing",
    "nautilus_toques",
  ]);

  function utm(value) {
    return typeof value === "string" && value.trim() && !/[{}<>]/.test(value)
      ? value.trim().slice(0, 200)
      : "";
  }
  function clique(value) {
    return typeof value === "string" && /^[A-Za-z0-9._~-]{1,512}$/.test(value.trim())
      ? value.trim()
      : "";
  }
  function fbcValido(value) {
    return typeof value === "string" && /^fb\.\d\.\d{10,13}\.[A-Za-z0-9._~-]{1,512}$/.test(value)
      ? value
      : "";
  }
  /** Um toque limpo: só as chaves conhecidas, nunca um parâmetro qualquer da URL. */
  function limpar(input) {
    var out = {};
    if (!input || typeof input !== "object") return out;
    UTMS.forEach(function (name) {
      var value = utm(input[name]);
      if (value) out[name] = value;
    });
    CLIQUES.forEach(function (name) {
      var value = clique(input[name]);
      if (value) out[name] = value;
    });
    var fbc = fbcValido(input.fbc);
    if (fbc) out.fbc = fbc;
    if (typeof input.pagina_de_entrada === "string" && /^https?:\/\//.test(input.pagina_de_entrada))
      out.pagina_de_entrada = input.pagina_de_entrada.slice(0, 300);
    if (
      typeof input.site_de_origem === "string" &&
      /^[a-z0-9.-]{1,253}$/i.test(input.site_de_origem)
    )
      out.site_de_origem = input.site_de_origem.toLowerCase();
    if (typeof input.em === "string" && !isNaN(Date.parse(input.em))) out.em = input.em;
    return out;
  }
  function limparToques(input) {
    if (!input || typeof input !== "object" || !input.ultimo) return null;
    var ultimo = limpar(input.ultimo);
    var primeiro = input.primeiro ? limpar(input.primeiro) : ultimo;
    return { v: 2, primeiro: primeiro, ultimo: ultimo };
  }

  function lerCookie(name) {
    var parts = ("; " + document.cookie).split("; " + name + "=");
    return parts.length > 1 ? parts.pop().split(";").shift() : "";
  }
  function codificar(value) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(value))))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }
  function decodificar(text) {
    try {
      var b64 = text.replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(b64))));
    } catch {
      return null;
    }
  }
  var dominio = null;
  /** O domínio mais curto que aceita o cookie (site.com.br, nunca com.br). */
  function dominioDoCookie() {
    if (dominio !== null) return dominio;
    dominio = script.getAttribute("data-dominio") || "";
    var host = location.hostname;
    if (dominio || !host || /^[\d.]+$/.test(host) || host.indexOf(".") < 0) return dominio;
    var labels = host.split(".");
    for (var i = 2; i <= labels.length; i++) {
      var candidato = labels.slice(-i).join(".");
      try {
        document.cookie = COOKIE + "_t=1; Path=/; Domain=" + candidato + "; SameSite=Lax";
        if (lerCookie(COOKIE + "_t")) {
          document.cookie =
            COOKIE + "_t=; Path=/; Domain=" + candidato + "; Max-Age=0; SameSite=Lax";
          dominio = candidato;
          break;
        }
      } catch {
        break;
      }
    }
    return dominio;
  }
  function escreverCookie(value, maxAge) {
    var d = dominioDoCookie();
    document.cookie =
      COOKIE +
      "=" +
      value +
      "; Path=/; Max-Age=" +
      maxAge +
      "; SameSite=Lax" +
      (location.protocol === "https:" ? "; Secure" : "") +
      (d ? "; Domain=" + d : "");
  }

  function lerGuardado() {
    if (!persistir) return null;
    var doCookie = null;
    try {
      var bruto = lerCookie(COOKIE);
      if (bruto) doCookie = limparToques(decodificar(bruto));
    } catch {
      /* Cookie bloqueado: tenta o navegador. */
    }
    if (doCookie) return doCookie;
    try {
      return limparToques(JSON.parse(localStorage.getItem(LOCAL) || "null"));
    } catch {
      return null;
    }
  }
  function guardar(value) {
    if (!persistir) return;
    try {
      localStorage.setItem(LOCAL, JSON.stringify(value));
    } catch {
      /* Melhor esforço. */
    }
    try {
      var texto = codificar(value);
      // O cookie tem teto de 4 KB por nome: sem caber os dois toques, fica só o último.
      if (texto.length > 3500)
        texto = codificar({ v: 2, primeiro: value.ultimo, ultimo: value.ultimo });
      if (texto.length <= 3500) escreverCookie(texto, DIAS * 86400);
    } catch {
      /* Melhor esforço. */
    }
  }
  function apagarGuardado() {
    try {
      localStorage.removeItem(LOCAL);
    } catch {
      /* Melhor esforço. */
    }
    try {
      if (lerCookie(COOKIE)) escreverCookie("", 0);
    } catch {
      /* Melhor esforço. */
    }
  }

  // ── Consentimento (P6) ─────────────────────────────────────────────────────
  var escolha =
    typeof window.nautilusRastreioConsentimento === "boolean"
      ? window.nautilusRastreioConsentimento
      : null;
  /** O último `consent default|update` do Google com ad_storage, ou null sem modo de consentimento. */
  function consentimentoDoGoogle() {
    var dl = window.dataLayer;
    if (!dl || typeof dl.length !== "number") return null;
    var estado = null;
    for (var i = 0; i < dl.length; i++) {
      var item = dl[i];
      if (
        item &&
        item[0] === "consent" &&
        (item[1] === "default" || item[1] === "update") &&
        item[2] &&
        typeof item[2].ad_storage === "string"
      )
        estado = item[2].ad_storage === "granted";
    }
    return estado;
  }
  /** true, false ou null (o site não disse nada). */
  function sinalDeConsentimento() {
    if (escolha !== null) return escolha;
    return consentimentoDoGoogle();
  }
  function consentido() {
    if (modo === "livre") return true;
    var sinal = sinalDeConsentimento();
    if (sinal !== null) return sinal;
    return modo !== "exigir";
  }

  // ── Toques ─────────────────────────────────────────────────────────────────
  var toques = lerGuardado();
  var estavaConsentido = consentido();
  if (!estavaConsentido) apagarGuardado();
  function hostDoSite() {
    // Sem consentimento, nem o cookie de teste do domínio é escrito.
    var d =
      (persistir && consentido() ? dominioDoCookie() : script.getAttribute("data-dominio")) ||
      location.hostname;
    return d.replace(/^www\./, "");
  }
  function externo(host) {
    var site = hostDoSite();
    host = host.replace(/^www\./, "");
    return host !== site && host.slice(-(site.length + 1)) !== "." + site;
  }
  function paginaAtual() {
    return (location.origin + location.pathname).slice(0, 300);
  }
  function novoToque(params, referrer) {
    var input = {};
    params.forEach(function (value, name) {
      input[name.toLowerCase()] = value;
    });
    var fbclid = clique(input.fbclid);
    if (fbclid) input.fbc = "fb.1." + Date.now() + "." + fbclid;
    input.pagina_de_entrada = paginaAtual();
    if (referrer) input.site_de_origem = referrer;
    input.em = new Date().toISOString();
    return limpar(input);
  }
  function registrar(toque) {
    toques = { v: 2, primeiro: toques ? toques.primeiro : toque, ultimo: toque };
    if (consentido()) guardar(toques);
  }
  var lastUrl = "";
  var referrerLido = false;
  function refresh() {
    var agora = consentido();
    if (agora !== estavaConsentido) {
      estavaConsentido = agora;
      if (agora && toques) guardar(toques);
      if (!agora) apagarGuardado();
    }
    if (lastUrl === location.href) return;
    lastUrl = location.href;
    var params = new URL(location.href).searchParams;
    var referrer = "";
    if (!referrerLido) {
      referrerLido = true;
      try {
        var host = document.referrer ? new URL(document.referrer).hostname : "";
        if (host && externo(host)) referrer = host.toLowerCase().replace(/^www\./, "");
      } catch {
        /* Referrer inválido: sem site de origem. */
      }
    }
    // Nova campanha na URL substitui o último toque inteiro; nunca mistura o
    // clique de uma campanha com outra. Visita vinda de outro site também é toque
    // (orgânico ou indicação). Visita direta não apaga o que já estava guardado.
    var campanha = UTMS.concat(CLIQUES).some(function (name) {
      return params.has(name);
    });
    if (campanha || referrer || !toques) registrar(novoToque(params, referrer));
  }

  // ── Identidade dos pixels (cookies de terceiros no domínio do site) ────────
  function cookiesDosPixels() {
    var out = {};
    var fbc = fbcValido(decodeURIComponent(lerCookie("_fbc") || ""));
    var fbp = decodeURIComponent(lerCookie("_fbp") || "");
    var ttp = decodeURIComponent(lerCookie("_ttp") || "");
    if (fbc) out.fbc = fbc;
    if (/^fb\.\d\.\d{10,13}\.\d{1,20}$/.test(fbp)) out.fbp = fbp;
    if (/^[A-Za-z0-9._~-]{1,128}$/.test(ttp)) out.ttp = ttp;
    return out;
  }

  // ── event_id do lead ───────────────────────────────────────────────────────
  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function")
      return window.crypto.randomUUID();
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = Array.prototype.map
      .call(bytes, function (b) {
        return (b < 16 ? "0" : "") + b.toString(16);
      })
      .join("");
    return (
      hex.slice(0, 8) +
      "-" +
      hex.slice(8, 12) +
      "-" +
      hex.slice(12, 16) +
      "-" +
      hex.slice(16, 20) +
      "-" +
      hex.slice(20)
    );
  }
  var eventoDoLead = uuid();
  var ultimoEventoDoLead = "";
  try {
    ultimoEventoDoLead = sessionStorage.getItem(LEAD) || "";
  } catch {
    /* Sem sessionStorage: só nesta página. */
  }

  /** O que vai para o formulário: último toque, cookies dos pixels e o event_id. */
  function valores() {
    var permitido = consentido();
    var out = {};
    var ultimo = toques ? toques.ultimo : {};
    Object.keys(ultimo).forEach(function (name) {
      if (name !== "em") out[name] = ultimo[name];
    });
    var pixels = cookiesDosPixels();
    Object.keys(pixels).forEach(function (name) {
      // O _fbc do pixel tem a hora do clique de verdade; vale mais que o montado aqui.
      out[name] = pixels[name];
    });
    if (permitido && toques) out.nautilus_toques = JSON.stringify(toques);
    if (!permitido)
      IDENTIFICADORES.forEach(function (name) {
        delete out[name];
      });
    out.event_id = eventoDoLead;
    var sinal = sinalDeConsentimento();
    if (modo !== "livre" && sinal !== null) out.consentimento_marketing = sinal ? "sim" : "nao";
    return out;
  }

  // ── Campos ocultos ─────────────────────────────────────────────────────────
  /** Nome do campo como o construtor de formulário o escreve → chave do rastreio. */
  function chaveDoCampo(el) {
    var nomes = [el.getAttribute("name") || "", el.id || ""];
    for (var i = 0; i < nomes.length; i++) {
      var n = nomes[i].toLowerCase().trim();
      var dentro = /^(?:form_fields|fields)\[([^\]]+)\]$/.exec(n);
      if (dentro) n = dentro[1];
      n = n.replace(/^form-field-/, "").replace(/^cf_/, "");
      if (n === "_fbc" || n === "_fbp" || n === "_ttp") n = n.slice(1);
      if (CAMPOS.indexOf(n) >= 0) return n;
    }
    return "";
  }
  var preenchidos = new WeakMap();
  function preencher(root) {
    if (!root || !root.querySelectorAll) return;
    var dados = valores();
    root.querySelectorAll("input").forEach(function (el) {
      if (el.type !== "hidden" && !el.hasAttribute("data-rastreio")) return;
      var chave = chaveDoCampo(el);
      if (!chave) return;
      var anterior = preenchidos.get(el);
      // Só escreve no campo vazio ou no que este script mesmo preencheu.
      if (el.value && el.value !== anterior) return;
      var valor = dados[chave] || "";
      if (el.value !== valor) el.value = valor;
      preenchidos.set(el, valor);
    });
  }
  /** Formulário comum que manda direto para o webhook do CRM ganha os campos que faltam. */
  function completarFormularioDoCrm(form) {
    var action = form.getAttribute("action") || "";
    var url;
    try {
      url = new URL(action, location.href);
    } catch {
      return;
    }
    if (url.origin !== base.origin || url.pathname.indexOf("/api/v1/webhooks/in/") !== 0) return;
    var dados = valores();
    Object.keys(dados).forEach(function (chave) {
      if (form.querySelector('[name="' + chave + '"]')) return;
      var input = document.createElement("input");
      input.type = "hidden";
      input.name = chave;
      input.value = dados[chave];
      preenchidos.set(input, dados[chave]);
      form.appendChild(input);
    });
  }
  /** O Respondi recebe campos ocultos pela URL do formulário (link ou iframe). */
  function decorarRespondi(el) {
    var attr = el.tagName === "IFRAME" ? "src" : el.tagName === "A" ? "href" : "";
    if (!attr) return;
    var atual = el.getAttribute(attr);
    if (!atual) return;
    var url;
    try {
      url = new URL(atual, location.href);
    } catch {
      return;
    }
    if (!/(^|\.)respondi\.app$/.test(url.hostname)) return;
    var dados = valores();
    delete dados.nautilus_toques;
    var mudou = false;
    Object.keys(dados).forEach(function (chave) {
      if (url.searchParams.get(chave) === dados[chave]) return;
      url.searchParams.set(chave, dados[chave]);
      mudou = true;
    });
    if (mudou) el.setAttribute(attr, url.href);
  }

  // ── Link do WhatsApp (o mesmo caminho do v1) ───────────────────────────────
  function origemParaOLink() {
    var out = {};
    var ultimo = toques ? toques.ultimo : {};
    var permitido = consentido();
    UTMS.forEach(function (name) {
      if (ultimo[name]) out[name] = ultimo[name];
    });
    if (permitido)
      GOOGLE.concat(["fbclid"]).forEach(function (name) {
        if (ultimo[name]) out[name] = ultimo[name];
      });
    return out;
  }
  function destination() {
    var origin = origemParaOLink();
    var isGoogle = Boolean(origin.gclid || origin.gbraid || origin.wbraid);
    var target = linkId ? namedPhone : isGoogle ? google : meta;
    if (!target || (!linkId && !Object.keys(origin).length)) return null;
    var url = new URL(
      linkId
        ? "/api/v1/rastreio/" + linkId
        : "/api/v1/anuncios/" + (isGoogle ? "google" : "meta") + "/" + encodeURIComponent(org),
      base.origin,
    );
    Object.keys(origin).forEach(function (name) {
      url.searchParams.set(name, origin[name]);
    });
    return { phone: target, url: url.href };
  }
  var links = new WeakMap();
  function decorate(link) {
    if (!link || link.tagName !== "A") return;
    var previous = links.get(link);
    var href = link.getAttribute("href");
    var original = previous && href === previous.rewritten ? previous.original : href;
    if (!original) return;
    var url;
    try {
      url = new URL(original, location.href);
    } catch {
      return;
    }
    var number = "";
    if (
      /^https?:$/.test(url.protocol) &&
      url.hostname === "wa.me" &&
      /^\/[+0-9]+\/?$/.test(url.pathname)
    )
      number = phone(url.pathname);
    else if (
      /^https?:$/.test(url.protocol) &&
      /^(api|web)\.whatsapp\.com$/.test(url.hostname) &&
      /^\/send\/?$/.test(url.pathname)
    )
      number = phone(url.searchParams.get("phone"));
    else if (url.protocol === "whatsapp:" && url.hostname === "send")
      number = phone(url.searchParams.get("phone"));
    if (!number) {
      links.set(link, { original: original, rewritten: original });
      if (href !== original) link.setAttribute("href", original);
      decorarRespondi(link);
      return;
    }
    var target = destination();
    var rewritten =
      !link.hasAttribute("data-rastreio-ignorar") && target && number === target.phone
        ? target.url
        : original;
    links.set(link, { original: original, rewritten: rewritten });
    if (href !== rewritten) link.setAttribute("href", rewritten);
  }
  function scan(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.tagName === "A") decorate(root);
    if (root.tagName === "IFRAME") decorarRespondi(root);
    root.querySelectorAll("a[href]").forEach(decorate);
    root.querySelectorAll("iframe[src]").forEach(decorarRespondi);
    preencher(root.nodeType === 9 ? root : root.closest("form") || root);
  }
  function update() {
    refresh();
    scan(document);
  }

  // ── API para o site ────────────────────────────────────────────────────────
  var api = window.NautilusRastreio || {};
  api.versao = 2;
  /** O site avisa o aceite (true) ou a recusa (false) de marketing. */
  api.consentir = function (aceito) {
    escolha = Boolean(aceito);
    update();
  };
  api.toques = function () {
    return toques && consentido() ? JSON.parse(JSON.stringify(toques)) : null;
  };
  /** O event_id que o próximo envio de formulário leva (para o pixel usar o mesmo). */
  api.eventoDoLead = function () {
    return eventoDoLead;
  };
  /** O event_id do último formulário enviado, também na página de obrigado. */
  api.ultimoEventoDoLead = function () {
    return ultimoEventoDoLead;
  };
  window.NautilusRastreio = api;

  update();

  // Verificação explícita iniciada pelo administrador. Só retorna dados públicos
  // ao próprio CRM que hospeda o script; sem HTTP do servidor para URL arbitrária.
  var probe = new URLSearchParams(location.hash.slice(1)).get("rastreio-verificar");
  if (linkId && probe && /^[a-zA-Z0-9-]{16,80}$/.test(probe) && window.opener) {
    window.opener.postMessage(
      {
        type: "rastreio:v1:instalado",
        nonce: probe,
        linkId: linkId,
        buttons: Array.from(document.querySelectorAll("a[href]")).filter(function (el) {
          return el.href.indexOf(base.origin + "/api/v1/rastreio/" + linkId) === 0;
        }).length,
      },
      base.origin,
    );
  }
  new MutationObserver(function (records) {
    refresh();
    records.forEach(function (record) {
      if (record.type === "attributes") {
        if (record.target.tagName === "A") decorate(record.target);
        else if (record.target.tagName === "IFRAME") decorarRespondi(record.target);
      } else record.addedNodes.forEach(scan);
    });
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "src", "data-rastreio-ignorar"],
  });
  // Executa antes da navegação normal; não cancela cliques nem handlers do site.
  ["click", "auxclick", "pointerdown", "contextmenu"].forEach(function (name) {
    document.addEventListener(
      name,
      function (event) {
        refresh();
        var el = event.target;
        if (el && el.closest) decorate(el.closest("a[href]"));
      },
      true,
    );
  });
  // Na fase de captura, antes do construtor de formulário ler os campos: o envio
  // leva o event_id atual, que vira o "último" (para o pixel na página de
  // obrigado) e dá lugar a um novo para o próximo envio.
  document.addEventListener(
    "submit",
    function (event) {
      refresh();
      var form = event.target;
      if (!form || form.tagName !== "FORM") return;
      completarFormularioDoCrm(form);
      preencher(form);
      ultimoEventoDoLead = eventoDoLead;
      try {
        sessionStorage.setItem(LEAD, ultimoEventoDoLead);
      } catch {
        /* Melhor esforço. */
      }
      var detalhe = { event_id: ultimoEventoDoLead };
      eventoDoLead = uuid();
      setTimeout(function () {
        try {
          window.dispatchEvent(new CustomEvent("nautilus:lead", { detail: detalhe }));
        } catch {
          /* Navegador antigo sem CustomEvent. */
        }
      }, 0);
    },
    true,
  );
  window.addEventListener("popstate", update);
  window.addEventListener("hashchange", update);
})();

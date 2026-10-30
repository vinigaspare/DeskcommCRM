/*
 * Nautilus: o widget do chat do site.
 *
 * Uso no site da empresa:
 *   <script src="https://SEU-CRM/site-chat/v1.js" data-chave="CHAVE-DO-CANAL" async></script>
 *
 * Fala só com a rota pública /api/v1/webhooks/site/<chave> do mesmo endereço do
 * script. O segredo do visitante fica no localStorage do navegador e vai no
 * cabeçalho x-visitante; sem ele, nenhuma conversa é lida. Tudo dentro de um
 * Shadow DOM para o CSS do site não mexer no widget, nem o do widget no site.
 */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script) return;
  var chave = script.getAttribute("data-chave");
  if (!chave || window.__nautilusChat) return;
  window.__nautilusChat = true;

  var base = new URL(script.src).origin + "/api/v1/webhooks/site/" + encodeURIComponent(chave);
  var CHAVE_LOCAL = "nautilus-chat:" + chave;
  var INTERVALO_MS = 4000;

  function lerSegredo() {
    try { return window.localStorage.getItem(CHAVE_LOCAL); } catch (e) { return null; }
  }
  function gravarSegredo(v) {
    try { if (v) window.localStorage.setItem(CHAVE_LOCAL, v); else window.localStorage.removeItem(CHAVE_LOCAL); } catch (e) {}
  }

  function pedir(metodo, caminho, corpo) {
    var cabecalhos = { "content-type": "application/json" };
    var segredo = lerSegredo();
    if (segredo) cabecalhos["x-visitante"] = segredo;
    return fetch(base + caminho, {
      method: metodo,
      headers: cabecalhos,
      body: corpo ? JSON.stringify(corpo) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, corpo: j }; });
    });
  }

  function el(tag, attrs, filhos) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "texto") n.textContent = attrs[k];
      else n.setAttribute(k, attrs[k]);
    }
    (filhos || []).forEach(function (f) { if (f) n.appendChild(f); });
    return n;
  }

  pedir("GET", "").then(function (res) {
    if (res.status !== 200) return;
    montar(res.corpo);
  }).catch(function () {});

  function montar(config) {
    var cor = /^#[0-9a-fA-F]{6}$/.test(config.cor || "") ? config.cor : "#2563eb";
    var hospedeiro = el("div", { id: "nautilus-chat" });
    document.body.appendChild(hospedeiro);
    var raiz = hospedeiro.attachShadow({ mode: "open" });

    var estilo = el("style", {
      texto:
        ":host{all:initial}" +
        "*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
        ".bolha{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;background:" + cor + ";color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.2);display:flex;align-items:center;justify-content:center;z-index:2147483646}" +
        ".bolha svg{width:26px;height:26px}" +
        ".painel{position:fixed;right:20px;bottom:88px;width:340px;max-width:calc(100vw - 32px);height:480px;max-height:calc(100vh - 120px);background:#fff;color:#111;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.22);display:none;flex-direction:column;overflow:hidden;z-index:2147483647}" +
        ".painel.aberto{display:flex}" +
        ".topo{background:" + cor + ";color:#fff;padding:14px 16px;font-weight:600;font-size:15px;display:flex;justify-content:space-between;align-items:center}" +
        ".fechar{background:transparent;border:0;color:#fff;font-size:20px;cursor:pointer;line-height:1}" +
        ".corpo{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px;background:#f6f7f9}" +
        ".aviso{font-size:14px;line-height:1.4;color:#333;white-space:pre-wrap}" +
        ".form{display:flex;flex-direction:column;gap:8px}" +
        "input,textarea{width:100%;border:1px solid #d0d4da;border-radius:8px;padding:9px 10px;font-size:14px;background:#fff;color:#111}" +
        "textarea{resize:none}" +
        ".botao{border:0;border-radius:8px;padding:10px;font-size:14px;font-weight:600;cursor:pointer;background:" + cor + ";color:#fff}" +
        ".botao:disabled{opacity:.6;cursor:default}" +
        ".erro{color:#b42318;font-size:13px}" +
        ".msg{max-width:82%;padding:8px 11px;border-radius:12px;font-size:14px;line-height:1.35;white-space:pre-wrap;word-wrap:break-word}" +
        ".msg.visitante{align-self:flex-end;background:" + cor + ";color:#fff;border-bottom-right-radius:4px}" +
        ".msg.empresa{align-self:flex-start;background:#fff;color:#111;border:1px solid #e3e6ea;border-bottom-left-radius:4px}" +
        ".rodape{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e6ea;background:#fff}" +
        ".rodape textarea{flex:1;height:42px}",
    });
    raiz.appendChild(estilo);

    var bolha = el("button", { class: "bolha", "aria-label": config.titulo || "Chat" });
    bolha.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2z"/></svg>';
    var fechar = el("button", { class: "fechar", "aria-label": "Fechar", texto: "×" });
    var topo = el("div", { class: "topo" }, [el("span", { texto: config.titulo || "Fale com a gente" }), fechar]);
    var corpo = el("div", { class: "corpo" });
    var rodape = el("div", { class: "rodape" });
    var painel = el("div", { class: "painel", role: "dialog", "aria-label": config.titulo || "Chat" }, [topo, corpo, rodape]);
    raiz.appendChild(bolha);
    raiz.appendChild(painel);

    var aberto = false;
    var vistas = {};
    // Textos já desenhados na hora do envio, à espera do id do servidor.
    var pendentes = [];
    var relogio = null;

    function abrir(v) {
      aberto = v;
      painel.classList.toggle("aberto", v);
      if (v) desenhar();
      else pararDeBuscar();
    }
    bolha.addEventListener("click", function () { abrir(!aberto); });
    fechar.addEventListener("click", function () { abrir(false); });

    function desenhar() {
      if (lerSegredo()) mostrarConversa();
      else mostrarFormulario();
    }

    function mostrarFormulario(erro) {
      pararDeBuscar();
      corpo.innerHTML = "";
      rodape.style.display = "none";
      var nome = el("input", { placeholder: "Seu nome", autocomplete: "name", maxlength: "120" });
      var telefone = el("input", { placeholder: "Seu WhatsApp com DDD", autocomplete: "tel", inputmode: "tel", maxlength: "30" });
      var email = el("input", { placeholder: "Seu e-mail (opcional)", autocomplete: "email", type: "email", maxlength: "200" });
      var mensagem = el("textarea", { placeholder: "Sua mensagem", rows: "3", maxlength: "4000" });
      var enviar = el("button", { class: "botao", type: "submit", texto: "Começar conversa" });
      var aviso = el("div", { class: "erro", texto: erro || "" });
      var form = el("form", { class: "form" }, [nome, telefone, email, mensagem, aviso, enviar]);
      corpo.appendChild(el("div", { class: "aviso", texto: config.boas_vindas || "" }));
      corpo.appendChild(form);
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (!nome.value.trim() || !telefone.value.trim() || !mensagem.value.trim()) {
          aviso.textContent = "Preencha nome, WhatsApp e mensagem";
          return;
        }
        enviar.disabled = true;
        aviso.textContent = "";
        pedir("POST", "/conversa", { nome: nome.value, telefone: telefone.value, email: email.value })
          .then(function (res) {
            if (res.status !== 201 || !res.corpo.visitante) {
              enviar.disabled = false;
              aviso.textContent =
                res.corpo.erro === "telefone_invalido" ? "Confira o WhatsApp, com DDD"
                : res.corpo.erro === "muitos_pedidos" ? "Muitas tentativas, tente de novo em um minuto"
                : "Não deu certo agora, tente de novo";
              return;
            }
            gravarSegredo(res.corpo.visitante);
            return pedir("POST", "/mensagens", { texto: mensagem.value }).then(function () { mostrarConversa(); });
          })
          .catch(function () { enviar.disabled = false; aviso.textContent = "Sem conexão, tente de novo"; });
      });
    }

    function mostrarConversa() {
      corpo.innerHTML = "";
      vistas = {};
      pendentes = [];
      rodape.style.display = "flex";
      rodape.innerHTML = "";
      var campo = el("textarea", { placeholder: "Escreva sua mensagem", rows: "1", maxlength: "4000" });
      var enviar = el("button", { class: "botao", type: "button", texto: "Enviar" });
      rodape.appendChild(campo);
      rodape.appendChild(enviar);
      function mandar() {
        var texto = campo.value.trim();
        if (!texto) return;
        campo.value = "";
        // Aparece na hora: o servidor ainda abre negócio e chama o agente antes
        // de responder, e esperar por isso parece o widget travado.
        var bolhaNova = el("div", { class: "msg visitante", texto: texto });
        corpo.appendChild(bolhaNova);
        corpo.scrollTop = corpo.scrollHeight;
        pendentes.push(texto);
        pedir("POST", "/mensagens", { texto: texto }).then(function (res) {
          if (res.status === 401) { gravarSegredo(null); mostrarFormulario(); return; }
          if (res.status !== 201) {
            bolhaNova.remove();
            pendentes.splice(pendentes.indexOf(texto), 1);
            campo.value = texto;
            return;
          }
          if (res.corpo.id) vistas[res.corpo.id] = true;
          var i = pendentes.indexOf(texto);
          if (i >= 0) pendentes.splice(i, 1);
        }).catch(function () {
          bolhaNova.remove();
          pendentes.splice(pendentes.indexOf(texto), 1);
          campo.value = texto;
        });
      }
      enviar.addEventListener("click", mandar);
      campo.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); mandar(); }
      });
      buscar();
      pararDeBuscar();
      relogio = setInterval(buscar, INTERVALO_MS);
    }

    function pararDeBuscar() {
      if (relogio) clearInterval(relogio);
      relogio = null;
    }

    function buscar() {
      pedir("GET", "/mensagens").then(function (res) {
        if (res.status === 401) { gravarSegredo(null); mostrarFormulario(); return; }
        if (res.status !== 200) return;
        var novas = false;
        (res.corpo.mensagens || []).forEach(function (m) {
          if (vistas[m.id]) return;
          vistas[m.id] = true;
          var p = m.de === "visitante" ? pendentes.indexOf(m.texto) : -1;
          if (p >= 0) { pendentes.splice(p, 1); return; }
          novas = true;
          corpo.appendChild(el("div", { class: "msg " + (m.de === "visitante" ? "visitante" : "empresa"), texto: m.texto }));
        });
        if (novas) corpo.scrollTop = corpo.scrollHeight;
      }).catch(function () {});
    }
  }
})();

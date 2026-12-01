/* Aparência do site: tema (cores de fundo, cabeçalho e destaques), cor das letras e tamanho do texto.
   A escolha fica só neste navegador (localStorage). O script no <head> aplica a escolha antes de a página aparecer. */
(function () {
  "use strict";
  var raiz = document.documentElement;
  var botao = document.getElementById("botao-aparencia");
  var janela = document.getElementById("aparencia");
  if (!botao || !janela) return;

  // faixa = cabeçalho; fundo = página; destaque = filete; texto = cor da prévia.
  var TEMAS = [
    { id: "padrao", nome: "Padrão", faixa: "#0f2548", fundo: "#f7f5f0", destaque: "#9b1b30" },
    { id: "branco", nome: "Branco", faixa: "#ffffff", fundo: "#ffffff", destaque: "#1f6feb", borda: true },
    { id: "escuro", nome: "Escuro", faixa: "#0a0f19", fundo: "#0e131d", destaque: "#ef7a8d" },
    { id: "vermelho", nome: "Vermelho", faixa: "#5a0f1a", fundo: "#faf5f4", destaque: "#c8902f" },
    { id: "verde", nome: "Verde", faixa: "#0f3a24", fundo: "#f3f7f4", destaque: "#b5832a" },
    { id: "amarelo", nome: "Amarelo", faixa: "#4d3800", fundo: "#fdf9ec", destaque: "#e0a800" },
    { id: "marrom", nome: "Marrom", faixa: "#3e2611", fundo: "#f6f0e8", destaque: "#a0522d" },
    { id: "roxo", nome: "Roxo", faixa: "#2e1a4f", fundo: "#f7f5fa", destaque: "#c0892e" },
    { id: "grafite", nome: "Grafite", faixa: "#22272e", fundo: "#f3f4f6", destaque: "#d4562b" },
  ];
  var LETRAS = [
    { id: "padrao", nome: "Padrão", cor: "" },
    { id: "preto", nome: "Preto", cor: "#0b0b0b" },
    { id: "grafite", nome: "Grafite", cor: "#3b4048" },
    { id: "azul", nome: "Azul-marinho", cor: "#14254a" },
    { id: "marrom", nome: "Sépia", cor: "#4a3323" },
    { id: "verde", nome: "Verde-escuro", cor: "#1d3b2a" },
    { id: "vinho", nome: "Vinho", cor: "#4a1520" },
  ];
  var FONTES = [
    { id: "menor", nome: "A", titulo: "Menor", tamanho: "0.85rem" },
    { id: "normal", nome: "A", titulo: "Normal", tamanho: "1rem" },
    { id: "maior", nome: "A", titulo: "Maior", tamanho: "1.15rem" },
    { id: "muito-maior", nome: "A", titulo: "Muito maior", tamanho: "1.3rem" },
  ];
  var CHAVES = { tema: "kp_tema", letra: "kp_letra", fonte: "kp_fonte" };
  var ATRIBUTOS = { tema: "data-tema", letra: "data-letra", fonte: "data-fonte" };
  var PADRAO = { tema: "padrao", letra: "padrao", fonte: "normal" };

  var atual = function (tipo) { return raiz.getAttribute(ATRIBUTOS[tipo]) || PADRAO[tipo]; };
  var guardar = function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* armazenamento indisponível */ } };

  function aplicar(tipo, valor) {
    if (valor === PADRAO[tipo]) raiz.removeAttribute(ATRIBUTOS[tipo]);
    else raiz.setAttribute(ATRIBUTOS[tipo], valor);
    guardar(CHAVES[tipo], valor);
    if (tipo === "tema") {
      var t = TEMAS.filter(function (x) { return x.id === valor; })[0];
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta && t) meta.setAttribute("content", t.faixa);
    }
    marcar();
    if (window.kpEvento) window.kpEvento("aparencia-" + tipo + "-" + valor);
  }

  function criarOpcao(tipo, item, caixa) {
    var b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.tipo = tipo;
    b.dataset.valor = item.id;
    if (tipo === "tema") {
      b.className = "aparencia-tema";
      var previa = document.createElement("span");
      previa.className = "aparencia-previa" + (item.borda ? " com-borda" : "");
      previa.style.background = item.fundo;
      previa.innerHTML = '<span class="p-faixa"></span><span class="p-linha"></span><span class="p-linha curta"></span><span class="p-ponto"></span>';
      previa.querySelector(".p-faixa").style.background = item.faixa;
      previa.querySelector(".p-faixa").style.borderBottomColor = item.destaque;
      previa.querySelector(".p-ponto").style.background = item.destaque;
      b.appendChild(previa);
      var nome = document.createElement("span");
      nome.className = "aparencia-nome";
      nome.textContent = item.nome;
      b.appendChild(nome);
    } else if (tipo === "letra") {
      b.className = "aparencia-chip";
      var aa = document.createElement("span");
      aa.className = "aparencia-aa";
      aa.textContent = "Aa";
      if (item.cor) aa.style.color = item.cor;
      b.appendChild(aa);
      b.appendChild(document.createTextNode(item.nome));
    } else {
      b.className = "aparencia-chip aparencia-fonte";
      b.title = item.titulo;
      b.setAttribute("aria-label", "Texto " + item.titulo.toLowerCase());
      var a = document.createElement("span");
      a.textContent = item.nome;
      a.style.fontSize = item.tamanho;
      b.appendChild(a);
      b.appendChild(document.createTextNode(item.titulo));
    }
    b.addEventListener("click", function () { aplicar(tipo, item.id); });
    caixa.appendChild(b);
  }

  function montar() {
    var grupos = [["tema", TEMAS, "aparencia-temas"], ["letra", LETRAS, "aparencia-letras"], ["fonte", FONTES, "aparencia-fontes"]];
    grupos.forEach(function (g) {
      var caixa = document.getElementById(g[2]);
      caixa.setAttribute("role", "radiogroup");
      g[1].forEach(function (item) { criarOpcao(g[0], item, caixa); });
      // setas movem entre as opções, como num grupo de botões de opção
      caixa.addEventListener("keydown", function (ev) {
        var setas = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        if (!(ev.key in setas)) return;
        var bs = Array.prototype.slice.call(caixa.querySelectorAll("[role=radio]"));
        var i = bs.indexOf(document.activeElement);
        var prox = bs[(i + setas[ev.key] + bs.length) % bs.length];
        prox.focus(); prox.click(); ev.preventDefault();
      });
    });
  }

  function marcar() {
    janela.querySelectorAll("[role=radio]").forEach(function (b) {
      var sel = atual(b.dataset.tipo) === b.dataset.valor;
      b.setAttribute("aria-checked", sel ? "true" : "false");
      b.tabIndex = sel ? 0 : -1;
    });
    var escuro = atual("tema") === "escuro";
    document.getElementById("aparencia-letras-nota").hidden = !escuro;
    document.getElementById("aparencia-letras").classList.toggle("desativado", escuro);
  }

  montar();
  marcar();
  botao.hidden = false;
  botao.addEventListener("click", function () {
    if (typeof janela.showModal === "function") janela.showModal(); else janela.setAttribute("open", "");
    var sel = janela.querySelector('[data-tipo="tema"][aria-checked="true"]');
    if (sel) sel.focus();
  });
  janela.addEventListener("click", function (ev) { if (ev.target === janela) janela.close(); }); // clique fora da caixa fecha
  janela.addEventListener("close", function () { botao.focus(); });
  document.getElementById("aparencia-padrao").addEventListener("click", function () {
    ["tema", "letra", "fonte"].forEach(function (t) { aplicar(t, PADRAO[t]); });
  });
})();

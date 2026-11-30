/* Formatador de citações no texto — ABNT NBR 10520:2023 (sistema autor-data).
   Direta curta, direta longa, indireta e citação de citação (apud), entre parênteses ou integrada ao texto.
   A lógica é pura (testável em Node); a interface fica no final do arquivo. */
(function (raiz) {
  "use strict";

  const R = typeof module !== "undefined" && module.exports ? require("./referencias.js") : raiz;

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const linha = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

  const PARTICULAS = new Set(["da", "de", "do", "das", "dos", "e", "di", "du", "van", "von", "del", "la", "le", "y"]);
  const ARTIGOS = new Set(["o", "a", "os", "as", "um", "uma", "uns", "umas"]);

  // Mais de três linhas (≈ 260 caracteres em A4, Times 12) = citação longa.
  const LIMITE_LONGA = 260;

  const VERBOS = ["afirma", "argumenta", "destaca", "observa", "explica", "sustenta", "defende"];

  // A NBR 10520:2023 usa só a inicial maiúsculas na chamada: (Silva, 2020). "SILVA" vira "Silva".
  function sobrenomeCitacao(s) {
    s = linha(s);
    if (!s || s !== s.toUpperCase() || s === s.toLowerCase()) return s;
    return s.toLowerCase().split(" ").map((p, i) =>
      i > 0 && PARTICULAS.has(p) ? p : p.split("-").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join("-")
    ).join(" ");
  }

  // "Silva, Maria da" / "Maria da Silva" (um por linha) → ["Silva", ...]. Instituição: linha inteira.
  function nomesDeLinhas(texto, inst) {
    return String(texto || "").split(/\r?\n|;/).map(linha).filter(Boolean).map((l) => {
      if (inst) return l;
      const a = R.parseNome(l, false);
      return sobrenomeCitacao(a.familia);
    }).filter(Boolean);
  }

  // Sem autor: primeira palavra do título (com o artigo, se houver) seguida de [...].
  function tituloCitacao(t) {
    const p = linha(t).split(" ").filter(Boolean);
    if (!p.length) return "";
    const n = p.length > 1 && (ARTIGOS.has(p[0].toLowerCase()) || p[0].length === 1) ? 2 : 1;
    return p.slice(0, n).join(" ") + (p.length > n ? " [...]" : "");
  }

  function localizador(p) {
    p = linha(p);
    if (!p) return "";
    if (/^\d/.test(p)) return "p. " + p.replace(/\s*[-–—]\s*/g, "-");
    return p; // "cap. 2", "v. 3", "passim"
  }

  // Autoria para a chamada. paren: (Silva; Souza, 2020). Integrada: Silva e Souza (2020).
  function autoria(base, integrada) {
    const nomes = base.nomes || [];
    if (!nomes.length) return tituloCitacao(base.titulo);
    if (nomes.length > 3) return nomes[0] + " et al.";
    if (integrada) return nomes.length === 1 ? nomes[0] : nomes.slice(0, -1).join(", ") + " e " + nomes[nomes.length - 1];
    return nomes.join("; ");
  }

  // Devolve a chamada pronta: "(Silva, 2020, p. 10)" ou, integrada ao texto, "Silva (2020, p. 10)".
  // Apud: "(Silva, 1983 apud Abreu, 1999, p. 3)"; a página é da obra consultada.
  function chamada(base, pagina, opcoes) {
    const o = opcoes || {};
    const quem = autoria(base, !!o.integrada);
    if (!quem) return "";
    let dentro = linha(base.ano) || "[s. d.]";
    if (o.apud && (o.apud.nomes && o.apud.nomes.length || linha(o.apud.titulo))) {
      dentro += " apud " + autoria(o.apud, !!o.integrada) + ", " + (linha(o.apud.ano) || "[s. d.]");
    }
    const pg = localizador(pagina);
    if (pg) dentro += ", " + pg;
    return o.integrada ? `${quem} (${dentro})` : `(${quem}, ${dentro})`;
  }

  const semPontoFinal = (t) => String(t).replace(/\s*\.$/, "").replace(/\s+$/, "");
  const tiraAspas = (t) => String(t).replace(/^["“”]+|["“”]+$/g, "");

  // Aspas duplas dentro de citação viram simples.
  function aspasInternas(t) {
    return String(t).replace(/["“”]/g, (c) => (c === "”" ? "’" : "‘")).replace(/‘(?=[\s,.;:!?)]|$)/g, "’");
  }

  const ehLonga = (texto) => linha(texto).length > LIMITE_LONGA;

  // Entrada: { tipo: "direta"|"indireta", tamanho: "auto"|"curta"|"longa", posicao: "parenteses"|"integrada",
  //   verbo, texto, pagina, autores, inst, ano, titulo, apud: { ativo, autores, inst, ano, titulo } }
  // Saída: { chamada, longa, html, texto, avisos[] }
  function formatarCitacao(e) {
    const avisos = [];
    const base = { nomes: nomesDeLinhas(e.autores, !!e.inst), ano: linha(e.ano), titulo: linha(e.titulo) };
    const apud = e.apud && e.apud.ativo ? { nomes: nomesDeLinhas(e.apud.autores, !!e.apud.inst), ano: linha(e.apud.ano), titulo: linha(e.apud.titulo) } : null;
    const integrada = e.posicao === "integrada";
    const paren = chamada(base, e.pagina, { apud, integrada: false });
    const ch = chamada(base, e.pagina, { apud, integrada });

    if (!autoria(base, false)) avisos.push("Informe o autor (ou o título, se a obra não tem autor) para gerar a chamada.");
    if (!base.ano) avisos.push("Sem ano, a chamada usa [s. d.]. Confira se a obra realmente não tem data.");
    if (apud && !autoria(apud, false)) avisos.push("Informe o autor da obra consultada (a que você leu), que é a que entra na lista de referências.");
    if (e.tipo === "direta" && !linha(e.pagina)) avisos.push("Citação direta exige a página (ou outro localizador) na chamada.");
    if (apud) avisos.push("Na lista de referências entra só a obra que você consultou, não a citada de segunda mão.");

    const t = String(e.texto == null ? "" : e.texto).replace(/\r\n?/g, "\n").trim();
    if (!t) return { chamada: ch, longa: false, html: "", texto: "", avisos };

    if (e.tipo === "direta") {
      const longa = e.tamanho === "longa" || (e.tamanho !== "curta" && ehLonga(t));
      const corpo = semPontoFinal(tiraAspas(linha(t)));
      const verbo = linha(e.verbo);
      if (longa) {
        // Citação longa: recuo de 4 cm, fonte menor, sem aspas; a chamada fecha o trecho.
        const intro = integrada && ch ? `${esc(ch)}${verbo ? " " + esc(verbo) : ""}:` : "";
        const fim = !integrada && ch ? " " + esc(paren) : "";
        return { chamada: ch, longa: true, introducao: intro, html: esc(corpo) + fim + ".", texto: (intro ? txt(intro) + "\n" : "") + corpo + (fim ? " " + paren : "") + ".", avisos };
      }
      const aspas = "“" + aspasInternas(corpo) + "”";
      if (integrada) {
        const html = `${esc(ch)}${verbo ? " " + esc(verbo) : ""}: ${esc(aspas)}.`;
        return { chamada: ch, longa: false, html, texto: txt(html), avisos };
      }
      const html = `${esc(aspas)}${paren ? " " + esc(paren) : ""}.`;
      return { chamada: ch, longa: false, html, texto: txt(html), avisos };
    }

    // Indireta (paráfrase): sem aspas.
    const corpo = semPontoFinal(linha(t));
    if (integrada) {
      const html = `Segundo ${esc(ch)}, ${esc(corpo.charAt(0).toLowerCase() + corpo.slice(1))}.`;
      return { chamada: ch, longa: false, html, texto: txt(html), avisos };
    }
    const html = `${esc(corpo)}${paren ? " " + esc(paren) : ""}.`;
    return { chamada: ch, longa: false, html, texto: txt(html), avisos };
  }

  const txt = (h) => String(h).replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

  const api = { LIMITE_LONGA, VERBOS, sobrenomeCitacao, nomesDeLinhas, tituloCitacao, localizador, autoria, chamada, ehLonga, aspasInternas, formatarCitacao };
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---------- interface ---------- */
  if (typeof document === "undefined") return;
  document.addEventListener("DOMContentLoaded", () => {
    const $ = (id) => document.getElementById(id);
    if (!$("c-form")) return;

    const campos = ["c-tipo", "c-tamanho", "c-posicao", "c-verbo", "c-texto", "c-pagina", "c-autores", "c-inst", "c-ano", "c-titulo",
      "c-apud", "c-apud-autores", "c-apud-inst", "c-apud-ano", "c-apud-titulo"];
    const el = Object.fromEntries(campos.map((id) => [id, $(id)]));
    const val = (id) => (el[id].type === "checkbox" ? el[id].checked : el[id].value);

    function entrada() {
      return {
        tipo: val("c-tipo"), tamanho: val("c-tamanho"), posicao: val("c-posicao"), verbo: val("c-verbo"),
        texto: val("c-texto"), pagina: val("c-pagina"), autores: val("c-autores"), inst: val("c-inst"), ano: val("c-ano"), titulo: val("c-titulo"),
        apud: { ativo: val("c-apud"), autores: val("c-apud-autores"), inst: val("c-apud-inst"), ano: val("c-apud-ano"), titulo: val("c-apud-titulo") },
      };
    }

    let ultimo = null;
    function atualizar() {
      const direta = val("c-tipo") === "direta";
      $("c-bloco-tamanho").hidden = !direta;
      $("c-bloco-verbo").hidden = !(val("c-posicao") === "integrada" && direta);
      $("c-bloco-apud").hidden = !val("c-apud");
      $("c-rotulo-texto").textContent = direta ? "Trecho copiado do texto original" : "Ideia do autor, com as suas palavras (opcional)";
      const r = formatarCitacao(entrada());
      ultimo = r;
      const saida = $("c-saida");
      saida.className = "citacao-saida" + (r.longa ? " longa" : "");
      if (r.html) {
        saida.innerHTML = (r.introducao ? `<p class="citacao-intro">${r.introducao}</p>` : "") + `<p class="${r.longa ? "citacao-longa" : "citacao-curta"}">${r.html}</p>`;
      } else if (r.chamada) {
        saida.innerHTML = `<p class="citacao-curta">${esc(r.chamada)}</p>`;
      } else {
        saida.textContent = "Preencha o autor e o ano para ver a chamada de citação aqui.";
      }
      $("c-chamada").textContent = r.chamada || "—";
      $("c-tipo-saida").textContent = !r.html ? "" : r.longa
        ? "Citação direta longa (mais de três linhas): recuo de 4 cm da margem esquerda, fonte menor que a do texto, espaçamento simples e sem aspas."
        : val("c-tipo") === "direta" ? "Citação direta curta (até três linhas): entre aspas duplas, no corpo do texto." : "Citação indireta: sem aspas.";
      const av = $("c-avisos");
      av.innerHTML = r.avisos.map((a) => `<li>${esc(a)}</li>`).join("");
      av.hidden = !r.avisos.length;
      $("c-copiar").disabled = !(r.html || r.chamada);
      $("c-copiar-chamada").disabled = !r.chamada;
    }

    async function copiar(html, texto, msg) {
      try {
        if (navigator.clipboard && window.ClipboardItem && html) {
          await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]);
        } else await navigator.clipboard.writeText(texto);
        $("c-status").textContent = msg;
      } catch (e) { $("c-status").textContent = "Não foi possível copiar. Selecione o texto e copie com Ctrl+C."; }
    }

    $("c-copiar").addEventListener("click", () => {
      if (!ultimo) return;
      const corpo = ultimo.html || esc(ultimo.chamada);
      const estilo = ultimo.longa ? "margin-left:4cm;font-size:10pt;line-height:1.15" : "";
      const html = (ultimo.introducao ? `<p>${ultimo.introducao}</p>` : "") + `<p style="${estilo}">${corpo}</p>`;
      copiar(html, ultimo.texto || ultimo.chamada, "Citação copiada." + (ultimo.longa ? " Ao colar no Word, confira o recuo de 4 cm e a fonte menor." : ""));
      if (window.kpEvento) window.kpEvento("cit-copiar");
    });
    $("c-copiar-chamada").addEventListener("click", () => {
      if (ultimo && ultimo.chamada) { copiar("", ultimo.chamada, "Chamada copiada."); if (window.kpEvento) window.kpEvento("cit-copiar-chamada"); }
    });
    $("c-limpar").addEventListener("click", () => {
      campos.forEach((id) => { if (el[id].type === "checkbox") el[id].checked = false; else if (el[id].tagName !== "SELECT") el[id].value = ""; });
      $("c-status").textContent = "";
      atualizar();
    });
    campos.forEach((id) => { el[id].addEventListener("input", atualizar); el[id].addEventListener("change", atualizar); });
    atualizar();
  });
})(typeof window !== "undefined" ? window : globalThis);

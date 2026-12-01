/* Mapa de referências do Kit Pesquisador (no estilo do Connected Papers e do Litmaps).
   Monta, no navegador do visitante, a rede de citações de uma obra: o que ela citou (até 3 gerações para trás)
   e quem a citou (até 3 gerações para frente), com dados do OpenAlex, do Crossref e do Semantic Scholar.
   A lógica (identificar a obra, mesclar as bases, medir a similaridade, agrupar e dispor no plano) fica separada
   da interface para poder ser testada em Node (npm test). */

(function () {
"use strict";

const KM = typeof module !== "undefined" && module.exports ? require("./buscador.js") : window;

const SELECT_MAPA =
  "id,doi,title,display_name,publication_year,type,cited_by_count,open_access,primary_location,authorships,biblio,referenced_works,primary_topic,topics,keywords,abstract_inverted_index,best_oa_location,is_retracted";
const CAMPOS_S2_MAPA = "paperId,title,abstract,authors,year,venue,journal,externalIds,url,citationCount,publicationTypes,isOpenAccess,openAccessPdf";
const LIM_REFS = 600; // referências da obra central (1ª geração para trás)
const LIM_CITANTES = 300; // obras que citam a obra central (1ª geração para frente), as mais citadas
const LOTE_OA = 50;
const CORES = ["#2f6db5", "#c2553a", "#2e8b6e", "#8e5bb5", "#c9962b", "#2b9bb0", "#b54f7f", "#6b7f2e", "#7a5c45"];
const COR_OUTROS = "#98a2ad";
const CORES_GER = { "-3": "#a9c6ea", "-2": "#6d9ed6", "-1": "#2f6db5", 0: "#0f2548", 1: "#c2553a", 2: "#d98b70", 3: "#ecbcaa", exp: "#8e5bb5" };
const COR_CITOU = "#2f6db5";
const COR_CITADO = "#c2553a";

/* ---------- utilidades ---------- */

const idOA = (u) => { const m = String(u || "").match(/W\d+/i); return m ? m[0].toUpperCase() : ""; };
const normTitulo = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
// Número pseudoaleatório estável (mesma obra, mesma posição inicial).
const acaso = (s) => (hash(s) % 100000) / 100000;

// O que o visitante digitou: DOI, ID do OpenAlex, ID do Semantic Scholar ou título.
function interpretarEntrada(t) {
  const x = String(t || "").trim();
  if (!x) return null;
  const doi = KM.extrairDoi(x);
  if (doi) return { tipo: "doi", valor: doi };
  const oa = /\b(W\d{4,})\b/i.exec(x);
  if (oa && (/openalex\.org/i.test(x) || /^W\d+$/i.test(x))) return { tipo: "openalex", valor: oa[1].toUpperCase() };
  const s2 = /semanticscholar\.org\/paper\/(?:[^/?#]*\/)?([0-9a-f]{40})/i.exec(x) || /^([0-9a-f]{40})$/i.exec(x);
  if (s2) return { tipo: "s2", valor: s2[1].toLowerCase() };
  return { tipo: "titulo", valor: x.replace(/\s+/g, " ").slice(0, 300) };
}

// "Sobrenome, ano" para os rótulos do mapa.
function rotuloCurto(n) {
  const a = (n.autores || [])[0];
  let sob = "";
  if (a) sob = a.sobrenome || (a.entidade ? a.nome : String(a.nome || "").trim().split(/\s+/).pop());
  if (!sob && n.textoRef) {
    const t = n.textoRef.split(/[,.;:]/)[0].trim();
    if (t && t.length <= 40) sob = t.charAt(0) + t.slice(1).toLowerCase();
  }
  const r = [sob, n.ano].filter(Boolean).join(", ");
  return r || String(n.titulo || "").slice(0, 28);
}

function rotuloGeracao(g) {
  if (g === null || g === undefined) return "Adicionada por expansão";
  if (g === 0) return "Obra central";
  if (g === -1) return "Citada pela obra central (1ª geração para trás)";
  if (g === 1) return "Cita a obra central (1ª geração para frente)";
  return g < 0 ? `${-g}ª geração para trás` : `${g}ª geração para frente`;
}
const rotuloGerCurto = (g) => (g === null || g === undefined ? "Expansões" : g === 0 ? "Central" : g < 0 ? `${g}` : `+${g}`);

const raioNo = (n) => (n.ger === 0 ? 12 : Math.min(18, 3.6 + 2.7 * Math.log10((n.citacoes || 0) + 1)));

const NF = new Intl.NumberFormat("pt-BR");
// Número com a palavra no singular ou no plural ("1 citação", "2 citações").
const plural = (n, um, varios) => NF.format(n || 0) + " " + ((n || 0) === 1 ? um : varios);

/* ---------- limpeza de metadados ---------- */

const ENTIDADES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", middot: "·", deg: "°", copy: "©", reg: "®", trade: "™", shy: "",
};
function decodificarEntidades(t) {
  return String(t || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    const k = e.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(ENTIDADES, k)) return ENTIDADES[k];
    // Letras acentuadas: &aacute; &Ccedil; &otilde; &uuml; …
    const ac = /^([a-z])(acute|grave|circ|tilde|uml|cedil|ring)$/i.exec(e);
    if (ac) return (ac[1] + String.fromCharCode({ acute: 0x301, grave: 0x300, circ: 0x302, tilde: 0x303, uml: 0x308, cedil: 0x327, ring: 0x30a }[ac[2].toLowerCase()])).normalize("NFC");
    return m;
  });
}
// Tira tags (<i>, <em>, <sup>, <jats:italic>…) e decodifica entidades, mesmo quando vêm codificadas duas vezes.
function limparTexto(t) {
  let s = String(t || "");
  for (let i = 0; i < 2; i++) s = decodificarEntidades(s.replace(/<\/?[a-z][a-z0-9:-]*(\s[^<>]*)?\/?>/gi, ""));
  return limparBarras(s).replace(/\s+/g, " ").trim();
}
// Barras invertidas de escape do BibTeX/LaTeX: acentos ({\'a}, \~{o}, \c{c}), símbolos escapados (\&, \%) e barras soltas
// entre letras ("Religião\ões" vira "Religião/ões") ou antes de vogal acentuada.
const ACENTOS_LATEX = { "'": 0x301, "`": 0x300, "^": 0x302, "~": 0x303, '"': 0x308, c: 0x327 };
function limparBarras(t) {
  let s = String(t || "");
  if (s.indexOf("\\") < 0) return s;
  s = s.replace(/\{?\\([`'^~"c])\s*\{?([a-zA-Z])\}?\}?/g, (m, a, l) => (l + String.fromCharCode(ACENTOS_LATEX[a])).normalize("NFC"));
  s = s.replace(/\\([&%$#_{}])/g, "$1");
  s = s.replace(/(\p{L})\\(?=\p{L})/gu, "$1/");
  s = s.replace(/\\(?=[À-ÖØ-öø-ÿ])/g, "");
  return s.replace(/\\(?=\s|$)/g, "").replace(/[{}]/g, "");
}
// ISBN colado ao nome do autor ("9780190630027; Stephen C. Russell").
const ISBN_INICIO = /^\s*(?:ISBN[:\s]*)?(?:97[89][\d -]{10,16}|\d[\d -]{8,12}[\dXx])\s*[;,:|]?\s*/i;
function limparAutor(nome) {
  let s = limparTexto(nome);
  for (let i = 0; i < 2 && ISBN_INICIO.test(s); i++) s = s.replace(ISBN_INICIO, "");
  return s.replace(/\s*[;,|]\s*(?:ISBN[:\s]*)?97[89][\d -]{10,16}$/i, "").trim();
}
const SIGLAS = new Set(("YHWH DOI ABNT PDF DNA RNA HIV AIDS USA EUA UK EU ONU UNESCO OECD OCDE NATO OTAN URSS USSR IBGE IPEA SUS " +
  "COVID USP UNICAMP UFRJ UFSC FURB CNPQ CAPES I II III IV VI VII VIII IX XI XII XIII XIV XV XVI XVII XVIII XIX XX XXI").split(" "));
// Título todo em maiúsculas vira caixa de frase, preservando siglas e algarismos romanos.
function corrigirCaixaAlta(t) {
  const s = String(t || "");
  const letras = s.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "");
  if (s.length <= 15 || letras.length < 8 || letras !== letras.toUpperCase()) return s;
  let inicio = true;
  return s.split(/(\s+)/).map((p) => {
    if (!p || /^\s+$/.test(p)) return p;
    const nucleo = p.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9]/g, "");
    let r;
    if (SIGLAS.has(nucleo.toUpperCase()) || /^[A-Z]{1,4}\d+$/.test(nucleo)) r = p;
    else {
      r = p.toLowerCase();
      if (inicio) r = r.replace(/[a-zà-öø-ÿ]/, (c) => c.toUpperCase());
    }
    inicio = /[:.?!]$/.test(p);
    return r;
  }).join("");
}
const GENERICOS = new Set(("conclusion conclusions summary introduction index preface bibliography references foreword acknowledgments " +
  "acknowledgements epilogue prologue appendix contents notes abstract conclusao conclusoes introducao indice prefacio bibliografia " +
  "referencias sumario apresentacao resumo notas posfacio agradecimentos").split(" ")
  .concat(["front matter", "back matter", "all book", "table of contents", "consideracoes finais", "list of figures", "list of tables"]));
// Título que é só um rótulo de parte de livro ("Front Matter", "All Book"…).
const ehGenerico = (titulo) => GENERICOS.has(normTitulo(titulo));
// Capítulo com título genérico ("Conclusion") ganha o nome do livro entre parênteses.
function tituloComContexto(titulo, fonte) {
  const t = String(titulo || "").trim();
  if (fonte && !t.includes("(") && GENERICOS.has(normTitulo(t))) return t + " (" + fonte + ")";
  return t;
}
// Camada de limpeza aplicada a toda obra antes de entrar no grafo ou nas listas (pode ser aplicada mais de uma vez).
function sanear(o) {
  if (!o) return o;
  const fonte = corrigirCaixaAlta(limparTexto(o.fonte));
  const autores = (o.autores || [])
    .map((a) => ({ ...a, nome: limparAutor(a.nome), ...(a.sobrenome ? { sobrenome: limparAutor(a.sobrenome) } : {}), ...(a.dado ? { dado: limparTexto(a.dado) } : {}) }))
    .filter((a) => a.nome);
  let titulo = limparTexto(o.titulo);
  if (!o.tituloDoTexto) titulo = tituloComContexto(corrigirCaixaAlta(titulo), fonte);
  const saida = { ...o, titulo: titulo || "(sem título)", fonte, autores };
  if (o.textoRef) saida.textoRef = limparTexto(o.textoRef);
  return saida;
}

// Vetor SPECTER2 normalizado (comprimento 1), para a similaridade de cosseno virar um produto escalar.
function normalizarVetor(v) {
  if (!Array.isArray(v) || !v.length) return null;
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s);
  if (!n) return null;
  return Float32Array.from(v, (x) => x / n);
}
/* ---------- similaridade semântica, nível 1: tópicos do OpenAlex + TF-IDF (instantâneo, sem rede) ---------- */

// Palavras vazias em português, inglês e espanhol (já sem acentos, como saem de normTitulo).
const VAZIAS = new Set((
  "a o e de da do das dos em no na nos nas um uma uns umas para por pelo pela pelos pelas com sem sobre entre como que se ao aos " +
  "sua seu suas seus este esta estes estas esse essa esses essas isso isto aquele aquela ele ela eles elas nao mais muito mas ou " +
  "tambem ja ser sao foi foram ter tem ha onde quando qual quais cujo cuja ate apos desde durante contra sob perante seus " +
  "the of and in on for to an with from by at as its is are be or into via toward towards between this that these those it we our " +
  "their they he she his her was were been being has have had not but which who whom what when where how than then also such can may " +
  "el la los las unos unas y del al su sus estos ese esa esos esas lo le les pero u fue fueron hay donde cual cuales hasta segun " +
  "study studies analysis approach paper article estudo estudos analise artigo pesquisa research investigacion estudio analisis " +
  "case caso casos based using use new novo nova"
).split(" "));

// Termos de um texto: minúsculas, sem acento nem pontuação, sem palavras vazias; plural simples em -s cortado.
function tokenizar(t) {
  const saida = [];
  for (const w of normTitulo(t).split(" ")) {
    if (w.length < 3 || VAZIAS.has(w) || /^\d+$/.test(w)) continue;
    saida.push(w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  }
  return saida;
}

// Vetores TF-IDF (título com peso 2, resumo com peso 1), normalizados.
function vetoresTfIdf(nos) {
  const docs = nos.map((n) => {
    const m = new Map();
    for (const w of tokenizar(n.titulo)) m.set(w, (m.get(w) || 0) + 2);
    for (const w of tokenizar(String(n.resumo || "").slice(0, 3000))) m.set(w, (m.get(w) || 0) + 1);
    return m;
  });
  const df = new Map();
  for (const d of docs) for (const w of d.keys()) df.set(w, (df.get(w) || 0) + 1);
  const N = docs.length;
  return docs.map((d) => {
    const v = new Map();
    let s = 0;
    for (const [w, tf] of d) { const x = (1 + Math.log(tf)) * Math.log((1 + N) / (1 + df.get(w))); if (x > 0) { v.set(w, x); s += x * x; } }
    const r = Math.sqrt(s) || 1;
    for (const [w, x] of v) v.set(w, x / r);
    return v.size ? v : null;
  });
}

// Vetor de taxonomia: tópicos (peso = score), subáreas e áreas (pesos menores) e palavras-chave do OpenAlex.
function vetorTaxonomia(n) {
  const v = new Map();
  const somar = (k, x) => { if (k && x > 0) v.set(k, (v.get(k) || 0) + x); };
  for (const t of n.topicosOA || []) { somar("t:" + t.id, t.score || 0.5); somar("s:" + t.sub, 0.4 * (t.score || 0.5)); somar("f:" + t.campo, 0.15 * (t.score || 0.5)); }
  for (const k of n.palavrasOA || []) somar("k:" + k.nome, 0.6 * (k.score || 0.5));
  if (!v.size && n.topico) { somar("tn:" + normTitulo(n.topico), 1); somar("an:" + normTitulo(n.area), 0.4); }
  if (!v.size) return null;
  let s = 0;
  for (const x of v.values()) s += x * x;
  const r = Math.sqrt(s);
  for (const [k, x] of v) v.set(k, x / r);
  return v;
}

// Produtos escalares entre todos os pares de vetores esparsos, por índice invertido. Termos presentes em quase todas as obras
// (mais de 400) quase não distinguem nada e ficam de fora, para manter o cálculo rápido.
function produtosEsparsos(vetores, N) {
  const indice = new Map();
  vetores.forEach((v, i) => { if (v) for (const [k, w] of v) { if (!indice.has(k)) indice.set(k, []); indice.get(k).push(i, w); } });
  const out = new Map();
  for (const l of indice.values()) {
    if (l.length < 4 || l.length > 800) continue;
    for (let a = 0; a < l.length; a += 2) for (let b = a + 2; b < l.length; b += 2) {
      const key = l[a] * N + l[b];
      out.set(key, (out.get(key) || 0) + l[a + 1] * l[b + 1]);
    }
  }
  return out;
}

// Similaridade do nível 1 por par (chave i*N+j, i<j): 0,5 × tópicos + 0,5 × TF-IDF quando as duas obras têm tópicos do OpenAlex;
// só TF-IDF quando falta (obras só do Crossref ou do Semantic Scholar).
function similaridadeNivel1(nos) {
  const N = nos.length;
  const tax = nos.map(vetorTaxonomia), tf = vetoresTfIdf(nos);
  const pt = produtosEsparsos(tax, N), pf = produtosEsparsos(tf, N);
  const out = new Map();
  const chaves = new Set([...pt.keys(), ...pf.keys()]);
  for (const key of chaves) {
    const i = Math.floor(key / N), j = key % N;
    const ambos = tax[i] && tax[j];
    out.set(key, ambos ? 0.5 * (pt.get(key) || 0) + 0.5 * (pf.get(key) || 0) : pf.get(key) || 0);
  }
  return out;
}

function cosseno(a, b) {
  let c = 0;
  for (let i = 0; i < a.length; i++) c += a[i] * b[i];
  return c;
}

/* ---------- conversão das respostas das bases ---------- */

function obraDeOpenAlex(w) {
  const r = KM.normalizarOpenAlex(w);
  const t = w.primary_topic || {};
  return sanear({
    ...r,
    oa: idOA(w.id),
    refsOA: Array.isArray(w.referenced_works) ? w.referenced_works.map(idOA).filter(Boolean) : null,
    topico: t.display_name || "",
    area: (t.subfield && t.subfield.display_name) || "",
    campo: (t.field && t.field.display_name) || "",
    // Taxonomia do OpenAlex para a similaridade do nível 1: tópicos (com subárea e área) e palavras-chave, cada um com o seu peso.
    topicosOA: (Array.isArray(w.topics) ? w.topics : []).map((x) => ({
      id: idOA(x.id) || String(x.id || "").split("/").pop(), score: Number(x.score) || 0,
      sub: String((x.subfield && x.subfield.id) || "").split("/").pop(), campo: String((x.field && x.field.id) || "").split("/").pop(),
    })).filter((x) => x.id),
    palavrasOA: (Array.isArray(w.keywords) ? w.keywords : []).map((x) => ({ nome: normTitulo(x.display_name || x.keyword || ""), score: Number(x.score) || 0 })).filter((x) => x.nome),
    bases: ["openalex"],
  });
}

function obraDeSemantic(p) {
  const r = KM.normalizarSemantic(p);
  return sanear({ ...r, s2: p.paperId || "", bases: ["semantic"] });
}

function obraDeCrossref(it) {
  return sanear({ ...KM.normalizarCrossref(it), bases: ["crossref"] });
}

// Item da lista "reference" do Crossref (pode vir só com DOI, só com o texto da referência ou com campos soltos).
function obraDeReferenciaCrossref(ref) {
  const doi = KM.limparDoi(ref.DOI || "");
  const texto = String(ref.unstructured || "").replace(/\s+/g, " ").trim();
  const titulo = ref["article-title"] || ref["volume-title"] || ref["series-title"] || "";
  const mAno = texto.match(/\b(1[5-9]\d\d|20[0-4]\d)\b/);
  const ano = parseInt(ref.year, 10) || (mAno ? Number(mAno[1]) : null);
  return sanear({
    id: doi,
    titulo: titulo || (texto ? texto.slice(0, 200) : doi ? `DOI ${doi}` : "(referência sem título)"),
    tituloDoTexto: !titulo,
    autores: ref.author ? [{ nome: String(ref.author) }] : [],
    fonte: ref["journal-title"] || "",
    ano,
    tipo: "",
    doi,
    url: doi ? `https://doi.org/${doi}` : "",
    citacoes: 0,
    textoRef: texto,
    bases: ["crossref"],
  });
}

/* ---------- grafo ---------- */

function novoGrafo() {
  return { nos: new Map(), porOA: new Map(), porS2: new Map(), porDoi: new Map(), porTitulo: new Map(), explicitas: new Set(), semente: "", seq: 0, info: {} };
}

const chaveTitulo = (o) => {
  if (o.tituloDoTexto) return "";
  const t = normTitulo(o.titulo);
  return t.length >= 12 ? `${t}|${o.ano || ""}` : "";
};

function acharNo(G, o) {
  const doi = String(o.doi || "").toLowerCase();
  if (doi && G.porDoi.has(doi)) return G.porDoi.get(doi);
  if (o.oa && G.porOA.has(o.oa)) return G.porOA.get(o.oa);
  if (o.s2 && G.porS2.has(o.s2)) return G.porS2.get(o.s2);
  const tk = chaveTitulo(o);
  if (tk && G.porTitulo.has(tk)) return G.porTitulo.get(tk);
  return "";
}

function indexar(G, ch, o) {
  if (o.doi) G.porDoi.set(String(o.doi).toLowerCase(), ch);
  if (o.oa) G.porOA.set(o.oa, ch);
  if (o.s2) G.porS2.set(o.s2, ch);
  const tk = chaveTitulo(o);
  if (tk && !G.porTitulo.has(tk)) G.porTitulo.set(tk, ch);
}

function mesclarCampos(n, o) {
  for (const k of ["doi", "oa", "s2", "fonte", "tipo", "url", "pdf", "urlAberta", "topico", "area", "campo", "volume", "numero", "paginas", "urlS2", "textoRef", "resumo"]) {
    if (!n[k] && o[k]) n[k] = o[k];
  }
  if ((!n.topicosOA || !n.topicosOA.length) && o.topicosOA && o.topicosOA.length) n.topicosOA = o.topicosOA;
  if ((!n.palavrasOA || !n.palavrasOA.length) && o.palavrasOA && o.palavrasOA.length) n.palavrasOA = o.palavrasOA;
  if ((n.tituloDoTexto || !n.titulo || n.titulo === "(sem título)") && o.titulo && !o.tituloDoTexto) { n.titulo = o.titulo; n.tituloDoTexto = false; }
  if ((!n.autores || !n.autores.length) && o.autores && o.autores.length) n.autores = o.autores;
  if (!n.ano && o.ano) n.ano = o.ano;
  n.citacoes = Math.max(n.citacoes || 0, o.citacoes || 0);
  if (o.aberto) n.aberto = true;
  if (o.refsOA && !n.refsOA) n.refsOA = o.refsOA;
  n.bases = [...new Set([...(n.bases || []), ...(o.bases || [])])];
}

const distGer = (g) => (g === null || g === undefined ? 99 : Math.abs(g));

// Acrescenta a obra ao grafo ou mescla com a que já está lá (mesmo DOI, ID ou título e ano). Devolve a chave do nó.
function adicionarObra(G, obra, ger) {
  const o = sanear(obra);
  // Rótulo genérico sem o livro de origem não diz nada: fica fora do mapa (devolve "", que ligar() ignora).
  if (ger !== 0 && !o.fonte && !o.tituloDoTexto && ehGenerico(o.titulo) && !acharNo(G, o)) return "";
  const ch = acharNo(G, o);
  if (ch) {
    const n = G.nos.get(ch);
    mesclarCampos(n, o);
    if (distGer(ger) < distGer(n.ger)) n.ger = ger;
    indexar(G, ch, n);
    return ch;
  }
  const nova = "n" + ++G.seq;
  const n = { ...o, chave: nova, ger, bases: [...new Set(o.bases || [])], autores: o.autores || [] };
  G.nos.set(nova, n);
  indexar(G, nova, n);
  return nova;
}

function ligar(G, citante, citado) {
  if (citante && citado && citante !== citado) G.explicitas.add(citante + ">" + citado);
}

// Todas as citações entre obras do mapa: as listas de referências do OpenAlex e as ligações vistas no Crossref e no S2.
function arestas(G) {
  const s = new Set(G.explicitas);
  for (const [ch, n] of G.nos) {
    if (!n.refsOA) continue;
    for (const r of n.refsOA) { const alvo = G.porOA.get(r); if (alvo && alvo !== ch) s.add(ch + ">" + alvo); }
  }
  return [...s].filter((k) => { const [a, b] = k.split(">"); return G.nos.has(a) && G.nos.has(b); }).map((k) => { const [de, para] = k.split(">"); return { de, para }; });
}

// Referências que o Crossref só deu como texto e que repetem uma obra já identificada (o título aparece no texto):
// a obra identificada fica, com o texto original guardado.
function unirTextos(G) {
  const textos = [...G.nos.values()].filter((n) => n.tituloDoTexto && !n.oa && !n.s2 && !n.doi && n.textoRef);
  if (!textos.length) return 0;
  const alvos = [...G.nos.values()].filter((n) => !n.tituloDoTexto && n.chave !== G.semente).map((n) => [n, normTitulo(n.titulo)]).filter(([, t]) => t.length >= 18);
  let unidas = 0;
  for (const t of textos) {
    const tx = normTitulo(t.textoRef);
    const achado = alvos.find(([n, tt]) => tx.includes(tt) && (!t.ano || !n.ano || Math.abs(t.ano - n.ano) <= 1));
    if (!achado) continue;
    const [n] = achado;
    if (!n.textoRef) n.textoRef = t.textoRef;
    n.bases = [...new Set([...(n.bases || []), ...(t.bases || [])])];
    if (distGer(t.ger) < distGer(n.ger)) n.ger = t.ger;
    for (const k of [...G.explicitas]) {
      const [a, b] = k.split(">");
      if (a !== t.chave && b !== t.chave) continue;
      G.explicitas.delete(k);
      ligar(G, a === t.chave ? n.chave : a, b === t.chave ? n.chave : b);
    }
    G.nos.delete(t.chave);
    unidas++;
  }
  return unidas;
}

// Tira uma obra do grafo (e dos índices e ligações explícitas).
function removerNo(G, ch) {
  G.nos.delete(ch);
  for (const m of [G.porOA, G.porS2, G.porDoi, G.porTitulo]) for (const [k, v] of m) if (v === ch) m.delete(k);
  for (const k of [...G.explicitas]) { const [a, b] = k.split(">"); if (a === ch || b === ch) G.explicitas.delete(k); }
}

// Mantém só as «limite» obras mais citadas de uma geração (as bases somadas podem passar do limite).
function limitarGeracao(G, ger, limite) {
  const l = [...G.nos.values()].filter((n) => n.ger === ger).sort((a, b) => (b.citacoes || 0) - (a.citacoes || 0));
  for (const n of l.slice(limite)) removerNo(G, n.chave);
  return Math.max(0, l.length - limite);
}

// Conta quantas listas trazem cada ID (fora de `excluir`); mais frequentes primeiro.
function contarCandidatos(listas, excluir) {
  const m = new Map();
  for (const l of listas) for (const id of new Set(l || [])) if (id && !(excluir && excluir.has(id))) m.set(id, (m.get(id) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([id, n]) => ({ id, n }));
}

/* ---------- similaridade (acoplamento bibliográfico + cocitação + citação direta) ---------- */

function calcularSimilaridade(G, k, vetores) {
  const K = k || 6;
  const nos = [...G.nos.values()];
  const N = nos.length;
  const idx = new Map(nos.map((n, i) => [n.chave, i]));
  const pares = new Map();
  const somar = (i, j, w) => { if (i === j || !w) return; const key = Math.min(i, j) * N + Math.max(i, j); pares.set(key, (pares.get(key) || 0) + w); };
  const contarPares = (listas, destino) => {
    for (const l of listas) {
      if (l.length < 2 || l.length > 200) continue;
      for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) {
        const key = Math.min(l[a], l[b]) * N + Math.max(l[a], l[b]);
        destino.set(key, (destino.get(key) || 0) + 1);
      }
    }
  };
  // Acoplamento: referências em comum (listas completas do OpenAlex, mesmo fora do mapa).
  const porRef = new Map();
  nos.forEach((n, i) => { if (n.refsOA) for (const r of new Set(n.refsOA)) { if (!porRef.has(r)) porRef.set(r, []); porRef.get(r).push(i); } });
  const acopl = new Map();
  contarPares(porRef.values(), acopl);
  for (const [key, c] of acopl) {
    const i = Math.floor(key / N), j = key % N;
    somar(i, j, 0.55 * (c / Math.sqrt(nos[i].refsOA.length * nos[j].refsOA.length)));
  }
  // Cocitação: obras do mapa citadas juntas por outra obra do mapa.
  const E = arestas(G).map((e) => [idx.get(e.de), idx.get(e.para)]);
  const citados = new Map(), grauEnt = new Float64Array(N), grauSai = new Float64Array(N);
  for (const [a, b] of E) { if (!citados.has(a)) citados.set(a, []); citados.get(a).push(b); grauEnt[b]++; grauSai[a]++; }
  const cocit = new Map();
  contarPares(citados.values(), cocit);
  for (const [key, c] of cocit) { const i = Math.floor(key / N), j = key % N; somar(i, j, 0.45 * (c / Math.sqrt(grauEnt[i] * grauEnt[j]))); }
  // Citação direta.
  for (const [a, b] of E) somar(a, b, 0.3);
  // Similaridade semântica em cascata: para cada par vale a fonte mais profunda disponível —
  // SPECTER2 (Semantic Scholar) > E5 multilíngue local > nível 1 (tópicos do OpenAlex + TF-IDF).
  // Cada fonte tem escala própria; o valor é convertido numa intensidade de 0 a 1 antes de entrar nas forças do mapa.
  // `sem` guarda [i, j, intensidade, fonte] para desenhar as ligações tracejadas.
  const camadas = vetores instanceof Map ? { specter: vetores } : vetores || {};
  const sem = [];
  const feitos = new Set();
  const intensidade = (c, base, faixa) => Math.max(0, Math.min(1, (c - base) / faixa));
  const registrar = (i, j, s, fonte, peso) => { if (s <= 0) return; sem.push([Math.min(i, j), Math.max(i, j), s, fonte]); somar(i, j, peso * s); };
  for (const [nome, mapa, base, faixa] of [["specter", camadas.specter, 0.75, 0.25], ["e5", camadas.e5, 0.82, 0.13]]) {
    if (!mapa || mapa.size < 2) continue;
    const com = [];
    nos.forEach((n, i) => { const v = mapa.get(n.chave); if (v) com.push([i, v]); });
    for (let a = 0; a < com.length; a++) for (let b = a + 1; b < com.length; b++) {
      const i = com[a][0], j = com[b][0], key = Math.min(i, j) * N + Math.max(i, j);
      if (feitos.has(key)) continue;
      feitos.add(key);
      registrar(i, j, intensidade(cosseno(com[a][1], com[b][1]), base, faixa), nome, 0.6);
    }
  }
  for (const [key, c] of similaridadeNivel1(nos)) {
    if (feitos.has(key)) continue;
    registrar(Math.floor(key / N), key % N, intensidade(c, 0.12, 0.48), "n1", 0.45);
  }
  // Mantém os K vizinhos mais parecidos de cada obra (grafo simétrico).
  const viz = Array.from({ length: N }, () => []);
  for (const [key, w] of pares) { const i = Math.floor(key / N), j = key % N; viz[i].push([j, w]); viz[j].push([i, w]); }
  const adj = Array.from({ length: N }, () => new Map());
  viz.forEach((l, i) => { l.sort((a, b) => b[1] - a[1]); for (const [j, w] of l.slice(0, K)) { adj[i].set(j, w); adj[j].set(i, w); } });
  const s = idx.get(G.semente);
  const simSemente = new Float64Array(N);
  if (s !== undefined) for (const [key, w] of pares) { const i = Math.floor(key / N), j = key % N; if (i === s) simSemente[j] = w; else if (j === s) simSemente[i] = w; }
  return { nos, idx, adj, E, simSemente, grauEnt, grauSai, sem };
}

// Comunidades por modularidade (método de Louvain, até 3 níveis).
function comunidades(adj, gama) {
  const g = gama || 1;
  const moverLocal = (A) => {
    const N = A.length;
    const k = new Float64Array(N);
    let m2 = 0;
    for (let i = 0; i < N; i++) { for (const [j, w] of A[i]) k[i] += j === i ? 2 * w : w; m2 += k[i]; }
    const com = Int32Array.from({ length: N }, (_, i) => i);
    if (!m2) return Array.from(com);
    const tot = Float64Array.from(k);
    for (let it = 0; it < 25; it++) {
      let mudou = 0;
      for (let i = 0; i < N; i++) {
        const ci = com[i];
        const pesos = new Map();
        for (const [j, w] of A[i]) if (j !== i) pesos.set(com[j], (pesos.get(com[j]) || 0) + w);
        tot[ci] -= k[i];
        let melhor = ci, ganho = (pesos.get(ci) || 0) - (g * tot[ci] * k[i]) / m2;
        for (const [c, w] of pesos) { const d = w - (g * tot[c] * k[i]) / m2; if (d > ganho + 1e-12 || (Math.abs(d - ganho) <= 1e-12 && c < melhor && d > 0)) { ganho = d; melhor = c; } }
        tot[melhor] += k[i];
        if (melhor !== ci) { com[i] = melhor; mudou++; }
      }
      if (!mudou) break;
    }
    return Array.from(com);
  };
  let rotulo = Array.from({ length: adj.length }, (_, i) => i);
  let A = adj;
  for (let nivel = 0; nivel < 3; nivel++) {
    const c = moverLocal(A);
    const ids = [...new Set(c)];
    if (ids.length === A.length) break;
    const novo = new Map(ids.map((x, i) => [x, i]));
    rotulo = rotulo.map((r) => novo.get(c[r]));
    const B = Array.from({ length: ids.length }, () => new Map());
    A.forEach((m, i) => { for (const [j, w] of m) { const a = novo.get(c[i]), b = novo.get(c[j]); B[a].set(b, (B[a].get(b) || 0) + w); } });
    A = B;
  }
  return rotulo;
}

const PARADAS = new Set(("a o e de da do das dos em no na nos nas um uma para por com sem sobre entre como que se ao aos " +
  "the of and in on for to an with from by at as its is are be or into via toward towards between " +
  "la le les el los las del des et en y un une der die das und von zu im al il di della").split(" "));

function palavrasChave(titulos, n) {
  const m = new Map();
  for (const t of titulos) for (const w of new Set(normTitulo(t).split(" "))) if (w.length > 3 && !PARADAS.has(w) && !/^\d+$/.test(w)) m.set(w, (m.get(w) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n || 2).map(([w]) => w);
}

// Palavras mais típicas de um grupo em comparação com o mapa todo.
function palavrasDistintivas(membros, todos, n) {
  const freq = (lista) => { const m = new Map(); for (const o of lista) for (const w of new Set(normTitulo(o.titulo).split(" "))) if (w.length > 3 && !PARADAS.has(w) && !/^\d+$/.test(w)) m.set(w, (m.get(w) || 0) + 1); return m; };
  const fg = freq(membros), ft = freq(todos);
  return [...fg.entries()]
    .filter(([, c]) => c >= 2)
    .map(([w, c]) => [w, c / membros.length - (ft.get(w) || 0) / todos.length])
    .filter(([, sc]) => sc > 0.15)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n || 1)
    .map(([w]) => w);
}

// Nome de um agrupamento por relação: o tópico ou a área mais comum no OpenAlex; senão, palavras dos títulos.
function nomearGrupo(membros) {
  const conta = (campo) => {
    const m = new Map();
    for (const n of membros) if (n[campo]) m.set(n[campo], (m.get(n[campo]) || 0) + 1);
    const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] / membros.length >= limite ? top[0] : "";
  };
  let limite = 0.25;
  const topico = conta("topico");
  limite = 0.2;
  const nome = topico || conta("area");
  if (nome) return nome;
  const p = palavrasChave(membros.map((n) => n.titulo), 2);
  return p.length ? p.map((w) => w[0].toUpperCase() + w.slice(1)).join(" · ") : "Sem rótulo";
}

function ordemCategorias(mapa, limite, comparar) {
  const cats = [...mapa.entries()].sort(comparar || ((a, b) => b[1].length - a[1].length));
  return { principais: cats.slice(0, limite), resto: cats.slice(limite) };
}

// Agrupa as obras do mapa segundo o modo escolhido. Devolve o grupo de cada nó e a lista de grupos com cor e nome.
function agrupar(G, sim, modo) {
  const nos = sim.nos;
  const grupoDe = new Map();
  const grupos = [];
  const fechar = (pares, cores) => {
    pares.forEach(([nome, membros], i) => {
      const id = grupos.length;
      grupos.push({ id, nome, cor: cores ? cores(nome, i) : CORES[i % CORES.length], n: membros.length });
      for (const n of membros) grupoDe.set(n.chave, id);
    });
  };
  const comResto = (mapa, limite, comparar, nomeResto, cores) => {
    const { principais, resto } = ordemCategorias(mapa, limite, comparar);
    fechar(principais, cores);
    const sobra = resto.flatMap(([, m]) => m);
    if (sobra.length) fechar([[nomeResto || "Outros", sobra]], () => COR_OUTROS);
  };
  const porCampo = (fn) => { const m = new Map(); for (const n of nos) { const k = fn(n); if (!m.has(k)) m.set(k, []); m.get(k).push(n); } return m; };

  if (modo === "geracao") {
    const m = porCampo((n) => (n.ger === null || n.ger === undefined ? "exp" : String(n.ger)));
    const ordem = (k) => (k === "exp" ? 99 : Number(k));
    const pares = [...m.entries()].sort((a, b) => ordem(a[0]) - ordem(b[0])).map(([k, l]) => [k === "exp" ? "Expansões" : rotuloGeracao(Number(k)).replace(/ \(.*\)$/, ""), l, k]);
    pares.forEach(([nome, membros, k]) => { const id = grupos.length; grupos.push({ id, nome, cor: CORES_GER[k] || COR_OUTROS, n: membros.length }); for (const n of membros) grupoDe.set(n.chave, id); });
  } else if (modo === "vinculo") {
    const s = G.semente;
    const citou = new Set(), citado = new Set();
    for (const e of sim.E) { const a = nos[e[0]].chave, b = nos[e[1]].chave; if (a === s) citou.add(b); if (b === s) citado.add(a); }
    const m = porCampo((n) => (n.chave === s ? "0" : citou.has(n.chave) && citado.has(n.chave) ? "3" : citou.has(n.chave) ? "1" : citado.has(n.chave) ? "2" : "4"));
    const nomes = { 0: "Obra central", 1: "Citada pela obra central", 2: "Cita a obra central", 3: "Cita e é citada", 4: "Ligação indireta" };
    const cores = { 0: CORES_GER[0], 1: COR_CITOU, 2: COR_CITADO, 3: "#8e5bb5", 4: COR_OUTROS };
    [...m.entries()].sort((a, b) => a[0] - b[0]).forEach(([k, membros]) => { const id = grupos.length; grupos.push({ id, nome: nomes[k], cor: cores[k], n: membros.length }); for (const n of membros) grupoDe.set(n.chave, id); });
  } else if (modo === "area") {
    comResto(porCampo((n) => n.area || n.campo || "Sem área informada"), 9);
  } else if (modo === "fonte") {
    comResto(porCampo((n) => n.fonte || "Sem periódico ou editora"), 9);
  } else if (modo === "decada") {
    const m = porCampo((n) => (n.ano ? String(Math.floor(n.ano / 10) * 10) : "s/d"));
    const chaves = [...m.keys()].filter((k) => k !== "s/d").sort();
    const decadas = chaves.slice(-8);
    const antigas = chaves.slice(0, -8);
    const pares = [];
    if (antigas.length) pares.push([`Até ${Number(antigas[antigas.length - 1]) + 9}`, antigas.flatMap((k) => m.get(k))]);
    for (const k of decadas) pares.push([`Década de ${k}`, m.get(k)]);
    const total = pares.length;
    const cor = (_, i) => misturar("#e7c79a", "#5b3415", total > 1 ? i / (total - 1) : 1);
    fechar(pares, cor);
    if (m.has("s/d")) fechar([["Sem ano", m.get("s/d")]], () => COR_OUTROS);
  } else {
    // Relação: comunidades do grafo de similaridade; grupos pequenos vão para o vizinho mais ligado.
    const rot = comunidades(sim.adj);
    const tam = new Map();
    rot.forEach((r) => tam.set(r, (tam.get(r) || 0) + 1));
    for (let i = 0; i < rot.length; i++) {
      if (tam.get(rot[i]) >= 3) continue;
      const pesos = new Map();
      for (const [j, w] of sim.adj[i]) if (tam.get(rot[j]) >= 3) pesos.set(rot[j], (pesos.get(rot[j]) || 0) + w);
      const melhor = [...pesos.entries()].sort((a, b) => b[1] - a[1])[0];
      if (melhor) rot[i] = melhor[0];
    }
    const m = new Map();
    rot.forEach((r, i) => { const k = tam.get(r) >= 3 ? r : "solta"; if (!m.has(k)) m.set(k, []); m.get(k).push(nos[i]); });
    const soltas = m.get("solta") || [];
    m.delete("solta");
    const ordenadas = [...m.values()].sort((a, b) => b.length - a.length);
    const principais = ordenadas.slice(0, 9);
    const resto = ordenadas.slice(9).flat().concat(soltas);
    const usados = new Map();
    const pares = principais.map((membros) => {
      let nome = nomearGrupo(membros);
      if (usados.has(nome)) {
        const p = palavrasDistintivas(membros, nos, 1)[0];
        const n = usados.get(nome) + 1;
        nome = p && !nome.toLowerCase().includes(p) ? nome + " · " + p : nome + " " + n;
        usados.set(nomearGrupo(membros), n);
      } else usados.set(nome, 1);
      return [nome, membros];
    });
    fechar(pares);
    if (resto.length) fechar([["Outras obras", resto]], () => COR_OUTROS);
  }
  return { grupoDe, grupos };
}

function misturar(c1, c2, t) {
  const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
  const canal = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return "#" + [16, 8, 0].map((s) => canal(s).toString(16).padStart(2, "0")).join("");
}

/* ---------- disposição no plano ---------- */

// Linha do tempo (como no Litmaps): ano no eixo horizontal, citações (escala log) no vertical.
function layoutTempo(nos, L, A) {
  const anos = nos.map((n) => n.ano).filter(Boolean);
  const min = anos.length ? Math.min(...anos) : 2000, max = anos.length ? Math.max(...anos) : 2001;
  const span = Math.max(1, max - min);
  const maxC = Math.log10(Math.max(1, ...nos.map((n) => n.citacoes || 0)) + 1) || 1;
  const pos = new Map();
  for (const n of nos) {
    const x = n.ano ? ((n.ano - min) / span) * L : -L * 0.08;
    const y = A - (Math.log10((n.citacoes || 0) + 1) / maxC) * A;
    pos.set(n.chave, { x: x + (acaso(n.chave) - 0.5) * (L / span) * 0.6, y });
  }
  separar(nos, pos, 30);
  return { pos, eixo: { min, max, maxC, L, A } };
}

// Gerações: uma coluna por geração (−3 … +3), ordenada por grupo e citações.
function layoutGeracoes(nos, grupoDe) {
  const col = new Map();
  for (const n of nos) { const g = n.ger === null || n.ger === undefined ? 4 : n.ger; if (!col.has(g)) col.set(g, []); col.get(g).push(n); }
  const pos = new Map();
  const LARG = 300, PASSO = 26, POR_SUB = 36;
  for (const [g, lista] of col) {
    lista.sort((a, b) => (grupoDe.get(a.chave) - grupoDe.get(b.chave)) || (b.citacoes || 0) - (a.citacoes || 0));
    const subs = Math.ceil(lista.length / POR_SUB);
    const largSub = subs > 1 ? Math.min(34, (LARG - 60) / (subs - 1)) : 0;
    lista.forEach((n, i) => {
      const s = Math.floor(i / POR_SUB), k = i % POR_SUB;
      const nesta = Math.min(POR_SUB, lista.length - s * POR_SUB);
      pos.set(n.chave, { x: g * LARG + (s - (subs - 1) / 2) * largSub, y: (k - (nesta - 1) / 2) * PASSO });
    });
  }
  return { pos, colunas: [...col.keys()].sort((a, b) => a - b), largura: LARG };
}

// Afasta círculos sobrepostos (usado na linha do tempo).
function separar(nos, pos, iter) {
  const r = nos.map((n) => raioNo(n) + 1.5);
  for (let it = 0; it < iter; it++) {
    let mexeu = false;
    for (let i = 0; i < nos.length; i++) {
      const p = pos.get(nos[i].chave);
      for (let j = i + 1; j < nos.length; j++) {
        const q = pos.get(nos[j].chave);
        const dx = q.x - p.x, dy = q.y - p.y, min = r[i] + r[j];
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01, emp = (min - d) / 2;
        const ux = d2 ? dx / d : 0, uy = d2 ? dy / d : 1;
        p.x -= ux * emp * 0.3; q.x += ux * emp * 0.3; p.y -= uy * emp; q.y += uy * emp;
        mexeu = true;
      }
    }
    if (!mexeu) break;
  }
}

// Simulação de forças (rede de relações, como no Connected Papers): obras parecidas ficam perto, grupos se juntam.
function criarSimulacao(nos, ligas, grupoDe, sementeCh) {
  const N = nos.length;
  const x = new Float64Array(N), y = new Float64Array(N), vx = new Float64Array(N), vy = new Float64Array(N);
  const r = Float64Array.from(nos.map((n) => raioNo(n)));
  const g = Int32Array.from(nos.map((n) => grupoDe.get(n.chave) || 0));
  const nGrupos = Math.max(1, ...g) + 1;
  const fixo = new Uint8Array(N);
  nos.forEach((n, i) => {
    if (n.pos && n.pos.rede) { x[i] = n.pos.rede.x; y[i] = n.pos.rede.y; }
    else {
      const ang = (2 * Math.PI * g[i]) / nGrupos + (acaso(n.chave) - 0.5) * 0.9;
      const raio = n.chave === sementeCh ? 0 : 160 + acaso(n.chave + "r") * 160;
      x[i] = Math.cos(ang) * raio; y[i] = Math.sin(ang) * raio;
    }
    if (n.chave === sementeCh) { x[i] = 0; y[i] = 0; fixo[i] = 1; }
  });
  const sim = { alfa: 1, x, y, fixo };
  sim.passo = () => {
    const a = sim.alfa;
    // repulsão e colisão
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      let dx = x[j] - x[i], dy = y[j] - y[i];
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) { dx = (acaso(i + "," + j) - 0.5); dy = 0.5; d2 = dx * dx + dy * dy; }
      const d = Math.sqrt(d2);
      let f = (650 * a) / d2;
      const min = r[i] + r[j] + 3;
      if (d < min) f += ((min - d) / d) * 0.5;
      const fx = (dx / d) * f, fy = (dy / d) * f;
      vx[i] -= fx; vy[i] -= fy; vx[j] += fx; vy[j] += fy;
    }
    // molas entre obras parecidas
    for (const [i, j, w] of ligas) {
      const dx = x[j] - x[i], dy = y[j] - y[i];
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const alvo = 45 + 110 * (1 - Math.min(1, w));
      const f = ((d - alvo) / d) * 0.035 * a * (0.4 + Math.min(1, w));
      vx[i] += dx * f; vy[i] += dy * f; vx[j] -= dx * f; vy[j] -= dy * f;
    }
    // coesão dos grupos e atração ao centro
    const cx = new Float64Array(nGrupos), cy = new Float64Array(nGrupos), cn = new Float64Array(nGrupos);
    for (let i = 0; i < N; i++) { cx[g[i]] += x[i]; cy[g[i]] += y[i]; cn[g[i]]++; }
    for (let i = 0; i < N; i++) {
      const k = g[i];
      vx[i] += ((cx[k] / cn[k]) - x[i]) * 0.025 * a - x[i] * 0.004 * a;
      vy[i] += ((cy[k] / cn[k]) - y[i]) * 0.025 * a - y[i] * 0.004 * a;
    }
    for (let i = 0; i < N; i++) {
      if (fixo[i]) { vx[i] = vy[i] = 0; continue; }
      vx[i] *= 0.6; vy[i] *= 0.6;
      x[i] += Math.max(-40, Math.min(40, vx[i])); y[i] += Math.max(-40, Math.min(40, vy[i]));
    }
    sim.alfa *= 0.982;
  };
  return sim;
}

/* ---------- listas e números do mapa ---------- */

function ligacoesDe(G, E) {
  const cita = new Map(), citadaPor = new Map();
  for (const e of E) {
    if (!cita.has(e.de)) cita.set(e.de, new Set());
    cita.get(e.de).add(e.para);
    if (!citadaPor.has(e.para)) citadaPor.set(e.para, new Set());
    citadaPor.get(e.para).add(e.de);
  }
  return { cita, citadaPor };
}

// Caminho mais curto (ignorando a direção da citação) de cada obra até a obra central: mapa obra -> obra anterior.
function caminhosAteSemente(semente, lig) {
  const pai = new Map([[semente, ""]]);
  const fila = [semente];
  while (fila.length) {
    const a = fila.shift();
    for (const conj of [lig.cita.get(a), lig.citadaPor.get(a)]) for (const b of conj || []) if (!pai.has(b)) { pai.set(b, a); fila.push(b); }
  }
  return pai;
}
function caminhoAte(pai, ch) {
  if (!pai.has(ch)) return [];
  const c = [ch];
  let x = ch;
  while (pai.get(x)) { x = pai.get(x); c.push(x); }
  return c;
}

function linhaCsv(campos) {
  return campos.map((c) => { const s = String(c === null || c === undefined ? "" : c); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",");
}

function tabelaCsv(nos, grupoNome, lig) {
  const cab = ["geracao", "titulo", "autores", "ano", "periodico_ou_editora", "citacoes", "doi", "openalex", "grupo", "cita_no_mapa", "citada_no_mapa", "bases", "referencia_original"];
  const linhas = nos.map((n) => [
    rotuloGerCurto(n.ger), n.titulo, (n.autores || []).map((a) => a.nome).join("; "), n.ano || "", n.fonte || "", n.citacoes || 0,
    n.doi || "", n.oa || "", grupoNome(n), (lig.cita.get(n.chave) || new Set()).size, (lig.citadaPor.get(n.chave) || new Set()).size,
    (n.bases || []).join("+"), n.textoRef || "",
  ]);
  return String.fromCharCode(0xfeff) + [cab, ...linhas].map(linhaCsv).join("\n") + "\n";
}

/* ---------- URLs das bases ---------- */

function urlOA(base, params, chave, email) {
  const u = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%7C/g, "|").replace(/%3A/g, ":").replace(/%2C/g, ",")}`);
  if (chave) u.push("api_key=" + encodeURIComponent(chave));
  if (email) u.push("mailto=" + encodeURIComponent(email));
  return `${String(base).replace(/\/$/, "")}/works?${u.join("&")}`;
}

const urlS2Lista = (base, id, rel) => `${String(base).replace(/\/$/, "")}/graph/v1/paper/${encodeURI(id)}/${rel}?fields=${CAMPOS_S2_MAPA}&limit=1000`;
const urlS2Obra = (base, id) => `${String(base).replace(/\/$/, "")}/graph/v1/paper/${encodeURI(id)}?fields=${CAMPOS_S2_MAPA}`;
const urlCrossrefObra = (base, doi, email) => `${String(base).replace(/\/$/, "")}/works/${doi.split("/").map(encodeURIComponent).join("/")}${email ? "?mailto=" + encodeURIComponent(email) : ""}`;

/* =====================================================================
   Interface
   ===================================================================== */

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("mapa-form");
    if (!form) return;
    const $ = (id) => document.getElementById(id);
    const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined && x !== null) e.textContent = x; return e; };
    const nf = new Intl.NumberFormat("pt-BR");
    const evento = (n) => { if (window.kpEvento) window.kpEvento("mapa-" + n); };

    const BASE_OA = form.dataset.openalex || "https://api.openalex.org";
    const BASE_CR = form.dataset.crossref || "https://api.crossref.org";
    const BASE_S2 = form.dataset.semantic || "https://api.semanticscholar.org";
    const EMAIL = form.dataset.email || "";
    let chaveOA = "";
    try { chaveOA = localStorage.getItem("kp_openalex_key") || ""; } catch (e) { /* ok */ }

    const entrada = $("mapa-obra"), selTras = $("mapa-tras"), selFrente = $("mapa-frente"), selAmp = $("mapa-amp");
    const usarCR = $("mapa-crossref"), usarS2 = $("mapa-semantic");
    const msg = $("mapa-msg"), escolha = $("mapa-escolha"), area = $("mapa-area");
    const prog = $("mapa-prog"), progBarra = $("mapa-prog-barra"), progRotulo = $("mapa-prog-rotulo"), progPct = $("mapa-prog-pct"), progTrilho = $("mapa-prog-trilho");
    const canvas = $("mapa-canvas"), tela = $("mapa-tela"), dica = $("mapa-dica"), legenda = $("mapa-legenda");
    const detalhe = $("mapa-detalhe"), lista = $("mapa-lista"), resumo = $("mapa-resumo");
    const selAgrupar = $("mapa-agrupar"), selLigacoes = $("mapa-ligacoes"), selOrdemLista = $("mapa-lista-ordem");
    const ctx = canvas.getContext("2d");

    const mostrar = (t, tipo) => { msg.hidden = !t; msg.textContent = t || ""; msg.className = "mensagem" + (tipo ? " " + tipo : ""); };

    /* ----- estado ----- */
    let G = novoGrafo();
    let S = null; // similaridade
    let AG = null; // agrupamento
    let E = []; // arestas
    let LIG = { cita: new Map(), citadaPor: new Map() };
    let disp = "rede";
    let selecionado = "", sobre = "";
    let vis = { k: 1, x: 0, y: 0 };
    let sim = null, animando = false;
    let extraTempo = null, extraGer = null;
    let aba = "citou";
    const gruposOcultos = new Set();
    let gersVisiveis = null;
    let controle = null;
    let ocupado = false;
    const vetores = new Map(); // obra -> vetor SPECTER2 normalizado
    const vetoresE5 = new Map(); // obra -> vetor do modelo multilíngue E5 rodado no navegador (nível 3)
    let caminhos = new Map(); // obra -> obra anterior no caminho até a central
    let geracaoAtual = 0; // muda a cada mapa novo; tarefas em segundo plano de um mapa antigo param
    let gersConhecidas = new Set();
    const statusS2 = { estado: "", vetores: 0 };

    /* ----- rede ----- */
    const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
    async function pegar(url, opcoes) {
      for (let t = 0; t < 3; t++) {
        if (controle && controle.signal.aborted) throw new DOMException("Cancelado", "AbortError");
        const limite = new AbortController();
        const parar = () => limite.abort();
        if (controle) controle.signal.addEventListener("abort", parar, { once: true });
        const relogio = setTimeout(parar, 30000);
        try {
          const r = await fetch(url, { ...(opcoes || {}), signal: limite.signal });
          clearTimeout(relogio);
          if (r.status === 404) return null;
          if ((r.status === 429 || r.status >= 500) && t < 2) { await espera(1500 * (t + 1)); continue; }
          if (!r.ok) throw new Error("HTTP " + r.status);
          return await r.json();
        } catch (e) {
          clearTimeout(relogio);
          if (controle && controle.signal.aborted) throw new DOMException("Cancelado", "AbortError");
          if (t < 2 && e.name !== "AbortError") { await espera(1000); continue; }
          throw e;
        } finally {
          if (controle) controle.signal.removeEventListener("abort", parar);
        }
      }
      return null;
    }

    let progTotal = 0, progFeito = 0;
    function progIniciar(texto) { progTotal = 0; progFeito = 0; prog.hidden = false; progAtualizar(texto); }
    function progAtualizar(texto) {
      if (texto) progRotulo.textContent = texto;
      const p = progTotal ? Math.min(99, Math.round((progFeito / progTotal) * 100)) : 2;
      progBarra.style.width = p + "%";
      progPct.textContent = p + "%";
      progTrilho.setAttribute("aria-valuenow", String(p));
    }
    async function etapa(n, texto, fn) {
      progTotal += n;
      progAtualizar(texto);
      try { return await fn(() => { progFeito++; progAtualizar(); }); } finally { progAtualizar(); }
    }

    async function emParalelo(itens, n, fn) {
      const fila = itens.slice();
      const saida = [];
      await Promise.all(Array.from({ length: Math.min(n, fila.length) }, async () => { while (fila.length) saida.push(await fn(fila.shift())); }));
      return saida;
    }
    const pedacos = (l, n) => { const s = []; for (let i = 0; i < l.length; i += n) s.push(l.slice(i, i + n)); return s; };

    async function loteOA(ids, texto) {
      const grupos = pedacos([...new Set(ids)], LOTE_OA);
      return etapa(grupos.length, texto, async (feito) => {
        const res = await emParalelo(grupos, 3, async (g) => {
          try {
            const j = await pegar(urlOA(BASE_OA, { filter: "openalex:" + g.join("|"), "per-page": String(LOTE_OA), select: SELECT_MAPA }, chaveOA, EMAIL));
            return ((j && j.results) || []).map(obraDeOpenAlex);
          } catch (e) { if (e.name === "AbortError") throw e; avisos.add("Parte das obras não pôde ser lida no OpenAlex."); return []; } finally { feito(); }
        });
        return res.flat();
      });
    }

    async function doisOA(dois, texto) {
      const limpos = [...new Set(dois.map((d) => String(d).toLowerCase()).filter((d) => d && !/[,|]/.test(d)))];
      const grupos = pedacos(limpos, 40);
      return etapa(grupos.length, texto, async (feito) => {
        const res = await emParalelo(grupos, 3, async (g) => {
          try {
            const j = await pegar(urlOA(BASE_OA, { filter: "doi:" + g.join("|"), "per-page": "50", select: SELECT_MAPA }, chaveOA, EMAIL));
            return ((j && j.results) || []).map(obraDeOpenAlex);
          } catch (e) { if (e.name === "AbortError") throw e; return []; } finally { feito(); }
        });
        return res.flat();
      });
    }

    const avisos = new Set();

    /* ----- obra de partida ----- */
    async function buscarCandidatas(titulo) {
      try {
        const j = await pegar(urlOA(BASE_OA, { search: titulo, "per-page": "8", select: SELECT_MAPA }, chaveOA, EMAIL));
        const l = ((j && j.results) || []).map(obraDeOpenAlex);
        if (l.length) return l;
      } catch (e) { if (e.name === "AbortError") throw e; }
      const u = `${BASE_CR.replace(/\/$/, "")}/works?query.bibliographic=${encodeURIComponent(titulo)}&rows=8${EMAIL ? "&mailto=" + encodeURIComponent(EMAIL) : ""}`;
      const j = await pegar(u);
      return (((j && j.message) || {}).items || []).map(obraDeCrossref);
    }

    async function resolverSemente(alvo) {
      let obra = null, registroCR = null;
      const tarefas = [];
      if (alvo.tipo === "openalex") {
        tarefas.push(pegar(urlOA(BASE_OA, { filter: "openalex:" + alvo.valor, select: SELECT_MAPA }, chaveOA, EMAIL)).then((j) => { const w = j && j.results && j.results[0]; if (w) obra = obraDeOpenAlex(w); }).catch(() => {}));
      } else if (alvo.tipo === "s2") {
        const p = await pegar(urlS2Obra(BASE_S2, alvo.valor)).catch(() => null);
        if (p) { obra = obraDeSemantic(p); if (obra.doi) alvo = { tipo: "doi", valor: obra.doi }; }
      }
      if (alvo.tipo === "doi") {
        tarefas.push(pegar(urlOA(BASE_OA, { filter: "doi:" + alvo.valor.toLowerCase(), select: SELECT_MAPA }, chaveOA, EMAIL)).then((j) => { const w = j && j.results && j.results[0]; if (w) obra = obra ? { ...obra, ...obraDeOpenAlex(w), s2: obra.s2, bases: ["openalex", "semantic"] } : obraDeOpenAlex(w); }).catch(() => { avisos.add("O OpenAlex não respondeu; o mapa usa o Crossref e o Semantic Scholar."); }));
        tarefas.push(pegar(urlCrossrefObra(BASE_CR, alvo.valor, EMAIL)).then((j) => { if (j && j.message) registroCR = j.message; }).catch(() => {}));
      }
      await Promise.all(tarefas);
      if (!obra && registroCR) obra = obraDeCrossref(registroCR);
      return { obra, registroCR };
    }

    /* ----- montagem do mapa ----- */
    async function montar(obraInicial, registroCR, op) {
      G = novoGrafo();
      avisos.clear();
      const s = adicionarObra(G, { ...obraInicial }, 0);
      G.semente = s;
      const semente = () => G.nos.get(G.semente);

      // Registro completo do Crossref (com a lista de referências), se ainda não veio.
      if (op.cr && semente().doi && !registroCR && op.tras > 0) {
        registroCR = await etapa(1, "Lendo a obra no Crossref…", async (f) => { try { const j = await pegar(urlCrossrefObra(BASE_CR, semente().doi, EMAIL)); return j && j.message; } catch (e) { if (e.name === "AbortError") throw e; return null; } finally { f(); } });
      }
      if (registroCR) adicionarObra(G, obraDeCrossref(registroCR), 0);

      const tarefas = [];
      // 1ª geração para trás: referências da obra central.
      if (op.tras >= 1) {
        if (semente().refsOA && semente().refsOA.length) {
          tarefas.push(loteOA(semente().refsOA.slice(0, LIM_REFS), "Lendo a bibliografia da obra (OpenAlex)…").then((obras) => { for (const o of obras) ligar(G, G.semente, adicionarObra(G, o, -1)); }));
        }
        if (registroCR && Array.isArray(registroCR.reference)) {
          G.info.refsCrossref = registroCR.reference.length;
          for (const ref of registroCR.reference.slice(0, LIM_REFS)) ligar(G, G.semente, adicionarObra(G, obraDeReferenciaCrossref(ref), -1));
        }
      }
      // 1ª geração para frente: quem cita a obra central.
      if (op.frente >= 1) {
        if (semente().oa) {
          tarefas.push(etapa(2, "Procurando quem citou a obra (OpenAlex)…", async (f) => {
            try {
              for (let pag = 1; pag <= 2; pag++) {
                const j = await pegar(urlOA(BASE_OA, { filter: "cites:" + semente().oa, sort: "cited_by_count:desc", "per-page": "200", page: String(pag), select: SELECT_MAPA }, chaveOA, EMAIL));
                f();
                if (!j) break;
                G.info.totalCitantes = (j.meta && j.meta.count) || 0;
                for (const w of (j.results || []).slice(0, LIM_CITANTES - (pag - 1) * 200)) ligar(G, adicionarObra(G, obraDeOpenAlex(w), 1), G.semente);
                if ((j.results || []).length < 200 || pag * 200 >= LIM_CITANTES) { if (pag === 1) f(); break; }
              }
            } catch (e) { if (e.name === "AbortError") throw e; avisos.add("O OpenAlex não devolveu as citações agora; tente de novo em instantes."); }
          }));
        }
      }
      await Promise.all(tarefas);
      limitarGeracao(G, 1, LIM_CITANTES);

      // Obras com DOI que ainda não têm registro no OpenAlex: busca pelo DOI (traz as referências para as próximas gerações).
      const semOA = [...G.nos.values()].filter((n) => n.doi && !n.oa);
      if (semOA.length) {
        const obras = await doisOA(semOA.map((n) => n.doi), "Cruzando os DOIs com o OpenAlex…");
        for (const o of obras) { const ch = acharNo(G, o); if (ch) adicionarObra(G, o, G.nos.get(ch).ger); }
      }
      // DOIs sem título (vindos só do Crossref): completa pelo próprio Crossref.
      const vazias = [...G.nos.values()].filter((n) => n.doi && n.tituloDoTexto && !n.oa).slice(0, 200);
      if (op.cr && vazias.length) {
        const grupos = pedacos(vazias.map((n) => n.doi), 40);
        await etapa(grupos.length, "Completando dados no Crossref…", (f) => emParalelo(grupos, 2, async (g) => {
          try {
            const u = `${BASE_CR.replace(/\/$/, "")}/works?filter=${g.map((d) => "doi:" + encodeURIComponent(d)).join(",")}&rows=${g.length}${EMAIL ? "&mailto=" + encodeURIComponent(EMAIL) : ""}`;
            const j = await pegar(u);
            for (const it of (((j && j.message) || {}).items || [])) { const o = obraDeCrossref(it); const ch = acharNo(G, o); if (ch) adicionarObra(G, o, G.nos.get(ch).ger); }
          } catch (e) { if (e.name === "AbortError") throw e; } finally { f(); }
        }));
      }

      unirTextos(G);

      // Gerações seguintes (OpenAlex): as obras mais ligadas à geração anterior.
      for (let g = 2; g <= op.tras; g++) {
        const ant = [...G.nos.values()].filter((n) => n.ger === -(g - 1) && n.refsOA);
        const cands = contarCandidatos(ant.map((n) => n.refsOA), new Set(G.porOA.keys())).slice(0, op.amp * 3);
        if (!cands.length) break;
        const freq = new Map(cands.map((c) => [c.id, c.n]));
        const obras = await loteOA(cands.map((c) => c.id), `Montando a ${g}ª geração para trás…`);
        obras.sort((a, b) => (freq.get(b.oa) || 0) - (freq.get(a.oa) || 0) || (b.citacoes || 0) - (a.citacoes || 0));
        for (const o of obras.slice(0, op.amp)) adicionarObra(G, o, -g);
      }
      for (let g = 2; g <= op.frente; g++) {
        const ant = [...G.nos.values()].filter((n) => n.ger === g - 1 && n.oa).sort((a, b) => (b.citacoes || 0) - (a.citacoes || 0)).slice(0, 40);
        if (!ant.length) break;
        const ids = new Set(ant.map((n) => n.oa));
        const novas = await etapa(1, `Montando a ${g}ª geração para frente…`, async (f) => {
          try {
            const j = await pegar(urlOA(BASE_OA, { filter: "cites:" + [...ids].join("|"), sort: "cited_by_count:desc", "per-page": "200", select: SELECT_MAPA }, chaveOA, EMAIL));
            return ((j && j.results) || []).map(obraDeOpenAlex);
          } catch (e) { if (e.name === "AbortError") throw e; avisos.add(`A ${g}ª geração para frente ficou incompleta (o OpenAlex não respondeu).`); return []; } finally { f(); }
        });
        const pontos = (o) => (o.refsOA || []).filter((r) => ids.has(r)).length;
        const cand = novas.filter((o) => !G.porOA.has(o.oa)).sort((a, b) => pontos(b) - pontos(a) || (b.citacoes || 0) - (a.citacoes || 0));
        for (const o of cand.slice(0, op.amp)) adicionarObra(G, o, g);
      }
    }

    /* ----- Semantic Scholar em segundo plano (referências, citações e vetores SPECTER2) ----- */
    const ehLimite = (e) => /HTTP 429/.test(String(e && e.message));
    async function buscarVetores(nos, id) {
      const lista = nos.filter((n) => !vetores.has(n.chave) && (n.s2 || n.doi)).map((n) => [n, n.s2 || "DOI:" + n.doi]);
      for (const grupo of pedacos(lista, 200)) {
        if (id !== geracaoAtual) return;
        const j = await pegar(String(BASE_S2).replace(/\/$/, "") + "/graph/v1/paper/batch?fields=paperId,embedding.specter_v2", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: grupo.map((x) => x[1]) }),
        });
        (Array.isArray(j) ? j : []).forEach((r, i) => {
          if (!r) return;
          const n = grupo[i][0];
          if (r.paperId && !n.s2) { n.s2 = r.paperId; G.porS2.set(r.paperId, n.chave); }
          const v = normalizarVetor(r.embedding && r.embedding.vector);
          if (v) vetores.set(n.chave, v);
        });
      }
    }

    async function enriquecerS2(op, id) {
      if (!op.s2) { statusS2.estado = "desligado"; atualizarStatus(); return; }
      statusS2.estado = "carregando";
      atualizarStatus();
      const sem = G.nos.get(G.semente);
      const idS2 = sem.s2 ? sem.s2 : sem.doi ? "DOI:" + sem.doi : "";
      const antes = G.nos.size;
      try {
        if (idS2 && op.tras >= 1) {
          const j = await pegar(urlS2Lista(BASE_S2, idS2, "references"));
          if (id !== geracaoAtual) return;
          for (const d of ((j && j.data) || []).slice(0, LIM_REFS)) if (d.citedPaper && d.citedPaper.title) ligar(G, G.semente, adicionarObra(G, obraDeSemantic(d.citedPaper), -1));
        }
        if (idS2 && op.frente >= 1) {
          await espera(400);
          const j = await pegar(urlS2Lista(BASE_S2, idS2, "citations"));
          if (id !== geracaoAtual) return;
          const ps = ((j && j.data) || []).map((d) => d.citingPaper).filter((p) => p && p.title).sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0));
          for (const p of ps.slice(0, LIM_CITANTES)) {
            const ja = acharNo(G, sanear(obraDeSemantic(p)));
            const vagas = [...G.nos.values()].filter((n) => n.ger === 1).length < LIM_CITANTES;
            if (ja || vagas) ligar(G, adicionarObra(G, obraDeSemantic(p), 1), G.semente);
          }
        }
        // Obras novas com DOI: o OpenAlex traz as referências (para ligar e expandir).
        const semOA = [...G.nos.values()].filter((n) => n.doi && !n.oa);
        if (semOA.length) for (const o of await doisOA(semOA.map((n) => n.doi))) { const ch = acharNo(G, o); if (ch) adicionarObra(G, o, G.nos.get(ch).ger); }
        unirTextos(G);
        if (id !== geracaoAtual) return;
        await buscarVetores([...G.nos.values()], id);
        statusS2.estado = "ok";
      } catch (e) {
        if (id !== geracaoAtual || e.name === "AbortError") return;
        statusS2.estado = ehLimite(e) ? "limite" : "erro";
      }
      if (id !== geracaoAtual) return;
      statusS2.vetores = vetores.size;
      const novas = G.nos.size - antes;
      if (novas || vetores.size) atualizarAposSemantica(novas);
      atualizarStatus();
      if (G.nos.size <= 1) mostrar("As bases não trouxeram referências nem citações desta obra. Isso é comum em livros e em obras sem DOI.", "alerta");
      else if (novas && !msg.classList.contains("alerta")) mostrar(plural(novas, "obra nova veio", "obras novas vieram") + " do Semantic Scholar.");
    }

    // Quantas obras vieram de cada base (ao lado das caixas de seleção).
    function atualizarStatus() {
      const conta = { openalex: 0, crossref: 0, semantic: 0 };
      for (const n of G.nos.values()) for (const b of n.bases || []) if (b in conta) conta[b]++;
      const definir = (base, texto, titulo) => { const e = $("mapa-st-" + base); if (e) { e.textContent = texto; e.title = titulo || ""; e.hidden = !texto; } };
      const temMapa = !!G.semente;
      definir("openalex", temMapa ? plural(conta.openalex, "obra", "obras") : "");
      definir("crossref", temMapa ? (usarCR.checked ? plural(conta.crossref, "obra", "obras") : "desligado") : "");
      const s2 = statusS2.estado;
      const vet = statusS2.vetores ? " · " + plural(statusS2.vetores, "vetor", "vetores") : "";
      definir("semantic", !temMapa ? "" : s2 === "carregando" ? "carregando…" : s2 === "limite" ? "ignorado (limite de uso)" : s2 === "erro" ? "sem resposta (tente de novo)" : s2 === "desligado" ? "desligado" : [conta.semantic ? plural(conta.semantic, "obra", "obras") : "", statusS2.vetores ? plural(statusS2.vetores, "vetor", "vetores") : ""].filter(Boolean).join(" · ") || "nenhuma obra",
        s2 === "limite" ? "O limite compartilhado de uso do Semantic Scholar foi atingido. O mapa usa só o OpenAlex e o Crossref; tente de novo em alguns minutos." : vet ? "Vetores SPECTER2 usados para medir a similaridade semântica." : "");
      const ia = $("mapa-ia-status");
      if (ia) { ia.hidden = !vetoresE5.size; ia.textContent = vetoresE5.size ? "IA local: " + plural(vetoresE5.size, "vetor", "vetores") : ""; }
    }

    /* ----- Nível 3: modelo multilíngue E5 rodando no navegador (sob demanda) ----- */
    // O modelo (Xenova/multilingual-e5-small, quantizado, ~115 MB) só é baixado quando o visitante clica no botão;
    // o Transformers.js guarda os arquivos no Cache Storage do navegador. A inferência roda num Web Worker criado a partir
    // de um Blob, para não travar a animação do mapa nem exigir arquivos extras no servidor.
    const CODIGO_IA = [
      "let extrator = null;",
      "self.onmessage = async (ev) => {",
      "  const textos = ev.data.textos;",
      "  try {",
      "    if (!extrator) {",
      // import() dinâmico, não "import ... from" no topo: com a política de segurança de conteúdo do site, o import estático
      // de um módulo externo dentro de um worker de Blob é bloqueado, e o dinâmico funciona.
      '      const T = await import("https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2");',
      "      T.env.allowLocalModels = false;",
      "      T.env.useBrowserCache = true;",
      '      extrator = await T.pipeline("feature-extraction", "Xenova/multilingual-e5-small", { quantized: true, progress_callback: (p) => self.postMessage({ tipo: "download", p: p }) });',
      "    }",
      '    self.postMessage({ tipo: "pronto" });',
      "    const saida = [];",
      "    for (let i = 0; i < textos.length; i += 8) {",
      "      const lote = textos.slice(i, i + 8);",
      '      const t = await extrator(lote, { pooling: "mean", normalize: true });',
      "      const dim = t.dims[t.dims.length - 1];",
      "      for (let k = 0; k < lote.length; k++) saida.push(t.data.slice(k * dim, (k + 1) * dim));",
      '      self.postMessage({ tipo: "progresso", feito: Math.min(i + 8, textos.length), total: textos.length });',
      "    }",
      '    self.postMessage({ tipo: "fim", vetores: saida });',
      '  } catch (e) { self.postMessage({ tipo: "erro", msg: String((e && e.message) || e) }); }',
      "};",
    ].join("\n");
    // Prefixo exigido pelos modelos E5 para textos a comparar entre si.
    const textoE5 = (n) => ("passage: " + (n.tituloDoTexto && n.textoRef ? n.textoRef : n.titulo) + ". " + String(n.resumo || "").slice(0, 1200)).trim();
    const btnIA = $("mapa-ia");
    const ROTULO_IA = btnIA ? btnIA.textContent : "";
    let trabalhadorIA = null, iaOcupada = false;
    function definirProgresso(p, texto) {
      prog.hidden = false;
      if (texto) progRotulo.textContent = texto;
      progBarra.style.width = p + "%";
      progPct.textContent = p + "%";
      progTrilho.setAttribute("aria-valuenow", String(p));
    }
    function pararIA() {
      if (trabalhadorIA) trabalhadorIA.terminate();
      trabalhadorIA = null;
      if (iaOcupada) prog.hidden = true;
      iaOcupada = false;
      if (btnIA) { btnIA.textContent = ROTULO_IA; btnIA.setAttribute("aria-pressed", "false"); }
    }
    function refinarIA() {
      if (!S || iaOcupada) return;
      const alvo = S.nos.filter((n) => !vetoresE5.has(n.chave)).slice(0, 800);
      if (!alvo.length) { mostrar("Todas as obras do mapa já têm vetor da IA local."); return; }
      const gid = geracaoAtual;
      if (!trabalhadorIA) {
        try { trabalhadorIA = new Worker(URL.createObjectURL(new Blob([CODIGO_IA], { type: "text/javascript" })), { type: "module" }); }
        catch (e) { mostrar("Este navegador não permite rodar o modelo local.", "erro"); return; }
      }
      iaOcupada = true;
      btnIA.textContent = "Parar a IA local";
      btnIA.setAttribute("aria-pressed", "true");
      definirProgresso(1, "Carregando o modelo E5 (cerca de 115 MB na primeira vez; depois fica salvo no navegador)…");
      const arquivos = new Map();
      const fim = (texto, tipo) => { iaOcupada = false; prog.hidden = true; btnIA.textContent = ROTULO_IA; btnIA.setAttribute("aria-pressed", "false"); mostrar(texto, tipo); atualizarStatus(); };
      trabalhadorIA.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.tipo === "download") {
          const p = m.p || {};
          if (p.file && p.total) arquivos.set(p.file, [p.loaded || 0, p.total]);
          let a = 0, b = 0;
          for (const [x, y] of arquivos.values()) { a += x; b += y; }
          if (b) definirProgresso(Math.round((a / b) * 60), "Baixando o modelo E5: " + Math.round(a / 1048576) + " de " + Math.round(b / 1048576) + " MB…");
        } else if (m.tipo === "pronto") definirProgresso(60, "Modelo pronto. Calculando os vetores das obras…");
        else if (m.tipo === "progresso") definirProgresso(60 + Math.round((m.feito / m.total) * 40), "Calculando os vetores: " + m.feito + " de " + m.total + " obras…");
        else if (m.tipo === "fim") {
          if (gid === geracaoAtual) {
            (m.vetores || []).forEach((v, i) => { if (alvo[i] && v && v.length) vetoresE5.set(alvo[i].chave, v instanceof Float32Array ? v : Float32Array.from(v)); });
            atualizarAposSemantica(0);
          }
          fim(plural((m.vetores || []).length, "obra recebeu", "obras receberam") + " vetores do modelo E5; a similaridade semântica foi refinada.");
          evento("ia-local");
        } else if (m.tipo === "erro") { pararIA(); fim("Não foi possível usar o modelo local: " + m.msg, "erro"); }
      };
      trabalhadorIA.onerror = () => { pararIA(); fim("Não foi possível carregar o modelo local. Verifique a conexão e tente de novo.", "erro"); };
      trabalhadorIA.postMessage({ textos: alvo.map(textoE5) });
    }
    if (btnIA) btnIA.addEventListener("click", () => { if (iaOcupada) { pararIA(); mostrar("Refinamento com a IA local interrompido.", "alerta"); } else refinarIA(); });

    // Depois de chegar uma nova camada semântica (ou obras novas): recalcula grupos e forças sem refazer o mapa do zero.
    function atualizarAposSemantica(novas) {
      recalcular();
      desenharChipsGeracao();
      desenharLegenda();
      atualizarResumo();
      desenharDetalhe();
      desenharLista();
      if (disp === "rede") { ajustadoUmaVez = true; ajustadoFinal = !novas; iniciarRede(true); } else aplicarDisposicao(true);
      atualizarStatus();
    }

    /* ----- cálculo, agrupamento e disposição ----- */
    function recalcular() {
      S = calcularSimilaridade(G, 6, { specter: vetores, e5: vetoresE5 });
      E = arestas(G);
      LIG = ligacoesDe(G, E);
      caminhos = caminhosAteSemente(G.semente, LIG);
      AG = agrupar(G, S, selAgrupar.value);
      extraTempo = null; extraGer = null;
    }

    function ligasSimilaridade() {
      const l = [];
      S.adj.forEach((m, i) => { for (const [j, w] of m) if (i < j) l.push([i, j, w]); });
      return l;
    }

    function iniciarRede(curta) {
      const nos = S.nos;
      sim = criarSimulacao(nos, ligasSimilaridade(), AG.grupoDe, G.semente);
      if (curta) sim.alfa = 0.35;
      animar();
    }

    function animar() {
      if (animando) return;
      animando = true;
      const quadro = () => {
        if (!sim || disp !== "rede") { animando = false; return; }
        const t0 = performance.now();
        while (sim.alfa > 0.02 && performance.now() - t0 < 14) sim.passo();
        S.nos.forEach((n, i) => { n.pos = n.pos || {}; n.pos.rede = { x: sim.x[i], y: sim.y[i] }; n.x = sim.x[i]; n.y = sim.y[i]; });
        if (!ajustadoUmaVez) ajustar();
        desenhar();
        if (sim.alfa > 0.02) requestAnimationFrame(quadro);
        else { animando = false; if (!ajustadoFinal) { ajustadoFinal = true; ajustar(true); } }
      };
      requestAnimationFrame(quadro);
    }
    let ajustadoUmaVez = false, ajustadoFinal = false;

    function aplicarDisposicao(animarTroca) {
      const nos = S.nos;
      if (disp === "rede") {
        if (!nos.every((n) => n.pos && n.pos.rede)) { ajustadoUmaVez = false; ajustadoFinal = false; iniciarRede(); return; }
        transitar(new Map(nos.map((n) => [n.chave, n.pos.rede])), animarTroca);
      } else if (disp === "tempo") {
        const t = tamanho();
        extraTempo = layoutTempo(nos, 1400, Math.max(500, (1400 * t.A) / t.L));
        transitar(extraTempo.pos, animarTroca);
      } else {
        extraGer = layoutGeracoes(nos, AG.grupoDe);
        transitar(extraGer.pos, animarTroca);
      }
    }

    function transitar(destino, animarTroca) {
      const nos = S.nos;
      const origem = new Map(nos.map((n) => [n.chave, { x: n.x || 0, y: n.y || 0 }]));
      const fim = () => { nos.forEach((n) => { const p = destino.get(n.chave); n.x = p.x; n.y = p.y; }); ajustar(); desenhar(); };
      if (!animarTroca || matchMedia("(prefers-reduced-motion: reduce)").matches) { fim(); return; }
      // ajusta a câmera ao destino antes de animar
      nos.forEach((n) => { const p = destino.get(n.chave); n.x = p.x; n.y = p.y; });
      ajustar();
      nos.forEach((n) => { const p = origem.get(n.chave); n.x = p.x; n.y = p.y; });
      const t0 = performance.now(), dur = 520;
      const passo = (t) => {
        const u = Math.min(1, (t - t0) / dur), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        nos.forEach((n) => { const a = origem.get(n.chave), b = destino.get(n.chave); n.x = a.x + (b.x - a.x) * e; n.y = a.y + (b.y - a.y) * e; });
        desenhar();
        if (u < 1) requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    }

    /* ----- filtros ----- */
    const filtroDe = $("mapa-de"), filtroAte = $("mapa-ate"), filtroCit = $("mapa-mincit"), filtroTxt = $("mapa-filtro-txt");
    function visivel(n) {
      if (n.chave === G.semente) return true;
      const gk = n.ger === null || n.ger === undefined ? "exp" : String(n.ger);
      if (gersVisiveis && !gersVisiveis.has(gk)) return false;
      if (AG && gruposOcultos.has(AG.grupoDe.get(n.chave))) return false;
      const de = parseInt(filtroDe.value, 10), ate = parseInt(filtroAte.value, 10), mc = parseInt(filtroCit.value, 10);
      if (de && (!n.ano || n.ano < de)) return false;
      if (ate && (!n.ano || n.ano > ate)) return false;
      if (mc && (n.citacoes || 0) < mc) return false;
      return true;
    }
    function bateTexto(n) {
      const t = normTitulo(filtroTxt.value);
      if (!t) return false;
      return normTitulo([n.titulo, (n.autores || []).map((a) => a.nome).join(" "), n.fonte, n.ano].join(" ")).includes(t);
    }

    function desenharChipsGeracao() {
      const caixa = $("mapa-ger-filtro");
      caixa.textContent = "";
      const conta = new Map();
      for (const n of G.nos.values()) { const k = n.ger === null || n.ger === undefined ? "exp" : String(n.ger); conta.set(k, (conta.get(k) || 0) + 1); }
      const chaves = [...conta.keys()].filter((k) => k !== "0").sort((a, b) => (a === "exp" ? 99 : Number(a)) - (b === "exp" ? 99 : Number(b)));
      if (!gersVisiveis) gersVisiveis = new Set();
      for (const k of chaves) if (!gersConhecidas.has(k)) { gersConhecidas.add(k); gersVisiveis.add(k); }
      caixa.appendChild(el("span", "mapa-rotulo-pequeno", "Gerações:"));
      for (const k of chaves) {
        const b = el("button", "mapa-chip");
        b.type = "button";
        b.dataset.ger = k;
        b.setAttribute("aria-pressed", String(gersVisiveis.has(k)));
        const ponto = el("span", "mapa-ponto");
        ponto.style.background = CORES_GER[k] || COR_OUTROS;
        b.append(ponto, document.createTextNode(`${k === "exp" ? "Expansões" : rotuloGerCurto(Number(k))} (${nf.format(conta.get(k))})`));
        b.title = k === "exp" ? "Obras adicionadas ao expandir outras" : rotuloGeracao(Number(k));
        caixa.appendChild(b);
      }
    }
    $("mapa-ger-filtro").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-ger]");
      if (!b) return;
      const k = b.dataset.ger;
      if (gersVisiveis.has(k)) gersVisiveis.delete(k); else gersVisiveis.add(k);
      b.setAttribute("aria-pressed", String(gersVisiveis.has(k)));
      atualizarTudo();
    });
    for (const c of [filtroDe, filtroAte, filtroCit]) c.addEventListener("input", () => atualizarTudo());
    filtroTxt.addEventListener("input", () => { desenhar(); desenharLista(); });

    /* ----- câmera ----- */
    function tamanho() {
      const r = tela.getBoundingClientRect();
      return { L: Math.max(200, r.width), A: Math.max(200, r.height) };
    }
    function redimensionar() {
      const { L, A } = tamanho();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(L * dpr); canvas.height = Math.round(A * dpr);
      canvas.style.width = L + "px"; canvas.style.height = A + "px";
      desenhar();
    }
    function ajustar(suave) {
      if (!S) return;
      const nos = S.nos.filter(visivel);
      if (!nos.length) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of nos) { const r = raioNo(n); x0 = Math.min(x0, n.x - r); y0 = Math.min(y0, n.y - r); x1 = Math.max(x1, n.x + r); y1 = Math.max(y1, n.y + r); }
      const { L, A } = tamanho();
      const margem = disp === "tempo" ? 70 : 40;
      const k = Math.max(0.05, Math.min(3, Math.min((L - 2 * margem) / Math.max(1, x1 - x0), (A - 2 * margem - 20) / Math.max(1, y1 - y0))));
      const alvo = { k, x: L / 2 - ((x0 + x1) / 2) * k + (disp === "tempo" ? 18 : 0), y: A / 2 - ((y0 + y1) / 2) * k - (disp === "tempo" ? 10 : 0) };
      if (!suave) { vis = alvo; ajustadoUmaVez = true; desenhar(); return; }
      const de = { ...vis }, t0 = performance.now();
      const passo = (t) => {
        const u = Math.min(1, (t - t0) / 380), e = 1 - Math.pow(1 - u, 3);
        vis = { k: de.k + (alvo.k - de.k) * e, x: de.x + (alvo.x - de.x) * e, y: de.y + (alvo.y - de.y) * e };
        desenhar();
        if (u < 1) requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    }
    const paraTela = (x, y) => [x * vis.k + vis.x, y * vis.k + vis.y];
    const paraMundo = (sx, sy) => [(sx - vis.x) / vis.k, (sy - vis.y) / vis.k];
    function zoom(fator, sx, sy) {
      const { L, A } = tamanho();
      const cx = sx === undefined ? L / 2 : sx, cy = sy === undefined ? A / 2 : sy;
      const k = Math.max(0.04, Math.min(8, vis.k * fator));
      const [wx, wy] = paraMundo(cx, cy);
      vis = { k, x: cx - wx * k, y: cy - wy * k };
      desenhar();
    }

    /* ----- cores do tema ----- */
    let tema = {};
    function lerTema() {
      const cs = getComputedStyle(document.documentElement);
      const v = (n, p) => (cs.getPropertyValue(n) || "").trim() || p;
      tema = {
        fundo: v("--cor-superficie", "#fff"), texto: v("--cor-texto", "#1f2328"), suave: v("--cor-texto-suave", "#57606a"),
        borda: v("--cor-borda", "#d5d0c4"), destaque: v("--cor-destaque", "#9b1b30"), escuro: document.documentElement.getAttribute("data-tema") === "escuro",
        fonte: v("--fonte-interface", "system-ui, sans-serif"),
      };
    }
    lerTema();
    new MutationObserver(() => { lerTema(); desenhar(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });

    /* ----- desenho ----- */
    const corNo = (n) => (AG ? (AG.grupos[AG.grupoDe.get(n.chave)] || {}).cor || COR_OUTROS : COR_OUTROS);
    function rgba(hex, a) { const c = parseInt(String(hex).slice(1), 16); return `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`; }

    function desenhar(destino) {
      const alvo = destino || { ctx, L: tamanho().L, A: tamanho().A, dpr: window.devicePixelRatio || 1, vis };
      const c = alvo.ctx, V = alvo.vis;
      const T = (x, y) => [x * V.k + V.x, y * V.k + V.y];
      c.setTransform(alvo.dpr, 0, 0, alvo.dpr, 0, 0);
      c.fillStyle = tema.fundo;
      c.fillRect(0, 0, alvo.L, alvo.A);
      if (!S) return;
      const nos = S.nos.filter(visivel);
      const vset = new Set(nos.map((n) => n.chave));
      const foco = sobre || selecionado;
      const vizFoco = new Set();
      if (foco) { vizFoco.add(foco); for (const x of LIG.cita.get(foco) || []) vizFoco.add(x); for (const x of LIG.citadaPor.get(foco) || []) vizFoco.add(x); }
      const temTexto = !!normTitulo(filtroTxt.value);
      // Caminho de citações da obra em foco até a obra central.
      const rota = foco && foco !== G.semente ? caminhoAte(caminhos, foco) : [];
      const naRota = new Set(rota);
      const realce = (n) => (temTexto ? bateTexto(n) : !foco || vizFoco.has(n.chave) || naRota.has(n.chave));

      // Eixos e colunas
      c.font = `12px ${tema.fonte}`;
      c.textBaseline = "middle";
      if (disp === "tempo" && extraTempo) {
        const ex = extraTempo.eixo, span = Math.max(1, ex.max - ex.min);
        const pxAno = (ex.L / span) * V.k;
        const passoAno = [1, 2, 5, 10, 20, 25, 50, 100].find((p) => p * pxAno >= 60) || 100;
        c.strokeStyle = rgba(tema.escuro ? "#ffffff" : "#000000", 0.06);
        c.fillStyle = tema.suave;
        c.textAlign = "center";
        for (let a = Math.ceil(ex.min / passoAno) * passoAno; a <= ex.max; a += passoAno) {
          const [sx] = T(((a - ex.min) / span) * ex.L, 0);
          c.beginPath(); c.moveTo(sx, 0); c.lineTo(sx, alvo.A - 22); c.stroke();
          c.fillText(String(a), sx, alvo.A - 10);
        }
        c.textAlign = "left";
        for (const v of [1, 10, 100, 1000, 10000, 100000]) {
          if (Math.log10(v + 1) > ex.maxC * 1.02) break;
          const [, sy] = T(0, ex.A - (Math.log10(v + 1) / ex.maxC) * ex.A);
          c.beginPath(); c.moveTo(44, sy); c.lineTo(alvo.L, sy); c.stroke();
          c.fillText(nf.format(v), 6, sy);
        }
        c.save(); c.translate(14, 18); c.fillStyle = tema.suave; c.fillText("citações (escala log) ↑ · ano →", 0, 0); c.restore();
      } else if (disp === "geracoes" && extraGer) {
        c.textAlign = "center";
        c.fillStyle = tema.suave;
        for (const g of extraGer.colunas) {
          const [sx] = T(g * extraGer.largura, 0);
          c.fillStyle = rgba(tema.escuro ? "#ffffff" : "#000000", 0.035);
          const larg = extraGer.largura * V.k * 0.92;
          c.fillRect(sx - larg / 2, 28, larg, alvo.A - 36);
          c.fillStyle = tema.suave;
          c.font = `600 12px ${tema.fonte}`;
          c.fillText(g === 4 ? "Expansões" : g === 0 ? "Obra central" : g < 0 ? `${-g}ª para trás` : `${g}ª para frente`, sx, 16);
        }
        c.font = `12px ${tema.fonte}`;
      }

      // Ligações
      const modoLig = selLigacoes.value;
      const curva = (a, b) => {
        const [x1, y1] = T(a.x, a.y), [x2, y2] = T(b.x, b.y);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
        c.moveTo(x1, y1);
        c.quadraticCurveTo(mx - dy * 0.12, my + dx * 0.12, x2, y2);
      };
      if (modoLig === "citacoes") {
        c.lineWidth = 1;
        c.strokeStyle = rgba(tema.escuro ? "#c9d4e8" : "#3a4660", foco || temTexto ? 0.05 : 0.14);
        c.beginPath();
        for (const e of E) {
          if (!vset.has(e.de) || !vset.has(e.para)) continue;
          if (foco && (e.de === foco || e.para === foco)) continue;
          curva(G.nos.get(e.de), G.nos.get(e.para));
        }
        c.stroke();
        if (foco) {
          for (const [lista, cor, sai] of [[LIG.cita.get(foco), COR_CITOU, true], [LIG.citadaPor.get(foco), COR_CITADO, false]]) {
            c.strokeStyle = rgba(cor, 0.75);
            c.fillStyle = cor;
            c.lineWidth = 1.6;
            for (const o of lista || []) {
              if (!vset.has(o) || !vset.has(foco)) continue;
              const a = G.nos.get(sai ? foco : o), b = G.nos.get(sai ? o : foco);
              c.beginPath(); curva(a, b); c.stroke();
              seta(c, T, a, b);
            }
          }
        }
      } else if (modoLig === "semantica") {
        const limiar = Number(selLimiar.value) || 0.82;
        c.setLineDash([4, 4]);
        for (const [i, j, w] of S.sem) {
          if (w < limiar) continue;
          const a = S.nos[i], b = S.nos[j];
          if (!vset.has(a.chave) || !vset.has(b.chave)) continue;
          const destaque = foco && (a.chave === foco || b.chave === foco);
          c.strokeStyle = rgba(destaque ? "#8e5bb5" : tema.escuro ? "#c9d4e8" : "#3a4660", destaque ? 0.85 : foco ? 0.06 : 0.12 + Math.min(0.35, (w - limiar) * 3));
          c.lineWidth = destaque ? 1.6 : 1;
          c.beginPath();
          const [x1, y1] = T(a.x, a.y), [x2, y2] = T(b.x, b.y);
          c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
        }
        c.setLineDash([]);
      } else if (modoLig === "similaridade") {
        S.adj.forEach((m, i) => {
          const a = S.nos[i];
          if (!vset.has(a.chave)) return;
          for (const [j, w] of m) {
            if (j <= i) continue;
            const b = S.nos[j];
            if (!vset.has(b.chave)) continue;
            const destaque = foco && (a.chave === foco || b.chave === foco);
            c.strokeStyle = rgba(destaque ? "#8e5bb5" : tema.escuro ? "#c9d4e8" : "#3a4660", destaque ? 0.8 : foco ? 0.05 : 0.08 + Math.min(0.3, w * 0.4));
            c.lineWidth = 0.6 + Math.min(3, w * 4);
            c.beginPath();
            const [x1, y1] = T(a.x, a.y), [x2, y2] = T(b.x, b.y);
            c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
          }
        });
      }

      // Caminho até a obra central (dourado), por cima das outras ligações.
      if (rota.length > 1) {
        c.strokeStyle = rgba("#c9962b", 0.95);
        c.lineWidth = 3;
        c.beginPath();
        for (let i = 0; i + 1 < rota.length; i++) {
          const a = G.nos.get(rota[i]), b = G.nos.get(rota[i + 1]);
          if (vset.has(a.chave) && vset.has(b.chave)) curva(a, b);
        }
        c.stroke();
      }

      // Nós (os maiores por cima; a obra central por último)
      const ordem = nos.slice().sort((a, b) => (a.chave === G.semente) - (b.chave === G.semente) || raioNo(a) - raioNo(b));
      const escala = Math.max(0.55, Math.min(1.6, Math.sqrt(V.k)));
      for (const n of ordem) {
        const [sx, sy] = T(n.x, n.y);
        const r = raioNo(n) * escala;
        if (sx < -30 || sy < -30 || sx > alvo.L + 30 || sy > alvo.A + 30) continue;
        const ativo = realce(n);
        const cor = corNo(n);
        c.globalAlpha = ativo ? 1 : 0.16;
        c.beginPath();
        c.arc(sx, sy, r, 0, 2 * Math.PI);
        if (n.tituloDoTexto && !n.oa && !n.s2) {
          c.fillStyle = tema.fundo; c.fill();
          c.lineWidth = 1.6; c.strokeStyle = cor; c.stroke();
        } else {
          c.fillStyle = cor; c.fill();
          c.lineWidth = 1; c.strokeStyle = rgba(tema.escuro ? "#000000" : "#ffffff", 0.85); c.stroke();
        }
        if (n.chave === G.semente) { c.beginPath(); c.arc(sx, sy, r + 4, 0, 2 * Math.PI); c.lineWidth = 3; c.strokeStyle = "#c9962b"; c.stroke(); }
        if (naRota.has(n.chave) && n.chave !== foco && n.chave !== G.semente) { c.beginPath(); c.arc(sx, sy, r + 2.5, 0, 2 * Math.PI); c.lineWidth = 2; c.strokeStyle = "#c9962b"; c.stroke(); }
        if (n.chave === selecionado || (temTexto && ativo)) { c.beginPath(); c.arc(sx, sy, r + (n.chave === G.semente ? 8 : 3.5), 0, 2 * Math.PI); c.lineWidth = 2.2; c.strokeStyle = tema.destaque; c.stroke(); }
      }
      c.globalAlpha = 1;

      // Rótulos "Sobrenome, ano", sem sobreposição
      const caixas = [];
      const candidatos = nos.filter((n) => realce(n)).sort((a, b) => {
        const p = (n) => (n.chave === G.semente ? 1e9 : n.chave === selecionado || n.chave === sobre ? 1e8 : naRota.has(n.chave) ? 1e7 : foco && vizFoco.has(n.chave) ? 1e6 + (n.citacoes || 0) : n.citacoes || 0);
        return p(b) - p(a);
      });
      const maxRot = foco || temTexto ? 60 : Math.round(14 + 26 * Math.min(1, V.k));
      c.textAlign = "left";
      for (const n of candidatos.slice(0, maxRot * 3)) {
        if (caixas.length >= maxRot) break;
        const [sx, sy] = T(n.x, n.y);
        if (sx < 0 || sy < 0 || sx > alvo.L || sy > alvo.A) continue;
        const forte = n.chave === G.semente || n.chave === selecionado || n.chave === sobre;
        c.font = `${forte ? "700" : "500"} ${forte ? 12.5 : 11.5}px ${tema.fonte}`;
        const txt = rotuloCurto(n);
        const w = c.measureText(txt).width;
        const r = raioNo(n) * escala;
        const bx = sx + r + 4, by = sy - 8, bw = w + 6, bh = 16;
        if (!forte && caixas.some((q) => bx < q[0] + q[2] && bx + bw > q[0] && by < q[1] + q[3] && by + bh > q[1])) continue;
        caixas.push([bx, by, bw, bh]);
        c.fillStyle = rgba(tema.escuro ? "#161d2b" : "#ffffff", 0.82);
        c.fillRect(bx - 2, by + 1, bw, bh - 2);
        c.fillStyle = forte ? tema.texto : tema.suave;
        c.fillText(txt, bx + 1, sy);
      }
    }

    function seta(c, T, a, b) {
      const [x1, y1] = T(a.x, a.y), [x2, y2] = T(b.x, b.y);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
      const cx = mx - dy * 0.12, cy = my + dx * 0.12;
      const ang = Math.atan2(y2 - cy, x2 - cx);
      const r = raioNo(b) * Math.max(0.55, Math.min(1.6, Math.sqrt(vis.k))) + 2;
      const px = x2 - Math.cos(ang) * r, py = y2 - Math.sin(ang) * r;
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px - Math.cos(ang - 0.45) * 7, py - Math.sin(ang - 0.45) * 7);
      c.lineTo(px - Math.cos(ang + 0.45) * 7, py - Math.sin(ang + 0.45) * 7);
      c.closePath(); c.fill();
    }

    /* ----- legenda ----- */
    function desenharLegenda() {
      legenda.textContent = "";
      if (!AG) return;
      const titulo = el("button", "mapa-legenda-titulo", selAgrupar.options[selAgrupar.selectedIndex].text);
      titulo.type = "button";
      titulo.setAttribute("aria-expanded", String(!legendaFechada));
      titulo.title = legendaFechada ? "Mostrar a legenda" : "Recolher a legenda";
      legenda.appendChild(titulo);
      legenda.classList.toggle("fechada", legendaFechada);
      const ul = el("ul");
      for (const gr of AG.grupos) {
        const li = el("li");
        const b = el("button", "mapa-legenda-item");
        b.type = "button";
        b.dataset.grupo = String(gr.id);
        b.setAttribute("aria-pressed", String(!gruposOcultos.has(gr.id)));
        b.title = gr.nome + " (" + plural(gr.n, "obra", "obras") + "). " + (gruposOcultos.has(gr.id) ? "Clique para mostrar." : "Clique para ocultar.");
        const p = el("span", "mapa-ponto"); p.style.background = gr.cor;
        b.append(p, el("span", "mapa-legenda-nome", gr.nome), el("span", "mapa-legenda-n", nf.format(gr.n)));
        li.appendChild(b);
        ul.appendChild(li);
      }
      legenda.appendChild(ul);
      if (selLigacoes.value === "citacoes") {
        const p = el("p", "mapa-legenda-ligas");
        p.innerHTML = `<span class="mapa-traco" style="background:${COR_CITOU}"></span>citou <span class="mapa-traco" style="background:${COR_CITADO}"></span>foi citada por`;
        legenda.appendChild(p);
      } else if (selLigacoes.value === "semantica") {
        const p = el("p", "mapa-legenda-ligas");
        p.innerHTML = '<span class="mapa-traco tracejado"></span>';
        const conta = { specter: 0, e5: 0, n1: 0 };
        for (const x of S.sem) if (x[2] >= Number(selLimiar.value)) conta[x[3]]++;
        const partes = [["specter", "SPECTER2"], ["e5", "IA local (E5)"], ["n1", "tópicos + TF-IDF"]].filter(([k]) => conta[k]).map(([k, nome]) => nome + ": " + plural(conta[k], "par", "pares"));
        p.appendChild(document.createTextNode("similaridade semântica" + (partes.length ? " — " + partes.join(" · ") : ": nenhum par neste rigor")));
        legenda.appendChild(p);
      }
    }
    let legendaFechada = false;
    legenda.addEventListener("click", (ev) => {
      if (ev.target.closest(".mapa-legenda-titulo")) { legendaFechada = !legendaFechada; desenharLegenda(); return; }
      const b = ev.target.closest("[data-grupo]");
      if (!b) return;
      const id = Number(b.dataset.grupo);
      if (gruposOcultos.has(id)) gruposOcultos.delete(id); else gruposOcultos.add(id);
      desenharLegenda();
      desenhar();
      desenharLista();
    });

    /* ----- painel de detalhes ----- */
    const textoAutores = (n, max) => { const a = (n.autores || []).map((x) => x.nome); return a.slice(0, max || 4).join("; ") + (a.length > (max || 4) ? " et al." : ""); };
    function botao(texto, classe, fn) { const b = el("button", "botao botao-secundario botao-pequeno" + (classe ? " " + classe : ""), texto); b.type = "button"; b.addEventListener("click", fn); return b; }

    function desenharDetalhe() {
      detalhe.textContent = "";
      const n = G.nos.get(selecionado || G.semente);
      if (!n) return;
      const topo = el("div", "mapa-detalhe-topo");
      const selo = el("span", "mapa-selo-ger", rotuloGeracao(n.ger));
      selo.style.borderColor = CORES_GER[n.ger === null || n.ger === undefined ? "exp" : n.ger] || COR_OUTROS;
      topo.appendChild(selo);
      if (AG) { const gr = AG.grupos[AG.grupoDe.get(n.chave)]; if (gr) { const s = el("span", "mapa-selo-grupo"); const p = el("span", "mapa-ponto"); p.style.background = gr.cor; s.append(p, document.createTextNode(gr.nome)); topo.appendChild(s); } }
      detalhe.appendChild(topo);
      const h = el("h3", "mapa-detalhe-titulo");
      if (n.url) { const a = el("a", "", n.titulo); a.href = n.url; a.target = "_blank"; a.rel = "noopener noreferrer"; h.appendChild(a); } else h.textContent = n.titulo;
      detalhe.appendChild(h);
      if (n.autores && n.autores.length) detalhe.appendChild(el("p", "mapa-detalhe-autores", textoAutores(n, 6)));
      const meta = [n.fonte, n.ano, n.tipo].filter(Boolean).join(" · ");
      if (meta) detalhe.appendChild(el("p", "mapa-detalhe-meta", meta));
      if (n.tituloDoTexto && n.textoRef && !n.oa) detalhe.appendChild(el("p", "nota-ajuda", "Referência registrada pelo Crossref só como texto (sem identificador): aparece no mapa, mas não pode ser expandida."));
      const cita = LIG.cita.get(n.chave) || new Set(), citada = LIG.citadaPor.get(n.chave) || new Set();
      const dl = el("dl", "mapa-numeros");
      const par = (rot, val) => { const d = el("div"); d.append(el("dt", "", rot), el("dd", "", val)); dl.appendChild(d); };
      par("Citações (total)", nf.format(n.citacoes || 0));
      par("Cita no mapa", nf.format(cita.size));
      par("Citada no mapa", nf.format(citada.size));
      if (n.chave !== G.semente && S) par("Afinidade com a central", Math.round(Math.min(1, S.simSemente[S.idx.get(n.chave)] || 0) * 100) + "%");
      detalhe.appendChild(dl);
      const bases = el("p", "mapa-bases-selos");
      for (const b of n.bases || []) bases.appendChild(el("span", "selo", { openalex: "OpenAlex", crossref: "Crossref", semantic: "Semantic Scholar" }[b] || b));
      if (n.doi) { const a = el("a", "selo", "DOI " + n.doi); a.href = "https://doi.org/" + n.doi; a.target = "_blank"; a.rel = "noopener noreferrer"; bases.appendChild(a); }
      detalhe.appendChild(bases);

      const acoes = el("div", "acoes mapa-detalhe-acoes");
      if (n.chave !== G.semente && (n.doi || n.oa || n.s2)) acoes.appendChild(botao("Centralizar o mapa nesta obra", "", () => { entrada.value = n.doi || n.oa || n.s2; iniciar(); }));
      if (n.oa && n.chave !== G.semente) acoes.appendChild(botao("Expandir (referências e citações)", "", () => expandir(n)));
      const blocoAbnt = el("p", "ref-abnt"); blocoAbnt.hidden = true;
      const verAbnt = botao("Exibir referência ABNT", "", () => {
        const abrir = blocoAbnt.hidden;
        if (abrir && !blocoAbnt.textContent) blocoAbnt.textContent = n.tituloDoTexto && n.textoRef && !n.oa ? n.textoRef : KM.referenciaAbnt(n);
        blocoAbnt.hidden = !abrir;
        verAbnt.textContent = abrir ? "Ocultar referência ABNT" : "Exibir referência ABNT";
      });
      acoes.appendChild(verAbnt);
      acoes.appendChild(botao("Adicionar à lista", "", (ev) => {
        let atual = [];
        try { atual = JSON.parse(localStorage.getItem("kp_refs") || "[]"); } catch (e) { /* ok */ }
        const x = KM.adicionarRef(Array.isArray(atual) ? atual : [], KM.resultadoParaRef(n));
        try { localStorage.setItem("kp_refs", JSON.stringify(x.lista)); } catch (e) { /* ok */ }
        ev.currentTarget.textContent = x.novo ? "Adicionada à lista" : "Já estava na lista";
      }));
      const busca = el("a", "botao botao-secundario botao-pequeno", "Abrir no buscador");
      busca.href = "/?q=" + encodeURIComponent(n.tituloDoTexto ? (n.textoRef || n.titulo).slice(0, 200) : n.titulo);
      acoes.appendChild(busca);
      detalhe.appendChild(acoes);
      detalhe.appendChild(blocoAbnt);

      for (const [rot, conj] of [["Cita, no mapa", cita], ["É citada por, no mapa", citada]]) {
        if (!conj.size) continue;
        const sec = el("div", "mapa-mini");
        sec.appendChild(el("p", "mapa-mini-titulo", `${rot} (${nf.format(conj.size)})`));
        const ul = el("ul");
        const itens = [...conj].map((k) => G.nos.get(k)).sort((a, b) => (b.citacoes || 0) - (a.citacoes || 0));
        for (const o of itens.slice(0, 6)) ul.appendChild(el("li")).appendChild(itemObra(o, true));
        sec.appendChild(ul);
        detalhe.appendChild(sec);
      }
    }

    /* ----- listas ----- */
    function itemObra(n, compacto) {
      const b = el("button", "mapa-item" + (compacto ? " compacto" : "") + (n.chave === selecionado ? " ativo" : ""));
      b.type = "button";
      b.dataset.ch = n.chave;
      const p = el("span", "mapa-ponto"); p.style.background = corNo(n);
      const txt = el("span", "mapa-item-texto");
      txt.appendChild(el("strong", "", n.titulo));
      const meta = [textoAutores(n, 2), n.ano, compacto ? "" : n.fonte, plural(n.citacoes, "citação", "citações")].filter(Boolean).join(" · ");
      txt.appendChild(el("small", "", meta));
      b.append(p, txt);
      return b;
    }

    function listaAtual() {
      const s = G.semente;
      let l, extra = null;
      if (aba === "citou") l = [...(LIG.cita.get(s) || [])].map((k) => G.nos.get(k));
      else if (aba === "citado") l = [...(LIG.citadaPor.get(s) || [])].map((k) => G.nos.get(k));
      else if (aba === "base") { l = [...G.nos.values()].filter((n) => n.chave !== s && (LIG.citadaPor.get(n.chave) || new Set()).size >= 2); extra = (n) => (LIG.citadaPor.get(n.chave) || new Set()).size; }
      else if (aba === "derivadas") { l = [...G.nos.values()].filter((n) => n.chave !== s && (LIG.cita.get(n.chave) || new Set()).size >= 2); extra = (n) => (LIG.cita.get(n.chave) || new Set()).size; }
      else l = [...G.nos.values()];
      return { l: l.filter((n) => n && visivel(n)), extra };
    }

    function ordenarLista(l, extra) {
      const modo = selOrdemLista.value;
      const autor = (n) => normTitulo(rotuloCurto(n));
      const simS = (n) => (S ? S.simSemente[S.idx.get(n.chave)] || 0 : 0);
      const regras = {
        ligacoes: (a, b) => (extra ? extra(b) - extra(a) : 0) || (b.citacoes || 0) - (a.citacoes || 0),
        citacoes: (a, b) => (b.citacoes || 0) - (a.citacoes || 0),
        afinidade: (a, b) => simS(b) - simS(a) || (b.citacoes || 0) - (a.citacoes || 0),
        recentes: (a, b) => (b.ano || 0) - (a.ano || 0),
        antigas: (a, b) => (a.ano || 9999) - (b.ano || 9999),
        autor: (a, b) => autor(a).localeCompare(autor(b), "pt-BR"),
        titulo: (a, b) => normTitulo(a.titulo).localeCompare(normTitulo(b.titulo), "pt-BR"),
      };
      return l.slice().sort(regras[modo] || regras.citacoes);
    }

    const ORDEM_PADRAO = { citou: "autor", citado: "citacoes", base: "ligacoes", derivadas: "ligacoes", todas: "afinidade" };
    const NOTAS_ABA = {
      citou: "Bibliografia da obra central encontrada nas bases (o que ela citou).",
      citado: "Obras que citam a obra central (até 300, as mais citadas).",
      base: "Obras do mapa citadas por muitas outras do mapa: os trabalhos de base do tema.",
      derivadas: "Obras do mapa que citam muitas outras do mapa: revisões e trabalhos que dão continuidade ao tema.",
      todas: "Todas as obras visíveis no mapa.",
    };

    function desenharLista() {
      if (!G.semente) return;
      const { l, extra } = listaAtual();
      const ordenada = ordenarLista(l, extra);
      lista.textContent = "";
      $("mapa-lista-nota").textContent = NOTAS_ABA[aba] + (aba === "citado" && G.info.totalCitantes > l.length ? ` O OpenAlex registra ${nf.format(G.info.totalCitantes)} citações no total.` : "");
      const temTexto = !!normTitulo(filtroTxt.value);
      const frag = document.createDocumentFragment();
      for (const n of ordenada.slice(0, 400)) {
        const li = el("li");
        if (temTexto && !bateTexto(n)) li.className = "apagado";
        const item = itemObra(n);
        if (extra) item.querySelector("small").textContent += " · ligada a " + plural(extra(n), "obra", "obras") + " do mapa";
        li.appendChild(item);
        frag.appendChild(li);
      }
      lista.appendChild(frag);
      if (!ordenada.length) lista.appendChild(el("li", "mapa-vazio", "Nenhuma obra nesta lista com os filtros atuais."));
      if (ordenada.length > 400) lista.appendChild(el("li", "mapa-vazio", `Mostrando 400 de ${nf.format(ordenada.length)}. Exporte a lista para ver todas.`));
      // contagens nas abas
      const s = G.semente;
      const contas = { citou: (LIG.cita.get(s) || new Set()).size, citado: (LIG.citadaPor.get(s) || new Set()).size };
      document.querySelectorAll("[data-aba]").forEach((b) => {
        const base = b.dataset.rotulo || b.textContent;
        b.dataset.rotulo = base;
        b.textContent = contas[b.dataset.aba] !== undefined ? `${base} (${nf.format(contas[b.dataset.aba])})` : base;
        b.setAttribute("aria-selected", String(b.dataset.aba === aba));
        b.tabIndex = b.dataset.aba === aba ? 0 : -1;
      });
    }

    document.querySelector(".mapa-abas").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-aba]");
      if (!b) return;
      aba = b.dataset.aba;
      selOrdemLista.value = ORDEM_PADRAO[aba];
      desenharLista();
    });
    document.querySelector(".mapa-abas").addEventListener("keydown", (ev) => {
      if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
      const abas = [...document.querySelectorAll("[data-aba]")];
      const i = abas.findIndex((b) => b.dataset.aba === aba);
      const prox = abas[(i + (ev.key === "ArrowRight" ? 1 : abas.length - 1)) % abas.length];
      prox.click(); prox.focus();
    });
    selOrdemLista.addEventListener("change", desenharLista);
    const aoEscolherItem = (ev) => {
      const b = ev.target.closest("[data-ch]");
      if (!b) return;
      selecionar(b.dataset.ch, true);
    };
    lista.addEventListener("click", aoEscolherItem);
    detalhe.addEventListener("click", aoEscolherItem);

    function selecionar(ch, centralizar) {
      selecionado = ch || "";
      desenharDetalhe();
      desenharLista();
      desenhar();
      if (centralizar && ch) {
        const n = G.nos.get(ch);
        if (n && visivel(n)) {
          const { L, A } = tamanho();
          const de = { ...vis }, alvo = { k: Math.max(vis.k, 0.9), x: 0, y: 0 };
          alvo.x = L / 2 - n.x * alvo.k; alvo.y = A / 2 - n.y * alvo.k;
          const t0 = performance.now();
          const passo = (t) => { const u = Math.min(1, (t - t0) / 350), e = 1 - Math.pow(1 - u, 3); vis = { k: de.k + (alvo.k - de.k) * e, x: de.x + (alvo.x - de.x) * e, y: de.y + (alvo.y - de.y) * e }; desenhar(); if (u < 1) requestAnimationFrame(passo); };
          requestAnimationFrame(passo);
        }
      }
    }

    /* ----- interação com o mapa ----- */
    function noEm(sx, sy) {
      if (!S) return null;
      let melhor = null, md = Infinity;
      const escala = Math.max(0.55, Math.min(1.6, Math.sqrt(vis.k)));
      for (const n of S.nos) {
        if (!visivel(n)) continue;
        const [x, y] = paraTela(n.x, n.y);
        const d = Math.hypot(x - sx, y - sy), r = raioNo(n) * escala + 4;
        if (d <= r && d < md) { md = d; melhor = n; }
      }
      return melhor;
    }
    const ponteiros = new Map();
    let arraste = null, pinca = null;
    const posEvento = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    canvas.addEventListener("pointerdown", (ev) => {
      canvas.setPointerCapture(ev.pointerId);
      const [sx, sy] = posEvento(ev);
      ponteiros.set(ev.pointerId, [sx, sy]);
      if (ponteiros.size === 2) {
        const [a, b] = [...ponteiros.values()];
        pinca = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: vis.k };
        arraste = null;
        return;
      }
      const n = noEm(sx, sy);
      arraste = { n, sx, sy, vx: vis.x, vy: vis.y, mexeu: false };
    });
    canvas.addEventListener("pointermove", (ev) => {
      const [sx, sy] = posEvento(ev);
      if (ponteiros.has(ev.pointerId)) ponteiros.set(ev.pointerId, [sx, sy]);
      if (pinca && ponteiros.size === 2) {
        const [a, b] = [...ponteiros.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoom((pinca.k * d) / pinca.d / vis.k, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        return;
      }
      if (arraste) {
        const dx = sx - arraste.sx, dy = sy - arraste.sy;
        if (Math.abs(dx) + Math.abs(dy) > 4) arraste.mexeu = true;
        if (!arraste.mexeu) return;
        if (arraste.n) {
          const [wx, wy] = paraMundo(sx, sy);
          const n = arraste.n;
          n.x = wx; n.y = wy;
          if (disp === "rede" && sim) { const i = S.idx.get(n.chave); sim.x[i] = wx; sim.y[i] = wy; sim.fixo[i] = 1; n.pos.rede = { x: wx, y: wy }; }
          esconderDica();
        } else {
          vis = { ...vis, x: arraste.vx + dx, y: arraste.vy + dy };
          canvas.style.cursor = "grabbing";
        }
        desenhar();
        return;
      }
      const n = noEm(sx, sy);
      const ch = n ? n.chave : "";
      canvas.style.cursor = n ? "pointer" : "grab";
      if (ch !== sobre) { sobre = ch; desenhar(); }
      if (n) mostrarDica(n, sx, sy); else esconderDica();
    });
    const soltar = (ev) => {
      ponteiros.delete(ev.pointerId);
      if (ponteiros.size < 2) pinca = null;
      if (!arraste) return;
      const a = arraste;
      arraste = null;
      canvas.style.cursor = "grab";
      if (!a.mexeu) {
        if (a.n) { selecionar(a.n.chave); evento("selecionar"); }
        else if (selecionado) selecionar("");
      }
    };
    canvas.addEventListener("pointerup", soltar);
    canvas.addEventListener("pointercancel", soltar);
    canvas.addEventListener("pointerleave", () => { if (!arraste && sobre) { sobre = ""; esconderDica(); desenhar(); } });
    canvas.addEventListener("dblclick", (ev) => {
      const [sx, sy] = posEvento(ev);
      const n = noEm(sx, sy);
      if (n && n.oa && n.chave !== G.semente) expandir(n);
    });
    canvas.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const [sx, sy] = posEvento(ev);
      zoom(Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0015)), sx, sy);
    }, { passive: false });
    canvas.addEventListener("keydown", (ev) => {
      const passo = 60;
      if (ev.key === "+" || ev.key === "=") zoom(1.25);
      else if (ev.key === "-") zoom(0.8);
      else if (ev.key === "0") ajustar(true);
      else if (ev.key === "ArrowLeft") { vis.x += passo; desenhar(); }
      else if (ev.key === "ArrowRight") { vis.x -= passo; desenhar(); }
      else if (ev.key === "ArrowUp") { vis.y += passo; desenhar(); }
      else if (ev.key === "ArrowDown") { vis.y -= passo; desenhar(); }
      else if (ev.key === "Escape") selecionar("");
      else return;
      ev.preventDefault();
    });

    function mostrarDica(n, sx, sy) {
      dica.textContent = "";
      dica.appendChild(el("strong", "", n.titulo));
      dica.appendChild(el("span", "", [textoAutores(n, 3), n.ano].filter(Boolean).join(" · ")));
      dica.appendChild(el("span", "", plural(n.citacoes, "citação", "citações") + " · " + rotuloGeracao(n.ger)));
      const rota = n.chave !== G.semente ? caminhoAte(caminhos, n.chave) : [];
      if (rota.length > 2) dica.appendChild(el("span", "mapa-dica-rota", "Caminho até a obra central: " + plural(rota.length - 1, "passo", "passos")));
      else if (n.chave !== G.semente && !rota.length) dica.appendChild(el("span", "mapa-dica-rota", "Sem ligação de citação com a obra central"));
      dica.hidden = false;
      const { L, A } = tamanho();
      const w = dica.offsetWidth, h = dica.offsetHeight;
      dica.style.left = Math.min(L - w - 8, sx + 14) + "px";
      dica.style.top = (sy + 14 + h > A ? sy - h - 10 : sy + 14) + "px";
    }
    const esconderDica = () => { dica.hidden = true; };

    /* ----- barra de ferramentas ----- */
    document.querySelector(".mapa-seg").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-disp]");
      if (!b || b.dataset.disp === disp || !S) return;
      disp = b.dataset.disp;
      document.querySelectorAll("[data-disp]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      aplicarDisposicao(true);
      evento("disposicao-" + disp);
    });
    selAgrupar.addEventListener("change", () => {
      if (!S) return;
      AG = agrupar(G, S, selAgrupar.value);
      gruposOcultos.clear();
      desenharLegenda();
      desenharDetalhe();
      desenharLista();
      if (disp === "rede") { for (const n of S.nos) if (n.pos) delete n.pos.rede; ajustadoUmaVez = true; ajustadoFinal = false; iniciarRede(); }
      else aplicarDisposicao(true);
      evento("agrupar-" + selAgrupar.value);
    });
    const selLimiar = $("mapa-limiar"), rotuloLimiar = $("mapa-limiar-rotulo");
    selLigacoes.addEventListener("change", () => { rotuloLimiar.hidden = selLigacoes.value !== "semantica"; desenharLegenda(); desenhar(); });
    selLimiar.addEventListener("change", () => { desenharLegenda(); desenhar(); });
    $("mapa-zoom-mais").addEventListener("click", () => zoom(1.3));
    $("mapa-zoom-menos").addEventListener("click", () => zoom(1 / 1.3));
    $("mapa-ajustar").addEventListener("click", () => ajustar(true));
    const btnTela = $("mapa-tela-cheia");
    btnTela.hidden = !document.fullscreenEnabled;
    btnTela.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else area.requestFullscreen().catch(() => {});
    });
    document.addEventListener("fullscreenchange", () => {
      btnTela.textContent = document.fullscreenElement ? "Sair da tela cheia" : "Tela cheia";
      setTimeout(() => { redimensionar(); ajustar(); }, 60);
    });
    new ResizeObserver(() => { if (!area.hidden) redimensionar(); }).observe(tela);

    /* ----- exportação ----- */
    function baixar(nome, conteudo, tipo) {
      const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo + ";charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
    const nomeArquivo = () => "mapa-" + (normTitulo(rotuloCurto(G.nos.get(G.semente))).replace(/\s+/g, "-") || "referencias");
    const grupoNome = (n) => (AG && AG.grupos[AG.grupoDe.get(n.chave)] ? AG.grupos[AG.grupoDe.get(n.chave)].nome : "");

    function exportar(tipo, obras, botaoUsado) {
      const ok = (t) => { if (botaoUsado) { const o = botaoUsado.textContent; botaoUsado.textContent = t; setTimeout(() => { botaoUsado.textContent = o; }, 1600); } };
      const refs = () => obras.map((n) => KM.resultadoParaRef(n));
      if (tipo === "csv") baixar(nomeArquivo() + ".csv", tabelaCsv(obras, grupoNome, LIG), "text/csv");
      else if (tipo === "bib" && typeof window.bibtex === "function") baixar(nomeArquivo() + ".bib", window.bibtex(refs()), "application/x-bibtex");
      else if (tipo === "ris" && typeof window.ris === "function") baixar(nomeArquivo() + ".ris", window.ris(refs()), "application/x-research-info-systems");
      else if (tipo === "abnt") baixar(nomeArquivo() + "-abnt.txt", KM.listaAbntResultados(obras), "text/plain");
      else if (tipo === "copiar") navigator.clipboard.writeText(KM.listaAbntResultados(obras)).then(() => ok("Copiado!"), () => ok("Não foi possível copiar"));
      else if (tipo === "png") exportarPng();
      else if (tipo === "svg") baixar(nomeArquivo() + ".svg", gerarSvg(), "image/svg+xml");
      else if (tipo === "link") navigator.clipboard.writeText(location.href).then(() => ok("Link copiado!"), () => ok("Não foi possível copiar"));
      evento("exportar-" + tipo);
    }
    $("mapa-exportar").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-exp]");
      if (!b) return;
      exportar(b.dataset.exp, S.nos.filter(visivel), b);
      if (!["copiar", "link"].includes(b.dataset.exp)) b.closest("details").open = false;
    });
    $("mapa-lista-exportar").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-exp]");
      if (!b) return;
      const { l, extra } = listaAtual();
      exportar(b.dataset.exp, ordenarLista(l, extra), b);
    });

    function exportarPng() {
      const { L, A } = tamanho();
      const esc = 2, cab = 54, rod = 30;
      const cv = document.createElement("canvas");
      cv.width = L * esc; cv.height = (A + cab + rod) * esc;
      const c = cv.getContext("2d");
      c.setTransform(esc, 0, 0, esc, 0, 0);
      c.fillStyle = tema.fundo; c.fillRect(0, 0, L, A + cab + rod);
      const sem = G.nos.get(G.semente);
      c.fillStyle = tema.texto; c.font = `700 15px ${tema.fonte}`; c.textBaseline = "middle";
      c.fillText(("Mapa de referências: " + sem.titulo).slice(0, 140), 14, 20);
      c.font = `12px ${tema.fonte}`; c.fillStyle = tema.suave;
      c.fillText(`${rotuloCurto(sem)} · ${S.nos.filter(visivel).length} obras · agrupado por ${selAgrupar.options[selAgrupar.selectedIndex].text.toLowerCase()}`, 14, 40);
      const sub = document.createElement("canvas");
      sub.width = L * esc; sub.height = A * esc;
      desenhar({ ctx: sub.getContext("2d"), L, A, dpr: esc, vis });
      c.drawImage(sub, 0, cab, L, A);
      // legenda
      let x = 14;
      c.font = `12px ${tema.fonte}`; c.textBaseline = "middle";
      const credito = "kitpesquisador.com.br · dados: OpenAlex, Crossref, Semantic Scholar";
      const limite = L - c.measureText(credito).width - 40;
      for (const gr of AG.grupos) {
        if (gruposOcultos.has(gr.id)) continue;
        const w = c.measureText(gr.nome).width;
        if (x + w + 30 > limite) break;
        c.fillStyle = gr.cor; c.beginPath(); c.arc(x + 5, A + cab + 15, 5, 0, 2 * Math.PI); c.fill();
        c.fillStyle = tema.texto; c.fillText(gr.nome, x + 14, A + cab + 15);
        x += w + 30;
      }
      c.fillStyle = tema.suave; c.textAlign = "right";
      c.fillText(credito, L - 12, A + cab + 15);
      cv.toBlob((b) => b && baixar(nomeArquivo() + ".png", b), "image/png");
    }

    function gerarSvg() {
      const nos = S.nos.filter(visivel);
      const vset = new Set(nos.map((n) => n.chave));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of nos) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
      const m = 80, W = x1 - x0 + 2 * m, H = y1 - y0 + 2 * m;
      const X = (x) => (x - x0 + m).toFixed(1), Y = (y) => (y - y0 + m).toFixed(1);
      const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
      const partes = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" font-family="system-ui, sans-serif">`, `<rect width="100%" height="100%" fill="#ffffff"/>`, `<g stroke="#3a4660" stroke-opacity="0.15" fill="none">`];
      if (selLigacoes.value !== "nenhuma") for (const e of E) if (vset.has(e.de) && vset.has(e.para)) { const a = G.nos.get(e.de), b = G.nos.get(e.para); partes.push(`<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}"/>`); }
      partes.push("</g><g>");
      for (const n of nos.slice().sort((a, b) => raioNo(a) - raioNo(b))) {
        partes.push(`<circle cx="${X(n.x)}" cy="${Y(n.y)}" r="${raioNo(n).toFixed(1)}" fill="${corNo(n)}" stroke="${n.chave === G.semente ? "#c9962b" : "#fff"}" stroke-width="${n.chave === G.semente ? 3 : 1}"><title>${esc(n.titulo)} (${esc(rotuloCurto(n))})</title></circle>`);
      }
      partes.push('</g><g font-size="11" fill="#1f2328">');
      for (const n of nos.slice().sort((a, b) => (b.citacoes || 0) - (a.citacoes || 0)).slice(0, 40)) partes.push(`<text x="${(Number(X(n.x)) + raioNo(n) + 3).toFixed(1)}" y="${(Number(Y(n.y)) + 4).toFixed(1)}">${esc(rotuloCurto(n))}</text>`);
      partes.push("</g></svg>");
      return partes.join("\n");
    }

    /* ----- expansão de uma obra ----- */
    async function expandir(n) {
      if (ocupado || !n.oa) return;
      ocupado = true;
      controle = new AbortController();
      const amp = Number(selAmp.value) || 30;
      progIniciar(`Expandindo «${rotuloCurto(n)}»…`);
      try {
        const refs = (n.refsOA || []).filter((r) => !G.porOA.has(r)).slice(0, amp * 2);
        const [obrasRefs, citantes] = await Promise.all([
          refs.length ? loteOA(refs, "Lendo as referências desta obra…") : Promise.resolve([]),
          etapa(1, "Procurando quem citou esta obra…", async (f) => {
            try {
              const j = await pegar(urlOA(BASE_OA, { filter: "cites:" + n.oa, sort: "cited_by_count:desc", "per-page": String(amp), select: SELECT_MAPA }, chaveOA, EMAIL));
              return ((j && j.results) || []).map(obraDeOpenAlex);
            } finally { f(); }
          }),
        ]);
        let novas = 0;
        const antes = G.nos.size;
        obrasRefs.sort((a, b) => (b.citacoes || 0) - (a.citacoes || 0));
        for (const o of obrasRefs.slice(0, amp)) { const ch = adicionarObra(G, o, null); if (!ch) continue; G.nos.get(ch).origemExp = G.nos.get(ch).origemExp || n.chave; ligar(G, n.chave, ch); }
        for (const o of citantes) { const ch = adicionarObra(G, o, null); if (!ch) continue; G.nos.get(ch).origemExp = G.nos.get(ch).origemExp || n.chave; ligar(G, ch, n.chave); }
        novas = G.nos.size - antes;
        // posições iniciais das novas obras perto da obra expandida
        for (const m of G.nos.values()) if (!m.pos) { m.pos = { rede: { x: (n.x || 0) + (acaso(m.chave) - 0.5) * 80, y: (n.y || 0) + (acaso(m.chave + "y") - 0.5) * 80 } }; m.x = m.pos.rede.x; m.y = m.pos.rede.y; }
        if (gersVisiveis) gersVisiveis.add("exp");
        recalcular();
        desenharChipsGeracao();
        desenharLegenda();
        selecionado = n.chave;
        desenharDetalhe();
        desenharLista();
        atualizarResumo();
        if (disp === "rede") { ajustadoUmaVez = true; ajustadoFinal = true; iniciarRede(true); } else aplicarDisposicao(true);
        mostrar(novas ? plural(novas, "obra nova ligada", "obras novas ligadas") + " a «" + rotuloCurto(n) + "» " + (novas === 1 ? "entrou" : "entraram") + " no mapa." : "Esta obra não trouxe obras novas ao mapa.", novas ? "" : "alerta");
        evento("expandir");
        if (usarS2.checked && vetores.size) {
          const id = geracaoAtual;
          buscarVetores([...G.nos.values()], id).then(() => { if (id === geracaoAtual) { recalcular(); statusS2.vetores = vetores.size; atualizarStatus(); desenhar(); } }).catch(() => {});
        }
      } catch (e) {
        if (e.name !== "AbortError") mostrar("Não foi possível expandir agora. Tente de novo em instantes.", "erro");
      } finally {
        prog.hidden = true;
        ocupado = false;
      }
    }

    /* ----- resumo e atualização ----- */
    function atualizarResumo() {
      const sem = G.nos.get(G.semente);
      resumo.textContent = "";
      const h = el("h2", "mapa-titulo");
      const a = el("a", "", sem.titulo);
      if (sem.url) { a.href = sem.url; a.target = "_blank"; a.rel = "noopener noreferrer"; }
      h.appendChild(a);
      resumo.appendChild(h);
      const citou = (LIG.cita.get(G.semente) || new Set()).size, citada = (LIG.citadaPor.get(G.semente) || new Set()).size;
      const partes = [
        [textoAutores(sem, 3), sem.ano].filter(Boolean).join(" · "),
        `${nf.format(G.nos.size)} obras e ${nf.format(E.length)} citações no mapa`,
        `citou ${nf.format(citou)}`,
        `citada por ${nf.format(citada)}${G.info.totalCitantes > citada ? ` (de ${nf.format(G.info.totalCitantes)} no OpenAlex)` : ""}`,
      ];
      resumo.appendChild(el("p", "mapa-sub", partes.filter(Boolean).join(" · ")));
      canvas.setAttribute("aria-label", `Mapa de citações de «${sem.titulo}»: ${G.nos.size} obras. A lista ao lado traz as mesmas obras em texto.`);
    }

    function atualizarTudo() {
      desenhar();
      desenharLista();
    }

    /* ----- mapas recentes ----- */
    const LS_RECENTES = "kp_mapas";
    function lerRecentes() { try { const l = JSON.parse(localStorage.getItem(LS_RECENTES) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    function guardarRecente(obra, titulo) {
      const l = lerRecentes().filter((x) => x.obra !== obra);
      l.unshift({ obra, titulo: String(titulo).slice(0, 90) });
      try { localStorage.setItem(LS_RECENTES, JSON.stringify(l.slice(0, 6))); } catch (e) { /* ok */ }
      desenharRecentes();
    }
    function desenharRecentes() {
      const caixa = $("mapa-recentes");
      const l = lerRecentes();
      caixa.hidden = !l.length;
      caixa.textContent = "";
      if (!l.length) return;
      caixa.appendChild(el("span", "mapa-rotulo-pequeno", "Mapas recentes:"));
      for (const r of l) {
        const b = el("button", "chip-ordem mapa-recente", r.titulo);
        b.type = "button";
        b.title = r.obra;
        b.addEventListener("click", () => { entrada.value = r.obra; iniciar(); });
        caixa.appendChild(b);
      }
      const limpar = el("button", "botao-link", "Limpar");
      limpar.type = "button";
      limpar.addEventListener("click", () => { try { localStorage.removeItem(LS_RECENTES); } catch (e) { /* ok */ } desenharRecentes(); });
      caixa.appendChild(limpar);
    }

    /* ----- fluxo principal ----- */
    function opcoes() {
      return { tras: Number(selTras.value), frente: Number(selFrente.value), amp: Number(selAmp.value) || 30, cr: usarCR.checked, s2: usarS2.checked };
    }

    function escreverUrl(obra) {
      const op = opcoes();
      const u = new URLSearchParams({ obra, tras: op.tras, frente: op.frente, amp: op.amp });
      if (!op.cr) u.set("crossref", "0");
      if (!op.s2) u.set("semantic", "0");
      history.replaceState(null, "", "?" + u.toString());
    }

    async function iniciar() {
      const alvo = interpretarEntrada(entrada.value);
      if (!alvo) { mostrar("Digite o DOI, o link ou o título da obra.", "alerta"); entrada.focus(); return; }
      if (controle) controle.abort();
      controle = new AbortController();
      escolha.hidden = true;
      mostrar("");
      try {
        if (alvo.tipo === "titulo") {
          progIniciar("Procurando a obra…");
          const cands = await etapa(1, "Procurando a obra…", async (f) => { try { return await buscarCandidatas(alvo.valor); } finally { f(); } });
          prog.hidden = true;
          if (!cands.length) { mostrar("Nenhuma obra encontrada com esse título. Tente o DOI.", "alerta"); return; }
          mostrarEscolha(cands);
          return;
        }
        progIniciar("Identificando a obra…");
        const { obra, registroCR } = await etapa(1, "Identificando a obra…", async (f) => { try { return await resolverSemente(alvo); } finally { f(); } });
        if (!obra) { prog.hidden = true; mostrar("Não encontramos essa obra no OpenAlex nem no Crossref. Confira o DOI ou tente pelo título.", "alerta"); return; }
        await gerar(obra, registroCR);
      } catch (e) {
        prog.hidden = true;
        if (e.name !== "AbortError") mostrar("Não foi possível consultar as bases agora. Tente de novo em instantes.", "erro");
        else mostrar("Montagem interrompida.", "alerta");
      }
    }

    function mostrarEscolha(cands) {
      escolha.textContent = "";
      escolha.appendChild(el("h2", "mapa-escolha-titulo", "Qual destas obras?"));
      const ul = el("ul", "mapa-escolha-lista");
      for (const o of cands) {
        const b = el("button", "mapa-item");
        b.type = "button";
        const t = el("span", "mapa-item-texto");
        t.append(el("strong", "", o.titulo), el("small", "", [textoAutores(o, 3), o.ano, o.fonte, plural(o.citacoes, "citação", "citações")].filter(Boolean).join(" · ")));
        b.appendChild(t);
        b.addEventListener("click", async () => {
          escolha.hidden = true;
          entrada.value = o.doi || o.oa || o.titulo;
          controle = new AbortController();
          try {
            progIniciar("Preparando…");
            await gerar(o, null);
          } catch (e) { prog.hidden = true; if (e.name !== "AbortError") mostrar("Não foi possível consultar as bases agora. Tente de novo em instantes.", "erro"); }
        });
        ul.appendChild(el("li")).appendChild(b);
      }
      escolha.appendChild(ul);
      escolha.hidden = false;
      escolha.querySelector("button").focus();
    }

    async function gerar(obra, registroCR) {
      ocupado = true;
      const op = opcoes();
      const gid = ++geracaoAtual;
      selecionado = ""; sobre = "";
      gruposOcultos.clear();
      gersVisiveis = null;
      gersConhecidas = new Set();
      vetores.clear();
      vetoresE5.clear();
      pararIA();
      statusS2.estado = op.s2 ? "carregando" : "desligado";
      statusS2.vetores = 0;
      filtroDe.value = ""; filtroAte.value = ""; filtroCit.value = ""; filtroTxt.value = "";
      try {
        await montar(obra, registroCR, op);
      } finally { ocupado = false; }
      progRotulo.textContent = "Calculando relações e grupos…";
      progBarra.style.width = "100%"; progPct.textContent = "100%";
      await espera(30);
      recalcular();
      prog.hidden = true;
      const sem = G.nos.get(G.semente);
      const id = sem.doi || sem.oa || sem.s2;
      if (id) { escreverUrl(id); guardarRecente(id, sem.titulo); }
      area.hidden = false;
      aba = op.tras ? "citou" : "citado";
      selOrdemLista.value = ORDEM_PADRAO[aba];
      desenharChipsGeracao();
      desenharLegenda();
      atualizarResumo();
      desenharDetalhe();
      desenharLista();
      redimensionar();
      for (const n of G.nos.values()) { n.pos = null; n.x = 0; n.y = 0; }
      ajustadoUmaVez = false; ajustadoFinal = false;
      if (disp === "rede") iniciarRede(); else aplicarDisposicao(false);
      const av = [...avisos];
      if (G.nos.size <= 1 && !op.s2) mostrar("As bases não trouxeram referências nem citações desta obra. Isso é comum em livros e em obras sem DOI.", "alerta");
      else if (G.nos.size <= 1) mostrar("O OpenAlex e o Crossref não trouxeram ligações desta obra; procurando no Semantic Scholar…");
      else mostrar(av.join(" "), av.length ? "alerta" : "");
      atualizarStatus();
      enriquecerS2(op, gid);
      area.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      evento("gerar");
    }

    form.addEventListener("submit", (ev) => { ev.preventDefault(); iniciar(); });
    $("mapa-parar").addEventListener("click", () => { if (controle) controle.abort(); });

    // Exemplo rápido
    const exemplo = $("mapa-exemplo");
    if (exemplo) exemplo.addEventListener("click", () => { entrada.value = exemplo.dataset.obra; iniciar(); });

    desenharRecentes();
    const q = new URLSearchParams(location.search);
    if (q.get("tras") && selTras.querySelector(`option[value="${q.get("tras")}"]`)) selTras.value = q.get("tras");
    if (q.get("frente") && selFrente.querySelector(`option[value="${q.get("frente")}"]`)) selFrente.value = q.get("frente");
    if (q.get("amp") && selAmp.querySelector(`option[value="${q.get("amp")}"]`)) selAmp.value = q.get("amp");
    if (q.get("crossref") === "0") usarCR.checked = false;
    if (q.get("semantic") === "0") usarS2.checked = false;
    if (q.get("obra")) { entrada.value = q.get("obra"); iniciar(); }
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    idOA, normTitulo, interpretarEntrada, rotuloCurto, rotuloGeracao, raioNo,
    obraDeOpenAlex, obraDeSemantic, obraDeCrossref, obraDeReferenciaCrossref,
    tokenizar, vetoresTfIdf, vetorTaxonomia, similaridadeNivel1, limparBarras, ehGenerico,
    plural, limparTexto, limparAutor, corrigirCaixaAlta, tituloComContexto, sanear, normalizarVetor, cosseno, caminhosAteSemente, caminhoAte,
    novoGrafo, adicionarObra, unirTextos, removerNo, limitarGeracao, palavrasDistintivas, acharNo, ligar, arestas, contarCandidatos,
    calcularSimilaridade, comunidades, agrupar, nomearGrupo, palavrasChave,
    layoutTempo, layoutGeracoes, criarSimulacao, ligacoesDe, tabelaCsv, urlOA, urlS2Lista, urlCrossrefObra, misturar,
  };
}
})();

/* Buscador acadêmico do Kit Pesquisador.
   Consulta o OpenAlex, o Crossref, o Semantic Scholar e outras sete bases (fontes-extras.js) direto do navegador do visitante (sem servidor próprio).
   A lógica (montar URLs, normalizar respostas, formatar referências) é separada da interface
   para poder ser testada em Node (npm test). */

const POR_PAGINA = 25;
const N_OPCOES = [25, 50, 100, 200, 500, 1000]; // máximo de resultados por busca; acima de 25, várias páginas são carregadas de uma vez
const MAX_REGISTROS = 10000; // limite de paginação do OpenAlex e do Crossref
const MAX_REGISTROS_S2 = 1000; // a busca por relevância do Semantic Scholar vai até offset + limit = 1000
const SELECT_OPENALEX =
  "id,doi,title,display_name,publication_year,type,language,cited_by_count,open_access,primary_location,authorships,biblio,abstract_inverted_index,is_retracted,best_oa_location";
const SELECT_CROSSREF =
  "DOI,title,author,container-title,issued,type,volume,issue,page,URL,is-referenced-by-count,abstract,update-to,updated-by";
const CAMPOS_S2 =
  "title,authors,year,venue,journal,externalIds,url,openAccessPdf,isOpenAccess,citationCount,abstract,publicationTypes";

// Fontes adicionais (BDTD, DOAJ, HAL, OpenAIRE, Europe PMC, DataCite, Zenodo): ver fontes-extras.js.
const KP = typeof module !== "undefined" && module.exports ? require("./fontes-extras.js") : window.KPFontes;

// Recortes do Crossref: a mesma API, limitada ao prefixo de DOI de um acervo.
const RECORTES_CROSSREF = {
  scielo: { rotulo: "SciELO", dica: "periódicos da SciELO Brasil", prefixo: "10.1590" },
  openedition: { rotulo: "OpenEdition", dica: "revistas e livros de humanidades", prefixo: "10.4000" },
  ssrn: { rotulo: "SSRN", dica: "preprints de ciências sociais", prefixo: "10.2139", preprint: true },
  ieee: { rotulo: "IEEE", dica: "engenharias e computação", prefixo: "10.1109" },
};
const ehCrossref = (f) => f === "crossref" || Object.prototype.hasOwnProperty.call(RECORTES_CROSSREF, f);

const FONTES = [
  { valor: "openalex", rotulo: "OpenAlex", dica: "mais filtros" },
  { valor: "crossref", rotulo: "Crossref", dica: "registro de DOIs" },
  { valor: "semantic", rotulo: "Semantic Scholar", dica: "limite compartilhado" },
  ...KP.FONTES_EXTRAS.map((f) => ({ valor: f.valor, rotulo: f.rotulo, dica: f.dica })),
  ...Object.entries(RECORTES_CROSSREF).map(([valor, f]) => ({ valor, rotulo: f.rotulo, dica: f.dica })),
];
const NOMES_FONTE = Object.fromEntries(FONTES.map((f) => [f.valor, f.rotulo]));

const TIPOS_BUSCA = [
  { valor: "", rotulo: "Qualquer tipo", openalex: "", crossref: "", s2: "" },
  { valor: "artigo", rotulo: "Artigo", openalex: "article", crossref: "journal-article", s2: "JournalArticle" },
  { valor: "livro", rotulo: "Livro", openalex: "book", crossref: "monograph", s2: "Book" },
  { valor: "capitulo", rotulo: "Capítulo de livro", openalex: "book-chapter", crossref: "book-chapter", s2: "BookSection" },
  { valor: "tese", rotulo: "Tese ou dissertação", openalex: "dissertation", crossref: "dissertation", s2: "" },
  { valor: "preprint", rotulo: "Preprint", openalex: "preprint", crossref: "posted-content", s2: "" },
  { valor: "revisao", rotulo: "Artigo de revisão", openalex: "review", crossref: "", s2: "Review" },
];

const IDIOMAS = [
  { valor: "", rotulo: "Qualquer idioma" },
  { valor: "pt", rotulo: "Português" },
  { valor: "en", rotulo: "Inglês" },
  { valor: "es", rotulo: "Espanhol" },
  { valor: "fr", rotulo: "Francês" },
  { valor: "de", rotulo: "Alemão" },
  { valor: "it", rotulo: "Italiano" },
];

// campo:N = campo (OpenAlex "field"); sub:N = subárea ("subfield"). IDs conferidos na API.
const AREAS = [
  { valor: "", rotulo: "Todas as áreas" },
  { valor: "campo:12", rotulo: "Artes e Humanidades (todas)" },
  { valor: "sub:1202", rotulo: "História" },
  { valor: "sub:1211", rotulo: "Filosofia" },
  { valor: "sub:1207", rotulo: "História e Filosofia da Ciência" },
  { valor: "sub:1208", rotulo: "Literatura e Teoria Literária" },
  { valor: "sub:1203", rotulo: "Língua e Linguística" },
  { valor: "sub:1212", rotulo: "Estudos Religiosos" },
  { valor: "sub:1204", rotulo: "Arqueologia" },
  { valor: "sub:1205", rotulo: "Clássicos" },
  { valor: "sub:1209", rotulo: "Museologia" },
  { valor: "sub:1213", rotulo: "Artes Visuais e Cênicas" },
  { valor: "campo:33", rotulo: "Ciências Sociais (todas)" },
  { valor: "sub:3304", rotulo: "Educação" },
  { valor: "sub:3314", rotulo: "Antropologia" },
  { valor: "sub:3312", rotulo: "Sociologia e Ciência Política" },
  { valor: "sub:3316", rotulo: "Estudos Culturais" },
  { valor: "sub:3309", rotulo: "Biblioteconomia e Ciência da Informação" },
  { valor: "sub:3308", rotulo: "Direito" },
];

// Áreas equivalentes no Semantic Scholar (fieldsOfStudy). Sem equivalente, o filtro é ignorado.
const AREAS_S2 = {
  "campo:12": "Art,History,Philosophy,Linguistics",
  "sub:1202": "History",
  "sub:1211": "Philosophy",
  "sub:1207": "History,Philosophy",
  "sub:1203": "Linguistics",
  "sub:1213": "Art",
  "campo:33": "Sociology,Political Science,Education,Law,Economics,Geography",
  "sub:3304": "Education",
  "sub:3312": "Sociology,Political Science",
  "sub:3308": "Law",
};

const ORDENS = [
  { valor: "relevancia", rotulo: "Mais relevantes" },
  { valor: "citacoes", rotulo: "Mais citados" },
  { valor: "recentes", rotulo: "Mais recentes" },
  { valor: "antigos", rotulo: "Mais antigos" },
];

const CAMPOS_BUSCA = [
  { valor: "ta", rotulo: "Título e resumo" },
  { valor: "tudo", rotulo: "Texto completo, quando disponível (mais resultados)" },
];

const ROTULOS_TIPO = {
  article: "Artigo",
  book: "Livro",
  "book-chapter": "Capítulo",
  dissertation: "Tese/Dissertação",
  preprint: "Preprint",
  review: "Revisão",
  report: "Relatório",
  "journal-article": "Artigo",
  monograph: "Livro",
  "edited-book": "Livro",
  "reference-book": "Livro",
  "posted-content": "Preprint",
  "proceedings-article": "Trabalho em evento",
};

const PADRAO = {
  q: "", fonte: "openalex", fontes: ["openalex", "crossref"], de: "", ate: "", tipo: "", idioma: "", area: "",
  oa: false, br: false, campo: "ta", ord: "relevancia", pag: 1,
  aut: "", tit: "", pub: "", issn: "", kw: "", n: 25,
  orcid: "", doi: "", inst: "", excluir: "", kwop: "AND", mincit: "", fomento: "", isbn: "",
  retr: true, rev: false, lic: "",
};

// Licenças abertas (só valem com "Somente acesso aberto"). `oa`: valor do filtro best_oa_location.license do OpenAlex.
const LICENCAS = [
  { valor: "", rotulo: "Qualquer licença" },
  { valor: "cc-by", rotulo: "CC-BY", oa: "cc-by" },
  { valor: "cc-by-sa", rotulo: "CC-BY-SA", oa: "cc-by-sa" },
  { valor: "cc-by-nc", rotulo: "CC-BY-NC", oa: "cc-by-nc" },
  { valor: "cc0", rotulo: "CC0 / Domínio Público", oa: "cc0|public-domain" },
];

const CAMPOS_TEXTO = ["aut", "tit", "pub", "kw"]; // campos de texto livre; o ISSN tem formato próprio

// Há o que buscar? Vale o termo geral ou qualquer um dos campos específicos.
function temBusca(p) {
  return !!(p.q || p.aut || p.tit || p.pub || p.issn || p.kw || p.orcid || p.doi || p.inst || p.isbn || p.fomento);
}

/* ---------- identificadores e listas (ORCID, DOI, ISBN, termos) ---------- */

// ORCID no formato 0000-0000-0000-000X, aceitando também a URL https://orcid.org/...; "" se não houver.
function orcidFormatar(t) {
  const m = String(t || "").toUpperCase().match(/(\d{4})-?(\d{4})-?(\d{4})-?(\d{3}[\dX])/);
  return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}` : "";
}

// Máscara enquanto o visitante digita: só dígitos e X, com hifens a cada quatro.
function mascararOrcid(t) {
  const d = String(t || "").toUpperCase().replace(/^.*orcid\.org\//i, "").replace(/[^0-9X]/g, "").slice(0, 16);
  return d.replace(/(.{4})(?=.)/g, "$1-");
}

// Dígito verificador do ORCID (ISO 7064 MOD 11-2).
function orcidConfere(o) {
  const d = String(o || "").replace(/-/g, "");
  if (!/^\d{15}[\dX]$/.test(d)) return false;
  let total = 0;
  for (let i = 0; i < 15; i++) total = (total + Number(d[i])) * 2;
  const r = (12 - (total % 11)) % 11;
  return d[15] === (r === 10 ? "X" : String(r));
}

// DOI limpo, vindo puro (10.1590/...) ou de um link (doi.org, dx.doi.org) ou de "doi:...".
function extrairDoi(t) {
  let x = String(t || "").trim();
  try { x = decodeURIComponent(x); } catch (e) { /* mantém o texto */ }
  const m = x.match(/10\.\d{4,9}\/[^\s"<>]+/);
  return m ? m[0].replace(/[.,;)\]]+$/, "") : "";
}

// ISBN-10 ou ISBN-13 válido, só com dígitos (e X final no ISBN-10); "" se inválido.
function normalizarIsbn(t) {
  const d = String(t || "").toUpperCase().replace(/[^0-9X]/g, "");
  if (/^\d{13}$/.test(d)) {
    const soma = [...d.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    return (10 - (soma % 10)) % 10 === Number(d[12]) ? d : "";
  }
  if (/^\d{9}[\dX]$/.test(d)) {
    const soma = [...d.slice(0, 9)].reduce((a, c, i) => a + Number(c) * (10 - i), 0);
    const v = d[9] === "X" ? 10 : Number(d[9]);
    return (soma + v) % 11 === 0 ? d : "";
  }
  return "";
}

// Lista de termos separados por vírgula ou ponto e vírgula, sem repetições (até 10 termos).
function listaTermos(t) {
  const vistos = new Set();
  const saida = [];
  for (const x of KP.itensLista(t)) {
    const v = x.slice(0, 60);
    const k = v.toLowerCase();
    if (!vistos.has(k)) { vistos.add(k); saida.push(v); }
  }
  return saida.slice(0, 10);
}

const aspasBusca = (t) => (/\s/.test(t) ? `"${t}"` : t);

// Termo de busca geral: termo + palavras-chave. Com `booleano`, vários termos entram com AND/OR e os termos
// excluídos com NOT (sintaxe do OpenAlex); sem ele (Crossref, Semantic Scholar), vão como texto simples.
function termoBusca(p, booleano) {
  const kws = KP.itensLista(p.kw);
  let pos;
  let agrupado = false; // o termo já vem entre parênteses
  if (kws.length > 1 && booleano) {
    const cl = `(${kws.map(aspasBusca).join(p.kwop === "OR" ? " OR " : " AND ")})`;
    pos = p.q ? `(${p.q}) AND ${cl}` : cl;
    agrupado = !p.q;
  } else {
    pos = [p.q, kws.length > 1 ? kws.join(" ") : kws[0] || ""].filter(Boolean).join(" ");
  }
  const ex = booleano ? listaTermos(p.excluir) : [];
  if (pos && ex.length) pos = `${agrupado ? pos : `(${pos})`} NOT (${ex.map(aspasBusca).join(" OR ")})`;
  return pos;
}
const kwPlano = (p) => KP.itensLista(p.kw).join(" ");
const kwOrIgnorado = (p) => (p.kwop === "OR" && KP.itensLista(p.kw).length > 1 ? ["palavras-chave (OR)"] : []);

/* ---------- utilidades ---------- */

const enc = encodeURIComponent;
const dentro = (lista, v) => lista.some((x) => x.valor === v);

function urlSegura(u) {
  return typeof u === "string" && /^https?:\/\//i.test(u.trim()) ? u.trim() : "";
}

function limparDoi(d) {
  if (!d) return "";
  return String(d).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
}

function anoValido(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 1000 && n <= 2100 ? String(n) : "";
}

function rotuloTipo(t) {
  return ROTULOS_TIPO[t] || (t ? String(t) : "");
}

/* ---------- parâmetros e URL da página ---------- */

function normalizarParametros(entrada) {
  const e = entrada || {};
  const p = { ...PADRAO };
  p.q = String(e.q || "").replace(/\s+/g, " ").trim().slice(0, 300);
  // Várias fontes: array em e.fontes ou texto "openalex,crossref" em e.fonte. p.fonte = a primeira.
  const pedidas = Array.isArray(e.fontes) ? e.fontes : String(e.fonte || "").split(",");
  p.fontes = FONTES.map((f) => f.valor).filter((v) => pedidas.map((x) => String(x).trim()).includes(v));
  if (!p.fontes.length) p.fontes = [...PADRAO.fontes];
  p.fonte = p.fontes[0];
  p.de = anoValido(e.de);
  p.ate = anoValido(e.ate);
  if (p.de && p.ate && Number(p.de) > Number(p.ate)) [p.de, p.ate] = [p.ate, p.de];
  p.tipo = dentro(TIPOS_BUSCA, e.tipo) ? e.tipo : "";
  p.idioma = dentro(IDIOMAS, e.idioma) ? e.idioma : "";
  p.area = dentro(AREAS, e.area) ? e.area : "";
  p.oa = e.oa === true || e.oa === "1";
  p.br = e.br === true || e.br === "1";
  p.campo = dentro(CAMPOS_BUSCA, e.campo) ? e.campo : PADRAO.campo;
  p.ord = dentro(ORDENS, e.ord) ? e.ord : PADRAO.ord;
  for (const k of CAMPOS_TEXTO) p[k] = String(e[k] || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const issn = String(e.issn || "").toUpperCase().replace(/[^0-9X]/g, "");
  p.issn = /^\d{7}[\dX]$/.test(issn) ? `${issn.slice(0, 4)}-${issn.slice(4)}` : "";
  p.orcid = orcidFormatar(e.orcid);
  p.doi = extrairDoi(e.doi);
  p.inst = String(e.inst || "").replace(/\s+/g, " ").trim().slice(0, 200);
  p.excluir = listaTermos(e.excluir).join(", ");
  p.kwop = String(e.kwop || "").toUpperCase() === "OR" ? "OR" : "AND";
  const mc = parseInt(e.mincit, 10);
  p.mincit = Number.isFinite(mc) && mc > 0 ? String(Math.min(mc, 1000000)) : "";
  p.fomento = String(e.fomento || "").replace(/\s+/g, " ").trim().slice(0, 200);
  p.isbn = normalizarIsbn(e.isbn);
  p.retr = !(e.retr === false || e.retr === "0" || e.retr === 0);
  p.rev = e.rev === true || e.rev === "1";
  p.lic = p.oa && dentro(LICENCAS, e.lic) ? String(e.lic) : "";
  const n = parseInt(e.n, 10);
  p.n = N_OPCOES.includes(n) ? n : PADRAO.n;
  const pag = p.n > POR_PAGINA ? 1 : parseInt(e.pag, 10);
  p.pag = Number.isFinite(pag) && pag >= 1 ? Math.min(pag, Math.ceil(maxRegistrosFontes(p.fontes) / POR_PAGINA)) : 1;
  return p;
}

function lerDaUrl(search) {
  const u = new URLSearchParams(search || "");
  return normalizarParametros({
    q: u.get("q"), fonte: u.get("fonte"), de: u.get("de"), ate: u.get("ate"), tipo: u.get("tipo"),
    idioma: u.get("idioma"), area: u.get("area"), oa: u.get("aberto"), br: u.get("br"),
    campo: u.get("campo"), ord: u.get("ord"), pag: u.get("p"),
    aut: u.get("aut"), tit: u.get("tit"), pub: u.get("pub"), issn: u.get("issn"), kw: u.get("kw"), n: u.get("n"),
    orcid: u.get("orcid"), doi: u.get("doi"), inst: u.get("instituicao"), excluir: u.get("excluir"), kwop: u.get("kw_op"),
    mincit: u.get("min_cit"), fomento: u.get("fomento"), isbn: u.get("isbn"), retr: u.get("excluir_retratados"),
    rev: u.get("apenas_revisados"), lic: u.get("licenca"),
  });
}

function paraUrl(p) {
  const u = new URLSearchParams();
  if (p.q) u.set("q", p.q);
  const fontes = (p.fontes || [p.fonte]).join(",");
  if (fontes !== PADRAO.fontes.join(",")) u.set("fonte", fontes);
  if (p.de) u.set("de", p.de);
  if (p.ate) u.set("ate", p.ate);
  if (p.tipo) u.set("tipo", p.tipo);
  if (p.idioma) u.set("idioma", p.idioma);
  if (p.area) u.set("area", p.area);
  if (p.oa) u.set("aberto", "1");
  if (p.br) u.set("br", "1");
  if (p.campo !== PADRAO.campo) u.set("campo", p.campo);
  if (p.ord !== PADRAO.ord) u.set("ord", p.ord);
  for (const k of ["aut", "tit", "pub", "issn", "kw"]) if (p[k]) u.set(k, p[k]);
  if (p.n !== PADRAO.n) u.set("n", String(p.n));
  // Só vão para a URL os campos preenchidos ou diferentes do padrão.
  for (const [chave, k] of [["orcid", "orcid"], ["doi", "doi"], ["instituicao", "inst"], ["excluir", "excluir"], ["min_cit", "mincit"], ["fomento", "fomento"], ["isbn", "isbn"]]) if (p[k]) u.set(chave, p[k]);
  if (p.kwop === "OR") u.set("kw_op", "OR");
  if (p.retr === false) u.set("excluir_retratados", "0");
  if (p.rev) u.set("apenas_revisados", "1");
  if (p.lic) u.set("licenca", p.lic);
  if (p.pag > 1) u.set("p", String(p.pag));
  const s = u.toString();
  return s ? "?" + s : "";
}

/* ---------- montagem das URLs das APIs ---------- */

// Vírgula, barra vertical e dois-pontos têm função na sintaxe de filtros do OpenAlex.
const paraFiltro = (txt) => String(txt).replace(/[,|:]/g, " ").replace(/\s+/g, " ").trim();

function urlOpenAlex(p, base, chave, hoje) {
  const filtros = [];
  const de = p.de ? Number(p.de) : null;
  const ate = p.ate ? Number(p.ate) : null;
  if (de && ate) filtros.push(`publication_year:${de}-${ate}`);
  else if (de) filtros.push(`publication_year:>${de - 1}`);
  else if (ate) filtros.push(`publication_year:<${ate + 1}`);
  const tipo = TIPOS_BUSCA.find((t) => t.valor === p.tipo);
  if (tipo && tipo.openalex) filtros.push(`type:${tipo.openalex}`);
  if (p.idioma) filtros.push(`language:${p.idioma}`);
  if (p.oa) filtros.push("is_oa:true");
  if (p.br) filtros.push("authorships.institutions.country_code:BR");
  if (p.aut) filtros.push(`raw_author_name.search:${enc(paraFiltro(p.aut))}`);
  if (p.tit) filtros.push(`title.search:${enc(paraFiltro(p.tit))}`);
  if (p.issn) filtros.push(`primary_location.source.issn:${p.issn}`);
  if (p.srcIds) filtros.push(`primary_location.source.id:${p.srcIds}`); // ids achados pelo nome da publicação
  if (p.orcid) filtros.push(`authorships.author.orcid:https://orcid.org/${p.orcid}`);
  const ror = KP.rorDe(p.inst);
  if (ror) filtros.push(`authorships.institutions.ror:https://ror.org/${ror}`);
  else if (p.inst) filtros.push(`raw_affiliation_strings.search:${enc(paraFiltro(p.inst))}`);
  if (p.fundIds) filtros.push(`funders.id:${p.fundIds}`); // ids achados pelo nome da agência de fomento
  if (Number(p.mincit) > 0) filtros.push(`cited_by_count:>${Number(p.mincit) - 1}`);
  if (p.retr) filtros.push("is_retracted:false");
  if (p.rev && !(tipo && tipo.openalex)) filtros.push("type:!preprint");
  const lic = LICENCAS.find((l) => l.valor === p.lic);
  if (p.oa && lic && lic.oa) filtros.push(`best_oa_location.license:${lic.oa}`);
  if (p.area) {
    const [nivel, id] = p.area.split(":");
    filtros.push(nivel === "campo" ? `primary_topic.field.id:${id}` : `primary_topic.subfield.id:${id}`);
  }
  if (p.ord === "recentes" && hoje) filtros.push(`to_publication_date:${hoje}`);
  const partes = [];
  // As palavras-chave entram junto do termo geral (o OpenAlex não tem filtro próprio para elas).
  const termo = termoBusca(p, true);
  if (termo) {
    if (p.campo === "ta") filtros.push(`title_and_abstract.search:${enc(paraFiltro(termo))}`);
    else partes.push(`search=${enc(termo)}`);
  }
  if (filtros.length) partes.push(`filter=${filtros.join(",")}`);
  const sort = { citacoes: "cited_by_count:desc", recentes: "publication_date:desc", antigos: "publication_date:asc" }[p.ord];
  if (sort) partes.push(`sort=${sort}`);
  partes.push(`per_page=${POR_PAGINA}`, `page=${p.pag}`, `select=${SELECT_OPENALEX}`);
  if (chave) partes.push(`api_key=${enc(chave)}`);
  return `${base.replace(/\/$/, "")}/works?${partes.join("&")}`;
}

// Consulta de uma obra só, pelo DOI.
function urlOpenAlexDoi(doi, base, chave) {
  const partes = [`select=${SELECT_OPENALEX}`];
  if (chave) partes.push(`api_key=${enc(chave)}`);
  return `${base.replace(/\/$/, "")}/works/https://doi.org/${doi.split("/").map(enc).join("/")}?${partes.join("&")}`;
}

// Filtros que o Crossref não oferece e que, por isso, são ignorados nessa fonte.
function filtrosIgnoradosCrossref(p) {
  const lista = [];
  if (p.idioma) lista.push("idioma");
  if (p.area) lista.push("área");
  if (p.oa) lista.push("acesso aberto");
  if (p.br) lista.push("instituição no Brasil");
  const tipo = TIPOS_BUSCA.find((t) => t.valor === p.tipo);
  if (tipo && tipo.valor && !tipo.crossref) lista.push("tipo");
  if (KP.rorDe(p.inst)) lista.push("instituição (ROR)");
  if (p.lic) lista.push("licença");
  return lista.concat(kwOrIgnorado(p));
}

function urlCrossref(p, base, hoje) {
  const filtros = [];
  const recorte = RECORTES_CROSSREF[p.fonte];
  if (recorte) filtros.push(`prefix:${recorte.prefixo}`);
  if (p.de) filtros.push(`from-pub-date:${p.de}`);
  if (p.ate) filtros.push(`until-pub-date:${p.ate}`);
  else if (p.ord === "recentes" && hoje) filtros.push(`until-pub-date:${hoje}`);
  const tipo = TIPOS_BUSCA.find((t) => t.valor === p.tipo);
  if (tipo && tipo.crossref && !(recorte && recorte.preprint)) filtros.push(`type:${tipo.crossref}`);
  if (p.issn) filtros.push(`issn:${p.issn}`);
  if (p.orcid) filtros.push(`orcid:${p.orcid}`);
  if (p.isbn) filtros.push(`isbn:${p.isbn}`);
  const partes = [];
  const termo = termoBusca(p, false); // sem filtro de palavras-chave: vão no termo geral
  if (p.inst && !KP.rorDe(p.inst)) partes.push(`query.affiliation=${enc(p.inst)}`);
  if (p.fomento) partes.push(`query.funder-name=${enc(p.fomento)}`);
  if (termo) partes.push(`query=${enc(termo)}`);
  if (p.aut) partes.push(`query.author=${enc(p.aut)}`);
  if (p.tit) partes.push(`query.title=${enc(p.tit)}`);
  if (p.pub) partes.push(`query.container-title=${enc(p.pub)}`);
  if (filtros.length) partes.push(`filter=${filtros.join(",")}`);
  const ordem = {
    relevancia: "sort=relevance&order=desc",
    citacoes: "sort=is-referenced-by-count&order=desc",
    recentes: "sort=published&order=desc",
    antigos: "sort=published&order=asc",
  }[p.ord];
  partes.push(ordem);
  partes.push(`rows=${POR_PAGINA}`, `offset=${(p.pag - 1) * POR_PAGINA}`, `select=${SELECT_CROSSREF}`);
  return `${base.replace(/\/$/, "")}/works?${partes.join("&")}`;
}

// Filtros que o Semantic Scholar não oferece (ou que não têm equivalente) e são ignorados.
function filtrosIgnoradosS2(p) {
  const lista = [];
  if (p.idioma) lista.push("idioma");
  if (p.br) lista.push("instituição no Brasil");
  if (p.aut) lista.push("autor");
  if (p.issn) lista.push("ISSN");
  if (p.orcid) lista.push("ORCID");
  if (p.inst) lista.push("instituição");
  if (p.fomento) lista.push("agência de fomento");
  if (p.isbn) lista.push("ISBN");
  if (p.lic) lista.push("licença");
  lista.push(...kwOrIgnorado(p));
  const tipo = TIPOS_BUSCA.find((t) => t.valor === p.tipo);
  if (tipo && tipo.valor && !tipo.s2) lista.push("tipo");
  if (p.area && !AREAS_S2[p.area]) lista.push("área");
  if (p.ord !== "relevancia") lista.push("ordenação");
  return lista;
}

function filtrosIgnorados(p) {
  if (ehCrossref(p.fonte)) return filtrosIgnoradosCrossref(p);
  if (p.fonte === "semantic") return filtrosIgnoradosS2(p);
  if (KP.POR_VALOR[p.fonte]) return KP.POR_VALOR[p.fonte].ignorados(p);
  return [];
}

function maxRegistros(fonte) {
  if (KP.POR_VALOR[fonte]) return KP.POR_VALOR[fonte].max;
  return fonte === "semantic" ? MAX_REGISTROS_S2 : MAX_REGISTROS;
}

function maxRegistrosFontes(fontes) {
  return Math.max(...(fontes && fontes.length ? fontes : [PADRAO.fonte]).map(maxRegistros));
}

/* ---------- busca combinada ---------- */

// Mesmo DOI = mesma obra; sem DOI, compara título (sem acentos e pontuação) e ano.
function chaveResultado(r) {
  if (r.doi) return "doi:" + String(r.doi).toLowerCase();
  const t = String(r.titulo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `t:${t}|${r.ano || ""}`;
}

const COMPLEMENTOS = ["urlAberta", "pdf", "urlS2", "volume", "numero", "paginas", "fonte", "idioma", "tipo", "doi"];

const chaveTitulo = (r) => {
  const t = String(r.titulo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return t && t !== "sem titulo" ? `${t}|${r.ano || ""}` : "";
};

// Escolhe o melhor valor de dois campos de texto: o preenchido e, se ambos existirem, o mais completo
// quando um contém o outro (título sem subtítulo, resumo cortado).
function maisCompleto(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a) return b;
  if (!b) return a;
  const norm = (x) => x.toLowerCase().replace(/\s+/g, " ").trim();
  if (norm(b).startsWith(norm(a)) && b.length > a.length) return b;
  return a;
}

// Soma de caracteres dos nomes: desempata listas de autores do mesmo tamanho (nome completo × inicial).
const pesoAutores = (l) => (l || []).reduce((n, a) => n + String(a.nome || "").length, 0);

// Acrescenta à obra `ja` o que `r` tem de melhor, sem perder os links de nenhuma base.
function incorporar(ja, r, fonte) {
  if (!ja.fontes.includes(fonte)) ja.fontes.push(fonte);
  for (const l of linksDe(r, fonte)) if (!ja.links.some((x) => x.url === l.url)) ja.links.push(l);
  for (const c of COMPLEMENTOS) if (!ja[c] && r[c]) ja[c] = r[c];
  if (!ja.titulo || ja.titulo === "(sem título)") ja.titulo = r.titulo;
  else ja.titulo = maisCompleto(ja.titulo, r.titulo);
  if (!ja.ano && r.ano) ja.ano = r.ano;
  ja.resumo = (String(r.resumo || "").length > String(ja.resumo || "").length) ? r.resumo : ja.resumo || "";
  if (r.autores.length > ja.autores.length || (r.autores.length === ja.autores.length && pesoAutores(r.autores) > pesoAutores(ja.autores))) ja.autores = r.autores;
  if (r.aberto) ja.aberto = true;
  ja.citacoes = Math.max(ja.citacoes || 0, r.citacoes || 0);
  // Prefere como link principal o do DOI, que é estável.
  if (ja.doi && (!ja.url || !/doi\.org/.test(ja.url))) ja.url = `https://doi.org/${ja.doi}`;
}

// Página da obra no catálogo de cada base (OpenAlex e Semantic Scholar têm uma; o Crossref só o DOI).
function linksDe(r, fonte) {
  const url = fonte === "openalex" ? urlSegura(r.id) : fonte === "semantic" ? r.urlS2 : KP.POR_VALOR[fonte] ? r.urlPagina : "";
  return url ? [{ fonte, url }] : [];
}

// Junta as listas das fontes alternando as posições (1º de cada, 2º de cada…), para respeitar a
// relevância de cada base, sem repetir obras. A mesma obra (mesmo DOI; ou, se um dos registros não tem
// DOI, mesmo título e ano) vira um só cartão com os metadados mais completos e os links de todas as bases.
function mesclarResultados(listas, ord) {
  const porDoi = new Map();
  const porTitulo = new Map();
  const saida = [];
  const maior = Math.max(0, ...listas.map((l) => l.resultados.length));
  for (let i = 0; i < maior; i++) {
    for (const l of listas) {
      const r = l.resultados[i];
      if (!r) continue;
      const kd = r.doi ? String(r.doi).toLowerCase() : "";
      const kt = chaveTitulo(r);
      let ja = kd ? porDoi.get(kd) : null;
      if (!ja && kt) {
        const cand = porTitulo.get(kt);
        // Dois DOIs diferentes são obras diferentes (ex.: preprint e versão publicada).
        if (cand && (!kd || !cand.doi)) ja = cand;
      }
      if (!ja) {
        const novo = { ...r, fontes: [l.fonte], links: linksDe(r, l.fonte) };
        saida.push(novo);
        if (kd) porDoi.set(kd, novo);
        if (kt && !porTitulo.has(kt)) porTitulo.set(kt, novo);
        continue;
      }
      incorporar(ja, r, l.fonte);
      if (ja.doi) porDoi.set(String(ja.doi).toLowerCase(), ja);
    }
  }
  const ano = (r) => Number(r.ano) || 0;
  if (ord === "citacoes") saida.sort((a, b) => (b.citacoes || 0) - (a.citacoes || 0));
  else if (ord === "recentes") saida.sort((a, b) => ano(b) - ano(a));
  else if (ord === "antigos") saida.sort((a, b) => (ano(a) || 9999) - (ano(b) || 9999));
  return saida;
}

// "a", "a e b", "a, b e c"
function juntarNomes(l) {
  return l.length <= 1 ? l.join("") : l.slice(0, -1).join(", ") + " e " + l[l.length - 1];
}

function urlSemantic(p, base) {
  // O Semantic Scholar busca em título e resumo: título e palavras-chave entram no texto da consulta; a publicação vira "venue".
  const partes = [`query=${enc([p.q, p.tit, kwPlano(p)].filter(Boolean).join(" "))}`];
  if (Number(p.mincit) > 0) partes.push(`minCitationCount=${Number(p.mincit)}`);
  if (p.pub) partes.push(`venue=${enc(p.pub)}`);
  if (p.de || p.ate) partes.push(`year=${p.de || ""}-${p.ate || ""}`);
  const tipo = TIPOS_BUSCA.find((t) => t.valor === p.tipo);
  if (tipo && tipo.s2) partes.push(`publicationTypes=${tipo.s2}`);
  if (AREAS_S2[p.area]) partes.push(`fieldsOfStudy=${enc(AREAS_S2[p.area])}`);
  if (p.oa) partes.push("openAccessPdf");
  const offset = (p.pag - 1) * POR_PAGINA;
  partes.push(`offset=${offset}`, `limit=${Math.min(POR_PAGINA, MAX_REGISTROS_S2 - offset)}`, `fields=${CAMPOS_S2}`);
  return `${base.replace(/\/$/, "")}/graph/v1/paper/search?${partes.join("&")}`;
}

/* ---------- normalização das respostas ---------- */

function reconstruirResumo(indice) {
  if (!indice || typeof indice !== "object") return "";
  const palavras = [];
  for (const [palavra, posicoes] of Object.entries(indice)) {
    if (!Array.isArray(posicoes)) continue;
    for (const i of posicoes) palavras[i] = palavra;
  }
  return palavras.filter((x) => x !== undefined).join(" ");
}

function limparJats(txt) {
  if (!txt) return "";
  return String(txt)
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(abstract|resumo|resumen|résumé)\s*[:.]?\s+/i, "");
}

function normalizarOpenAlex(w) {
  const loc = w.primary_location || {};
  const fonte = loc.source || {};
  const oa = w.open_access || {};
  const biblio = w.biblio || {};
  const doi = limparDoi(w.doi);
  const primeira = biblio.first_page || "";
  const ultima = biblio.last_page || "";
  return {
    id: w.id || "",
    titulo: w.title || w.display_name || "(sem título)",
    autores: (w.authorships || [])
      .map((a) => ({ nome: (a.author && a.author.display_name) || a.raw_author_name || "" }))
      .filter((a) => a.nome),
    idsAutores: (w.authorships || []).map((a) => String((a.author && a.author.id) || "").split("/").pop()).filter((x) => /^A\d+$/.test(x)),
    fonte: fonte.display_name || "",
    ano: w.publication_year || null,
    tipo: rotuloTipo(w.type),
    idioma: w.language || "",
    doi,
    url: urlSegura(loc.landing_page_url) || (doi ? `https://doi.org/${doi}` : urlSegura(w.id)),
    urlAberta: urlSegura(oa.oa_url) || urlSegura(loc.pdf_url),
    pdf: urlSegura((w.best_oa_location || {}).pdf_url) || urlSegura(loc.pdf_url) || "",
    aberto: !!oa.is_oa,
    citacoes: w.cited_by_count || 0,
    retratado: !!w.is_retracted,
    resumo: reconstruirResumo(w.abstract_inverted_index),
    volume: biblio.volume || "",
    numero: biblio.issue || "",
    paginas: primeira && ultima && primeira !== ultima ? `${primeira}-${ultima}` : primeira,
  };
}

// Obra retratada (tem aviso de retratação em "updated-by") ou o próprio aviso de retratação ("update-to").
function crossrefRetratado(it) {
  const tipos = [...(it["update-to"] || []), ...(it["updated-by"] || [])].map((u) => String((u && u.type) || "").toLowerCase());
  return tipos.includes("retraction") || /^retract(ed|ion)\b/i.test((it.title && it.title[0]) || "");
}

function normalizarCrossref(it) {
  const doi = (it.DOI || "").trim();
  const partesData = it.issued && it.issued["date-parts"] && it.issued["date-parts"][0];
  return {
    id: doi,
    titulo: (it.title && it.title[0]) || "(sem título)",
    autores: (it.author || [])
      .map((a) =>
        a.name
          ? { nome: a.name, entidade: true }
          : { nome: [a.given, a.family].filter(Boolean).join(" "), dado: a.given || "", sobrenome: a.family || "" }
      )
      .filter((a) => a.nome),
    fonte: (it["container-title"] && it["container-title"][0]) || "",
    ano: (partesData && partesData[0]) || null,
    tipo: rotuloTipo(it.type),
    idioma: "",
    doi,
    url: doi ? `https://doi.org/${doi}` : urlSegura(it.URL),
    urlAberta: "",
    aberto: false,
    citacoes: it["is-referenced-by-count"] || 0,
    retratado: crossrefRetratado(it),
    resumo: limparJats(it.abstract),
    volume: it.volume || "",
    numero: it.issue || "",
    paginas: it.page || "",
  };
}

const TIPOS_S2 = [
  ["BookSection", "Capítulo"], ["Book", "Livro"], ["Conference", "Trabalho em evento"],
  ["Review", "Revisão"], ["JournalArticle", "Artigo"],
];

// Os termos da API pedem um link de volta ao Semantic Scholar com utm_source=api.
function urlComUtm(u) {
  const s = urlSegura(u);
  if (!s) return "";
  return s + (s.includes("?") ? "&" : "?") + "utm_source=api";
}

function normalizarSemantic(it) {
  const j = it.journal || {};
  const doi = limparDoi(it.externalIds && it.externalIds.DOI);
  const tipos = Array.isArray(it.publicationTypes) ? it.publicationTypes : [];
  const achado = TIPOS_S2.find(([k]) => tipos.includes(k));
  // "volume" às vezes vem com o número junto ("11 2").
  let volume = String(j.volume || "").trim();
  let numero = "";
  const vn = /^(\S+)\s+(\S+)$/.exec(volume);
  if (vn) { volume = vn[1]; numero = vn[2]; }
  const paginaS2 = urlComUtm(it.url);
  const pdf = it.openAccessPdf && urlSegura(it.openAccessPdf.url);
  return {
    id: it.paperId || doi,
    titulo: it.title || "(sem título)",
    autores: (it.authors || []).map((a) => ({ nome: (a && a.name) || "" })).filter((a) => a.nome),
    fonte: String(j.name || it.venue || "").trim(),
    ano: it.year || null,
    tipo: achado ? achado[1] : "",
    idioma: "",
    doi,
    url: doi ? `https://doi.org/${doi}` : paginaS2,
    urlS2: paginaS2,
    urlAberta: pdf || "",
    pdf: pdf || "",
    aberto: !!(it.isOpenAccess || pdf),
    citacoes: it.citationCount || 0,
    resumo: limparJats(it.abstract),
    volume,
    numero,
    paginas: String(j.pages || "").replace(/\s+/g, "").replace(/[–—]/g, "-"),
  };
}

/* ---------- referência ABNT (rascunho) ---------- */

const SUFIXOS_NOME = ["junior", "júnior", "filho", "neto", "sobrinho"];

function formatarNomeAbnt(a) {
  if (a.entidade) return a.nome.toUpperCase();
  let sobrenome = a.sobrenome;
  let dado = a.dado || "";
  if (!sobrenome) {
    const partes = a.nome.trim().split(/\s+/);
    if (partes.length === 1) return partes[0].toUpperCase();
    const ultimo = partes[partes.length - 1].toLowerCase();
    const n = SUFIXOS_NOME.includes(ultimo) && partes.length > 2 ? 2 : 1;
    sobrenome = partes.slice(-n).join(" ");
    dado = partes.slice(0, -n).join(" ");
  }
  return sobrenome.toUpperCase() + (dado ? `, ${dado}` : "");
}

// Título todo em maiúsculas vira "Frase normal" (a ABNT não usa caixa alta no título).
function ajustarCaixaTitulo(t) {
  if (t.length > 3 && t === t.toUpperCase() && t !== t.toLowerCase()) {
    const m = t.toLowerCase();
    return m.charAt(0).toUpperCase() + m.slice(1);
  }
  return t;
}

const MESES_REF = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

function referenciaAbnt(r, hoje = new Date()) {
  const nomes = r.autores.map(formatarNomeAbnt);
  const titulo = ajustarCaixaTitulo(r.titulo.trim()).replace(/[.\s]+$/, "");
  let inicio;
  if (nomes.length === 0) {
    const [primeira, ...resto] = titulo.split(" ");
    inicio = [primeira.toUpperCase(), ...resto].join(" ") + ".";
  } else {
    const autoria = nomes.length > 3 ? `${nomes[0]} et al.` : nomes.join("; ");
    inicio = `${autoria.replace(/\.$/, "")}. ${titulo}.`;
  }
  const detalhes = [];
  // As bases não informam o local: em livros entra [S. l.] e, sem editora, [s. n.] (NBR 6023).
  const livro = r.tipo === "Livro";
  if (livro) detalhes.push(`[S. l.]: ${r.fonte || "[s. n.]"}`);
  else if (r.fonte) detalhes.push(r.fonte);
  if (r.tipo === "Artigo") {
    if (r.volume) detalhes.push(`v. ${r.volume}`);
    if (r.numero) detalhes.push(`n. ${r.numero}`);
    if (r.paginas) detalhes.push(`p. ${r.paginas}`);
  }
  if (r.ano) detalhes.push(String(r.ano));
  else if (livro) detalhes.push("[s. d.]");
  const meio = detalhes.length ? ` ${detalhes.join(", ")}.` : "";
  const fim = r.doi ? ` DOI: ${r.doi}.` : r.url ? ` Disponível em: ${r.url}. Acesso em: ${hoje.getDate()} ${MESES_REF[hoje.getMonth()]} ${hoje.getFullYear()}.` : "";
  return `${inicio}${meio}${fim}`;
}

/* ---------- outras bases (somente links, sem consulta automática) ---------- */

function urlsOutrasBases(p) {
  const IBERO = "América Latina, Espanha e Portugal";
  const AFRICA = "África";
  const ORIENTE = "Ásia, Oriente Médio e Rússia";
  const texto = [p.q, p.tit, kwPlano(p)].filter(Boolean).join(" ") || p.doi || p.aut || p.pub || p.issn || p.isbn || p.orcid || p.fomento || p.inst || "";
  const q = enc(texto);
  let scholar = `https://scholar.google.com/scholar?hl=pt-BR&q=${q}`;
  if (p.aut) scholar += `&as_sauthors=${enc(p.aut)}`;
  if (p.pub) scholar += `&as_publication=${enc(p.pub)}`;
  if (p.de) scholar += `&as_ylo=${p.de}`;
  if (p.ate) scholar += `&as_yhi=${p.ate}`;
  if (p.idioma) scholar += `&lr=lang_${p.idioma}`;
  // Bases sem API aberta que o navegador possa consultar: a busca abre no próprio site, já com o termo.
  return [
    { nome: "Google Acadêmico", url: scholar, nota: "aplica anos e idioma" },
    { nome: "SciELO", grupo: IBERO, url: `https://search.scielo.org/?lang=pt&q=${q}`, nota: "periódicos ibero-americanos" },
    { nome: "Redalyc", grupo: IBERO, url: `https://www.redalyc.org/busquedaArticuloFiltros.oa?q=${q}`, nota: "revistas ibero-americanas" },
    { nome: "Dialnet", grupo: IBERO, url: `https://dialnet.unirioja.es/buscar/documentos?querysDismax.DOCUMENTAL_TODO=${q}`, nota: "humanidades e ciências sociais (Espanha e América Latina)" },
    { nome: "Catálogo de Teses da CAPES", grupo: IBERO, url: "https://catalogodeteses.capes.gov.br/catalogo-teses/#!/", nota: "sem busca por link: cole o termo na página" },
    { nome: "Hemeroteca Digital Brasileira", grupo: IBERO, url: "https://bndigital.bn.gov.br/hemeroteca-digital/", nota: "jornais e revistas históricos: cole o termo na página" },
    { nome: "PhilPapers", url: `https://philpapers.org/s/${q}`, nota: "filosofia" },
    { nome: "JSTOR", url: `https://www.jstor.org/action/doBasicSearch?Query=${q}`, nota: "parte do acervo exige acesso institucional" },
    { nome: "Academia.edu", url: `https://www.academia.edu/search?q=${q}`, nota: "sem API pública; pode pedir login" },
    { nome: "ISIDORE", url: `https://isidore.science/s?q=${q}`, nota: "humanidades e ciências sociais (França, Espanha, América Latina)" },
    { nome: "Persée", url: `https://www.persee.fr/search?ta=article&q=${q}`, nota: "periódicos franceses" },
    { nome: "OpenEdition", url: `https://search.openedition.org/index.php?q=${q}`, nota: "revistas e livros em humanidades" },
    { nome: "arXiv", url: `https://arxiv.org/search/?searchtype=all&query=${q}`, nota: "lógica, matemática, computação e física" },
    { nome: "DOAB", url: `https://directory.doabooks.org/search?query=${q}`, nota: "livros acadêmicos de acesso aberto" },
    { nome: "OAPEN", url: `https://library.oapen.org/discover?query=${q}`, nota: "livros e capítulos de acesso aberto" },
    { nome: "Google Livros", url: `https://www.google.com/search?tbm=bks&q=${q}`, nota: "livros e prévias" },
    { nome: "Biblioteca do Congresso (EUA)", url: `https://www.loc.gov/search/?q=${q}`, nota: "fontes primárias, mapas e jornais" },
    { nome: "CDLI", url: `https://cdli.mpiwg-berlin.mpg.de/search?simple-value=${q}`, nota: "tabletes cuneiformes (Assiriologia)" },
    { nome: "BASE", url: `https://www.base-search.net/Search/Results?lookfor=${q}`, nota: "mais de 400 milhões de documentos" },
    { nome: "CORE", url: `https://core.ac.uk/search?q=${q}`, nota: "repositórios de acesso aberto" },
    { nome: "Semantic Scholar", url: `https://www.semanticscholar.org/search?q=${q}`, nota: "" },
    { nome: "Internet Archive Scholar", url: `https://scholar.archive.org/search?q=${q}`, nota: "" },
    { nome: "LA Referencia", grupo: IBERO, url: `https://www.lareferencia.info/vufind/Search/Results?lookfor=${q}&type=AllFields`, nota: "repositórios da América Latina e Espanha" },
    { nome: "BVS / LILACS", grupo: IBERO, url: `https://pesquisa.bvsalud.org/portal/?lang=pt&q=${q}`, nota: "saúde na América Latina e no Caribe" },
    { nome: "Portal de Periódicos da CAPES", grupo: IBERO, url: `https://www.periodicos.capes.gov.br/index.php/acervo/buscador.html?q=${q}`, nota: "parte do acervo exige acesso institucional" },
    { nome: "RCAAP", grupo: IBERO, url: "https://www.rcaap.pt/", nota: "repositórios de Portugal: cole o termo na página" },
    { nome: "AmeliCA", grupo: IBERO, url: "https://amelica.org/", nota: "acesso aberto na América Latina: cole o termo na página" },
    { nome: "AfricArXiv", grupo: AFRICA, url: `https://zenodo.org/communities/africarxiv/records?q=${q}`, nota: "acervo africano no Zenodo" },
    { nome: "J-STAGE", grupo: ORIENTE, url: `https://www.jstage.jst.go.jp/result/global/-char/en?globalSearchKey=${q}`, nota: "periódicos do Japão" },
    { nome: "CNKI", grupo: ORIENTE, url: "https://www.cnki.net/", nota: "China: cole o termo na página" },
    { nome: "Wanfang", grupo: ORIENTE, url: "https://www.wanfangdata.com.cn/", nota: "China: cole o termo na página; pode pedir verificação" },
    { nome: "ChinaXiv", grupo: ORIENTE, url: "https://chinaxiv.org/", nota: "preprints da China: cole o termo na página" },
    { nome: "KCI", grupo: ORIENTE, url: "https://www.kci.go.kr/", nota: "Coreia do Sul: cole o termo na página" },
    { nome: "Shodhganga", grupo: ORIENTE, url: `https://shodhganga.inflibnet.ac.in/simple-search?query=${q}`, nota: "teses da Índia" },
    { nome: "Neliti", grupo: ORIENTE, url: `https://www.neliti.com/search?q=${q}`, nota: "Indonésia e outros países" },
    { nome: "ThaiJO", grupo: ORIENTE, url: "https://www.tci-thaijo.org/", nota: "periódicos da Tailândia: cole o termo na página" },
    { nome: "TR Dizin", grupo: ORIENTE, url: `https://search.trdizin.gov.tr/tr/yayin/ara?q=${q}&order=relevance-DESC&page=1&limit=20`, nota: "índice nacional da Turquia" },
    { nome: "DergiPark", grupo: ORIENTE, url: `https://dergipark.org.tr/tr/search?q=${q}&section=articles`, nota: "periódicos da Turquia" },
    { nome: "SID", grupo: ORIENTE, url: `https://www.sid.ir/search/paper/${q}/fa`, nota: "Irã" },
    { nome: "Noormags", grupo: ORIENTE, url: "https://www.noormags.ir/", nota: "periódicos do Irã: cole o termo na página" },
    { nome: "Magiran", grupo: ORIENTE, url: "https://www.magiran.com/", nota: "periódicos do Irã: cole o termo na página" },
    { nome: "e-Marefa", grupo: ORIENTE, url: "https://search.emarefa.net/en/", nota: "mundo árabe, para assinantes: cole o termo na página" },
    { nome: "Al Manhal", grupo: ORIENTE, url: "https://platform.almanhal.com/", nota: "mundo árabe, para assinantes: cole o termo na página" },
    { nome: "CyberLeninka", grupo: ORIENTE, url: `https://cyberleninka.ru/search?q=${q}`, nota: "Rússia, acesso aberto" },
  ];
}

/* ---------- ponte para o gerador de referências ---------- */

const CHAVE_REFS = "kp_refs";

// Converte um resultado normalizado no objeto `ref` usado pelo gerador de referências.
function resultadoParaRef(r) {
  const tipoRotulo = r.tipo || "";
  let tipo = "artigo";
  if (tipoRotulo === "Livro") tipo = "livro";
  else if (tipoRotulo === "Capítulo") tipo = "capitulo";
  else if (tipoRotulo === "Tese/Dissertação") tipo = "tese";
  const autores = r.autores || [];
  const unicaEntidade = autores.length === 1 && autores[0].entidade;
  const linhas = autores.map((a) => (a.sobrenome ? `${a.sobrenome}, ${a.dado || ""}`.replace(/,\s*$/, "") : a.nome));
  const ref = {
    tipo,
    autores: linhas.join("\n"),
    inst: !!unicaEntidade,
    titulo: ajustarCaixaTitulo(String(r.titulo || "").trim()),
    ano: r.ano ? String(r.ano) : "",
    doi: r.doi || "",
    url: r.doi ? "" : r.url || "",
  };
  const fonte = r.fonte || "";
  if (tipo === "artigo") {
    Object.assign(ref, { periodico: fonte, volume: r.volume || "", numero: r.numero || "", paginas: r.paginas || "" });
  } else if (tipo === "livro") {
    ref.editora = fonte;
  } else if (tipo === "capitulo") {
    Object.assign(ref, { obra: fonte, paginas: r.paginas || "" });
  } else {
    Object.assign(ref, { tese: "Tese|Doutorado", instituicao: fonte });
  }
  return ref;
}

// Quantos filtros estão fora do valor padrão (para o selo do painel "Filtros avançados").
function contarFiltros(p) {
  const fs = (p.fontes && p.fontes.length ? p.fontes : [p.fonte || PADRAO.fonte]).slice().sort().join(",");
  let n = 0;
  for (const k of ["de", "ate", "tipo", "idioma", "area", "aut", "tit", "pub", "issn", "kw", "orcid", "doi", "inst", "excluir", "mincit", "fomento", "isbn", "lic"]) if (p[k]) n++;
  if (p.kwop === "OR") n++;
  if (p.retr === false) n++;
  if (p.rev) n++;
  if (p.n && p.n !== PADRAO.n) n++;
  if (p.oa) n++;
  if (p.br) n++;
  if (p.campo && p.campo !== PADRAO.campo) n++;
  if (p.ord && p.ord !== PADRAO.ord) n++;
  if (fs !== PADRAO.fontes.slice().sort().join(",")) n++;
  return n;
}

// Lista ABNT (rascunho) em ordem alfabética, uma referência por parágrafo.
function listaAbntResultados(resultados) {
  return resultados.map((r) => referenciaAbnt(r)).sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" })).join("\n\n") + "\n";
}

const normalizaChave = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();

// Acrescenta `ref` à lista, sem duplicar (mesmo DOI ou mesmo título e ano).
function adicionarRef(lista, ref) {
  const base = Array.isArray(lista) ? lista : [];
  const igual = (x) =>
    (ref.doi && x.doi && normalizaChave(x.doi) === normalizaChave(ref.doi)) ||
    (normalizaChave(x.titulo) === normalizaChave(ref.titulo) && String(x.ano || "") === String(ref.ano || ""));
  if (base.some(igual)) return { lista: base, novo: false };
  return { lista: [...base, ref], novo: true };
}

/* ---------- métricas de citação ---------- */

// Bases que não informam citações: as obras vindas só delas contam como 0 nas métricas.
const SEM_CITACAO = ["bdtd", "doaj", "hal", "zenodo", "oasisbr", "openlibrary", "internetarchive", "pubmed", "plos", "eric", "cinii", "wikisource"];

const somar = (v) => v.reduce((a, b) => a + b, 0);

/* ---------- plano de consulta e filtros no navegador ---------- */

const FONTES_DOI = ["openalex", "crossref", "datacite"]; // resolvem um DOI direto, sem busca
const SEM_REVISAO = ["zenodo", "datacite", "arxiv", "figshare", "ssrn", "wikisource"]; // repositórios sem revisão por pares
const MINCIT_NATIVO = ["openalex", "semantic", "europepmc", "datacite", "arxiv", "figshare"]; // aplicam o mínimo de citações na própria API
const NOMES_BASES = () => NOMES_FONTE;

// Decide quais bases consultar: só as que resolvem DOI (busca por DOI) ou, sem isso, todas as marcadas menos
// as que não têm como atender ao filtro (sem dados de citações ou sem revisão por pares), poupando requisições.
function planejarFontes(p) {
  const todas = p.fontes && p.fontes.length ? p.fontes : [p.fonte || PADRAO.fonte];
  if (p.doi) {
    // Todas as bases que resolvem DOI são consultadas (é rápido), mesmo que o visitante tenha marcado só uma delas.
    return { fontes: FONTES_DOI, modoDoi: true, puladas: todas.filter((f) => !FONTES_DOI.includes(f)).map((f) => ({ fonte: f, motivo: "não resolve DOI direto" })) };
  }
  const fontes = [];
  const puladas = [];
  for (const f of todas) {
    if (Number(p.mincit) > 0 && SEM_CITACAO.includes(f)) puladas.push({ fonte: f, motivo: "não informa citações" });
    else if (p.rev && SEM_REVISAO.includes(f)) puladas.push({ fonte: f, motivo: "não é revisada por pares" });
    else fontes.push(f);
  }
  return { fontes, modoDoi: false, puladas };
}

const semAcentoBusca = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// O texto contém o termo como palavra inteira? (sem diferenciar maiúsculas nem acentos; equivale a \b com acentos.)
function contemTermo(texto, termo) {
  const t = semAcentoBusca(termo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!t) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${t}($|[^\\p{L}\\p{N}])`, "u").test(semAcentoBusca(texto));
}

// Filtros aplicados no navegador sobre o que a base devolveu: termos excluídos, retratadas, pré-publicações
// (quando só revisadas) e mínimo de citações nas bases que não o aplicam sozinhas.
function posFiltrar(r, p, fonte) {
  const rem = { excluir: 0, mincit: 0, rev: 0, retr: 0 };
  const ex = listaTermos(p.excluir);
  const min = Number(p.mincit) || 0;
  const resultados = r.resultados.filter((x) => {
    if (p.retr && x.retratado) { rem.retr++; return false; }
    if (p.rev && x.tipo === "Preprint") { rem.rev++; return false; }
    if (min > 0 && !MINCIT_NATIVO.includes(fonte) && (x.citacoes || 0) < min) { rem.mincit++; return false; }
    if (ex.length) {
      const texto = `${x.titulo || ""} ${x.resumo || ""}`;
      if (ex.some((e) => contemTermo(texto, e))) { rem.excluir++; return false; }
    }
    return true;
  });
  return { ...r, resultados, removidos: rem };
}

const somarRemovidos = (lista) => lista.reduce((a, r) => {
  for (const k of Object.keys(a)) a[k] += (r && r[k]) || 0;
  return a;
}, { excluir: 0, mincit: 0, rev: 0, retr: 0 });

// Frases para a barra de status sobre o que foi pulado e o que foi filtrado no navegador.
function descreverPlano(p, plano, removidos) {
  const frases = [];
  const nomes = NOMES_FONTE;
  if (plano.modoDoi) {
    const outros = ["q", "aut", "tit", "pub", "issn", "kw", "orcid", "inst", "isbn", "fomento"].some((k) => p[k]);
    frases.push(`Busca por DOI: consultados só ${juntarNomes(plano.fontes.map((f) => nomes[f]))}, que resolvem o DOI direto${plano.puladas.length ? ` (${juntarNomes(plano.puladas.map((x) => nomes[x.fonte]))} não resolve${plano.puladas.length > 1 ? "m" : ""})` : ""}${outros ? "; os demais campos foram ignorados" : ""}.`);
  } else {
    const porMotivo = new Map();
    for (const x of plano.puladas) porMotivo.set(x.motivo, (porMotivo.get(x.motivo) || []).concat(nomes[x.fonte]));
    const pul = Array.from(porMotivo, ([m, l]) => `${juntarNomes(l)} (${m})`);
    if (pul.length) frases.push(`Bases puladas: ${pul.join("; ")}.`);
    const rem = removidos || {};
    const partes = [];
    if (rem.excluir) partes.push(`${rem.excluir} por conterem termos excluídos`);
    if (rem.mincit) partes.push(`${rem.mincit} abaixo do mínimo de citações`);
    if (rem.retr) partes.push(`${rem.retr} retratadas`);
    if (rem.rev) partes.push(`${rem.rev} pré-publicações`);
    if (partes.length) frases.push(`Removidas no navegador: ${partes.join(", ")}.`);
    if (p.retr && plano.fontes.some((f) => !(f === "openalex" || f === "europepmc" || ehCrossref(f)))) {
      frases.push("Retratações só são verificadas no OpenAlex, no Crossref e no Europe PMC.");
    }
    if (listaTermos(p.excluir).length && plano.fontes.length) frases.push("Termos excluídos aplicados também no navegador, em título e resumo.");
  }
  return frases.join(" ");
}

// h-index: maior h tal que h obras têm pelo menos h citações cada.
function indiceH(cit) {
  const o = cit.slice().sort((a, b) => b - a);
  let h = 0;
  while (h < o.length && o[h] >= h + 1) h++;
  return h;
}

// g-index: maior g tal que as g obras mais citadas somam pelo menos g² citações (limitado ao nº de obras).
function indiceG(cit) {
  const o = cit.slice().sort((a, b) => b - a);
  let acumulado = 0;
  let g = 0;
  for (let i = 0; i < o.length; i++) {
    acumulado += o[i];
    if (acumulado >= (i + 1) * (i + 1)) g = i + 1;
  }
  return g;
}

// Ordenação das obras já carregadas, feita no navegador. Valores ausentes vão para o fim e os empates
// mantêm a ordem original (a relevância informada pelas bases).
const ORDENS_LOCAIS = ["relevancia", "citacoes", "citano", "recentes", "antigas", "autor", "titulo", "formato", "tipo", "haut", "gaut", "aberto", "doi"];
function sobrenomePrincipal(r) {
  const a = (r.autores || [])[0];
  if (!a) return "";
  if (a.sobrenome) return a.sobrenome;
  const nome = String(a.nome || "").trim();
  if (nome.includes(",")) return nome.split(",")[0].trim();
  const partes = nome.split(/\s+/);
  return partes[partes.length - 1] || "";
}
function formatoObra(r) {
  if (r.pdf) return 0; // PDF aberto
  if (/livro|book|cap[ií]tulo|monografia/i.test(r.tipo || "")) return 1; // livro
  return r.url ? 2 : 3; // página HTML
}
// `chave` pode ser um critério ou uma lista deles: cada critério seguinte só desempata o anterior.
function ordenarResultados(rs, chave, anoAtual) {
  const ano = anoAtual || new Date().getFullYear();
  const nulo = (v) => v === null || v === undefined || Number.isNaN(v);
  const desc = (f) => (a, b) => { const x = f(a), y = f(b); return nulo(x) && nulo(y) ? 0 : nulo(x) ? 1 : nulo(y) ? -1 : y - x; };
  const asc = (f) => (a, b) => { const x = f(a), y = f(b); return nulo(x) && nulo(y) ? 0 : nulo(x) ? 1 : nulo(y) ? -1 : x - y; };
  const txt = (f) => (a, b) => { const x = f(a), y = f(b); return !x && !y ? 0 : !x ? 1 : !y ? -1 : x.localeCompare(y, "pt-BR", { sensitivity: "base" }); };
  const anoDe = (r) => (Number(r.ano) > 0 ? Number(r.ano) : null);
  const cit = desc((r) => Number(r.citacoes) || 0);
  const regras = {
    citacoes: cit,
    citano: desc((r) => (anoDe(r) ? (Number(r.citacoes) || 0) / Math.max(1, ano - anoDe(r) + 1) : null)),
    recentes: desc(anoDe),
    antigas: asc(anoDe),
    autor: txt((r) => (sobrenomePrincipal(r) ? `${sobrenomePrincipal(r)} ${(r.autores[0] || {}).nome || ""}` : "")),
    titulo: txt((r) => r.titulo),
    formato: asc(formatoObra),
    tipo: (a, b) => txt((r) => r.tipo)(a, b) || cit(a, b),
    haut: desc((r) => r.hAutor),
    gaut: desc((r) => r.gAutor),
    aberto: asc((r) => (r.aberto || r.pdf ? 0 : 1)),
    doi: asc((r) => (r.doi ? 0 : 1)),
  };
  const lista = (Array.isArray(chave) ? chave : [chave]).filter((k) => k === "relevancia" || regras[k]);
  const pos = new Map(rs.map((r, i) => [r, i]));
  regras.relevancia = (a, b) => pos.get(a) - pos.get(b);
  if (!lista.length || lista[0] === "relevancia") return rs.slice(); // a relevância não tem empates
  const comparar = (a, b) => { for (const k of lista) { const d = regras[k](a, b); if (d) return d; } return pos.get(a) - pos.get(b); };
  return rs.slice().sort(comparar);
}

// Métricas ao estilo do Publish or Perish, calculadas sobre os resultados dados.
// `fontesPadrao`: bases usadas na busca, para as obras que não trazem a lista de bases.
function calcularMetricas(rs, anoAtual, fontesPadrao) {
  const n = rs.length;
  if (!n) return null;
  const cit = rs.map((r) => Number(r.citacoes) || 0);
  const na = rs.map((r) => Math.max(1, (r.autores || []).length));
  const anos = rs.map((r) => Number(r.ano)).filter((a) => a > 0);
  const anoMin = anos.length ? Math.min(...anos) : null;
  const anoMax = anos.length ? Math.max(...anos) : null;
  const idade = anoMin ? Math.max(1, anoAtual - anoMin + 1) : null;
  const total = somar(cit);
  const hI = indiceH(cit.map((c, i) => c / na[i]));
  return {
    artigos: n,
    citacoes: total,
    anoMin,
    anoMax,
    anosCitacao: idade,
    citPorAno: idade ? total / idade : null,
    citPorArtigo: total / n,
    citPorAutor: somar(cit.map((c, i) => c / na[i])),
    artigosPorAutor: somar(na.map((a) => 1 / a)),
    autoresPorArtigo: somar(na) / n,
    h: indiceH(cit),
    g: indiceG(cit),
    hI,
    hIAnual: idade ? hI / idade : null,
    acc: [1, 2, 5, 10, 20].map((k) => cit.filter((c) => c >= k).length),
    semDado: rs.filter((r) => (r.fontes && r.fontes.length ? r.fontes : fontesPadrao || []).every((f) => SEM_CITACAO.includes(f))).length,
  };
}

const nfM = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

// Pares [rótulo, valor formatado, explicação] para exibir as métricas.
function linhasMetricas(m) {
  const f = (v) => (v === null || v === undefined ? "—" : nfM.format(v));
  return [
    ["Obras", f(m.artigos), "Quantidade de obras consideradas."],
    ["Citações", f(m.citacoes), "Soma das citações informadas pelas bases."],
    ["Anos de publicação", m.anoMin ? (m.anoMin === m.anoMax ? String(m.anoMin) : `${m.anoMin}–${m.anoMax}`) : "—", "Do ano da obra mais antiga ao da mais recente."],
    ["Citações por ano", f(m.citPorAno), "Citações divididas pelos anos desde a obra mais antiga até hoje."],
    ["Citações por obra", f(m.citPorArtigo), "Média de citações de cada obra."],
    ["Citações por autor", f(m.citPorAutor), "Citações de cada obra divididas pelo número de autores, somadas."],
    ["Obras por autor", f(m.artigosPorAutor), "Cada obra vale 1 dividido pelo número de autores."],
    ["Autores por obra", f(m.autoresPorArtigo), "Média de autores de cada obra."],
    ["h-index", f(m.h), "Maior h tal que h obras têm pelo menos h citações."],
    ["g-index", f(m.g), "Maior g tal que as g obras mais citadas somam pelo menos g² citações."],
    ["hI,norm", f(m.hI), "h-index calculado com as citações divididas pelo número de autores."],
    ["hI,anual", f(m.hIAnual), "hI,norm dividido pelos anos desde a obra mais antiga."],
    ["Obras com ≥ 1, 2, 5, 10, 20 citações", m.acc.map((x) => nfM.format(x)).join(", "), "Quantas obras alcançam cada marca de citações."],
  ];
}

function textoMetricas(m, titulo) {
  return [titulo, ...linhasMetricas(m).map(([k, v]) => `${k}: ${v}`)].join("\n") + "\n";
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    temBusca, LICENCAS, orcidFormatar, mascararOrcid, orcidConfere, extrairDoi, normalizarIsbn, listaTermos, termoBusca,
    urlOpenAlexDoi, planejarFontes, contemTermo, posFiltrar, somarRemovidos, descreverPlano, crossrefRetratado,
    N_OPCOES, SEM_CITACAO, ordenarResultados, ORDENS_LOCAIS, formatoObra, indiceH, indiceG, calcularMetricas, linhasMetricas, textoMetricas,
    POR_PAGINA, MAX_REGISTROS, PADRAO, TIPOS: TIPOS_BUSCA, AREAS, IDIOMAS, ORDENS,
    normalizarParametros, lerDaUrl, paraUrl, urlOpenAlex, urlCrossref, filtrosIgnoradosCrossref,
    urlSemantic, filtrosIgnoradosS2, filtrosIgnorados, maxRegistros, normalizarSemantic, AREAS_S2, MAX_REGISTROS_S2,
    maxRegistrosFontes, KP, chaveResultado, mesclarResultados, juntarNomes, NOMES_FONTE, FONTES,
    reconstruirResumo, limparJats, normalizarOpenAlex, normalizarCrossref,
    formatarNomeAbnt, ajustarCaixaTitulo, referenciaAbnt, listaAbntResultados, contarFiltros, resultadoParaRef, adicionarRef, urlsOutrasBases, urlSegura, limparDoi,
  };
}

/* ======================= interface ======================= */

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("busca");
    if (!form) return;
    const $ = (id) => document.getElementById(id);
    const nf = new Intl.NumberFormat("pt-BR");

    const raiz = document.getElementById("buscador-config") || form;
    const baseOpenAlex = raiz.dataset.openalex || "https://api.openalex.org";
    const baseCrossref = raiz.dataset.crossref || "https://api.crossref.org";
    const baseSemantic = raiz.dataset.semantic || "https://api.semanticscholar.org";
    const baseExtra = (f) => raiz.dataset[f] || KP.BASES[f];
    const emailUnpaywall = raiz.dataset.email || "";
    const CHAVE_LS = "kp_openalex_key";
    const CHAVE_SCOPUS_LS = "kp_scopus_key";

    const campos = {
      q: $("q"), de: $("de"), ate: $("ate"), tipo: $("tipo"),
      idioma: $("idioma"), area: $("area"), oa: $("oa"), br: $("br"), campo: $("campo"), ord: $("ord"),
      aut: $("aut"), tit: $("tit"), pub: $("pub"), issn: $("issn"), kw: $("kw"), n: $("n"),
      orcid: $("orcid"), doi: $("doi"), inst: $("inst"), excluir: $("excluir"), kwop: $("kwop"), mincit: $("mincit"),
      fomento: $("fomento"), isbn: $("isbn"), retr: $("retr"), rev: $("rev"), lic: $("lic"),
    };
    const campoLicenca = $("campo-licenca");
    let planoAtual = { fontes: [], puladas: [], modoDoi: false }; // bases realmente consultadas na última busca
    const painelMetricas = $("metricas");
    let fontesAtuais = []; // bases da busca em exibição (para as métricas)
    const status = $("status");
    const lista = $("resultados");
    const paginacao = $("paginacao");
    const nota = $("nota-fonte");
    const outras = $("outras-bases");
    const chaveInput = $("chave");
    const chaveScopusInput = $("chave-scopus");
    const seloFiltros = $("filtros-contagem");
    const blocoOutras = $("bloco-outras");
    const lote = $("lote");
    const selecionados = new Map(); // obras marcadas, mantidas entre páginas e buscas (e salvas no navegador)
    const CHAVE_SEL = "kp_busca_selecionadas";
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_SEL) || "[]");
      if (Array.isArray(salvo)) for (const par of salvo.slice(0, 300)) if (Array.isArray(par) && par[0] && par[1] && par[1].titulo) selecionados.set(par[0], par[1]);
    } catch (e) { /* sem armazenamento ou dado inválido */ }
    function salvarSelecionados() {
      try {
        if (selecionados.size) localStorage.setItem(CHAVE_SEL, JSON.stringify(Array.from(selecionados.entries()).slice(-300)));
        else localStorage.removeItem(CHAVE_SEL);
      } catch (e) { /* cota cheia: segue sem salvar */ }
    }
    let paginaAtual = [];

    function preencher(select, itens) {
      select.textContent = "";
      for (const it of itens) {
        const o = document.createElement("option");
        o.value = it.valor;
        o.textContent = it.rotulo;
        select.appendChild(o);
      }
    }
    const caixaFontes = $("fontes");
    // As bases aparecem em pequenos cartões por tipo; base sem grupo cai em "Outras".
    const GRUPOS_FONTES = [
      ["Multidisciplinares", ["openalex", "crossref", "semantic", "cinii", "scopus"]],
      ["Brasil e ibero-américa", ["bdtd", "oasisbr", "scielo"]],
      ["Acesso aberto", ["doaj", "hal", "openaire"]],
      ["Repositórios e dados", ["zenodo", "datacite", "figshare"]],
      ["Exatas e tecnologia", ["arxiv", "inspire", "ieee"]],
      ["Ciências da saúde", ["europepmc", "pubmed", "plos"]],
      ["Humanas e sociais", ["openedition", "ssrn", "eric"]],
      ["Livros e fontes primárias", ["openlibrary", "internetarchive", "wikisource"]],
    ];
    const agrupadas = GRUPOS_FONTES.flatMap((g) => g[1]);
    GRUPOS_FONTES.push(["Outras", FONTES.map((f) => f.valor).filter((v) => !agrupadas.includes(v))]);
    const cartoesFontes = new Map();
    for (const [titulo, valores] of GRUPOS_FONTES) {
      if (!valores.length) continue;
      const g = el("div", "grupo-fonte");
      g.setAttribute("role", "group");
      g.setAttribute("aria-label", titulo);
      g.appendChild(el("p", "grupo-fonte-titulo", titulo));
      caixaFontes.appendChild(g);
      valores.forEach((v) => cartoesFontes.set(v, g));
    }
    for (const v of agrupadas.concat(GRUPOS_FONTES[GRUPOS_FONTES.length - 1][1])) {
      const f = FONTES.find((x) => x.valor === v);
      if (!f) continue;
      const l = document.createElement("label");
      l.className = "marcador";
      const i = document.createElement("input");
      i.type = "checkbox"; i.name = "fonte"; i.value = f.valor;
      const dica = document.createElement("span");
      dica.className = "dica-fonte";
      dica.textContent = f.dica;
      const texto = el("span", "fonte-texto");
      texto.append(el("span", "fonte-nome", f.rotulo), dica);
      l.append(i, texto);
      cartoesFontes.get(v).appendChild(l);
    }
    const fontesMarcadas = () => Array.from(caixaFontes.querySelectorAll("input:checked")).map((i) => i.value);
    function marcarFontes(lista) {
      caixaFontes.querySelectorAll("input").forEach((i) => { i.checked = lista.includes(i.value); });
    }
    preencher(campos.tipo, TIPOS_BUSCA);
    preencher(campos.idioma, IDIOMAS);
    preencher(campos.area, AREAS);
    preencher(campos.ord, ORDENS);
    preencher(campos.campo, CAMPOS_BUSCA);
    preencher(campos.lic, LICENCAS);
    preencher(campos.n, N_OPCOES.map((n) => ({ valor: String(n), rotulo: n === POR_PAGINA ? `${n} (com páginas)` : `${n} (de uma vez)` })));

    try { chaveInput.value = localStorage.getItem(CHAVE_LS) || ""; } catch (e) { /* sem armazenamento */ }
    chaveInput.addEventListener("change", () => {
      try {
        const v = chaveInput.value.trim();
        if (v) localStorage.setItem(CHAVE_LS, v); else localStorage.removeItem(CHAVE_LS);
      } catch (e) { /* ignora */ }
    });

    try { chaveScopusInput.value = localStorage.getItem(CHAVE_SCOPUS_LS) || ""; } catch (e) { /* sem armazenamento */ }
    // Só avisa: não impede a busca, caso a Elsevier mude o formato das chaves.
    const conferirChaveScopus = () => {
      const v = chaveScopusInput.value.trim();
      const estranha = v !== "" && !/^[0-9a-f]{32}$/i.test(v);
      $("aviso-chave-scopus").hidden = !estranha;
      chaveScopusInput.setAttribute("aria-invalid", String(estranha));
    };
    conferirChaveScopus();
    chaveScopusInput.addEventListener("input", conferirChaveScopus);
    chaveScopusInput.addEventListener("change", () => {
      try {
        const v = chaveScopusInput.value.trim();
        if (v) localStorage.setItem(CHAVE_SCOPUS_LS, v); else localStorage.removeItem(CHAVE_SCOPUS_LS);
      } catch (e) { /* ignora */ }
    });

    function lerFormulario() {
      return normalizarParametros({
        q: campos.q.value, fontes: fontesMarcadas(), de: campos.de.value, ate: campos.ate.value,
        tipo: campos.tipo.value, idioma: campos.idioma.value, area: campos.area.value,
        oa: campos.oa.checked, br: campos.br.checked, campo: campos.campo.value, ord: campos.ord.value, pag: 1,
        aut: campos.aut.value, tit: campos.tit.value, pub: campos.pub.value, issn: campos.issn.value, kw: campos.kw.value, n: campos.n.value,
        orcid: campos.orcid.value, doi: campos.doi.value, inst: campos.inst.value, excluir: campos.excluir.value, kwop: campos.kwop.value,
        mincit: campos.mincit.value, fomento: campos.fomento.value, isbn: campos.isbn.value,
        retr: campos.retr.checked, rev: campos.rev.checked, lic: campos.lic.value,
      });
    }

    function escreverFormulario(p) {
      campos.q.value = p.q; marcarFontes(p.fontes); campos.de.value = p.de; campos.ate.value = p.ate;
      campos.tipo.value = p.tipo; campos.idioma.value = p.idioma; campos.area.value = p.area;
      campos.oa.checked = p.oa; campos.br.checked = p.br; campos.campo.value = p.campo; campos.ord.value = p.ord;
      campos.aut.value = p.aut; campos.tit.value = p.tit; campos.pub.value = p.pub; campos.issn.value = p.issn; campos.kw.value = p.kw;
      campos.n.value = String(p.n);
      campos.orcid.value = p.orcid; campos.doi.value = p.doi; campos.inst.value = p.inst; campos.excluir.value = p.excluir;
      campos.kwop.value = p.kwop; campos.mincit.value = p.mincit; campos.fomento.value = p.fomento; campos.isbn.value = p.isbn;
      campos.retr.checked = p.retr; campos.rev.checked = p.rev; campos.lic.value = p.lic;
      atualizarFonte();
      atualizarCamposDependentes();
    }

    // Filtros que cada fonte aceita (ano e tipo valem para todas).
    const SUPORTE = { openalex: ["idioma", "area", "oa", "br", "campo", "ord"], crossref: ["ord"], semantic: ["area", "oa"] };
    for (const f of KP.FONTES_EXTRAS) SUPORTE[f.valor] = f.suporte;
    for (const f of Object.keys(RECORTES_CROSSREF)) SUPORTE[f] = SUPORTE.crossref;

    function atualizarFonte() {
      const fs = fontesMarcadas();
      $("campo-scopus").hidden = !fs.includes("scopus");
      for (const k of ["idioma", "area", "oa", "br", "campo", "ord"]) {
        // Na busca combinada a ordenação é aplicada ao conjunto, então vale sempre.
        campos[k].disabled = !(fs.some((f) => SUPORTE[f].includes(k)) || (k === "ord" && fs.length > 1));
      }
      const textos = {
        crossref: "No Crossref não há filtro de idioma, área, acesso aberto nem instituição, e a busca é feita em todos os campos do registro. Use o OpenAlex para esses filtros.",
        bdtd: "BDTD: só teses e dissertações brasileiras; sem filtro de área nem ordenação por citações.",
        doaj: "DOAJ: só artigos de acesso aberto (até 1.000 resultados); idioma é o do periódico; sem filtro de área e de instituição; ordem sempre por relevância.",
        hal: "HAL: arquivo aberto francês; sem filtro de área e de instituição, sem ordenação por citações; \"preprint\" não tem equivalente.",
        openaire: "OpenAIRE: repositórios sobretudo europeus; sem filtro de área e de instituição; \"capítulo\" não tem equivalente; pode repetir obras de repositórios diferentes.",
        europepmc: "Europe PMC: ciências da vida e saúde (inclui PubMed); só artigos e preprints; sem filtro de área e de instituição.",
        datacite: "DataCite: DOIs de repositórios (teses, livros, dados), nem sempre revisados; sem filtro de área, acesso aberto e instituição.",
        zenodo: "Zenodo: repositório aberto do CERN, inclui trabalhos não publicados em periódicos; sem filtro de idioma, área e instituição, nem ordenação por citações.",
        ...Object.fromEntries(Object.entries(RECORTES_CROSSREF).map(([v, f]) => [v, `${f.rotulo}: consultado pelo Crossref, só registros com o prefixo ${f.prefixo}; sem filtro de idioma, área, acesso aberto e instituição.`])),
        arxiv: "arXiv: preprints, sem revisão por pares, consultados pelo DataCite.",
        figshare: "Figshare: itens com DOI do próprio Figshare (10.6084), consultados pelo DataCite.",
        inspire: "INSPIRE-HEP: física de altas energias; sem filtro de idioma, tipo e acesso aberto.",
        pubmed: "PubMed: biomedicina e saúde; até 100 resultados por busca, sem resumo nem número de citações.",
        plos: "PLOS: só os periódicos da Public Library of Science, todos de acesso aberto.",
        eric: "ERIC: pesquisa em educação, sobretudo em inglês; ordem sempre por relevância.",
        scopus: "Scopus: usa a sua chave da Elsevier; traz só o primeiro autor e, sem assinatura institucional, o acesso é limitado.",
        cinii: "CiNii: catálogo japonês; busca só pelo termo geral e pelo ano.",
        wikisource: "Wikisource: textos integrais em português, úteis como fontes primárias; não informa autor nem ano, e o filtro de ano não se aplica.",
        semantic: "No Semantic Scholar os resultados vêm sempre por relevância, sem filtro de idioma nem de instituição, e a paginação vai até 1.000 resultados. A área usa as categorias dele (nem todas têm equivalente). O limite gratuito é dividido entre todos os usuários da internet: se a busca falhar, espere alguns segundos e tente de novo.",
      };
      const partes = fs.map((f) => textos[f]).filter(Boolean);
      if (fs.length > 1) {
        partes.unshift(`Busca combinada em ${juntarNomes(fs.map((f) => NOMES_FONTE[f]))}: cada busca traz até ${lerFormulario().n} resultados de cada fonte, sem repetir a mesma obra (mesmo DOI ou mesmo título e ano). Cada filtro vale nas fontes que o oferecem.`);
      }
      nota.hidden = !partes.length;
      nota.textContent = partes.join(" ");
    }

    // A licença só aparece com "Somente acesso aberto"; ORCID, DOI e ISBN ganham uma validação visual leve.
    function marcarValidade(campo, vazio, valido, dica) {
      const invalido = !vazio && !valido;
      campo.setAttribute("aria-invalid", invalido ? "true" : "false");
      campo.title = invalido ? dica : "";
    }
    function atualizarCamposDependentes() {
      campoLicenca.hidden = !campos.oa.checked;
      if (!campos.oa.checked) campos.lic.value = "";
      const o = campos.orcid.value.trim();
      marcarValidade(campos.orcid, !o, orcidConfere(o), "ORCID inválido: use 16 caracteres no formato 0000-0000-0000-000X.");
      const d = campos.doi.value.trim();
      marcarValidade(campos.doi, !d, !!extrairDoi(d), "Não parece um DOI (deve começar com 10.xxxx/).");
      const i = campos.isbn.value.trim();
      marcarValidade(campos.isbn, !i, !!normalizarIsbn(i), "ISBN inválido: confira os 10 ou 13 dígitos.");
    }
    campos.orcid.addEventListener("input", () => {
      const m = mascararOrcid(campos.orcid.value);
      if (m !== campos.orcid.value) campos.orcid.value = m;
    });
    campos.doi.addEventListener("change", () => { const d = extrairDoi(campos.doi.value); if (d) campos.doi.value = d; });

    function atualizarSeloFiltros() {
      const n = contarFiltros({ ...lerFormulario(), fontes: PADRAO.fontes, de: "", ate: "", oa: false }); // só o que fica na busca avançada
      seloFiltros.hidden = !n;
      seloFiltros.textContent = n === 1 ? "1 ativo" : `${n} ativos`;
    }

    function atualizarOutrasBases() {
      const q = temBusca(lerFormulario());
      outras.textContent = "";
      blocoOutras.hidden = !q; // sem termo, não há links a mostrar
      if (!q) return;
      const grupos = new Map();
      for (const b of urlsOutrasBases(lerFormulario())) {
        const nome = b.grupo || "Gerais";
        if (!grupos.has(nome)) {
          const caixa = document.createElement("li");
          caixa.className = "grupo-links";
          const titulo = document.createElement("h3");
          titulo.textContent = nome;
          const lista = document.createElement("ul");
          lista.className = "lista-links";
          caixa.append(titulo, lista);
          outras.appendChild(caixa);
          grupos.set(nome, lista);
        }
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = b.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = b.nome;
        li.appendChild(a);
        if (b.nota) li.appendChild(document.createTextNode(` — ${b.nota}`));
        grupos.get(nome).appendChild(li);
      }
    }

    function el(tag, classe, texto) {
      const e = document.createElement(tag);
      if (classe) e.className = classe;
      if (texto !== undefined) e.textContent = texto;
      return e;
    }

    // Nome do arquivo baixado: título sem acentos + ano.
    function nomePdf(r) {
      const t = semAcentoBusca(r.titulo || "obra").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "obra";
      return `${t}${r.ano ? "-" + r.ano : ""}.pdf`;
    }

    // Botão verde "Baixar PDF": baixa o arquivo pelo navegador; se o site de origem não permitir (CORS),
    // abre o PDF em outra aba, onde o navegador o exibe ou baixa.
    const botoesPdf = new Map();
    function botaoPdf(r) {
      const rotulo = "↓ Baixar PDF";
      const b = el("button", "botao botao-pdf botao-pequeno", rotulo);
      b.type = "button";
      b.title = "Baixar o PDF desta obra";
      b.hidden = !r.pdf;
      botoesPdf.set(r, b);
      b.addEventListener("click", async () => {
        const url = r.pdf;
        if (!url) return;
        b.disabled = true;
        b.textContent = "Baixando…";
        let texto = "PDF baixado";
        try {
          const resp = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
          if (!resp.ok) throw new Error("http");
          const blob = await resp.blob();
          const ini = new TextDecoder("latin1").decode(await blob.slice(0, 5).arrayBuffer());
          if (ini !== "%PDF-") throw new Error("nao-pdf"); // página HTML, não o arquivo
          const href = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
          const a = document.createElement("a");
          a.href = href; a.download = nomePdf(r);
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(href), 15000);
          if (window.kpEvento) window.kpEvento("busca-baixar-pdf");
        } catch (e) {
          window.open(url, "_blank", "noopener,noreferrer");
          texto = "Aberto em outra aba";
        }
        b.textContent = texto;
        setTimeout(() => { b.textContent = rotulo; b.disabled = false; }, 2500);
      });
      return b;
    }

    // Botão "Visualizar": abre o PDF em outra aba para ler no navegador, sem baixar.
    const botoesVer = new Map();
    function botaoVer(r) {
      const b = el("button", "botao botao-secundario botao-pequeno botao-ver", "Visualizar PDF");
      b.type = "button";
      b.title = "Abrir o PDF em outra aba, sem baixar";
      b.hidden = !r.pdf;
      botoesVer.set(r, b);
      b.addEventListener("click", () => {
        if (!r.pdf) return;
        window.open(r.pdf, "_blank", "noopener,noreferrer");
        if (window.kpEvento) window.kpEvento("busca-ver-pdf");
      });
      return b;
    }

    // Botão "Abrir no Studio PDF": leva o PDF aberto para as ferramentas de PDF do site (editar, comprimir, OCR…).
    const botoesStudio = new Map();
    let contadorAbnt = 0;
    function botaoStudio(r) {
      const a = el("a", "botao botao-secundario botao-pequeno botao-studio", "Abrir no Studio PDF");
      a.title = "Abrir este PDF nas ferramentas do Studio PDF";
      a.href = r.pdf ? "/ferramentas-pdf/?pdf_url=" + encodeURIComponent(r.pdf) : "/ferramentas-pdf/";
      a.hidden = !r.pdf;
      botoesStudio.set(r, a);
      a.addEventListener("click", () => { if (window.kpEvento) window.kpEvento("busca-abrir-studio"); });
      return a;
    }

    // Para obras com DOI e sem PDF conhecido, o Unpaywall indica a cópia legal de acesso aberto.
    const cachePdf = new Map();
    async function enriquecerPdf(rs) {
      if (!emailUnpaywall) return;
      const fila = rs.filter((r) => !r.pdf && r.doi);
      const pidPdf = fila.length ? progIniciar("Verificando PDFs de acesso aberto…", fila.length) : 0;
      const trabalhar = async () => {
        while (fila.length) {
          const r = fila.shift();
          if (paginaAtual !== rs) return; // o visitante já mudou de página
          const chave = String(r.doi).toLowerCase();
          if (!cachePdf.has(chave)) {
            let url = "";
            try {
              const resp = await fetch(`https://api.unpaywall.org/v2/${chave.split("/").map(enc).join("/")}?email=${enc(emailUnpaywall)}`);
              if (resp.ok) {
                const d = await resp.json();
                const locs = [d.best_oa_location, ...(d.oa_locations || [])].filter(Boolean);
                const achou = locs.find((l) => urlSegura(l.url_for_pdf));
                url = achou ? urlSegura(achou.url_for_pdf) : "";
                if (d.is_oa && !r.aberto) r.aberto = true;
              }
            } catch (e) { /* sem resposta: segue sem PDF */ }
            cachePdf.set(chave, url);
          }
          const url = cachePdf.get(chave);
          if (url && !r.pdf) {
            r.pdf = url;
            const b = botoesPdf.get(r);
            if (b) b.hidden = false;
            const v = botoesVer.get(r);
            if (v) v.hidden = false;
            const st = botoesStudio.get(r);
            if (st) { st.hidden = false; st.href = "/ferramentas-pdf/?pdf_url=" + encodeURIComponent(url); }
          }
          progFeito(pidPdf);
        }
      };
      await Promise.all([trabalhar(), trabalhar(), trabalhar(), trabalhar()]);
      if (pidPdf) progFim(pidPdf);
    }

    function botaoLista(r) {
      const rotulo = "Adicionar à lista de referências";
      const caixa = el("span", "acao-lista");
      const b = el("button", "botao botao-secundario botao-pequeno", rotulo);
      b.type = "button";
      b.addEventListener("click", () => {
        let atual = [];
        try {
          const lido = JSON.parse(localStorage.getItem(CHAVE_REFS) || "[]");
          if (Array.isArray(lido)) atual = lido;
        } catch (e) { /* lista ilegível: recomeça */ }
        const { lista, novo } = adicionarRef(atual, resultadoParaRef(r));
        try {
          localStorage.setItem(CHAVE_REFS, JSON.stringify(lista));
        } catch (e) {
          b.textContent = "Não foi possível salvar";
          setTimeout(() => (b.textContent = rotulo), 2000);
          return;
        }
        b.textContent = novo ? "Adicionada!" : "Já está na lista";
        if (novo && window.kpEvento) window.kpEvento("busca-adicionar-a-lista");
        if (!caixa.querySelector("a")) {
          const a = el("a", "", `Ver lista (${lista.length})`);
          a.href = "/ferramentas/gerador-de-referencias/";
          caixa.appendChild(document.createTextNode(" "));
          caixa.appendChild(a);
        } else {
          caixa.querySelector("a").textContent = `Ver lista (${lista.length})`;
        }
        setTimeout(() => (b.textContent = rotulo), 2000);
      });
      caixa.appendChild(b);
      return caixa;
    }

    function botaoCopiar(rotulo, obterTexto) {
      const b = el("button", "botao botao-secundario botao-pequeno", rotulo);
      b.type = "button";
      b.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(obterTexto());
          b.textContent = "Copiado!";
        } catch (e) {
          b.textContent = "Não foi possível copiar";
        }
        setTimeout(() => (b.textContent = rotulo), 1600);
      });
      return b;
    }

    // Cartão de métricas de uma obra só, ao lado do resultado (mesmas definições do quadro geral, aplicadas a 1 obra).
    function cartaoMetricasObra(r) {
      const m = calcularMetricas([r], new Date().getFullYear(), r.fontes && r.fontes.length ? r.fontes : fontesAtuais);
      const aside = el("aside", "resultado-metricas");
      aside.setAttribute("aria-label", "Métricas desta obra");
      aside.appendChild(el("h4", "", "Métricas da obra"));
      const dl = el("dl");
      const linhas = [
        ["Citações", m.semDado ? "—" : nf.format(m.citacoes)],
        ["Citações por ano", m.semDado || m.citPorAno === null ? "—" : nfM.format(m.citPorAno)],
        ["Citações por autor", m.semDado ? "—" : nfM.format(m.citPorAutor)],
        ["Autores", nf.format(r.autores.length)],
        ["Ano", m.anoMin ? String(m.anoMin) : "—"],
        ["Anos desde a publicação (inclusive)", m.anosCitacao ? nf.format(m.anosCitacao) : "—"],
      ];
      if (r.hAutor != null) linhas.push(["Índice h do 1º autor", nf.format(r.hAutor)]);
      if (r.gAutor != null) linhas.push(["Índice g do 1º autor", nf.format(r.gAutor)]);
      for (const [k, v] of linhas) {
        const d = el("div");
        d.appendChild(el("dt", "", k));
        d.appendChild(el("dd", "", v));
        dl.appendChild(d);
      }
      aside.appendChild(dl);
      if (m.semDado) aside.appendChild(el("p", "resultado-metricas-nota", "As bases consultadas não informam citações."));
      return aside;
    }

    function cartao(r) {
      const li = el("li", "resultado cartao");
      const corpo = el("div", "resultado-corpo");
      const chaveSel = chaveResultado(r);
      const sel = el("label", "selecionar");
      const caixa = el("input");
      caixa.type = "checkbox";
      caixa.checked = selecionados.has(chaveSel);
      caixa.addEventListener("change", () => {
        if (caixa.checked) selecionados.set(chaveSel, r); else selecionados.delete(chaveSel);
        atualizarLote();
      });
      sel.append(caixa, " Selecionar");
      corpo.appendChild(sel);
      const h = el("h3");
      if (r.url) {
        const a = el("a", "", r.titulo);
        a.href = r.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        h.appendChild(a);
      } else h.textContent = r.titulo;
      corpo.appendChild(h);

      const nomes = r.autores.slice(0, 6).map((a) => a.nome);
      const autoria = nomes.join("; ") + (r.autores.length > 6 ? " et al." : "");
      const meta = [autoria, r.fonte, r.ano].filter(Boolean).join(" · ");
      if (meta) corpo.appendChild(el("p", "meta", meta));

      const selos = el("p", "selos");
      if (r.fontes) selos.appendChild(el("span", "selo selo-fonte", r.fontes.map((f) => NOMES_FONTE[f]).join(" + ")));
      if (r.tipo) selos.appendChild(el("span", "selo", r.tipo));
      if (r.idioma) selos.appendChild(el("span", "selo", r.idioma.toUpperCase()));
      selos.appendChild(el("span", "selo", `${nf.format(r.citacoes)} citações`));
      if (r.aberto) {
        if (r.urlAberta) {
          const a = el("a", "selo selo-aberto", "Acesso aberto");
          a.href = r.urlAberta; a.target = "_blank"; a.rel = "noopener noreferrer";
          selos.appendChild(a);
        } else selos.appendChild(el("span", "selo selo-aberto", "Acesso aberto"));
      }
      corpo.appendChild(selos);

      if (r.resumo) {
        const d = el("details", "resumo");
        const s = el("summary", "", "Resumo");
        d.appendChild(s);
        d.appendChild(el("p", "", r.resumo));
        corpo.appendChild(d);
      }

      const acoes = el("div", "acoes");
      // Referência ABNT e as ações ligadas a ela só aparecem depois de "Exibir referência ABNT".
      const painelRef = el("div", "ref-painel");
      painelRef.hidden = true;
      painelRef.id = "ref-abnt-" + (++contadorAbnt);
      const blocoAbnt = el("p", "ref-abnt");
      const verAbnt = el("button", "botao botao-secundario botao-pequeno", "Exibir referência ABNT");
      verAbnt.type = "button";
      verAbnt.setAttribute("aria-expanded", "false");
      verAbnt.setAttribute("aria-controls", painelRef.id);
      verAbnt.addEventListener("click", () => {
        const abrir = painelRef.hidden;
        if (abrir && !blocoAbnt.textContent) blocoAbnt.textContent = referenciaAbnt(r);
        painelRef.hidden = !abrir;
        verAbnt.setAttribute("aria-expanded", String(abrir));
        verAbnt.textContent = abrir ? "Ocultar referência ABNT" : "Exibir referência ABNT";
      });
      const acoesRef = el("div", "acoes");
      acoesRef.appendChild(botaoCopiar("Copiar referência (ABNT, rascunho)", () => referenciaAbnt(r)));
      if (r.doi) acoesRef.appendChild(botaoCopiar("Copiar DOI", () => r.doi));
      acoesRef.appendChild(botaoLista(r));
      painelRef.append(blocoAbnt, acoesRef);
      // À vista ficam só o PDF e a referência; o restante vai para "Mais opções".
      acoes.append(botaoPdf(r), verAbnt);
      const extras = el("div", "acoes");
      extras.append(botaoVer(r), botaoStudio(r));
      const idMapa = r.doi || (String(r.id || "").match(/openalex\.org\/(W\d+)/) || [])[1];
      if (idMapa) {
        const m = el("a", "botao botao-secundario botao-pequeno", "Mapa de referências");
        m.href = "/mapa-de-referencias/?obra=" + encodeURIComponent(idMapa);
        m.title = "Ver o que esta obra citou e quem a citou, num mapa interativo";
        extras.appendChild(m);
      }
      // Página da obra em cada base onde ela apareceu (o link do título já leva ao artigo).
      for (const l of r.links || (r.urlS2 ? [{ fonte: "semantic", url: r.urlS2 }] : [])) {
        const a = el("a", "botao botao-secundario botao-pequeno", `Ver no ${NOMES_FONTE[l.fonte]}`);
        a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        extras.appendChild(a);
      }
      corpo.appendChild(acoes);
      corpo.appendChild(painelRef);
      const recolhidos = el("div", "recolhidos");
      if (idMapa || r.pdf || (r.links || []).length || r.urlS2) {
        const mais = el("details", "mais-opcoes");
        mais.append(el("summary", "", "Mais opções"), extras);
        recolhidos.appendChild(mais);
      }
      corpo.appendChild(recolhidos);
      li.appendChild(corpo);
      li.appendChild(cartaoMetricasObra(r));
      return li;
    }

    // Obras carregadas da busca (todas as páginas trazidas das bases). A barra "Classificar por" e
    // "Resultados por página" ordena e pagina essas obras no próprio navegador.
    let carregados = [];
    let ultimaBusca = { p: null, total: 0 };
    let pagLocal = 1;
    const selPorPag = $("por-pagina"), barraRes = $("barra-resultados");
    const navLocal = $("paginacao-local"), faixaExibida = $("faixa-exibida"), notaOrdem = $("ordem-nota");
    const LS_POR_PAG = "kp_por_pagina";
    try { const v = localStorage.getItem(LS_POR_PAG); if (v && selPorPag.querySelector(`option[value="${v}"]`)) selPorPag.value = v; } catch (e) { /* ok */ }
    // Classificação por botões: a ordem dos cliques é a prioridade; sem seleção vale a relevância (ordem das bases).
    const chipsOrdem = Array.from($("criterios").parentNode.querySelectorAll("[data-ordem]"));
    const NOMES_ORDEM = Object.fromEntries(chipsOrdem.map((c) => [c.dataset.ordem, c.textContent.trim()]));
    const resumoOrdem = $("ordem-resumo");
    const menuOrdem = $("ordem-menu");
    preencher(menuOrdem, chipsOrdem.map((c) => ({ valor: c.dataset.ordem, rotulo: c.dataset.ordem === "relevancia" ? "Relevância (ordem das bases)" : NOMES_ORDEM[c.dataset.ordem] })).concat({ valor: "combinada", rotulo: "Critérios combinados" }));
    const opcaoCombinada = menuOrdem.querySelector('option[value="combinada"]');
    opcaoCombinada.hidden = opcaoCombinada.disabled = true;
    menuOrdem.addEventListener("change", () => {
      ordemSel = menuOrdem.value === "relevancia" ? [] : [menuOrdem.value];
      reordenar();
    });
    let ordemSel = [];
    const criterios = () => (ordemSel.length ? ordemSel : ["relevancia"]);
    const precisaAutores = () => ordemSel.some((k) => k === "haut" || k === "gaut");
    function atualizarCriterios() {
      chipsOrdem.forEach((c) => {
        const k = c.dataset.ordem, i = ordemSel.indexOf(k);
        const ativo = k === "relevancia" ? !ordemSel.length : i >= 0;
        c.setAttribute("aria-pressed", ativo ? "true" : "false");
        c.querySelector(".chip-num")?.remove();
        if (i >= 0) { const n = document.createElement("span"); n.className = "chip-num"; n.setAttribute("aria-label", `prioridade ${i + 1}`); n.textContent = String(i + 1); c.prepend(n); }
      });
      opcaoCombinada.hidden = opcaoCombinada.disabled = ordemSel.length < 2;
      menuOrdem.value = ordemSel.length > 1 ? "combinada" : ordemSel[0] || "relevancia";
      resumoOrdem.textContent = ordemSel.length ? `Ordem aplicada: ${ordemSel.map((k) => NOMES_ORDEM[k]).join(" → ")}. Os empates restantes seguem a relevância.` : "";
    }
    $("criterios").parentNode.addEventListener("click", (ev) => {
      const c = ev.target.closest("[data-ordem]"); if (!c) return;
      const k = c.dataset.ordem;
      if (k === "relevancia") ordemSel = [];
      else if (ordemSel.includes(k)) ordemSel = ordemSel.filter((x) => x !== k);
      else { const par = k === "recentes" ? "antigas" : k === "antigas" ? "recentes" : null; ordemSel = ordemSel.filter((x) => x !== par).concat(k); }
      reordenar();
    });
    const porPagina = () => (selPorPag.value === "todos" ? Infinity : parseInt(selPorPag.value, 10) || POR_PAGINA);

    function desenharResultados(rs, total) {
      carregados = rs;
      ultimaBusca.total = total || rs.length;
      pagLocal = 1;
      barraRes.hidden = !rs.length;
      if (precisaAutores()) carregarIndicesAutores(criterios().includes("gaut")).then(renderizar);
      else renderizar();
    }

    function renderizar() {
      const ordenados = ordenarResultados(carregados, criterios());
      const pp = porPagina();
      const paginas = Math.max(1, Math.ceil(ordenados.length / pp));
      pagLocal = Math.min(Math.max(1, pagLocal), paginas);
      const ini = pp === Infinity ? 0 : (pagLocal - 1) * pp;
      const fatia = pp === Infinity ? ordenados : ordenados.slice(ini, ini + pp);
      paginaAtual = fatia;
      lista.textContent = "";
      lista.style.counterReset = `resultado ${ini}`;
      for (const r of fatia) lista.appendChild(cartao(r));
      faixaExibida.textContent = ordenados.length
        ? `Exibindo ${nf.format(ini + 1)}–${nf.format(ini + fatia.length)} de ${nf.format(ordenados.length)} ${ordenados.length === 1 ? "obra carregada" : "obras carregadas"}.`
        : "";
      navLocal.textContent = "";
      if (paginas > 1) {
        const ir = (n) => { pagLocal = n; renderizar(); barraRes.scrollIntoView({ behavior: "smooth", block: "start" }); };
        const ant = el("button", "botao botao-secundario", "‹ Anterior");
        ant.type = "button"; ant.disabled = pagLocal <= 1; ant.addEventListener("click", () => ir(pagLocal - 1));
        const prox = el("button", "botao botao-secundario", "Próxima ›");
        prox.type = "button"; prox.disabled = pagLocal >= paginas; prox.addEventListener("click", () => ir(pagLocal + 1));
        navLocal.append(ant, el("span", "pagina-atual", `Página ${nf.format(pagLocal)} de ${nf.format(paginas)}`), prox);
      }
      lote.hidden = !fatia.length;
      atualizarLote();
      enriquecerPdf(fatia);
    }

    async function reordenar() {
      pagLocal = 1;
      notaOrdem.hidden = true;
      atualizarCriterios();
      if (precisaAutores()) await carregarIndicesAutores(criterios().includes("gaut"));
      if (carregados.length) renderizar();
      if (window.kpEvento) window.kpEvento("busca-ordem-" + criterios().join("+"));
    }

    selPorPag.addEventListener("change", () => {
      try { localStorage.setItem(LS_POR_PAG, selPorPag.value); } catch (e) { /* ok */ }
      pagLocal = 1;
      const p = ultimaBusca.p;
      const quer = selPorPag.value === "todos" ? N_OPCOES[N_OPCOES.length - 1] : porPagina();
      // Se a página pedida é maior do que o que foi carregado e as bases têm mais obras, carrega mais.
      if (p && quer > carregados.length && ultimaBusca.total > carregados.length && p.n < quer && !p.doi) {
        const n = N_OPCOES.find((x) => x >= quer) || N_OPCOES[N_OPCOES.length - 1];
        const novo = { ...p, n, pag: 1 };
        campos.n.value = String(n);
        history.pushState(null, "", paraUrl(novo));
        executar(novo);
        return;
      }
      renderizar();
    });

    // Índices h e g do primeiro autor de cada obra, pelo OpenAlex (só obras com autor identificado no OpenAlex).
    // h vem do perfil do autor; g é calculado com as citações das até 200 obras mais citadas dele.
    const cacheAutores = new Map();
    async function carregarIndicesAutores(comG) {
      const alvo = carregados;
      const ids = [...new Set(alvo.map((r) => (r.idsAutores || [])[0]).filter(Boolean))];
      const aplicar = () => { for (const r of alvo) { const d = cacheAutores.get((r.idsAutores || [])[0]); r.hAutor = d ? d.h : null; r.gAutor = d && d.g !== undefined ? d.g : null; } };
      if (!ids.length) {
        aplicar();
        notaOrdem.textContent = "Nenhuma obra desta lista tem o autor identificado no OpenAlex. Marque o OpenAlex nas bases para usar esta ordem.";
        notaOrdem.hidden = false;
        return;
      }
      let chave = ""; try { chave = localStorage.getItem(CHAVE_LS) || ""; } catch (e) { /* ok */ }
      const base = baseOpenAlex.replace(/\/$/, "") + "/";
      const extra = chave ? `&api_key=${enc(chave)}` : "";
      const faltamH = ids.filter((id) => !cacheAutores.has(id));
      const faltamG = comG ? ids.filter((id) => !(cacheAutores.get(id) || {}).hasOwnProperty("g")) : [];
      const etapas = Math.ceil(faltamH.length / 50) + faltamG.length;
      const pid = etapas ? progIniciar(comG ? "Calculando índices h e g dos autores…" : "Buscando índices h dos autores…", etapas) : 0;
      for (let i = 0; i < faltamH.length; i += 50) {
        const grupo = faltamH.slice(i, i + 50);
        try {
          const r = await fetch(`${base}authors?filter=openalex_id:${grupo.join("|")}&per-page=50&select=id,summary_stats${extra}`);
          if (r.ok) for (const a of (await r.json()).results || []) {
            const id = String(a.id).split("/").pop();
            cacheAutores.set(id, { ...(cacheAutores.get(id) || {}), h: (a.summary_stats || {}).h_index ?? null });
          }
        } catch (e) { /* segue sem este grupo */ }
        for (const id of grupo) if (!cacheAutores.has(id)) cacheAutores.set(id, { h: null });
        progFeito(pid);
      }
      await emParalelo(faltamG, 4, async (id) => {
        try {
          const r = await fetch(`${base}works?filter=author.id:${id}&sort=cited_by_count:desc&per-page=200&select=cited_by_count${extra}`);
          const d = r.ok ? await r.json() : null;
          cacheAutores.set(id, { ...(cacheAutores.get(id) || {}), g: d ? indiceG((d.results || []).map((w) => w.cited_by_count || 0)) : null });
        } catch (e) { cacheAutores.set(id, { ...(cacheAutores.get(id) || {}), g: null }); }
        progFeito(pid);
      });
      if (pid) progFim(pid);
      aplicar();
      const sem = alvo.filter((r) => (comG ? r.gAutor : r.hAutor) == null).length;
      if (!carregados.length) return;
      notaOrdem.textContent = sem ? `${nf.format(sem)} ${sem === 1 ? "obra não tem" : "obras não têm"} o primeiro autor identificado no OpenAlex e ${sem === 1 ? "fica" : "ficam"} no fim da lista.` : "";
      notaOrdem.hidden = !sem;
    }

    async function emParalelo(itens, limite, fn) {
      const saida = new Array(itens.length);
      let i = 0;
      await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, async () => {
        while (i < itens.length) {
          const k = i++;
          try { saida[k] = { status: "fulfilled", value: await fn(itens[k]) }; } catch (e) { saida[k] = { status: "rejected", reason: e }; }
        }
      }));
      return saida;
    }

    function atualizarMetricas() {
      const marcadas = Array.from(selecionados.values());
      const base = marcadas.length ? marcadas : carregados;
      const m = calcularMetricas(base, new Date().getFullYear(), fontesAtuais);
      painelMetricas.hidden = !m;
      if (!m) return;
      const escopo = marcadas.length
        ? `Calculadas sobre as ${nf.format(base.length)} obras selecionadas.`
        : `Calculadas sobre as ${nf.format(base.length)} obras carregadas nesta busca. Marque obras para ver as métricas só delas.`;
      $("metricas-escopo").textContent = escopo;
      const grade = $("metricas-grade");
      grade.textContent = "";
      for (const [rotulo, valor, ajuda] of linhasMetricas(m)) {
        const bloco = el("div", "metrica");
        const dt = el("dt", "", rotulo);
        dt.title = ajuda;
        bloco.append(dt, el("dd", "", valor));
        grade.appendChild(bloco);
      }
      const nota = [];
      if (m.semDado) nota.push(`${nf.format(m.semDado)} ${m.semDado === 1 ? "obra vem" : "obras vêm"} só de bases sem dado de citações (BDTD, DOAJ, HAL e Zenodo) e conta${m.semDado === 1 ? "" : "m"} como 0.`);
      nota.push("As métricas valem só para as obras listadas, com as citações de cada base (que diferem entre si e do Google Acadêmico); não substituem o perfil completo de um autor.");
      $("metricas-nota").textContent = nota.join(" ");
      painelMetricas._texto = textoMetricas(m, `Métricas de citação — ${escopo.replace(/ Marque.*$/, "")}`);
    }

    $("metricas-copiar").addEventListener("click", async (ev) => {
      const b = ev.currentTarget;
      const rotulo = b.textContent;
      try { await navigator.clipboard.writeText(painelMetricas._texto || ""); b.textContent = "Copiado!"; } catch (e) { b.textContent = "Não foi possível copiar"; }
      setTimeout(() => (b.textContent = rotulo), 1800);
    });

    function atualizarLote() {
      salvarSelecionados();
      atualizarMetricas();
      const n = selecionados.size;
      $("lote-contagem").textContent = n === 0 ? "Nenhum selecionado" : n === 1 ? "1 selecionado" : `${nf.format(n)} selecionados`;
      lote.querySelectorAll("[data-lote]").forEach((b) => { b.disabled = n === 0; });
      const todos = $("lote-todos");
      const marcadosNaPagina = paginaAtual.filter((r) => selecionados.has(chaveResultado(r))).length;
      todos.checked = paginaAtual.length > 0 && marcadosNaPagina === paginaAtual.length;
      todos.indeterminate = marcadosNaPagina > 0 && marcadosNaPagina < paginaAtual.length;
    }

    function baixar(nome, texto, mime) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([texto], { type: mime + ";charset=utf-8" }));
      a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    $("lote-todos").addEventListener("change", (ev) => {
      for (const r of paginaAtual) {
        if (ev.target.checked) selecionados.set(chaveResultado(r), r); else selecionados.delete(chaveResultado(r));
      }
      lista.querySelectorAll(".selecionar input").forEach((c) => { c.checked = ev.target.checked; });
      atualizarLote();
    });

    lote.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-lote]");
      if (!b || b.disabled) return;
      const acao = b.dataset.lote;
      const obras = Array.from(selecionados.values());
      const rotulo = b.textContent;
      const aviso = (t) => { b.textContent = t; setTimeout(() => (b.textContent = rotulo), 1800); };
      if (acao === "limpar") {
        selecionados.clear();
        lista.querySelectorAll(".selecionar input").forEach((c) => { c.checked = false; });
        atualizarLote();
        return;
      }
      if (window.kpEvento) window.kpEvento("busca-lote-" + acao);
      if (acao === "bib" || acao === "ris") {
        const gerar = acao === "bib" ? window.bibtex : window.ris;
        if (typeof gerar !== "function") { aviso("Indisponível"); return; }
        const refs = obras.map(resultadoParaRef);
        baixar(`referencias.${acao}`, gerar(refs), acao === "bib" ? "application/x-bibtex" : "application/x-research-info-systems");
      } else if (acao === "abnt") {
        baixar("referencias-abnt.txt", listaAbntResultados(obras), "text/plain");
      } else if (acao === "copiar") {
        try { await navigator.clipboard.writeText(listaAbntResultados(obras)); aviso("Copiado!"); } catch (e) { aviso("Não foi possível copiar"); }
      } else if (acao === "lista") {
        let atual = [];
        try { const lido = JSON.parse(localStorage.getItem(CHAVE_REFS) || "[]"); if (Array.isArray(lido)) atual = lido; } catch (e) { /* recomeça */ }
        let novos = 0;
        for (const r of obras) { const x = adicionarRef(atual, resultadoParaRef(r)); atual = x.lista; if (x.novo) novos++; }
        try { localStorage.setItem(CHAVE_REFS, JSON.stringify(atual)); aviso(`${novos} adicionada${novos === 1 ? "" : "s"}`); } catch (e) { aviso("Não foi possível salvar"); }
      }
    });

    // Barra de progresso real: conta as requisições concluídas (páginas de cada base e, depois, as consultas de PDF aberto).
    const barraProg = $("progresso"), barraRot = $("progresso-rotulo"), barraPct = $("progresso-pct"), barraTrilho = $("progresso-trilho"), barraEnche = $("progresso-barra");
    let prog = { id: 0, feito: 0, total: 0 }, progTimer = 0;
    function progDesenhar() {
      const pct = prog.total ? Math.round((prog.feito / prog.total) * 100) : 0;
      barraEnche.style.width = pct + "%";
      barraPct.textContent = pct + "%";
      barraTrilho.setAttribute("aria-valuenow", String(pct));
      barraTrilho.setAttribute("aria-valuetext", `${pct}% (${prog.feito} de ${prog.total})`);
    }
    function progIniciar(rotulo, total) {
      clearTimeout(progTimer);
      prog = { id: prog.id + 1, feito: 0, total: Math.max(1, total) };
      barraRot.textContent = rotulo;
      barraProg.hidden = false;
      progDesenhar();
      return prog.id;
    }
    function progTotal(mais, id) { if (id != null && id !== prog.id) return; prog.total += mais; progDesenhar(); }
    function progFeito(id) { if (id != null && id !== prog.id) return; prog.feito = Math.min(prog.feito + 1, prog.total); progDesenhar(); }
    function progFim(id) {
      if (id != null && id !== prog.id) return;
      prog.feito = prog.total; progDesenhar();
      clearTimeout(progTimer);
      progTimer = setTimeout(() => { barraProg.hidden = true; }, 700);
    }

    function mostrarMensagem(texto, tipo, observacoes) {
      if (!/^Buscando/.test(texto || "")) progFim();
      status.className = "mensagem" + (tipo ? " " + tipo : "");
      status.textContent = texto;
      status.hidden = !texto;
      if (observacoes) {
        const d = el("details", "observacoes");
        d.append(el("summary", "", "Ver observações"), el("p", "", observacoes));
        status.appendChild(d);
      }
    }

    // Com poucos resultados, oferece maneiras de ampliar a busca.
    function sugerirAmpliacao(p, quantos) {
      if (p.doi || quantos >= 20) return;
      const atalhos = [];
      const refazer = () => form.requestSubmit();
      if (p.campo === "ta" && p.fontes.includes("openalex")) atalhos.push(["Buscar no texto completo", () => { campos.campo.value = "tudo"; refazer(); }]);
      if (!p.fontes.includes("bdtd") || !p.fontes.includes("oasisbr")) atalhos.push(["Incluir bases brasileiras", () => {
        marcarFontes([...p.fontes, "bdtd", "oasisbr"]);
        caixaFontes.querySelector("input:checked").dispatchEvent(new Event("change", { bubbles: true }));
        refazer();
      }]);
      if (p.idioma) atalhos.push(["Buscar em qualquer idioma", () => { campos.idioma.value = ""; refazer(); }]);
      const caixa = el("div", "ampliar");
      caixa.appendChild(el("span", "", "Poucos resultados? Tente também o termo em inglês."));
      for (const [rotulo, acao] of atalhos) {
        const b = el("button", "botao botao-secundario botao-pequeno", rotulo);
        b.type = "button";
        b.addEventListener("click", acao);
        caixa.appendChild(b);
      }
      status.appendChild(caixa);
    }

    function desenharPaginacao(p, total) {
      paginacao.textContent = "";
      if (p.n > POR_PAGINA) return; // com 50 ou mais por busca, tudo vem de uma vez, sem páginas
      const maxPag = Math.min(Math.ceil(total / POR_PAGINA), Math.ceil(maxRegistrosFontes(p.fontes) / POR_PAGINA));
      if (maxPag <= 1) return;
      const ir = (pag) => { const novo = { ...p, pag }; history.pushState(null, "", paraUrl(novo)); executar(novo); window.scrollTo({ top: form.offsetTop, behavior: "smooth" }); };
      const ant = el("button", "botao botao-secundario", "‹ Anterior");
      ant.type = "button"; ant.disabled = p.pag <= 1; ant.addEventListener("click", () => ir(p.pag - 1));
      const prox = el("button", "botao botao-secundario", "Próxima ›");
      prox.type = "button"; prox.disabled = p.pag >= maxPag; prox.addEventListener("click", () => ir(p.pag + 1));
      paginacao.append(ant, el("span", "pagina-atual", `Bloco ${nf.format(p.pag)} de ${nf.format(maxPag)} nas bases (${POR_PAGINA} por base)`), prox);
    }

    let controle = null;

    const esperar = (ms, ctl) => new Promise((ok, falha) => {
      const t = setTimeout(ok, ms);
      ctl.signal.addEventListener("abort", () => { clearTimeout(t); falha(new DOMException("abortado", "AbortError")); }, { once: true });
    });

    // A resposta 429 do Semantic Scholar não traz cabeçalho CORS, então o navegador a vê como
    // falha de rede. Por isso tanto o 429 quanto o TypeError contam como "tente de novo".
    async function buscarSemantic(url, ctl, silencioso) {
      const pausas = [1500, 3500];
      for (let tentativa = 0; ; tentativa++) {
        let erro;
        try {
          const r = await fetch(url, { signal: ctl.signal });
          if (r.ok) return await r.json();
          erro = new Error("http"); erro.status = r.status;
          if (r.status !== 429 && r.status < 500) throw erro;
        } catch (e) {
          if (e.name === "AbortError" || (e.status && e.status !== 429 && e.status < 500)) throw e;
          erro = e;
        }
        if (tentativa >= pausas.length) throw erro;
        if (!silencioso) mostrarMensagem(`O Semantic Scholar está ocupado. Tentando de novo (${tentativa + 2} de ${pausas.length + 1})…`, "");
        await esperar(pausas[tentativa], ctl);
      }
    }

    async function executar(p) {
      if (controle) controle.abort();
      lista.textContent = "";
      paginacao.textContent = "";
      paginaAtual = [];
      carregados = [];
      ultimaBusca = { p, total: 0 };
      barraRes.hidden = true;
      navLocal.textContent = "";
      notaOrdem.hidden = true;
      lote.hidden = true;
      painelMetricas.hidden = true;
      if (!temBusca(p)) { mostrarMensagem(""); return; }
      const plano = planejarFontes(p);
      if (!plano.fontes.length) {
        mostrarMensagem(`Nenhuma das bases marcadas pode atender a este filtro: ${descreverPlano(p, plano, null)} Marque também o OpenAlex, o Crossref ou outra base com dados de citação.`, "alerta");
        return;
      }
      planoAtual = plano;
      fontesAtuais = plano.fontes;
      if (window.kpEvento) window.kpEvento("busca-" + p.fontes.join("+"));
      controle = new AbortController();
      const meu = controle;
      mostrarMensagem("Buscando…", "");
      progIniciar("Buscando nas bases…", plano.fontes.length);
      const hoje = new Date().toISOString().slice(0, 10);
      let chave = "";
      try { chave = localStorage.getItem(CHAVE_LS) || ""; } catch (e) { /* ok */ }
      if (plano.fontes.length > 1) { await executarCombinada(p, meu, hoje, chave, plano); return; }
      const f1 = plano.fontes[0];
      try {
        const { total, totalReal, resultados, removidos } = await consultar(f1, p, meu, hoje, chave, false);
        const nota = descreverPlano(p, plano, removidos);
        if (!resultados.length) {
          mostrarMensagem(p.doi ? "DOI não encontrado nas bases consultadas." : "Nenhum resultado. Tente menos filtros, outros termos ou outra fonte.", "alerta", nota);
          sugerirAmpliacao(p, 0);
          return;
        }
        const ini = (p.pag - 1) * POR_PAGINA + 1;
        const ignorados = p.doi ? [] : filtrosIgnorados({ ...p, fonte: f1 });
        let msg = p.doi
          ? `Obra localizada pelo DOI no ${NOMES_FONTE[f1]}.`
          : `${nf.format(totalReal)} ${totalReal === 1 ? "resultado" : "resultados"} no ${NOMES_FONTE[f1]}.`;
        // O que muda o sentido do resultado fica à vista; o resto vai para "Ver observações".
        if (ignorados.length) msg += ` Filtros ignorados nesta fonte: ${ignorados.join(", ")}.`;
        const obs = [];
        if (!p.doi) obs.push(`Carregados ${nf.format(ini)}–${nf.format(ini + resultados.length + ((removidos && Object.values(removidos).reduce((a, b) => a + b, 0)) || 0) - 1)}.`);
        if (totalReal > total) obs.push(`O ${NOMES_FONTE[f1]} só permite navegar pelos ${nf.format(maxRegistros(f1))} primeiros; refine a busca para ver outros.`);
        if (nota) { if (p.doi) msg += " " + nota; else obs.push(nota); }
        mostrarMensagem(msg, "", obs.join(" "));
        sugerirAmpliacao(p, totalReal);
        desenharResultados(resultados, total);
        desenharPaginacao(p, total);
      } catch (e) {
        if (e.name === "AbortError") return;
        mostrarMensagem(mensagemErro(f1, e), "erro");
      }
    }

    // Ids das publicações ("sources") ou agências de fomento ("funders") do OpenAlex cujo nome combina com o
    // texto (o OpenAlex filtra por id, não por nome).
    async function idsOpenAlex(entidade, nome, ctl, chave) {
      const url = `${baseOpenAlex.replace(/\/$/, "")}/${entidade}?search=${enc(nome)}&per_page=5&select=id${chave ? `&api_key=${enc(chave)}` : ""}`;
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) { const e = new Error("http"); e.status = r.status; throw e; }
      const d = await r.json();
      return (d.results || []).map((x) => String(x.id).split("/").pop()).filter(Boolean).join("|");
    }

    // Consulta uma fonte e devolve { total (paginável), totalReal, resultados }. Com `n` acima de 25,
    // carrega várias páginas da fonte e junta os resultados.
    async function consultar(fonte, p, ctl, hoje, chave, silencioso) {
      if (p.doi) return consultarDoi(fonte, p, ctl, chave);
      return posFiltrar(await consultarVarias(fonte, p, ctl, hoje, chave, silencioso), p, fonte);
    }

    // Busca por DOI: consulta direta de uma obra só (OpenAlex, Crossref ou DataCite); 404 = não encontrada.
    async function consultarDoi(fonte, p, ctl, chave) {
      const vazio = { total: 0, totalReal: 0, resultados: [], removidos: {} };
      const caminho = p.doi.split("/").map(enc).join("/");
      let url;
      if (fonte === "openalex") url = urlOpenAlexDoi(p.doi, baseOpenAlex, chave);
      else if (fonte === "crossref") url = `${baseCrossref.replace(/\/$/, "")}/works/${caminho}`;
      else if (fonte === "datacite") url = `${baseExtra("datacite").replace(/\/$/, "")}/dois/${caminho}`;
      else return vazio;
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 404) return vazio;
      if (!r.ok) { const e = new Error("http"); e.status = r.status; throw e; }
      const d = await r.json();
      const item = fonte === "openalex" ? normalizarOpenAlex(d) : fonte === "crossref" ? normalizarCrossref(d.message || {}) : KP.POR_VALOR.datacite.normalizar(d.data || {});
      return { total: 1, totalReal: 1, resultados: [item], removidos: {} };
    }

    async function consultarVarias(fonte, p, ctl, hoje, chave, silencioso) {
      let base = p;
      if (fonte === "openalex") {
        const extra = {};
        if (p.pub && !p.issn) {
          const ids = await idsOpenAlex("sources", p.pub, ctl, chave);
          if (!ids) return { total: 0, totalReal: 0, resultados: [] };
          extra.srcIds = ids;
        }
        if (p.fomento) {
          const ids = await idsOpenAlex("funders", p.fomento, ctl, chave);
          if (!ids) return { total: 0, totalReal: 0, resultados: [] };
          extra.fundIds = ids;
        }
        base = { ...p, ...extra };
      }
      const paginas = Math.max(1, Math.ceil(Math.min(p.n, maxRegistros(fonte)) / POR_PAGINA));
      const pid = prog.id;
      let primeira;
      try { primeira = await consultarPagina(fonte, { ...base, pag: 1 }, ctl, hoje, chave, silencioso); } finally { progFeito(pid); }
      const alvo = Math.min(paginas, Math.ceil(primeira.total / POR_PAGINA));
      if (alvo <= 1) return primeira;
      progTotal(alvo - 1, pid);
      const numeros = Array.from({ length: alvo - 1 }, (_, i) => i + 2);
      let extras = [];
      if (fonte === "semantic") {
        // O limite compartilhado do Semantic Scholar pede uma página por vez; se falhar, fica com o que veio.
        for (const n of numeros) {
          try { extras.push(await consultarPagina(fonte, { ...base, pag: n }, ctl, hoje, chave, true)); progFeito(pid); } catch (e) { if (ctl.signal.aborted) throw e; break; }
        }
      } else {
        // Até 4 páginas por vez, para não estourar o limite de requisições das bases em buscas grandes.
        const rs = await emParalelo(numeros, 4, (n) => consultarPagina(fonte, { ...base, pag: n }, ctl, hoje, chave, true).finally(() => progFeito(pid)));
        if (ctl.signal.aborted) throw new DOMException("abortado", "AbortError");
        extras = rs.filter((x) => x.status === "fulfilled").map((x) => x.value);
      }
      return { ...primeira, resultados: primeira.resultados.concat(...extras.map((x) => x.resultados)) };
    }

    async function consultarPagina(fonte, p, ctl, hoje, chave, silencioso) {
      const q = { ...p, fonte };
      if (fonte === "semantic") {
        const d = await buscarSemantic(urlSemantic(q, baseSemantic), ctl, silencioso);
        return { total: Math.min(d.total || 0, MAX_REGISTROS_S2), totalReal: d.total || 0, resultados: (d.data || []).map(normalizarSemantic) };
      }
      const extra = KP.POR_VALOR[fonte];
      const recorte = RECORTES_CROSSREF[fonte];
      // Acervos só de preprints não têm outro tipo de obra.
      if (recorte && recorte.preprint && p.tipo && p.tipo !== "preprint") return { total: 0, totalReal: 0, resultados: [] };
      if (extra) {
        if (extra.precisaChave) {
          // A chave fica só neste navegador; não entra nos parâmetros da página nem no histórico.
          q.chaveScopus = chaveScopusInput.value.trim();
          if (!q.chaveScopus) { const e = new Error("sem chave"); e.semChave = true; throw e; }
        }
        const urlE = extra.url(q, baseExtra(fonte));
        if (!urlE) return { total: 0, totalReal: 0, resultados: [] };
        // Se a base demorar demais (o Europe PMC, com filtro de idioma, chega a 15 s), desiste em 20 s.
        const limite = new AbortController();
        const cancelar = () => limite.abort();
        ctl.signal.addEventListener("abort", cancelar);
        const timer = setTimeout(cancelar, 20000);
        let dados;
        try {
          if (extra.buscar) {
            dados = await extra.buscar(urlE, limite.signal);
          } else {
            const re = await fetch(urlE, { signal: limite.signal });
            if (!re.ok) {
              const e = new Error("http");
              e.status = re.status;
              throw e;
            }
            dados = await re.json();
          }
        } catch (e) {
          if (e.name === "AbortError" && !ctl.signal.aborted) throw new Error("tempo esgotado");
          throw e;
        } finally {
          clearTimeout(timer);
          ctl.signal.removeEventListener("abort", cancelar);
        }
        const { total, itens } = extra.extrair(dados);
        return { total: Math.min(total, extra.max), totalReal: total, resultados: itens.map((i) => extra.normalizar(i)) };
      }
      const url = ehCrossref(fonte) ? urlCrossref(q, baseCrossref, hoje) : urlOpenAlex(q, baseOpenAlex, chave, hoje);
      let r;
      for (let tentativa = 0; ; tentativa++) {
        r = await fetch(url, { signal: ctl.signal });
        if (r.ok) break;
        const e = new Error("http");
        e.status = r.status;
        // O OpenAlex diz no corpo da resposta se o limite é temporário e quantos segundos esperar.
        try {
          const corpo = await r.json();
          e.temporario = /temporar/i.test(corpo.message || "");
          e.espera = Number(corpo.retryAfter) || 0;
        } catch (x) { /* corpo não é JSON */ }
        if (fonte === "openalex" && r.status === 429 && e.temporario && !silencioso && tentativa === 0 && e.espera > 0 && e.espera <= 40) {
          for (let s = e.espera; s > 0; s--) {
            if (!silencioso) mostrarMensagem(`O OpenAlex está sobrecarregado e pediu uma pausa. Tentando de novo em ${s} s…`, "");
            await esperar(1000, ctl);
          }
          continue;
        }
        throw e;
      }
      const d = await r.json();
      if (ehCrossref(fonte)) {
        const t = d.message["total-results"] || 0;
        // Pareceres de revisão por pares não são obras citáveis: ficam de fora.
        const itens = (d.message.items || []).filter((it) => it.type !== "peer-review");
        return { total: Math.min(t, MAX_REGISTROS), totalReal: t, resultados: itens.map(normalizarCrossref).map((x) => (recorte && recorte.preprint ? { ...x, tipo: "Preprint" } : x)) };
      }
      const t = (d.meta && d.meta.count) || 0;
      return { total: Math.min(t, MAX_REGISTROS), totalReal: t, resultados: (d.results || []).map(normalizarOpenAlex) };
    }

    function mensagemErro(fonte, e) {
      if (fonte === "scopus") {
        if (e.semChave) return "Para consultar o Scopus, cole a sua chave de API da Elsevier no campo abaixo das bases de dados.";
        if (e.status === 401 || e.status === 403) return `O Scopus recusou a chave (código ${e.status}). Confira a chave; o acesso pode exigir a rede de uma instituição assinante.`;
        if (e.status === 429) return "A cota da sua chave do Scopus se esgotou. Tente mais tarde.";
        if (e.status) return `O Scopus respondeu com erro (código ${e.status}). Confira se a chave está correta ou tente mais tarde.`;
        return "Não foi possível ler a resposta do Scopus. Confira se a chave está correta e se foi criada em dev.elsevier.com para o site https://kitpesquisador.com.br. Também pode ser falha de conexão.";
      }
      if (fonte === "semantic" && (e.status === 429 || !e.status)) {
        return "O Semantic Scholar recusou a consulta agora: o limite gratuito é dividido entre todos os usuários da internet e estava esgotado (ou a conexão falhou). Espere alguns segundos e busque de novo, ou use outra fonte.";
      }
      if (fonte === "openalex" && e.status === 429 && e.temporario) {
        return `O OpenAlex está limitando por alguns instantes as buscas feitas sem chave, por excesso de uso.${e.espera ? ` Tente de novo em cerca de ${e.espera} segundos,` : " Tente de novo em instantes,"} use outra fonte ou coloque uma chave gratuita do OpenAlex em "Chave de API do OpenAlex".`;
      }
      if (fonte === "openalex" && (e.status === 429 || e.status === 403)) {
        return "O limite gratuito diário do OpenAlex para a sua rede foi atingido. Você pode tentar o Crossref, voltar amanhã ou colocar uma chave gratuita do OpenAlex em \"Chave de API do OpenAlex\".";
      }
      if (e.status) return `O ${NOMES_FONTE[fonte]} respondeu com erro (código ${e.status}). Tente novamente em instantes ou use outra fonte.`;
      return `Não foi possível consultar o ${NOMES_FONTE[fonte]} agora. Verifique sua conexão ou tente outra fonte.`;
    }

    async function executarCombinada(p, ctl, hoje, chave, plano) {
      const fs = plano.fontes;
      mostrarMensagem(`Buscando em ${juntarNomes(fs.map((f) => NOMES_FONTE[f]))}…`, "");
      const res = await Promise.allSettled(fs.map((f) => consultar(f, p, ctl, hoje, chave, true)));
      if (ctl.signal.aborted) return;
      const ok = [];
      const falhas = [];
      res.forEach((r, i) => {
        if (r.status === "fulfilled") ok.push({ fonte: fs[i], ...r.value });
        else falhas.push({ fonte: fs[i], erro: r.reason || {} });
      });
      if (!ok.length) {
        mostrarMensagem(falhas.map((f) => mensagemErro(f.fonte, f.erro)).join(" "), "erro");
        return;
      }
      const mescla = mesclarResultados(ok.map((o) => ({ fonte: o.fonte, resultados: o.resultados })), p.ord);
      const avisoFalhas = falhas.map((f) =>
        f.fonte === "scopus" ? mensagemErro(f.fonte, f.erro) : `O ${NOMES_FONTE[f.fonte]} não respondeu${f.fonte === "semantic" ? " (limite compartilhado; tente de novo em alguns segundos)" : ""}.`
      ).join(" ");
      const notaPlano = descreverPlano(p, plano, somarRemovidos(ok.map((o) => o.removidos)));
      const puladas = plano.modoDoi || plano.puladas.length ? notaPlano : ""; // bases puladas ficam à vista
      const resto = puladas ? "" : notaPlano;
      if (!mescla.length) {
        mostrarMensagem(`${p.doi ? "DOI não encontrado nas bases consultadas." : "Nenhum resultado. Tente menos filtros ou outros termos."} ${puladas} ${avisoFalhas}`.replace(/\s+/g, " ").trim(), "alerta", resto);
        sugerirAmpliacao(p, 0);
        return;
      }
      const contagens = ok.map((o) => `${NOMES_FONTE[o.fonte]} (${nf.format(o.totalReal)})`);
      let msg = `${nf.format(mescla.length)} ${mescla.length === 1 ? "obra" : "obras"}, sem repetições, de ${juntarNomes(contagens)}.`;
      const ign = (p.doi ? [] : ok.map((o) => o.fonte))
        .map((f) => { const x = filtrosIgnorados({ ...p, fonte: f }); return x.length ? `no ${NOMES_FONTE[f]}, ${x.join(", ")}` : ""; })
        .filter(Boolean);
      if (ign.length) msg += ` Filtros ignorados: ${ign.join("; ")}.`;
      if (puladas) msg += " " + puladas;
      if (avisoFalhas) msg += " " + avisoFalhas;
      const obs = [p.n > POR_PAGINA || p.doi ? "" : `Bloco ${nf.format(p.pag)} das bases.`, resto].filter(Boolean).join(" ");
      mostrarMensagem(msg, falhas.length ? "alerta" : "", obs);
      sugerirAmpliacao(p, mescla.length);
      desenharResultados(mescla, somar(ok.map((o) => o.total)));
      desenharPaginacao(p, Math.max(...ok.map((o) => o.total)));
    }

    // Leva a tela até o carregamento e os resultados (espera um quadro para o formulário terminar de se ajustar).
    function rolarAosResultados() {
      campos.q.blur();
      const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => $("ancora-resultados").scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "start" }));
    }

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const p = lerFormulario();
      history.pushState(null, "", paraUrl(p) || location.pathname);
      executar(p);
      atualizarOutrasBases();
      if (temBusca(p)) rolarAosResultados();
    });
    caixaFontes.addEventListener("change", (ev) => {
      if (!fontesMarcadas().length) ev.target.checked = true; // pelo menos uma fonte
      atualizarFonte();
    });
    form.addEventListener("input", () => { atualizarOutrasBases(); atualizarSeloFiltros(); atualizarCamposDependentes(); });
    form.addEventListener("change", () => { atualizarSeloFiltros(); atualizarCamposDependentes(); });
    window.addEventListener("popstate", () => {
      const p = lerDaUrl(location.search);
      escreverFormulario(p);
      atualizarSeloFiltros();
      executar(p);
      atualizarOutrasBases();
    });

    const inicial = lerDaUrl(location.search);
    escreverFormulario(inicial);
    atualizarCamposDependentes();
    atualizarSeloFiltros();
    atualizarOutrasBases();
    executar(inicial);
    if (temBusca(inicial)) rolarAosResultados();
  });
}

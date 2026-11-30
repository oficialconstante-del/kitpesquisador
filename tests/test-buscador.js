// Testes da lógica do buscador acadêmico. Rode com: npm test
const assert = require("node:assert/strict");
const B = require("../src/js/buscador.js");

let ok = 0;
function teste(nome, fn) { fn(); ok++; console.log("ok -", nome); }

const OA = "https://api.openalex.org";
const CR = "https://api.crossref.org";
const base = (extra) => B.normalizarParametros({ q: "historiografia", ...extra });

// ---------- parâmetros ----------
teste("parâmetros padrão e saneamento", () => {
  const p = B.normalizarParametros({});
  assert.deepEqual(p, B.PADRAO);
  const q = B.normalizarParametros({ q: "  a   b  ", de: "2020", ate: "2010", tipo: "xyz", idioma: "klingon", pag: "-3", ord: "x", fonte: "google" });
  assert.equal(q.q, "a b");
  assert.equal(q.de, "2010");   // anos invertidos são trocados
  assert.equal(q.ate, "2020");
  assert.equal(q.tipo, "");
  assert.equal(q.idioma, "");
  assert.equal(q.pag, 1);
  assert.equal(q.ord, "relevancia");
  assert.equal(q.fonte, "openalex");
});
teste("anos fora do intervalo são descartados", () => {
  assert.equal(B.normalizarParametros({ de: "20", ate: "99999" }).de, "");
  assert.equal(B.normalizarParametros({ de: "20", ate: "99999" }).ate, "");
});
teste("página é limitada ao máximo da API", () => {
  assert.equal(B.normalizarParametros({ pag: "999999" }).pag, 400);
});
teste("ida e volta pela URL da página", () => {
  const p = base({ de: "2010", ate: "2020", tipo: "artigo", idioma: "pt", area: "sub:1202", oa: true, br: true, campo: "tudo", ord: "citacoes", pag: 3, fonte: "crossref" });
  const volta = B.lerDaUrl(B.paraUrl(p));
  assert.deepEqual(volta, p);
});
teste("URL da página omite valores padrão", () => {
  assert.equal(B.paraUrl(base({})), "?q=historiografia");
  assert.equal(B.paraUrl(B.normalizarParametros({})), "");
});
teste("entrada maliciosa na URL é neutralizada", () => {
  const p = B.lerDaUrl("?q=%3Cscript%3E&tipo=%3Cimg%3E&area=campo:99&idioma=pt%2Cen");
  assert.equal(p.tipo, "");
  assert.equal(p.area, "");
  assert.equal(p.idioma, "");
});

// ---------- URL do OpenAlex ----------
teste("OpenAlex: busca simples em título e resumo", () => {
  const u = B.urlOpenAlex(base({}), OA, "", "2026-11-26");
  assert.ok(u.startsWith(`${OA}/works?filter=title_and_abstract.search:historiografia&per_page=25&page=1&select=id,doi,`));
  assert.ok(!u.includes("api_key"));
  assert.ok(!u.includes("sort="));
});
teste("OpenAlex: texto completo usa search=", () => {
  const u = B.urlOpenAlex(base({ campo: "tudo" }), OA, "", "2026-11-26");
  assert.ok(u.startsWith(`${OA}/works?search=historiografia&per_page=25`));
  assert.ok(!u.includes("filter="));
});
teste("OpenAlex: todos os filtros, com vírgulas literais", () => {
  const p = base({ de: "2015", ate: "2024", tipo: "artigo", idioma: "pt", oa: true, br: true, area: "sub:1202", ord: "citacoes", pag: 2 });
  const u = B.urlOpenAlex(p, OA, "", "2026-11-26");
  const filtro = u.match(/filter=([^&]*)/)[1];
  assert.equal(filtro, "publication_year:2015-2024,type:article,language:pt,is_oa:true,authorships.institutions.country_code:BR,primary_topic.subfield.id:1202,title_and_abstract.search:historiografia");
  assert.ok(u.includes("sort=cited_by_count:desc"));
  assert.ok(u.includes("page=2"));
});
teste("OpenAlex: campo (field) e subárea", () => {
  assert.ok(B.urlOpenAlex(base({ area: "campo:12" }), OA, "", "").includes("primary_topic.field.id:12"));
  assert.ok(B.urlOpenAlex(base({ area: "sub:1211" }), OA, "", "").includes("primary_topic.subfield.id:1211"));
});
teste("OpenAlex: só ano inicial ou só final", () => {
  assert.ok(B.urlOpenAlex(base({ de: "2010" }), OA, "", "").includes("publication_year:>2009"));
  assert.ok(B.urlOpenAlex(base({ ate: "2010" }), OA, "", "").includes("publication_year:<2011"));
});
teste("OpenAlex: 'mais recentes' ignora datas futuras", () => {
  const u = B.urlOpenAlex(base({ ord: "recentes" }), OA, "", "2026-11-26");
  assert.ok(u.includes("to_publication_date:2026-11-26"));
  assert.ok(u.includes("sort=publication_date:desc"));
  assert.ok(B.urlOpenAlex(base({ ord: "antigos" }), OA, "", "2026-11-26").includes("sort=publication_date:asc"));
});
teste("OpenAlex: vírgula, barra e dois-pontos no termo não quebram o filtro", () => {
  const u = B.urlOpenAlex(base({ q: 'Popper, Kuhn | Lakatos: "método"' }), OA, "", "");
  const filtro = u.match(/filter=([^&]*)/)[1];
  assert.equal(filtro, `title_and_abstract.search:${encodeURIComponent('Popper Kuhn Lakatos "método"')}`);
  assert.ok(!filtro.includes("%2C"));
});
teste("OpenAlex: acentos e espaços são codificados; chave vai por último", () => {
  const u = B.urlOpenAlex(base({ q: "filosofia da ciência", campo: "tudo" }), OA + "/", "abc 123", "");
  assert.ok(u.includes("search=filosofia%20da%20ci%C3%AAncia"));
  assert.ok(u.endsWith("&api_key=abc%20123"));
  assert.ok(u.startsWith(`${OA}/works?`)); // sem barra dupla
});

// ---------- URL do Crossref ----------
teste("Crossref: busca com filtros e ordenação", () => {
  const p = base({ de: "2015", ate: "2024", tipo: "artigo", ord: "citacoes", pag: 3, fonte: "crossref" });
  const u = B.urlCrossref(p, CR, "2026-11-26");
  assert.ok(u.startsWith(`${CR}/works?query=historiografia&filter=from-pub-date:2015,until-pub-date:2024,type:journal-article&sort=is-referenced-by-count&order=desc&rows=25&offset=50&select=DOI,`));
  assert.ok(!u.includes("language"));
});
teste("Crossref: 'recentes' limita à data de hoje; livro vira monograph", () => {
  const u = B.urlCrossref(base({ ord: "recentes", tipo: "livro", fonte: "crossref" }), CR, "2026-11-26");
  assert.ok(u.includes("until-pub-date:2026-11-26"));
  assert.ok(u.includes("type:monograph"));
  assert.ok(u.includes("sort=published&order=desc"));
});
teste("Crossref: lista de filtros ignorados", () => {
  assert.deepEqual(B.filtrosIgnoradosCrossref(base({ idioma: "pt", oa: true, br: true, area: "sub:1202" })), ["idioma", "área", "acesso aberto", "instituição no Brasil"]);
  assert.deepEqual(B.filtrosIgnoradosCrossref(base({})), []);
});

// ---------- normalização ----------
const FIX_OA = {
  id: "https://openalex.org/W2907439057",
  doi: "https://doi.org/10.1590/s0104-59702018000500008",
  title: "Gênero, história e medicalização do parto: a exposição “Mulheres e práticas de saúde”",
  publication_year: 2018, type: "article", language: "pt", cited_by_count: 276,
  open_access: { is_oa: true, oa_url: "http://www.scielo.br/pdf/hcsm/v25n4/0104-5970-hcsm-25-04-1039.pdf" },
  primary_location: { landing_page_url: "https://doi.org/10.1590/s0104-59702018000500008", pdf_url: null, source: { display_name: "História Ciências Saúde-Manguinhos" } },
  authorships: [
    { author: { display_name: "Luciana Aparecida Palharini" } },
    { author: { display_name: "Sílvia Fernanda de Mendonça Figueirôa" } },
  ],
  biblio: { volume: "25", issue: "4", first_page: "1039", last_page: "1061" },
  abstract_inverted_index: { With: [0], the: [1, 4], institutionalization: [2], of: [3], medicine: [5] },
};
const FIX_CR = {
  issue: "87", DOI: "10.1590/1806-93472021v42n87-03", type: "journal-article", page: "13-36", "is-referenced-by-count": 23,
  title: ["NEGACIONISMO: HISTÓRIA, HISTORIOGRAFIA E PERSPECTIVAS DE PESQUISA"], volume: "42",
  author: [{ given: "Patrícia", family: "Valim" }, { given: "Alexandre de Sá", family: "Avelar" }, { given: "Berber", family: "Bevernage" }],
  "container-title": ["Revista Brasileira de História"], issued: { "date-parts": [[2021, 4]] },
  abstract: "<jats:title>Abstract</jats:title><jats:p>Este artigo &amp; aquele.</jats:p>",
};

teste("reconstruir resumo a partir do índice invertido", () => {
  assert.equal(B.reconstruirResumo(FIX_OA.abstract_inverted_index), "With the institutionalization of the medicine");
  assert.equal(B.reconstruirResumo(null), "");
  assert.equal(B.reconstruirResumo({ a: [1], b: [3] }), "a b"); // posições faltando não geram "undefined"
});
teste("OpenAlex normalizado", () => {
  const r = B.normalizarOpenAlex(FIX_OA);
  assert.equal(r.doi, "10.1590/s0104-59702018000500008");
  assert.equal(r.titulo.startsWith("Gênero, história"), true);
  assert.equal(r.autores.length, 2);
  assert.equal(r.fonte, "História Ciências Saúde-Manguinhos");
  assert.equal(r.ano, 2018);
  assert.equal(r.tipo, "Artigo");
  assert.equal(r.aberto, true);
  assert.equal(r.urlAberta.startsWith("http://www.scielo.br"), true);
  assert.equal(r.paginas, "1039-1061");
  assert.equal(r.citacoes, 276);
  assert.equal(r.url, "https://doi.org/10.1590/s0104-59702018000500008");
});
teste("OpenAlex: registro mínimo não quebra", () => {
  const r = B.normalizarOpenAlex({ id: "https://openalex.org/W1" });
  assert.equal(r.titulo, "(sem título)");
  assert.deepEqual(r.autores, []);
  assert.equal(r.ano, null);
  assert.equal(r.citacoes, 0);
  assert.equal(r.url, "https://openalex.org/W1");
});
teste("Crossref normalizado", () => {
  const r = B.normalizarCrossref(FIX_CR);
  assert.equal(r.doi, "10.1590/1806-93472021v42n87-03");
  assert.equal(r.ano, 2021);
  assert.equal(r.fonte, "Revista Brasileira de História");
  assert.equal(r.autores[1].sobrenome, "Avelar");
  assert.equal(r.resumo, "Este artigo & aquele.");
  assert.equal(r.url, "https://doi.org/10.1590/1806-93472021v42n87-03");
  assert.equal(r.tipo, "Artigo");
});
teste("Crossref: registro mínimo não quebra", () => {
  const r = B.normalizarCrossref({});
  assert.equal(r.titulo, "(sem título)");
  assert.equal(r.url, "");
  assert.equal(r.ano, null);
});
teste("limpeza de resumo JATS", () => {
  assert.equal(B.limparJats("<jats:p>Resumo: texto  <b>forte</b>.</jats:p>"), "texto forte .");
  assert.equal(B.limparJats(undefined), "");
});
teste("somente URLs http(s) são aceitas como link", () => {
  assert.equal(B.urlSegura("javascript:alert(1)"), "");
  assert.equal(B.urlSegura("data:text/html,x"), "");
  assert.equal(B.urlSegura(" https://exemplo.org/a "), "https://exemplo.org/a");
  assert.equal(B.normalizarOpenAlex({ id: "x", primary_location: { landing_page_url: "javascript:alert(1)" } }).url, "");
});

// ---------- ABNT ----------
teste("nome ABNT", () => {
  assert.equal(B.formatarNomeAbnt({ nome: "Luciana Aparecida Palharini" }), "PALHARINI, Luciana Aparecida");
  assert.equal(B.formatarNomeAbnt({ nome: "João Silva Júnior" }), "SILVA JÚNIOR, João");
  assert.equal(B.formatarNomeAbnt({ nome: "Platão" }), "PLATÃO");
  assert.equal(B.formatarNomeAbnt({ nome: "Ministério da Educação", entidade: true }), "MINISTÉRIO DA EDUCAÇÃO");
  assert.equal(B.formatarNomeAbnt({ nome: "Alexandre de Sá Avelar", dado: "Alexandre de Sá", sobrenome: "Avelar" }), "AVELAR, Alexandre de Sá");
});
teste("referência ABNT de artigo com 2 autores", () => {
  const ref = B.referenciaAbnt(B.normalizarOpenAlex(FIX_OA));
  assert.equal(ref, "PALHARINI, Luciana Aparecida; FIGUEIRÔA, Sílvia Fernanda de Mendonça. Gênero, história e medicalização do parto: a exposição “Mulheres e práticas de saúde”. História Ciências Saúde-Manguinhos, v. 25, n. 4, p. 1039-1061, 2018. DOI: 10.1590/s0104-59702018000500008.");
});
teste("referência ABNT: mais de três autores usa et al.; título em caixa alta é ajustado", () => {
  const ref = B.referenciaAbnt(B.normalizarCrossref({ ...FIX_CR, author: [...FIX_CR.author, { given: "Ana", family: "Souza" }] }));
  assert.ok(ref.startsWith("VALIM, Patrícia et al. Negacionismo: história, historiografia e perspectivas de pesquisa. Revista Brasileira de História, v. 42, n. 87, p. 13-36, 2021."));
});
teste("referência ABNT sem autor começa pela primeira palavra do título em maiúsculas", () => {
  const ref = B.referenciaAbnt({ titulo: "Anais do congresso.", autores: [], fonte: "", ano: 2020, tipo: "Livro", doi: "", url: "https://exemplo.org/x", volume: "", numero: "", paginas: "" });
  assert.equal(ref, "ANAIS do congresso. 2020. Disponível em: https://exemplo.org/x.");
});
teste("referência ABNT de livro não leva volume/páginas", () => {
  const ref = B.referenciaAbnt({ titulo: "A estrutura das revoluções científicas", autores: [{ nome: "Thomas Kuhn" }], fonte: "Perspectiva", ano: 1962, tipo: "Livro", doi: "", url: "", volume: "1", numero: "2", paginas: "10" });
  assert.equal(ref, "KUHN, Thomas. A estrutura das revoluções científicas. Perspectiva, 1962.");
});

// ---------- outras bases ----------
teste("links para outras bases", () => {
  const bases = B.urlsOutrasBases(base({ q: "filosofia da ciência", de: "2000", ate: "2020", idioma: "pt" }));
  const por = Object.fromEntries(bases.map((b) => [b.nome, b.url]));
  assert.equal(por["Google Acadêmico"], "https://scholar.google.com/scholar?hl=pt-BR&q=filosofia%20da%20ci%C3%AAncia&as_ylo=2000&as_yhi=2020&lr=lang_pt");
  assert.equal(por["PhilPapers"], "https://philpapers.org/s/filosofia%20da%20ci%C3%AAncia");
  assert.ok(por["SciELO"].includes("q=filosofia%20da%20ci%C3%AAncia"));
  assert.equal(por["BDTD"], undefined); // agora é fonte consultada direto
  assert.equal(bases.length, 7);
  for (const b of bases) assert.ok(b.url.startsWith("https://"));
});

// ---------- fusão de resultados e lista ABNT ----------
const obra = (extra) => ({ id: "", titulo: "A história das ideias", autores: [{ nome: "Maria Silva" }], fonte: "", ano: 2020, tipo: "", idioma: "", doi: "", url: "", urlAberta: "", aberto: false, citacoes: 0, resumo: "", volume: "", numero: "", paginas: "", ...extra });

teste("fusão: mesmo DOI vira um só cartão com os melhores metadados e os links de todas as bases", () => {
  const oa = obra({ id: "https://openalex.org/W1", doi: "10.1/abc", autores: [{ nome: "M. Silva" }], citacoes: 10, resumo: "curto", url: "https://editora.org/a" });
  const cr = obra({ doi: "10.1/ABC", autores: [{ nome: "Maria Silva" }, { nome: "João Souza" }], citacoes: 4, resumo: "um resumo bem mais completo", fonte: "Revista X", url: "https://doi.org/10.1/abc" });
  const s2 = obra({ doi: "10.1/abc", urlS2: "https://www.semanticscholar.org/paper/1", url: "https://doi.org/10.1/abc", aberto: true, urlAberta: "https://x.org/a.pdf" });
  const m = B.mesclarResultados([{ fonte: "openalex", resultados: [oa] }, { fonte: "crossref", resultados: [cr] }, { fonte: "semantic", resultados: [s2] }], "relevancia");
  assert.equal(m.length, 1);
  const r = m[0];
  assert.deepEqual(r.fontes, ["openalex", "crossref", "semantic"]);
  assert.equal(r.autores.length, 2);
  assert.equal(r.citacoes, 10);
  assert.equal(r.resumo, "um resumo bem mais completo");
  assert.equal(r.fonte, "Revista X");
  assert.equal(r.aberto, true);
  assert.equal(r.urlAberta, "https://x.org/a.pdf");
  assert.equal(r.url, "https://doi.org/10.1/abc");
  const urls = r.links.map((l) => l.url);
  assert.deepEqual(urls, ["https://openalex.org/W1", "https://www.semanticscholar.org/paper/1"]);
});
teste("fusão: sem DOI em um dos registros, casa por título e ano; o DOI é aproveitado", () => {
  const a = obra({ titulo: "A História das Ideias" });
  const b = obra({ titulo: "a historia das ideias.", doi: "10.2/x" });
  const m = B.mesclarResultados([{ fonte: "openalex", resultados: [a] }, { fonte: "crossref", resultados: [b] }], "relevancia");
  assert.equal(m.length, 1);
  assert.equal(m[0].doi, "10.2/x");
});
teste("fusão: DOIs diferentes não são fundidos, mesmo com o mesmo título", () => {
  const a = obra({ doi: "10.1/preprint" });
  const b = obra({ doi: "10.1/publicado" });
  assert.equal(B.mesclarResultados([{ fonte: "openalex", resultados: [a] }, { fonte: "crossref", resultados: [b] }], "relevancia").length, 2);
});
teste("fusão: título com subtítulo vence o truncado", () => {
  const a = obra({ titulo: "A história", doi: "10.3/y" });
  const b = obra({ titulo: "A história: um estudo", doi: "10.3/y" });
  assert.equal(B.mesclarResultados([{ fonte: "openalex", resultados: [a] }, { fonte: "crossref", resultados: [b] }], "relevancia")[0].titulo, "A história: um estudo");
});
teste("lista ABNT sai em ordem alfabética e termina com quebra de linha", () => {
  const l = B.listaAbntResultados([
    obra({ titulo: "Zebra", autores: [{ nome: "Zélia Costa" }], fonte: "Rev" }),
    obra({ titulo: "Alfa", autores: [{ nome: "Ana Lima" }], fonte: "Rev" }),
  ]);
  assert.ok(l.indexOf("COSTA") >= 0 && l.indexOf("COSTA") < l.indexOf("LIMA"));
  assert.ok(l.endsWith("\n"));
});

teste("contagem de filtros ativos para o selo do painel", () => {
  assert.equal(B.contarFiltros(B.normalizarParametros({ q: "x" })), 0);
  assert.equal(B.contarFiltros(B.normalizarParametros({ q: "x", de: "2000", ate: "2020", oa: "1", idioma: "pt" })), 4);
  assert.equal(B.contarFiltros(B.normalizarParametros({ q: "x", fonte: "openalex,crossref" })), 1);
});

// ---------- campos específicos (autor, título, publicação, ISSN, palavras-chave) ----------
const dec = (u) => decodeURIComponent(u);
const comCampos = (extra) => base({ q: "", aut: "Carlo Ginzburg", tit: "microhistória", pub: "História da Historiografia", issn: "0104-8775", kw: "história global", ...extra });

teste("campos específicos: saneamento, URL da página e contagem de filtros", () => {
  const p = B.normalizarParametros({ aut: "  Ana   Lima ", issn: "01048775", n: "100", pag: "5", kw: "x" });
  assert.equal(p.aut, "Ana Lima");
  assert.equal(p.issn, "0104-8775");
  assert.equal(p.n, 100);
  assert.equal(p.pag, 1); // com 100 resultados de uma vez não há páginas
  assert.equal(B.normalizarParametros({ issn: "123" }).issn, "");
  assert.equal(B.normalizarParametros({ n: "7" }).n, 25);
  assert.equal(B.temBusca(B.normalizarParametros({})), false);
  assert.equal(B.temBusca(B.normalizarParametros({ aut: "Revel" })), true);
  const u = B.paraUrl(p);
  assert.ok(u.includes("aut=Ana+Lima") && u.includes("issn=0104-8775") && u.includes("n=100"));
  assert.deepEqual(B.lerDaUrl(u), p);
  assert.equal(B.contarFiltros(p), 4); // aut, issn, kw, n
});

teste("OpenAlex: campos específicos viram filtros", () => {
  const u = dec(B.urlOpenAlex({ ...comCampos({}), srcIds: "S1|S2" }, OA, "", ""));
  assert.ok(u.includes("raw_author_name.search:Carlo Ginzburg"));
  assert.ok(u.includes("title.search:microhistória"));
  assert.ok(u.includes("primary_location.source.issn:0104-8775"));
  assert.ok(u.includes("primary_location.source.id:S1|S2"));
  assert.ok(u.includes("title_and_abstract.search:história global")); // palavras-chave, sem termo geral
  assert.ok(!u.includes("search=&"));
  assert.ok(dec(B.urlOpenAlex(base({ q: "a", kw: "b" }), OA, "", "")).includes("title_and_abstract.search:a b"));
  const sem = dec(B.urlOpenAlex(base({ q: "", aut: "Revel" }), OA, "", ""));
  assert.ok(!sem.includes("title_and_abstract.search"));
});

teste("Crossref: campos específicos viram query.* e filtro de ISSN", () => {
  const u = dec(B.urlCrossref(comCampos({}), CR, ""));
  assert.ok(u.includes("query=história global"));
  assert.ok(u.includes("query.author=Carlo Ginzburg") && u.includes("query.title=microhistória"));
  assert.ok(u.includes("query.container-title=História da Historiografia"));
  assert.ok(u.includes("filter=issn:0104-8775"));
  assert.deepEqual(B.filtrosIgnoradosCrossref(base({ q: "x", tipo: "revisao" })), ["tipo"]);
});

teste("Semantic Scholar: título e palavras-chave no texto, publicação como venue", () => {
  const u = dec(B.urlSemantic(comCampos({ q: "global" }), "https://api.semanticscholar.org"));
  assert.ok(u.includes("query=global microhistória história global"));
  assert.ok(u.includes("venue=História da Historiografia"));
  assert.deepEqual(B.filtrosIgnoradosS2(comCampos({})), ["autor", "ISSN"]);
  assert.ok(dec(B.urlSemantic(base({ q: "x", tipo: "revisao" }), "https://a.org")).includes("publicationTypes=Review"));
});

teste("OpenAlex: tipo revisão", () => {
  assert.ok(B.urlOpenAlex(base({ q: "x", tipo: "revisao" }), OA, "", "").includes("type:review"));
});

teste("links de outras bases usam autor e publicação", () => {
  const bs = B.urlsOutrasBases(comCampos({}));
  const g = bs.find((b) => b.nome === "Google Acadêmico").url;
  assert.ok(g.includes("as_sauthors=Carlo%20Ginzburg") && g.includes("as_publication=Hist"));
  assert.ok(B.urlsOutrasBases(base({ q: "", aut: "Revel" }))[0].url.includes("q=Revel"));
});

// ---------- métricas de citação ----------
teste("h-index e g-index", () => {
  assert.equal(B.indiceH([10, 8, 5, 4, 3]), 4);
  assert.equal(B.indiceH([]), 0);
  assert.equal(B.indiceH([0, 0]), 0);
  assert.equal(B.indiceH([100]), 1);
  assert.equal(B.indiceG([10, 8, 5, 4, 3]), 5); // 30 >= 25
  assert.equal(B.indiceG([100]), 1);
  assert.equal(B.indiceG([0, 0, 0]), 0);
});

teste("calcularMetricas", () => {
  const rs = [
    { citacoes: 10, ano: 2010, autores: [{ nome: "A" }, { nome: "B" }] },
    { citacoes: 4, ano: 2020, autores: [{ nome: "A" }] },
    { citacoes: 0, ano: 2024, autores: [] },
    { citacoes: 6, ano: 2016, autores: [{ nome: "A" }, { nome: "B" }, { nome: "C" }] },
  ];
  const m = B.calcularMetricas(rs, 2025, ["openalex"]);
  assert.equal(m.artigos, 4);
  assert.equal(m.citacoes, 20);
  assert.equal(m.anoMin, 2010);
  assert.equal(m.anoMax, 2024);
  assert.equal(m.anosCitacao, 16);
  assert.equal(m.citPorAno, 20 / 16);
  assert.equal(m.citPorArtigo, 5);
  assert.equal(m.autoresPorArtigo, (2 + 1 + 1 + 3) / 4); // obra sem autores conta 1
  assert.ok(Math.abs(m.citPorAutor - (5 + 4 + 0 + 2)) < 1e-9);
  assert.ok(Math.abs(m.artigosPorAutor - (0.5 + 1 + 1 + 1 / 3)) < 1e-9);
  assert.equal(m.h, 3);
  assert.equal(m.g, 4); // 20 >= 16
  assert.equal(m.hI, 2); // citações normalizadas: 5, 4, 0, 2
  assert.ok(Math.abs(m.hIAnual - 2 / 16) < 1e-9);
  assert.deepEqual(m.acc, [3, 3, 2, 1, 0]);
  assert.equal(m.semDado, 0);
  assert.equal(B.calcularMetricas([], 2025), null);
});

teste("métricas: obras só de bases sem citações são contadas à parte", () => {
  const rs = [{ citacoes: 0, ano: 2020, autores: [], fontes: ["bdtd"] }, { citacoes: 3, ano: 2020, autores: [], fontes: ["bdtd", "openalex"] }, { citacoes: 0, ano: 2021, autores: [] }];
  assert.equal(B.calcularMetricas(rs, 2025, ["hal"]).semDado, 2); // a 3ª usa as bases da busca
  assert.equal(B.calcularMetricas(rs, 2025, ["crossref"]).semDado, 1);
});

teste("linhas e texto das métricas", () => {
  const m = B.calcularMetricas([{ citacoes: 3, ano: 2020, autores: [{ nome: "A" }] }], 2025, ["openalex"]);
  const l = Object.fromEntries(B.linhasMetricas(m).map(([k, v]) => [k, v]));
  assert.equal(l["Obras"], "1");
  assert.equal(l["Anos de publicação"], "2020");
  assert.equal(l["h-index"], "1");
  assert.ok(B.textoMetricas(m, "Título").startsWith("Título\nObras: 1\n"));
});

console.log(`\n${ok} testes do buscador passaram.`);

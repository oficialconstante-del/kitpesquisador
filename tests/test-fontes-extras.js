// Testes das fontes adicionais do buscador (fontes-extras.js): URLs, filtros e normalização.
const assert = require("assert");
const K = require("../src/js/fontes-extras.js");
const B = require("../src/js/buscador.js");

let ok = 0;
function teste(nome, fn) {
  try { fn(); ok++; console.log("ok - " + nome); }
  catch (e) { console.error("FALHOU - " + nome + "\n" + (e.stack || e)); process.exit(1); }
}
const P = (x) => ({ q: "historiografia", de: "", ate: "", tipo: "", idioma: "", area: "", oa: false, br: false, campo: "ta", ord: "relevancia", pag: 1, ...x });
const F = (v) => K.POR_VALOR[v];
const url = (v, x) => F(v).url(P(x), K.BASES[v]);
const dec = (u) => decodeURIComponent(u);

teste("as dez fontes extras estão registradas e aparecem no buscador", () => {
  assert.deepEqual(K.FONTES_EXTRAS.map((f) => f.valor), ["bdtd", "doaj", "hal", "openaire", "europepmc", "datacite", "zenodo", "oasisbr", "openlibrary", "internetarchive",
    "arxiv", "figshare", "inspire", "pubmed", "plos", "eric", "cinii", "wikisource", "scopus"]);
  for (const f of K.FONTES_EXTRAS) assert.ok(B.NOMES_FONTE[f.valor], f.valor);
  assert.equal(B.FONTES.length, 26);
  assert.equal(B.maxRegistros("doaj"), 1000);
  assert.equal(B.maxRegistros("zenodo"), 10000);
});

teste("normalizarParametros aceita as novas fontes", () => {
  const p = B.normalizarParametros({ q: "x", fonte: "bdtd,hal,zenodo,inexistente" });
  assert.deepEqual(p.fontes, ["bdtd", "hal", "zenodo"]);
});

teste("autorVirgula: Sobrenome, Nome", () => {
  assert.deepEqual(K.autorVirgula("Silva, Maria da"), { nome: "Maria da Silva", dado: "Maria da", sobrenome: "Silva" });
  assert.deepEqual(K.autorVirgula("Maria Silva"), { nome: "Maria Silva" });
  assert.equal(K.autorVirgula("  "), null);
});

teste("BDTD: URL com ano, idioma, ordem e campos", () => {
  const u = dec(url("bdtd", { de: "2015", ate: "2020", idioma: "pt", ord: "recentes", pag: 3 }));
  assert.ok(u.startsWith("https://bdtd.ibict.br/vufind/api/v1/search?lookfor=historiografia&type=AllFields&limit=25&page=3"));
  assert.ok(u.includes('filter[]=publishDate:"[2015 TO 2020]"'));
  assert.ok(u.includes('filter[]=language:"por"'));
  assert.ok(u.includes("sort=year"));
  assert.ok(u.includes("field[]=publicationDates"));
  assert.ok(dec(url("bdtd", { de: "2015" })).includes('"[2015 TO *]"'));
  assert.ok(dec(url("bdtd", { ord: "antigos" })).includes("sort=year asc"));
  assert.equal(url("bdtd", { tipo: "artigo" }), null);
  assert.ok(url("bdtd", { tipo: "tese" }));
  assert.deepEqual(F("bdtd").ignorados(P({ ord: "citacoes", area: "sub:1202" })), ["área", "ordenação"]);
});

teste("BDTD: normalização", () => {
  const r = F("bdtd").normalizar({
    id: "UFOP_83", title: "“Documentos falsos” : a metaficção historiográfica.",
    authors: { primary: { "Bergamaschine, Gueise de Novaes": [] }, secondary: [], corporate: [] },
    publicationDates: ["2024"], languages: ["por"], urls: [{ url: "https://www.repositorio.ufop.br/handle/123456789/18976" }],
    institutions: ["UFOP"], formats: ["doctoralThesis"],
  });
  assert.equal(r.titulo, "“Documentos falsos” : a metaficção historiográfica.");
  assert.deepEqual(r.autores[0], { nome: "Gueise de Novaes Bergamaschine", dado: "Gueise de Novaes", sobrenome: "Bergamaschine" });
  assert.equal(r.ano, 2024);
  assert.equal(r.tipo, "Tese/Dissertação");
  assert.equal(r.fonte, "UFOP");
  assert.equal(r.url, "https://www.repositorio.ufop.br/handle/123456789/18976");
  assert.equal(r.urlPagina, "https://bdtd.ibict.br/vufind/Record/UFOP_83");
  assert.ok(r.aberto);
  assert.equal(r.doi, "");
  assert.equal(r.resumo, "");
  const com = (d) => F("bdtd").normalizar({ id: "1", title: "T", rawData: { description: d } }).resumo;
  assert.equal(com("Programa de Pós-Graduação em História. Departamento de História, Instituto de Ciências Humanas."), "");
  assert.equal(com("[pt] O objeto estrito de investigação é a identidade narrativa de escritores brasileiros no século XX."), "O objeto estrito de investigação é a identidade narrativa de escritores brasileiros no século XX.");
  assert.deepEqual(F("bdtd").extrair({ resultCount: 9100, records: [1] }), { total: 9100, itens: [1] });
  assert.ok(B.referenciaAbnt(r).startsWith("BERGAMASCHINE, Gueise de Novaes."));
});

teste("DOAJ: URL e normalização", () => {
  const u = dec(url("doaj", { de: "2010", idioma: "pt", pag: 2 }));
  assert.ok(u.includes("/api/search/articles/(historiografia) AND bibjson.year:[2010 TO 2100] AND bibjson.journal.language:PT?pageSize=25&page=2"));
  assert.equal(url("doaj", { tipo: "livro" }), null);
  const r = F("doaj").normalizar({
    id: "abc123",
    bibjson: {
      title: "Historiografia em debate", year: "2016", author: [{ name: "Marta Marfany Simó" }],
      journal: { title: "Scripta", volume: "8", number: "2" }, start_page: "356", end_page: "360",
      identifier: [{ id: "10.7203/SCRIPTA.8.9326", type: "doi" }, { id: "2340-4841", type: "eissn" }],
      link: [{ type: "fulltext", url: "https://ojs.uv.es/index.php/scripta/article/view/9326/8795" }], abstract: "<p>Resumo &amp; texto</p>",
    },
  });
  assert.equal(r.doi, "10.7203/SCRIPTA.8.9326");
  assert.equal(r.url, "https://doi.org/10.7203/SCRIPTA.8.9326");
  assert.equal(r.urlAberta, "https://ojs.uv.es/index.php/scripta/article/view/9326/8795");
  assert.equal(r.paginas, "356-360");
  assert.equal(r.resumo, "Resumo & texto");
  assert.equal(r.tipo, "Artigo");
  assert.equal(r.ano, 2016);
  assert.equal(r.urlPagina, "https://doaj.org/article/abc123");
  assert.deepEqual(F("doaj").extrair({ total: 11162, results: [1, 2] }), { total: 11162, itens: [1, 2] });
  assert.deepEqual(F("doaj").ignorados(P({ ord: "recentes", br: true })), ["instituição no Brasil", "ordenação"]);
});

teste("HAL: URL com filtros e ordem", () => {
  const u = dec(url("hal", { de: "2015", ate: "2020", idioma: "fr", oa: true, tipo: "tese", ord: "antigos", pag: 2 }));
  assert.ok(u.includes("https://api.archives-ouvertes.fr/search/?q=historiografia&wt=json&rows=25&start=25"));
  assert.ok(u.includes("fq=producedDateY_i:[2015 TO 2020]"));
  assert.ok(u.includes("fq=language_s:fr"));
  assert.ok(u.includes("fq=openAccess_bool:true"));
  assert.ok(u.includes("fq=docType_s:(THESE OR HDR)"));
  assert.ok(u.includes("sort=producedDateY_i asc"));
  assert.deepEqual(F("hal").ignorados(P({ tipo: "preprint" })), ["tipo"]);
});

teste("HAL: normalização", () => {
  const r = F("hal").normalizar({
    docid: "529298", openAccess_bool: true, title_s: ["La historiografía masónica"], authFullName_s: ["Ana Pérez", "Luis Gómez"],
    producedDateY_i: 2019, doiId_s: "10.1000/XYZ", uri_s: "https://hal.science/hal-529298", docType_s: "ART", language_s: ["es"],
    journalTitle_s: "Revista X", abstract_s: ["Resumen"], volume_s: "3", issue_s: "1", page_s: "10 – 20", fileMain_s: "https://hal.science/hal-529298/document",
  });
  assert.equal(r.titulo, "La historiografía masónica");
  assert.equal(r.autores.length, 2);
  assert.equal(r.ano, 2019);
  assert.equal(r.tipo, "Artigo");
  assert.equal(r.doi, "10.1000/XYZ");
  assert.equal(r.urlAberta, "https://hal.science/hal-529298/document");
  assert.equal(r.paginas, "10-20");
  assert.ok(r.aberto);
  assert.deepEqual(F("hal").extrair({ response: { numFound: 626, docs: [{}] } }), { total: 626, itens: [{}] });
});

teste("OpenAIRE: URL", () => {
  const u = dec(url("openaire", { de: "2015", ate: "2020", idioma: "pt", oa: true, tipo: "tese", ord: "recentes", pag: 4 }));
  assert.ok(u.startsWith("https://api.openaire.eu/graph/v3/research-products?search=historiografia&type=publication&pageSize=25&page=4"));
  assert.ok(u.includes("fromPublicationYear=2015") && u.includes("toPublicationYear=2020"));
  assert.ok(u.includes("language=Portuguese"));
  assert.ok(u.includes("accessRightLabel=Open Access"));
  assert.ok(u.includes("instanceType=Thesis"));
  assert.ok(u.includes("sortBy=publicationDate DESC"));
  assert.deepEqual(F("openaire").ignorados(P({ tipo: "capitulo" })), ["tipo"]);
});

teste("OpenAIRE: normalização (DOI em pids ou nas instâncias)", () => {
  const base = {
    id: "od______3056::aacd", mainTitle: "Complet edition", authors: [{ fullName: "da Historiografia, História" }],
    publicationDate: "2018-06-03", language: { code: "por", label: "Portuguese" },
    bestAccessRight: { label: "OPEN" }, container: { name: "História da Historiografia", vol: "11", iss: "27", sp: "5", ep: "9" },
    descriptions: ["Texto do resumo"], indicators: { citationImpact: { citationCount: 7 } },
  };
  const a = F("openaire").normalizar({ ...base, pids: [{ scheme: "doi", value: "https://doi.org/10.15848/hh.v0i27.1383" }],
    instances: [{ type: "Article", urls: ["https://www.historiadahistoriografia.com.br/revista/article/view/1383"], accessRight: { label: "OPEN" } }] });
  assert.equal(a.doi, "10.15848/hh.v0i27.1383");
  assert.equal(a.tipo, "Artigo");
  assert.equal(a.urlAberta, "https://www.historiadahistoriografia.com.br/revista/article/view/1383");
  assert.equal(a.citacoes, 7);
  assert.equal(a.paginas, "5-9");
  assert.deepEqual(a.autores[0], { nome: "História da Historiografia", dado: "História", sobrenome: "da Historiografia" });
  const b = F("openaire").normalizar({ ...base, pids: null, instances: [{ type: "Thesis", alternateIdentifiers: [{ scheme: "doi", value: "10.1/abc" }], urls: ["https://r.org/1"], accessRight: { label: "CLOSED" } }] });
  assert.equal(b.doi, "10.1/abc");
  assert.equal(b.tipo, "Tese/Dissertação");
  assert.equal(b.urlAberta, "");
  assert.deepEqual(F("openaire").extrair({ header: { numFound: 16140 }, results: [1] }), { total: 16140, itens: [1] });
});

teste("Europe PMC: URL com consulta, ordem e preprints", () => {
  const u = dec(url("europepmc", { de: "2015", idioma: "fr", oa: true, tipo: "artigo", ord: "citacoes", pag: 2 }));
  assert.ok(u.includes("query=(historiografia) AND PUB_YEAR:[2015 TO *] AND LANG:fre AND OPEN_ACCESS:y AND NOT SRC:PPR sort_cited:y"));
  assert.ok(u.includes("&format=json&resultType=core&pageSize=25&page=2"));
  assert.ok(dec(url("europepmc", { tipo: "preprint" })).includes("AND SRC:PPR"));
  assert.equal(url("europepmc", { tipo: "livro" }), null);
});

teste("Europe PMC: normalização", () => {
  const r = F("europepmc").normalizar({
    id: "PMC13317119", source: "PMC", title: "Para além dos centros: a ciência norte-americana.", authorString: "Robba O.",
    authorList: { author: [{ fullName: "Robba O", lastName: "Robba", firstName: "Olivia da Rocha", initials: "O" }, { collectiveName: "Grupo X" }] },
    journalInfo: { journal: { title: "Historia, Ciencias, Saude" }, volume: "32", issue: "1" }, pubYear: "2025", language: "por",
    isOpenAccess: "Y", doi: "10.1590/abc", citedByCount: 3, abstractText: "<h4>Resumo</h4>Texto", pageInfo: "1 - 12",
    fullTextUrlList: { fullTextUrl: [{ availabilityCode: "OA", url: "https://europepmc.org/articles/PMC13317119?pdf=render" }] },
  });
  assert.equal(r.titulo, "Para além dos centros: a ciência norte-americana");
  assert.deepEqual(r.autores[0], { nome: "Olivia da Rocha Robba", dado: "Olivia da Rocha", sobrenome: "Robba" });
  assert.deepEqual(r.autores[1], { nome: "Grupo X", entidade: true });
  assert.equal(r.ano, 2025);
  assert.equal(r.doi, "10.1590/abc");
  assert.equal(r.urlPagina, "https://europepmc.org/article/PMC/PMC13317119");
  assert.equal(r.urlAberta, "https://europepmc.org/articles/PMC13317119?pdf=render");
  assert.equal(r.paginas, "1-12");
  assert.equal(r.resumo, "Resumo Texto");
  assert.equal(r.citacoes, 3);
  assert.deepEqual(F("europepmc").extrair({ hitCount: 167, resultList: { result: [1] } }), { total: 167, itens: [1] });
  assert.equal(F("europepmc").normalizar({ id: "1", source: "PPR", title: "P" }).tipo, "Preprint");
});

teste("DataCite: URL", () => {
  const u = dec(url("datacite", { de: "2015", ate: "2020", idioma: "pt", tipo: "capitulo", ord: "citacoes", pag: 3 }));
  assert.ok(u.startsWith("https://api.datacite.org/dois?query=historiografia&page[size]=25&page[number]=3"));
  assert.ok(u.includes("published=2015,2020") && u.includes("language=pt") && u.includes("resource-type-id=book-chapter") && u.includes("sort=-citation-count"));
  assert.ok(dec(url("datacite", { ate: "2020" })).includes("published=1000,2020"));
  assert.deepEqual(F("datacite").ignorados(P({ oa: true })), ["acesso aberto"]);
});

teste("DataCite: normalização", () => {
  const r = F("datacite").normalizar({
    id: "10.34810/plecsn187id405288",
    attributes: {
      doi: "10.34810/plecsn187id405288", titles: [{ title: "Joan Fuster i la historiografia balear" }],
      creators: [{ name: "Ensenyat Pujol, Gabriel", nameType: "Personal" }, { name: "Universitat X", nameType: "Organizational" }],
      publisher: "RACO", publicationYear: 2022, language: "ca", types: { resourceTypeGeneral: "JournalArticle" },
      url: "https://raco.cat/index.php/Plecs/article/view/405288", container: { title: "Plecs", volume: "5", firstPage: "10", lastPage: "20" },
      descriptions: [{ description: "Resum", descriptionType: "Abstract" }], rightsList: [{ rightsUri: "https://creativecommons.org/licenses/by/4.0/" }], citationCount: 2,
    },
  });
  assert.equal(r.titulo, "Joan Fuster i la historiografia balear");
  assert.deepEqual(r.autores[0], { nome: "Gabriel Ensenyat Pujol", dado: "Gabriel", sobrenome: "Ensenyat Pujol" });
  assert.deepEqual(r.autores[1], { nome: "Universitat X", entidade: true });
  assert.equal(r.tipo, "Artigo");
  assert.equal(r.fonte, "Plecs");
  assert.equal(r.paginas, "10-20");
  assert.equal(r.url, "https://doi.org/10.34810/plecsn187id405288");
  assert.ok(r.aberto);
  assert.equal(r.citacoes, 2);
  assert.deepEqual(F("datacite").extrair({ meta: { total: 1871 }, data: [1] }), { total: 1871, itens: [1] });
});

teste("Zenodo: URL", () => {
  const u = dec(url("zenodo", { de: "2015", ate: "2020", tipo: "capitulo", oa: true, ord: "antigos", pag: 2 }));
  assert.ok(u.startsWith("https://zenodo.org/api/records?q=(historiografia) AND publication_date:[2015-01-01 TO 2020-12-31]&type=publication&size=25&page=2"));
  assert.ok(u.includes("subtype=section") && u.includes("access_right=open") && u.includes("sort=-mostrecent"));
  assert.ok(dec(url("zenodo", { ate: "2020" })).includes("[* TO 2020-12-31]"));
  assert.deepEqual(F("zenodo").ignorados(P({ idioma: "pt", ord: "citacoes" })), ["idioma", "ordenação"]);
});

teste("Zenodo: normalização", () => {
  const r = F("zenodo").normalizar({
    id: 15568781, doi: "10.5281/zenodo.15568781", links: { self_html: "https://zenodo.org/records/15568781" },
    metadata: { title: "Historiografia", creators: [{ name: "Hermans, Theo", affiliation: "UCL" }], publication_date: "2025-06-01",
      resource_type: { type: "publication", subtype: "section" }, access_right: "open", language: "por", description: "<p>Capítulo</p>", imprint_publisher: "Editora" },
  });
  assert.equal(r.id, "zenodo-15568781");
  assert.equal(r.tipo, "Capítulo");
  assert.equal(r.ano, 2025);
  assert.equal(r.doi, "10.5281/zenodo.15568781");
  assert.equal(r.urlAberta, "https://zenodo.org/records/15568781");
  assert.equal(r.resumo, "Capítulo");
  assert.deepEqual(r.autores[0], { nome: "Theo Hermans", dado: "Theo", sobrenome: "Hermans" });
  assert.deepEqual(F("zenodo").extrair({ hits: { total: 821, hits: [1] } }), { total: 821, itens: [1] });
  assert.deepEqual(F("zenodo").extrair({ hits: { total: { value: 5 }, hits: [] } }), { total: 5, itens: [] });
});

teste("dados malformados não quebram os normalizadores", () => {
  for (const f of K.FONTES_EXTRAS) {
    const r = f.normalizar({});
    assert.equal(r.titulo, "(sem título)", f.valor);
    assert.ok(Array.isArray(r.autores));
    assert.deepEqual(f.extrair(null).itens, [], f.valor);
  }
});

teste("fusão: BDTD sem DOI e DataCite com DOI; mesmo DOI de bases diferentes vira um cartão", () => {
  const a = F("doaj").normalizar({ id: "1", bibjson: { title: "Obra X", year: "2020", author: [{ name: "Ana Souza" }], identifier: [{ type: "doi", id: "10.1/x" }], link: [] } });
  const b = F("zenodo").normalizar({ id: 9, doi: "10.1/X", metadata: { title: "Obra X", creators: [{ name: "Souza, Ana Maria" }], publication_date: "2020-01-01", resource_type: { subtype: "article" }, access_right: "open" } });
  const m = B.mesclarResultados([{ fonte: "doaj", resultados: [a] }, { fonte: "zenodo", resultados: [b] }], "relevancia");
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].fontes, ["doaj", "zenodo"]);
  assert.ok(m[0].links.some((l) => l.fonte === "zenodo" && l.url === "https://zenodo.org/records/9"));
  assert.ok(m[0].links.some((l) => l.fonte === "doaj" && l.url === "https://doaj.org/article/1"));
  assert.equal(m[0].autores[0].nome, "Ana Maria Souza");
});

teste("campos específicos viram cláusulas por fonte", () => {
  const c = { q: "", aut: "Ginzburg", tit: "micro", pub: "Revista X", issn: "0104-8775", kw: "global" };
  assert.ok(dec(url("bdtd", c)).includes("type0[]=Author") && url("bdtd", c).includes("join=AND"));
  assert.ok(dec(url("doaj", c)).includes('bibjson.journal.issns:"0104-8775"'));
  assert.ok(dec(url("hal", c)).includes("authFullName_t:Ginzburg"));
  assert.ok(dec(url("openaire", c)).includes("authorFullName=Ginzburg"));
  assert.ok(dec(url("europepmc", c)).includes('AUTH:"Ginzburg"'));
  assert.ok(dec(url("datacite", c)).includes("creators.name:"));
  assert.ok(dec(url("zenodo", c)).includes("journal.title:"));
});

teste("filtros novos por fonte: ORCID, instituição, fomento, citações, licença, OR e revisão", () => {
  const c = { q: "", orcid: "0000-0002-1825-0097", inst: "Blumenau", fomento: "CAPES" };
  assert.ok(dec(url("hal", c)).includes("authORCIDIdExt_s:\"0000-0002-1825-0097\""));
  assert.ok(dec(url("hal", c)).includes("structName_t:\"Blumenau\"") && dec(url("hal", c)).includes("funding_t:\"CAPES\""));
  assert.ok(dec(url("hal", { q: "x", lic: "cc-by", oa: true })).includes("licence_s:*creativecommons.org/licenses/by/*"));
  assert.ok(dec(url("europepmc", c)).includes('AUTHORID:"0000-0002-1825-0097"') && dec(url("europepmc", c)).includes('GRANT_AGENCY:"CAPES"') && dec(url("europepmc", c)).includes('AFF:"Blumenau"'));
  const e = dec(url("europepmc", { q: "malaria", mincit: "10", retr: true, rev: true, excluir: "criancas, vacina nova" }));
  assert.ok(e.includes("CITED:[10 TO *]") && e.includes('NOT PUB_TYPE:"Retracted Publication"') && e.includes("NOT SRC:PPR") && e.includes('NOT (criancas OR "vacina nova")'));
  const d = dec(url("datacite", { q: "x", mincit: "5", orcid: "0000-0002-1825-0097" }));
  assert.ok(d.includes("citationCount:[5 TO *]") && d.includes("creators.nameIdentifiers.nameIdentifier:*0000-0002-1825-0097"));
  assert.ok(dec(url("zenodo", { q: "x", oa: true, lic: "cc-by-sa" })).includes("metadata.rights.id:cc-by-sa-*"));
  assert.ok(dec(url("zenodo", { q: "", inst: "Harvard", orcid: "0000-0002-1825-0097" })).includes("creators.affiliation:\"Harvard\""));
  assert.ok(url("openaire", { q: "x", orcid: "0000-0002-1825-0097", rev: true, inst: "https://ror.org/036rp1748" }).includes("authorId=0000-0002-1825-0097"));
  assert.ok(dec(url("openaire", { q: "x", rev: true, inst: "https://ror.org/036rp1748" })).includes("rorId=https://ror.org/036rp1748"));
  assert.ok(url("openaire", { q: "x", rev: true }).includes("isPeerReviewed=true"));
  // palavras-chave: AND, OR e termo único
  assert.ok(dec(url("doaj", { q: "", kw: "arte, sociedade", kwop: "OR" })).includes("(bibjson.keywords:arte OR bibjson.keywords:sociedade)"));
  assert.ok(dec(url("hal", { q: "", kw: "arte, sociedade" })).includes("(keyword_t:arte AND keyword_t:sociedade)"));
  assert.ok(dec(url("zenodo", { q: "", kw: "história global" })).includes("keywords:(história AND global)"));
  assert.ok(dec(url("bdtd", { q: "", kw: "arte, sociedade", kwop: "OR" })).includes("lookfor0[]=arte OR sociedade"));
  // o que cada base ignora
  assert.deepEqual(F("bdtd").ignorados(P({ orcid: "0000-0002-1825-0097", lic: "cc-by" })), ["ORCID", "licença"]);
  assert.deepEqual(F("openaire").ignorados(P({ inst: "Blumenau", kw: "a, b", kwop: "OR", fomento: "X" })), ["instituição (só ROR)", "agência de fomento", "palavras-chave (OR)"]);
  assert.deepEqual(F("hal").ignorados(P({ inst: "https://ror.org/036rp1748" })), ["instituição (ROR)"]);
});


teste("Oasisbr, Open Library e Internet Archive: URL, normalização e PDF", () => {
  const p = (x) => P({ q: "escravidão", ...x });
  const o = dec(url("oasisbr", p({ tipo: "tese", idioma: "pt", de: "1900", ate: "1950", ord: "recentes", aut: "Freyre", excluir: "x, y", pag: 2 })));
  assert.ok(o.includes('lookfor=(escravidão) AND author:"Freyre" NOT (x OR y)'));
  assert.ok(o.includes('filter[]=~format:"masterThesis"') && o.includes('filter[]=~format:"doctoralThesis"'));
  assert.ok(o.includes('filter[]=language:"por"') && o.includes("filter[]=publishDate:[1900 TO 1950]") && o.includes("sort=year") && o.includes("page=2"));
  const reg = F("oasisbr").normalizar({
    id: "UFRJ-8_x", title: "Capitalismo & escravidão", authors: { primary: { "Silva, Ana; Universidade X": [] }, secondary: [] },
    urls: [{ url: "https://revistas.usp.br/revhistoria/article/download/133172/130000" }], publicationDates: ["1975"], languages: ["por"], formats: ["article"], summary: ["Resumo."],
    rawData: { identifier_str_mv: ["10.11606/issn.2316-9141.rh.1975.133172"], "dc.source.none.fl_str_mv": ["Revista de História; v. 52 n. 103 (1975); 679-686"] },
  });
  assert.equal(reg.doi, "10.11606/issn.2316-9141.rh.1975.133172");
  assert.equal(reg.fonte, "Revista de História");
  assert.equal(reg.idioma, "pt");
  assert.equal(reg.tipo, "Artigo");
  assert.equal(reg.autores[0].nome, "Ana Silva");
  assert.equal(reg.pdf, "https://revistas.usp.br/revhistoria/article/download/133172/130000");
  assert.equal(F("oasisbr").extrair({ resultCount: 5, records: [1] }).total, 5);
  assert.equal(url("openlibrary", p({ tipo: "artigo" })), null);
  const l = dec(url("openlibrary", p({ tit: "casa grande", idioma: "pt", oa: true, ord: "antigos" })));
  assert.ok(l.includes("title:(casa AND grande)") && l.includes("language:por") && l.includes("has_fulltext:true") && l.includes("sort=old"));
  const ia = dec(url("internetarchive", p({ idioma: "pt", de: "1800", ate: "1900" })));
  assert.ok(ia.includes("mediatype:texts") && ia.includes("year:[1800 TO 1900]") && ia.includes("language:(por OR Portuguese)"));
  const n = F("internetarchive").normalizar({ identifier: "abc", title: "Obra", creator: ["Prado, Eduardo"], year: "1895", language: "Portuguese" });
  assert.equal(n.url, "https://archive.org/details/abc");
  assert.equal(n.idioma, "pt");
  assert.equal(n.autores[0].nome, "Eduardo Prado");
  const ol = F("openlibrary").normalizar({ key: "/works/OL1W", title: "Casa-grande", author_name: ["Gilberto Freyre"], first_publish_year: 1936, language: ["ger", "por"], has_fulltext: true, ia: ["mastersslave"] });
  assert.equal(ol.idioma, "de");
  assert.equal(ol.urlAberta, "https://archive.org/details/mastersslave");
});

console.log(`\n${ok} testes de fontes extras passaram.`);

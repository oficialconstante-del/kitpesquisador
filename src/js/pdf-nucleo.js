/* Núcleo das Ferramentas PDF: funções que mexem nos arquivos. Tudo roda no navegador do visitante;
   nenhum PDF é enviado a servidor. As funções recebem a biblioteca pdf-lib (L) como primeiro argumento,
   o que permite testá-las em Node (tests/test-pdf.js) com a mesma biblioteca usada no site. */
(function (raiz) {
  const MM = 72 / 25.4; // pontos por milímetro
  const A4 = [595.28, 841.89];

  // "1-3, 5, 8-" → índices (base 0) na ordem digitada, sem repetir. Erros voltam em `erro`.
  function intervalos(texto, total) {
    const partes = String(texto || "").split(",").map((p) => p.trim()).filter(Boolean);
    if (!partes.length) return { erro: "Informe as páginas, por exemplo 1-3, 5, 8-." };
    const vistos = new Set();
    const paginas = [];
    for (const p of partes) {
      const m = /^(\d+)?\s*(-|–)?\s*(\d+)?$/.exec(p);
      if (!m || (!m[1] && !m[3])) return { erro: `Trecho inválido: "${p}".` };
      let a = m[1] ? Number(m[1]) : 1;
      let b = m[2] ? (m[3] ? Number(m[3]) : total) : a;
      if (a < 1 || b < 1 || a > total || b > total) return { erro: `A página "${p}" não existe: o arquivo tem ${total} página(s).` };
      if (a > b) return { erro: `Intervalo invertido: "${p}".` };
      for (let i = a; i <= b; i++) if (!vistos.has(i - 1)) { vistos.add(i - 1); paginas.push(i - 1); }
    }
    return { paginas };
  }

  // Cada trecho separado por vírgula vira um arquivo ("1-3, 4-6, 7-").
  function gruposPorTexto(texto, total) {
    const partes = String(texto || "").split(",").map((p) => p.trim()).filter(Boolean);
    if (!partes.length) return { erro: "Informe os intervalos, por exemplo 1-3, 4-6, 7-." };
    const grupos = [];
    for (const p of partes) {
      const r = intervalos(p, total);
      if (r.erro) return r;
      grupos.push(r.paginas);
    }
    return { grupos };
  }

  function gruposDeN(n, total) {
    n = Math.floor(Number(n));
    if (!(n >= 1)) return { erro: "Informe quantas páginas por arquivo (1 ou mais)." };
    const grupos = [];
    for (let i = 0; i < total; i += n) grupos.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k));
    return { grupos };
  }

  async function carregar(L, dados) {
    try {
      return await L.PDFDocument.load(dados, { ignoreEncryption: false, updateMetadata: false });
    } catch (e) {
      if (/encrypt/i.test(String(e && e.message))) throw new Error("Este PDF está protegido por senha. Remova a proteção e tente de novo.");
      throw new Error("Não foi possível ler este arquivo como PDF.");
    }
  }

  async function paginasDe(L, dados) { return (await carregar(L, dados)).getPageCount(); }

  async function salvar(doc) { return doc.save(); }

  async function juntar(L, lista) {
    const saida = await L.PDFDocument.create();
    for (const dados of lista) {
      const origem = await carregar(L, dados);
      const copias = await saida.copyPages(origem, origem.getPageIndices());
      copias.forEach((p) => saida.addPage(p));
    }
    return salvar(saida);
  }

  async function extrair(L, dados, indices) {
    const origem = await carregar(L, dados);
    const saida = await L.PDFDocument.create();
    const copias = await saida.copyPages(origem, indices);
    copias.forEach((p) => saida.addPage(p));
    return salvar(saida);
  }

  async function remover(L, dados, indices) {
    const origem = await carregar(L, dados);
    const fora = new Set(indices);
    const ficam = origem.getPageIndices().filter((i) => !fora.has(i));
    if (!ficam.length) throw new Error("Não é possível remover todas as páginas.");
    return extrair(L, dados, ficam);
  }

  // itens: [{ origem: índice da página original, rot: graus a somar }] na ordem final.
  async function organizar(L, dados, itens) {
    if (!itens.length) throw new Error("Deixe ao menos uma página no arquivo.");
    const origem = await carregar(L, dados);
    const saida = await L.PDFDocument.create();
    const copias = await saida.copyPages(origem, itens.map((i) => i.origem));
    copias.forEach((p, k) => {
      const rot = (((p.getRotation().angle + (itens[k].rot || 0)) % 360) + 360) % 360;
      p.setRotation(L.degrees(rot));
      saida.addPage(p);
    });
    return salvar(saida);
  }

  async function rodar(L, dados, graus, indices) {
    const doc = await carregar(L, dados);
    const alvo = indices ? new Set(indices) : null;
    doc.getPages().forEach((p, i) => {
      if (alvo && !alvo.has(i)) return;
      p.setRotation(L.degrees((((p.getRotation().angle + graus) % 360) + 360) % 360));
    });
    return salvar(doc);
  }

  function textoNumero(formato, n, total) {
    if (formato === "pagina") return `Página ${n}`;
    if (formato === "de") return `${n} de ${total}`;
    if (formato === "pagina-de") return `Página ${n} de ${total}`;
    return String(n);
  }

  // opc: { posicao: "baixo-centro|baixo-direita|baixo-esquerda|topo-centro|topo-direita|topo-esquerda", inicio, formato, tamanho, primeira }
  async function numerar(L, dados, opc) {
    const doc = await carregar(L, dados);
    const fonte = await doc.embedFont(L.StandardFonts.Helvetica);
    const total = doc.getPageCount();
    const tam = Number(opc.tamanho) || 11;
    const primeira = Math.max(1, Math.floor(Number(opc.primeira) || 1));
    const inicio = Math.floor(Number(opc.inicio));
    const [vert, horiz] = String(opc.posicao || "baixo-centro").split("-");
    doc.getPages().forEach((pag, i) => {
      if (i + 1 < primeira) return;
      const n = (Number.isFinite(inicio) ? inicio : 1) + (i + 1 - primeira);
      const t = textoNumero(opc.formato, n, total + (Number.isFinite(inicio) ? inicio : 1) - primeira);
      const { width, height } = pag.getSize();
      const larg = fonte.widthOfTextAtSize(t, tam);
      const margem = 28;
      const x = horiz === "esquerda" ? margem : horiz === "direita" ? width - margem - larg : (width - larg) / 2;
      const y = vert === "topo" ? height - margem - tam * 0.7 : margem - tam * 0.3;
      pag.drawText(t, { x, y, size: tam, font: fonte, color: L.rgb(0.15, 0.15, 0.15) });
    });
    return salvar(doc);
  }

  // opc: { texto, tamanho, opacidade (0–1), angulo (graus), cor: "r,g,b" 0–255 }
  async function marcaDagua(L, dados, opc) {
    const texto = String(opc.texto || "").trim();
    if (!texto) throw new Error("Digite o texto da marca d'água.");
    const doc = await carregar(L, dados);
    const fonte = await doc.embedFont(L.StandardFonts.HelveticaBold);
    try { fonte.widthOfTextAtSize(texto, 10); } catch (e) { throw new Error("O texto tem caracteres que a fonte padrão do PDF não aceita. Use letras latinas, números e acentos comuns."); }
    const tam = Number(opc.tamanho) || 60;
    const ang = (Number(opc.angulo) || 0) * Math.PI / 180;
    const [r, g, b] = String(opc.cor || "128,128,128").split(",").map((v) => Number(v) / 255);
    const larg = fonte.widthOfTextAtSize(texto, tam);
    doc.getPages().forEach((pag) => {
      const { width, height } = pag.getSize();
      const a = larg / 2, c = tam * 0.3;
      const x = width / 2 - (a * Math.cos(ang) - c * Math.sin(ang));
      const y = height / 2 - (a * Math.sin(ang) + c * Math.cos(ang));
      pag.drawText(texto, { x, y, size: tam, font: fonte, color: L.rgb(r, g, b), opacity: Number(opc.opacidade) || 0.25, rotate: L.degrees(Number(opc.angulo) || 0) });
    });
    return salvar(doc);
  }

  // Margens em milímetros a cortar de cada lado, em todas as páginas.
  async function recortar(L, dados, m) {
    const doc = await carregar(L, dados);
    const topo = (Number(m.topo) || 0) * MM, base = (Number(m.base) || 0) * MM;
    const esq = (Number(m.esq) || 0) * MM, dir = (Number(m.dir) || 0) * MM;
    if ([topo, base, esq, dir].some((v) => v < 0)) throw new Error("Use valores iguais ou maiores que zero.");
    doc.getPages().forEach((p, i) => {
      const caixa = p.getMediaBox();
      const w = caixa.width - esq - dir, h = caixa.height - topo - base;
      if (w < 20 || h < 20) throw new Error(`O recorte deixa a página ${i + 1} pequena demais.`);
      p.setCropBox(caixa.x + esq, caixa.y + base, w, h);
    });
    return salvar(doc);
  }

  // imagens: [{ dados: Uint8Array, tipo: "jpg"|"png" }]; opc: { tamanho: "a4"|"original", margem: mm }
  async function imagensParaPdf(L, imagens, opc) {
    if (!imagens.length) throw new Error("Adicione ao menos uma imagem.");
    const doc = await L.PDFDocument.create();
    const margem = Math.max(0, Number(opc.margem) || 0) * MM;
    for (const im of imagens) {
      const img = im.tipo === "png" ? await doc.embedPng(im.dados) : await doc.embedJpg(im.dados);
      if (opc.tamanho === "original") {
        const p = doc.addPage([img.width * 0.75 + margem * 2, img.height * 0.75 + margem * 2]);
        p.drawImage(img, { x: margem, y: margem, width: img.width * 0.75, height: img.height * 0.75 });
        continue;
      }
      const paisagem = img.width > img.height;
      const [pw, ph] = paisagem ? [A4[1], A4[0]] : A4;
      const esc = Math.min((pw - margem * 2) / img.width, (ph - margem * 2) / img.height);
      const w = img.width * esc, h = img.height * esc;
      const p = doc.addPage([pw, ph]);
      p.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    }
    return salvar(doc);
  }

  // ---------- ZIP (sem compressão), para baixar vários arquivos de uma vez ----------
  let tabelaCrc = null;
  function crc32(bytes) {
    if (!tabelaCrc) {
      tabelaCrc = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tabelaCrc[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = tabelaCrc[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function criarZip(arquivos) {
    const enc = new TextEncoder();
    const partes = [], central = [];
    let pos = 0;
    for (const a of arquivos) {
      const nome = enc.encode(a.nome), dados = a.dados, crc = crc32(dados);
      const loc = new DataView(new ArrayBuffer(30));
      loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true);
      loc.setUint16(10, 0, true); loc.setUint16(12, 0x21, true); // data fixa 1980-01-01
      loc.setUint32(14, crc, true); loc.setUint32(18, dados.length, true); loc.setUint32(22, dados.length, true);
      loc.setUint16(26, nome.length, true);
      partes.push(new Uint8Array(loc.buffer), nome, dados);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(14, 0x21, true); cen.setUint32(16, crc, true); cen.setUint32(20, dados.length, true); cen.setUint32(24, dados.length, true);
      cen.setUint16(28, nome.length, true); cen.setUint32(42, pos, true);
      central.push(new Uint8Array(cen.buffer), nome);
      pos += 30 + nome.length + dados.length;
    }
    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamCentral, true); fim.setUint32(16, pos, true);
    const todas = [...partes, ...central, new Uint8Array(fim.buffer)];
    const saida = new Uint8Array(todas.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of todas) { saida.set(p, o); o += p.length; }
    return saida;
  }

  function nomeBase(nome) {
    const s = String(nome || "arquivo").replace(/\.[^.]+$/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "arquivo";
  }

  function formatarTamanho(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1048576).toFixed(1).replace(".", ",")} MB`;
  }

  // ---------- Busca por significado: trechos e ranqueamento ----------

  // Divide o texto das páginas ([{ p, texto }]) em trechos de cerca de `palavras` palavras, repetindo `sobre` palavras entre
  // trechos vizinhos para que uma ideia cortada na fronteira apareça inteira em um deles. Um trecho nunca atravessa páginas,
  // então cada resultado aponta para uma página só. Hifenização de fim de linha ("pala-\nvra") é desfeita.
  function dividirEmTrechos(paginas, opc) {
    const palavras = (opc && opc.palavras) || 150;
    const sobre = opc && opc.sobre != null ? opc.sobre : 30;
    const minimo = (opc && opc.minimo) || 8;
    const passo = Math.max(1, palavras - sobre);
    const saida = [];
    for (const pg of paginas || []) {
      const w = String(pg.texto || "").replace(/(\p{L})-[ \t]*\n[ \t]*(\p{Ll})/gu, "$1$2").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
      for (let i = 0; i < w.length; i += passo) {
        const parte = w.slice(i, i + palavras);
        if (parte.length < minimo && i > 0) break; // sobra curta: já está coberta pela sobreposição do trecho anterior
        if (parte.length >= minimo || i === 0) saida.push({ p: pg.p, t: parte.join(" ") });
        if (i + palavras >= w.length) break;
      }
    }
    return saida.filter((x) => x.t.split(" ").length >= minimo);
  }

  // Produto escalar de dois vetores já normalizados (= cosseno).
  function produto(a, b) {
    let s = 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) s += a[i] * b[i];
    return s;
  }

  // Os `k` vetores mais próximos da consulta: [{ i, s }] do mais para o menos parecido.
  function classificar(consulta, vetores, k) {
    const r = [];
    for (let i = 0; i < vetores.length; i++) if (vetores[i]) r.push({ i, s: produto(consulta, vetores[i]) });
    r.sort((a, b) => b.s - a.s);
    return r.slice(0, k || 10);
  }

  const api = { intervalos, gruposPorTexto, gruposDeN, paginasDe, juntar, extrair, remover, organizar, rodar, numerar, marcaDagua, recortar, imagensParaPdf, crc32, criarZip, nomeBase, formatarTamanho, dividirEmTrechos, produto, classificar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.KPPdfNucleo = api;
})(typeof window !== "undefined" ? window : globalThis);

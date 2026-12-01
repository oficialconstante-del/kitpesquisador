module.exports = function (eleventyConfig) {
  // Arquivos copiados como estão para o site final
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/js");
  eleventyConfig.addPassthroughCopy({ "src/static": "/" }); // robots.txt, favicon, CNAME, ads.txt
  // Bibliotecas das Ferramentas PDF, servidas pelo próprio site (instaladas pelo npm): pdf-lib edita PDFs, PDF.js desenha páginas.
  eleventyConfig.addPassthroughCopy({
    "node_modules/pdf-lib/dist/pdf-lib.min.js": "vendor/pdf-lib.min.js",
    "node_modules/pdfjs-dist/build/pdf.min.mjs": "vendor/pdfjs/pdf.min.mjs",
    "node_modules/pdfjs-dist/build/pdf.worker.min.mjs": "vendor/pdfjs/pdf.worker.min.mjs",
    "node_modules/pdfjs-dist/standard_fonts": "vendor/pdfjs/standard_fonts",
    // OCR (Tesseract): leitor, motor (variantes com rede LSTM) e dados de idioma Português e Inglês
    "node_modules/tesseract.js/dist/tesseract.min.js": "vendor/tesseract/tesseract.min.js",
    "node_modules/tesseract.js/dist/worker.min.js": "vendor/tesseract/worker.min.js",
    "node_modules/tesseract.js-core/tesseract-core*lstm.*": "vendor/tesseract/core/",
    "node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz": "vendor/tesseract/lang/por.traineddata.gz",
    "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz": "vendor/tesseract/lang/eng.traineddata.gz",
  });

  // Versão do build: vai como ?v= nos CSS e JS para o navegador não usar arquivos antigos do cache.
  eleventyConfig.addGlobalData("versao", Date.now().toString(36));

  // Data atual (usada no rodapé e na política de privacidade)
  eleventyConfig.addFilter("ano", () => new Date().getFullYear());

  // Política de segurança de conteúdo (CSP), inserida como <meta> em cada página no build. O GitHub Pages não permite
  // cabeçalhos HTTP próprios, então vale o <meta>. Os scripts inline (tema, estatísticas) são liberados por hash SHA-256,
  // calculado aqui, e não por 'unsafe-inline': um script injetado por engano na página não executa.
  eleventyConfig.addTransform("csp", function (conteudo) {
    if (!(this.page.outputPath || "").endsWith(".html") || conteudo.indexOf("__CSP__") < 0) return conteudo;
    const crypto = require("crypto");
    const hash = (t) => "'sha256-" + crypto.createHash("sha256").update(t, "utf8").digest("base64") + "'";
    const inline = [];
    conteudo.replace(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi, (m, attrs, corpo) => {
      if (/\ssrc=/i.test(attrs || "") || /type=["']application\/(ld\+)?json/i.test(attrs || "") || !corpo.trim()) return m;
      inline.push(hash(corpo));
      return m;
    });
    const site = require("./src/_data/site.json");
    const anuncio = site.adsenseClient ? " https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.adtrafficquality.google" : "";
    const politica = [
      "default-src 'self'",
      // 'wasm-unsafe-eval': OCR (Tesseract) e a IA local (ONNX) rodam WebAssembly. jsDelivr: biblioteca da IA local. gc.zgo.at: GoatCounter.
      "script-src 'self' " + Array.from(new Set(inline)).join(" ") + " https://cdn.jsdelivr.net https://gc.zgo.at 'wasm-unsafe-eval'" + anuncio,
      // Atributo onsubmit="return false" de dois formulários, liberado só por hash.
      "script-src-attr 'unsafe-hashes' " + hash("return false"),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      // https: porque o buscador consulta várias APIs e a ferramenta de PDF baixa links indicados pelo usuário.
      "connect-src 'self' https: data: blob:",
      "worker-src 'self' blob:",
      "frame-src 'self'" + (anuncio ? " https://*.google.com https://*.doubleclick.net https://*.googlesyndication.com" : ""),
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    return conteudo.replace("__CSP__", politica);
  });

  // Depois do build: gera favicons e a imagem de compartilhamento a partir de fonte/ (scripts/gerar-imagens.js).
  // Se falhar, o site é publicado do mesmo jeito, só sem essas imagens.
  eleventyConfig.on("eleventy.after", async ({ dir }) => {
    try {
      await require("./scripts/gerar-imagens.js").gerar(dir.output);
    } catch (e) {
      console.warn("[imagens] não foi possível gerar:", e.message);
    }
  });

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
};

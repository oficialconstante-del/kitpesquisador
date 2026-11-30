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

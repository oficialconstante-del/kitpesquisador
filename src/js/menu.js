/* Menu "Ferramentas" (suspenso): abre com o mouse (CSS) e com o teclado (botão ▾, Enter/Espaço), fecha com Esc ou ao sair. */
(function () {
  const item = document.querySelector(".menu-sub");
  if (!item) return;
  const botao = item.querySelector(".menu-sub-botao");
  const fechar = (volta) => { botao.setAttribute("aria-expanded", "false"); item.classList.remove("aberto"); if (volta) botao.focus(); };
  const abrir = () => { botao.setAttribute("aria-expanded", "true"); item.classList.add("aberto"); };
  let porMouse = false;
  botao.addEventListener("click", () => { if (porMouse) { porMouse = false; abrir(); } else if (item.classList.contains("aberto")) fechar(); else abrir(); });
  item.addEventListener("keydown", (e) => { if (e.key === "Escape" && item.classList.contains("aberto")) { e.stopPropagation(); fechar(true); } });
  item.addEventListener("focusout", (e) => { if (!item.contains(e.relatedTarget)) fechar(); });
  document.addEventListener("click", (e) => { if (!item.contains(e.target)) fechar(); });
  item.addEventListener("mouseenter", () => { porMouse = true; abrir(); });
  item.addEventListener("mouseleave", () => { porMouse = false; if (!item.contains(document.activeElement)) fechar(); });
})();

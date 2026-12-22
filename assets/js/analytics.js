/*
 * IFL Jovem BH · Processo Seletivo
 * Google Analytics 4: conta as visitas e mostra de qual divulgação (UTM) elas vieram.
 *
 * Quem carrega este arquivo são as páginas sem formulário (início, aviso de privacidade e 404) e
 * medicao.html, uma página vazia. As de inscrição e da comunidade abrem medicao.html escondida
 * (assets/js/analytics-formulario.js): o código do Google fica lá, longe dos campos preenchidos.
 *
 * O Google recebe o endereço da página só com os parâmetros de divulgação, a página de origem, o
 * título e o que o navegador informa a qualquer site. Nunca recebe respostas do formulário.
 * A propriedade fica na conta do Google Analytics do IFL Jovem BH (veja o manual).
 */
(function () {
  'use strict';

  var ID_ANALYTICS = 'G-00EFQFZ774';
  /* Do endereço, vão só os UTMs e os códigos de clique dos anúncios do Google. */
  var PARAMETROS_DE_ORIGEM = /^(utm_[a-z_]+|gclid|gbraid|wbraid)$/;

  /* Uma cópia do site aberta no computador não conta como visita. */
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|)$/.test(window.location.hostname)) return;

  /* Em medicao.html, a visita é à página que a abriu. */
  var pagina = window;
  try {
    if (window.parent !== window && window.parent.location.origin === window.location.origin) pagina = window.parent;
  } catch (erro) {
    /* Aberta dentro de outro site: mede esta página mesmo. */
  }

  function limparEndereco(endereco) {
    if (!endereco) return '';
    var url = new URL(endereco);
    var origem = new URLSearchParams();
    url.searchParams.forEach(function (valor, nome) {
      if (PARAMETROS_DE_ORIGEM.test(nome)) origem.append(nome, valor);
    });
    var busca = origem.toString();
    return url.origin + url.pathname + (busca ? '?' + busca : '');
  }

  /* O Google mede o tempo de visita pelo foco da janela: em medicao.html, vale o da página de fora. */
  if (pagina !== window) {
    document.hasFocus = function () { return pagina.document.hasFocus(); };
    ['focus', 'blur'].forEach(function (tipo) {
      pagina.addEventListener(tipo, function () { window.dispatchEvent(new Event(tipo)); });
    });
  }

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  /* O "set" vem antes do "js": é ele que vale para a visita que o Google registra sozinho ao carregar. */
  window.gtag('set', {
    page_location: limparEndereco(pagina.location.href),
    page_referrer: limparEndereco(pagina.document.referrer),
    page_title: pagina.document.title,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_domain: 'none' /* o cookie vale só neste endereço, não em todo o iflbrasil.com.br */
  });
  window.gtag('js', new Date());

  var codigo = document.createElement('script');
  codigo.async = true;
  codigo.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID_ANALYTICS;
  document.head.appendChild(codigo);
})();
